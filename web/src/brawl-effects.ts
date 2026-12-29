import type { BrawlFighter, BrawlImpact } from './brawl-types'
import type { ArenaInk } from './brawl-renderer'

export const flame = { edge: '#823516', body: '#e45721', core: '#ffd469' }

// The mark has one absolute lifetime, even across repeated snapshots. Direct
// impacts stay at contact; the illuminated rim follows the moving guard.
export function drawImpact(ctx: CanvasRenderingContext2D, hit: BrawlImpact, target: BrawlFighter | undefined,
  now: number, s: number, ink: ArenaInk, reduced: boolean) {
  if (now < hit.at || now >= hit.until) return
  const age = (now - hit.at) / (hit.until - hit.at)
  const spread = reduced ? 0.4 : 1 - (1 - age) ** 2
  let x = hit.x - hit.dir * 13, y = hit.y
  ctx.save()
  ctx.globalAlpha = reduced ? 1 : Math.min(1, (1 - age) * 4)
  ctx.lineCap = 'round'
  if (hit.blocked) {
    const crouch = target?.crouching, rx = crouch ? 32 : 35, ry = crouch ? 26 : 43
    const cx = target?.x ?? hit.x, cy = target ? target.y - (crouch ? 20 : 36) : y
    const a = Math.asin(Math.max(-.75, Math.min(.75, (hit.y - cy) / ry)))
    const angle = hit.dir > 0 ? Math.PI - a : a
    ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, angle - .52, angle + .52)
    ctx.strokeStyle = ink.bg; ctx.lineWidth = Math.max(9, 3.4 / s); ctx.stroke()
    ctx.strokeStyle = ink.text; ctx.lineWidth = Math.max(5, 1.8 / s); ctx.stroke()
    x = cx + rx * Math.cos(angle); y = cy + ry * Math.sin(angle)
  }
  ctx.translate(x, y); ctx.scale(hit.blocked ? -hit.dir : hit.dir, 1)
  if (hit.kind === 'wave') {
    // Three short, tapered cinders; no reflected projectile on a shield.
    const reach = (hit.blocked ? 7 : 10) * spread
    for (const [dx, dy, tilt] of [[7, -8, -.55], [11, 1, .15], [4, 9, .65]] as const) {
      ctx.save(); ctx.translate(dx + reach, dy * (.65 + spread * .5)); ctx.rotate(tilt)
      ctx.fillStyle = flame.body; ctx.beginPath(); ctx.moveTo(-7, 0)
      ctx.quadraticCurveTo(4, -7, 7, -1); ctx.quadraticCurveTo(5, 5, -7, 0); ctx.fill()
      ctx.fillStyle = flame.core; ctx.fillRect(0, -2, 5, 3); ctx.restore()
    }
  } else {
    const lift = spread * 6
    ctx.beginPath()
    ctx.moveTo(5 + lift, -4); ctx.lineTo(13 + lift, -12)
    ctx.moveTo(9 + lift, 1); ctx.lineTo(20 + lift, 1)
    ctx.strokeStyle = ink.bg; ctx.lineWidth = Math.max(6, 2.5 / s); ctx.stroke()
    ctx.strokeStyle = ink.text; ctx.lineWidth = Math.max(3, 1.2 / s); ctx.stroke()
  }
  ctx.restore()
}
