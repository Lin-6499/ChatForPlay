import type { BrawlRoom, BrawlFighter } from './brawl-types'
import { readableColor } from '../../desktop/theme.mjs'

export interface ArenaInk { bg: string; field: string; line: string; text: string; muted: string; players: string[] }
export function arenaInk(element: HTMLElement): ArenaInk {
  const css = getComputedStyle(element)
  const token = (name: string) => css.getPropertyValue(name).trim()
  const bg = token('--bg')
  return {
    bg, field: token('--raised'), line: token('--border'), text: token('--text'), muted: token('--muted'),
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
    const livesY = staminaY + staminaH + Math.max(10, 3 / s)
    for (let j = 0; j < 3; j++) {
      ctx.beginPath(); ctx.arc(x + 5 + j * 15, livesY, 4, 0, Math.PI * 2)
      ctx.fillStyle = j < p.lives ? color : ink.line; ctx.fill()
    }
    if (!p.connected) label('离线', x + 54, livesY + 4, Math.max(12, 8 / s), ink.muted)
  }
  for (const player of players) {
    if (player.left || player.lives === 0 || player.respawn_at > time) continue
    const before = previous?.players.find(p => p.id === player.id)
    const canBlend = before && before.lives === player.lives && !before.respawn_at && Math.abs(before.x - player.x) < 150
    const p = canBlend ? { ...player, x: before.x + (player.x - before.x) * blend, y: before.y + (player.y - before.y) * blend } : player
    drawFighter(ctx, p, time, s, ink.players[p.slot]!, ink.bg, me === p.id, reduced)
  }
  const remaining = Math.max(0, Math.ceil((room.end_at - time) / 1000))
  const footer = room.phase === 'running' ? `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`
    : room.phase === 'lobby' ? '等待开战' : room.phase === 'countdown' ? '准备' : '本局结束'
  label(footer, 480, 382, Math.max(18, 9 / s), ink.muted, 'center')
  ctx.restore()
}

function drawFighter(ctx: CanvasRenderingContext2D, p: BrawlFighter, now: number, scale: number, color: string, bg: string, mine: boolean, reduced: boolean) {
  const crouch = p.crouching, airborne = !p.grounded
  const stride = !reduced && Math.abs(p.vx) > 5 ? Math.sin(now / 85) * 11 : 0
  const hurt = p.hit_until > now
  const parried = p.guard_hit_until > now, guarding = parried || p.guard_until > now
  const attack = !guarding && p.attack_until > now
  const headY = crouch ? -31 : -63
  const hipY = crouch ? -12 : -28
  const lean = attack ? p.facing * 7 : hurt ? -p.facing * 5 : 0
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
    ctx.beginPath(); ctx.arc(8, shoulder, 27, -.92, .92); ctx.stroke()
    if (parried) {
      stroke([[38, shoulder - 7], [44, shoulder - 12]])
      stroke([[40, shoulder], [48, shoulder]])
    }
    ctx.restore()
  } else {
    stroke([[lean, shoulder], [-p.facing * 16, shoulder + 13], [-p.facing * 22, shoulder + 5]])
    stroke([[lean, shoulder], [p.facing * (attack ? 30 : 14), shoulder + (attack ? -2 : 13)], [p.facing * (attack ? 52 : 22), shoulder - 3]])
  }
  if (attack) {
    ctx.globalAlpha = .55
    ctx.lineWidth = Math.max(3, 1 / scale)
    ctx.beginPath(); ctx.arc(p.facing * 25, shoulder, 34, p.facing > 0 ? -.7 : Math.PI - .7, p.facing > 0 ? .7 : Math.PI + .7); ctx.stroke()
    ctx.globalAlpha = 1
  }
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
