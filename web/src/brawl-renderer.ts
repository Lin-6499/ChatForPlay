import type { BrawlRoom, BrawlFighter } from './brawl-types'
import { readableColor } from '../../desktop/theme.mjs'
import { drawImpact, flame } from './brawl-effects'

export interface ArenaInk { bg: string; field: string; line: string; text: string; muted: string; warning: string; players: string[] }
export function arenaInk(element: HTMLElement): ArenaInk {
  const css = getComputedStyle(element)
  const token = (name: string) => css.getPropertyValue(name).trim()
  const bg = token('--bg')
  return {
    bg, field: token('--raised'), line: token('--border'), text: token('--text'), muted: token('--muted'), warning: token('--warning'),
    // Use the three avatar pigments, not their text tokens (those deliberately
    // resolve to the same ink on dark themes). Adjust each against this canvas.
    players: [token('--accent'), '#829ec2', '#cfa383', '#b2a2c9'].map(color => readableColor(bg, color, 4.5)),
  }
}

// Draw in the same 960×400 coordinate space as the server. The mini window
// scales this scene uniformly; HUD fonts and strokes have screen-pixel floors.
export function drawArena(
  ctx: CanvasRenderingContext2D, room: BrawlRoom, previous: BrawlRoom | null,
  blend: number, time: number, width: number, height: number, ink: ArenaInk, me: number, reduced: boolean,
) {
  const s = width / 960
  ctx.clearRect(0, 0, width, height)
  ctx.save()
  ctx.scale(s, height / 400)
  ctx.fillStyle = ink.bg
  ctx.fillRect(0, 0, 960, 400)
  ctx.fillStyle = ink.field
  ctx.fillRect(0, 342, 960, 58)
  // Floor calibration marks and a centre line give knockback and running a
  // fixed reference even in the 240px view. The horizon stays quiet.
  ctx.fillStyle = ink.line
  for (let x = 24; x <= 936; x += 24) ctx.fillRect(x, 344, 2, x % 96 === 0 ? 10 : 5)
  ctx.strokeStyle = ink.line
  ctx.lineWidth = Math.max(2, 1 / s)
  ctx.lineCap = 'round'
  for (const p of room.platforms) {
    // A landing edge must survive reduction to 240px. Align a solid band to
    // whole screen pixels so antialiasing never halves its contrast.
    ctx.fillStyle = p.y < 340 ? ink.muted : ink.line
    ctx.fillRect(p.x, Math.round(p.y * s) / s, p.w, Math.max(3, 2 / s))
    if (p.y < 340) {
      ctx.globalAlpha = .3
      const lower = p.y + Math.max(7, 3.5 / s)
      ctx.beginPath(); ctx.moveTo(p.x + 4, lower); ctx.lineTo(p.x + p.w - 4, lower); ctx.stroke()
      ctx.globalAlpha = 1
    }
  }
  const label = (text: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'left') => {
    ctx.fillStyle = color; ctx.font = `600 ${size}px "Segoe UI", "Microsoft YaHei", sans-serif`
    ctx.textAlign = align; ctx.fillText(text, x, y)
  }
  const hudSize = Math.max(13, 8 / s)
  const players = room.players
  const barWidth = (960 - 48) / Math.max(2, players.length)
  for (const [i, p] of players.entries()) {
    const x = 24 + i * barWidth, color = ink.players[p.slot]!
    const title = `${p.slot + 1}${p.id === me ? '·' : ''} ${width >= 440 ? Array.from(p.name).slice(0, 8).join('') : ''}`
    label(title, x, 28, hudSize, p.lives && !p.left ? color : ink.muted)
    const hpX = x + (width >= 440 ? 0 : 30)
    const hpY = width >= 440 ? 39 : 14
    const hpW = barWidth - (width >= 440 ? 24 : 52)
    ctx.fillStyle = ink.line; ctx.fillRect(hpX, hpY, hpW, 8)
    ctx.fillStyle = color; ctx.fillRect(hpX, hpY, hpW * p.hp / 100, 8)
    // Separate stock from health (one continuous bar) and lives (dots).
    // The dim partial segment is progress only; spendable charges come from the server.
    const gap = Math.max(4, 2 / s), segment = (hpW - 2 * gap) / 3
    const staminaY = Math.round((hpY + 8 + Math.max(3, 1 / s)) * s) / s
    const staminaH = Math.max(4, 2 / s)
    for (let j = 0; j < 3; j++) {
      const sx = hpX + j * (segment + gap)
      ctx.fillStyle = j < p.stamina ? ink.text : ink.line
      ctx.fillRect(sx, staminaY, segment, staminaH)
      if (j === p.stamina && p.stamina_ready_at > 0 && room.phase === 'running') {
        const progress = Math.max(0, Math.min(1, 1 - (p.stamina_ready_at - time) / room.stamina_recharge_ms))
        ctx.fillStyle = ink.muted
        ctx.fillRect(sx, staminaY, segment * progress, staminaH)
      }
    }
    if (p.id === me && room.phase === 'running' && (p.empty_until ?? 0) > time) {
      // Outline, don't fill: a rejected input must not look like new stock.
      ctx.save(); ctx.strokeStyle = ink.warning; ctx.lineWidth = Math.max(2, 1 / s)
      ctx.strokeRect(hpX, staminaY - 1 / s, hpW, staminaH + 2 / s)
      ctx.restore()
    }
    const livesY = staminaY + staminaH + Math.max(10, 3 / s)
    for (let j = 0; j < 3; j++) {
      ctx.beginPath(); ctx.arc(x + 5 + j * 15, livesY, 4, 0, Math.PI * 2)
      ctx.fillStyle = j < p.lives ? color : ink.line; ctx.fill()
    }
    if (!p.connected) label('离线', x + 54, livesY + 4, Math.max(12, 8 / s), ink.muted)
  }
  const visible = players.filter(p => !p.left && p.lives > 0 && !p.respawn_at).map(player => {
    const before = previous?.players.find(p => p.id === player.id)
    const canBlend = before && before.lives === player.lives && !before.respawn_at && Math.abs(before.x - player.x) < 150
    return canBlend ? { ...player, x: before.x + (player.x - before.x) * blend, y: before.y + (player.y - before.y) * blend } : player
  })
  for (const p of visible) drawFighter(ctx, p, time, s, ink.players[p.slot]!, ink.bg, reduced)
  for (const w of room.waves ?? []) {
    const before = previous?.waves?.find(old => old.id === w.id)
    const x = before ? before.x + (w.x-before.x)*blend : w.x
    ctx.save(); ctx.translate(x, w.y); ctx.scale(w.facing, 1)
    const curl = reduced ? 0 : 3*Math.sin(time / 75 + w.id)
    ctx.beginPath(); ctx.moveTo(12, 0)
    ctx.bezierCurveTo(13, -9, 2, -14, -12, -10)
    ctx.quadraticCurveTo(-22, -9, -34, -15 + curl)
    ctx.quadraticCurveTo(-28, -4, -18, -3)
    ctx.lineTo(-42, 3 + curl); ctx.quadraticCurveTo(-32, 9, -21, 7)
    ctx.lineTo(-28, 12); ctx.bezierCurveTo(-11, 11, 10, 16, 12, 0); ctx.closePath()
    ctx.fillStyle = flame.body; ctx.fill()
    ctx.strokeStyle = flame.edge; ctx.lineWidth = Math.max(1.5, 0.7 / s); ctx.stroke()
    ctx.beginPath(); ctx.moveTo(7, -2); ctx.quadraticCurveTo(3, -9, -6, -5)
    ctx.lineTo(-18, -6 + curl/2); ctx.lineTo(-9, 0); ctx.lineTo(-23, 4)
    ctx.bezierCurveTo(-6, 3, 4, 13, 7, -2); ctx.fillStyle = flame.core; ctx.fill()
    ctx.restore()
  }
  for (const hit of room.impacts ?? []) drawImpact(ctx, hit, visible.find(p => p.id === hit.target), time, s, ink, reduced)
  // Draw identifiers last so a cinder or another fighter can't cover a seat.
  for (const p of visible) drawMarker(ctx, p, time, s, ink.players[p.slot]!, ink.bg, me === p.id)
  const remaining = Math.max(0, Math.ceil((room.end_at - time) / 1000))
  const footer = room.phase === 'running' ? `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`
    : room.phase === 'lobby' ? '等待开战' : room.phase === 'countdown' ? '准备' : '本局结束'
  label(footer, 480, 382, Math.max(18, 9 / s), ink.muted, 'center')
  ctx.restore()
}

