// Record the SAME real contact in two 240×100 clients. Sample the shipped
// canvas, not a reconstruction from the room state. No visible browser.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')

async function armGuardCapture(page, source, target) {
  await page.evaluate(({ source, target }) => {
    const canvas = document.querySelector('.brawl-arena canvas'), ctx = canvas.getContext('2d')
    const strip = document.createElement('canvas')
    const times = [0, 65, 140, 285]
    strip.width = canvas.width * (times.length + 1); strip.height = canvas.height
    const out = strip.getContext('2d'), started = performance.now()
    const snap = i => out.drawImage(canvas, i * canvas.width, 0)
    window.__brawlCapture = new Promise(resolve => {
      let hit, first, i = 0, rim = 0
      const sample = now => {
        if (now - started > 5000) return resolve({ error: 'guard contact not captured' })
        if (!hit) {
          hit = window.__brawlState.impacts?.find(h => h.source === source && h.target === target && h.kind === 'wave' && h.blocked)
          if (hit) first = now
          else snap(0)
        } else if (now - first >= times[i]) {
          snap(++i)
          if (i <= 2) {
            const p = window.__brawlState.players.find(p => p.id === target), s = canvas.width / 960
            // Count the bright shield rim on the incoming vs the opposite
            // side. Seat 4 faces away; a facing-relative effect fails here.
            const bright = sign => {
              const x = Math.round((p.x + sign * 35) * s), y = Math.round(hit.y * s)
              const rgba = ctx.getImageData(x - 2, y - 2, 5, 5).data
              let n = 0
              for (let j = 0; j < rgba.length; j += 4) {
                if (Math.min(rgba[j], rgba[j+1], rgba[j+2]) >= 215) n++
              }
              return n
            }
            rim = Math.max(rim, bright(-hit.dir) - bright(hit.dir))
          }
          if (i === times.length) return resolve({ strip: strip.toDataURL(), rim })
        }
        requestAnimationFrame(sample)
      }
      requestAnimationFrame(sample)
    })
  }, {source, target})
}

async function saveGuardCapture(page, out, mode) {
  const { strip, rim, error } = await page.evaluate(() => window.__brawlCapture)
  assert.ok(!error && strip, error)
  fs.writeFileSync(path.join(out, `mini-240-rear-block-${mode}.png`), Buffer.from(strip.split(',')[1], 'base64'))
  assert.ok(rim >= 2, `${mode}: brighter contact rim must be on the actual incoming side (pixel delta ${rim})`)
}

module.exports = { armGuardCapture, saveGuardCapture }