function lowPose(p: BrawlFighter, now: number) {
  if (p.attack_until > now && p.hit_until <= now && p.guard_until <= now) {
    if (p.attack_pose === 'low_wave') return true
    if (p.attack_pose === 'high_wave') return false
  }
  return p.crouching
}

function drawFighter(ctx: CanvasRenderingContext2D, p: BrawlFighter, now: number, scale: number, color: string, bg: string, reduced: boolean) {
  const crouch = lowPose(p, now), airborne = !p.grounded
  const hurt = p.hit_until > now
  const stride = !hurt && !reduced && Math.abs(p.vx) > 5 ? Math.sin(now / 85) * 11 : 0
  const guarding = p.guard_until > now
  const attack = !guarding && !hurt && p.attack_until > now
  const casting = attack && (p.attack_pose === 'high_wave' || p.attack_pose === 'low_wave')
  const face = attack ? p.attack_facing || p.facing : p.facing
  const headY = crouch ? -31 : -63
  const hipY = crouch ? -12 : -28
  const lean = hurt ? Math.sign(p.vx) * (reduced ? 5 : 10) : attack ? face * (casting ? 4 : 7) : 0
  ctx.save(); ctx.translate(p.x, p.y)
  if (p.protected_until > now) ctx.globalAlpha = .7
  ctx.strokeStyle = color; ctx.lineWidth = Math.max(5, 1.4 / scale); ctx.lineCap = 'round'; ctx.lineJoin = 'round'
  const stroke = (points: number[][]) => {
    ctx.beginPath(); points.forEach(([x, y], i) => i ? ctx.lineTo(x!, y!) : ctx.moveTo(x!, y!)); ctx.stroke()
  }
  ctx.fillStyle = bg
  ctx.beginPath(); ctx.arc(lean, headY, 10, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
  stroke([[lean, headY + 12], [0, hipY]])
  stroke([[0, hipY], [-12 - stride, airborne ? -10 : 0]])
  stroke([[0, hipY], [12 + stride, airborne ? -4 : 0]])
  const shoulder = headY + 20
  if (guarding) {
    ctx.save(); ctx.scale(p.facing, 1)
    stroke([[0, shoulder], [12, shoulder + 12], [21, shoulder - 11]])
    stroke([[0, shoulder], [21, shoulder + 7], [12, shoulder - 10]])
    ctx.lineWidth = Math.max(3, 1.3 / scale)
    ctx.beginPath(); ctx.ellipse(0, crouch ? -20 : -36, crouch ? 32 : 35, crouch ? 26 : 43, 0, 0, 2*Math.PI); ctx.stroke()
    ctx.restore()
  } else if (casting) {
    // Parallel wrists at the launch height, open vertical palms instead
    // of the single extended fist. The low cast holds its silhouette.
    const palmY = crouch ? -20 : -43
    ctx.save(); ctx.scale(face, 1)
    stroke([[4, shoulder], [9, palmY + 9], [34, palmY + 7], [34, palmY - 1]])
    stroke([[4, shoulder], [15, palmY - 4], [46, palmY - 5], [46, palmY - 14]])
    ctx.restore()
  } else if (hurt) {
    const back = Math.sign(p.vx) || -face
    stroke([[lean, shoulder], [-back * 4, shoulder + 13], [-back * 19, shoulder + 7]])
    stroke([[lean, shoulder], [back * 18, shoulder + 6], [back * 24, shoulder - 3]])
  } else {
    stroke([[lean, shoulder], [-face * 16, shoulder + 13], [-face * 22, shoulder + 5]])
    stroke([[lean, shoulder], [face * (attack ? 30 : 14), shoulder + (attack ? -2 : 13)], [face * (attack ? 52 : 22), shoulder - 3]])
  }
  if (attack && !casting) {
    ctx.globalAlpha = .55
    ctx.lineWidth = Math.max(3, 1 / scale)
    ctx.beginPath(); ctx.arc(face * 25, shoulder, 34, face > 0 ? -.7 : Math.PI - .7, face > 0 ? .7 : Math.PI + .7); ctx.stroke()
    ctx.globalAlpha = 1
  }
  ctx.restore()
}

function drawMarker(ctx: CanvasRenderingContext2D, p: BrawlFighter, now: number, scale: number, color: string, bg: string, mine: boolean) {
  const crouch = lowPose(p, now), headY = crouch ? -31 : -63, hipY = crouch ? -12 : -28
  ctx.save(); ctx.translate(p.x, p.y)
  if (mine) {
    ctx.fillStyle = color
    ctx.beginPath(); ctx.moveTo(-7, headY - 24); ctx.lineTo(7, headY - 24); ctx.lineTo(0, headY - 17); ctx.closePath(); ctx.fill()
  }
  // Match the HUD seat even if two colors are identical in a custom palette.
  // Alternate label sides/heights so close fighters don't share one marker.
  const badge = Math.max(14, 9 / scale)
  const side = p.slot % 2 ? 1 : -1
  const labelX = Math.max(-p.x + badge / 2, Math.min(960 - p.x - badge / 2, side * Math.max(27, 9 / scale)))
  const labelY = hipY + (p.slot < 2 ? 0 : badge * .65)
  ctx.globalAlpha = 1; ctx.font = `700 ${badge}px "Segoe UI", sans-serif`; ctx.textAlign = 'center'
  ctx.lineWidth = Math.max(3, 2 / scale); ctx.strokeStyle = bg
  ctx.strokeText(String(p.slot + 1), labelX, labelY)
  ctx.fillStyle = color; ctx.fillText(String(p.slot + 1), labelX, labelY)
  ctx.restore()
}
