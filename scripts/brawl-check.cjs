// Real-server, separate-account acceptance. Chromium stays headless and all
// accounts/data live in the fixture directory, never the user's running server.
const { chromium } = require('playwright-core')
const { fixture } = require('./entertainment-fixture.cjs')
const { armGuardCapture, saveGuardCapture } = require('./brawl-feedback-check.cjs')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

async function main() {
  const f = await fixture()
  const out = path.resolve('dist/verification/brawl')
  fs.mkdirSync(out, { recursive: true })
  let browser
  const errors = [], passed = []
  const pass = text => { passed.push(text); console.log('PASS', text) }
  try {
    const executablePath = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(fs.existsSync)
    browser = await chromium.launch({ executablePath, headless: true })
    async function player(account) {
      const context = await browser.newContext({ viewport: { width: 1264, height: 850 } })
      await context.addCookies([{ name: 'linchat_session', value: account.cookie.split('=')[1], url: f.url }])
      await context.addInitScript(() => {
        const Native = window.WebSocket
        window.WebSocket = class extends Native {
          constructor(...args) {
            super(...args)
            this.addEventListener('message', event => {
              try {
                const packet = JSON.parse(event.data)
                if (packet.type === 'brawl.state') { window.__brawlState = packet.room; window.__brawlReceived = performance.now() }
                if (packet.type === 'brawl.hello') { window.__brawlSocket = this; window.__brawlConnection = packet.connection_id }
              } catch {}
            })
          }
        }
      })
      const page = await context.newPage()
      page.on('pageerror', e => errors.push(e.message))
      return { context, page, id: (await f.api('/me', 'GET', undefined, account.cookie)).data.id }
    }
    const one = await player(f.owner), two = await player(f.player)
    const page = one.page, opponent = two.page
    await page.goto(f.url + '/#entertainment')
    await page.getByRole('button', { name: '火柴人大乱斗 · 在线对战' }).click()
    await page.getByLabel('房间名称', { exact: true }).fill('双人键盘验收')
    await page.screenshot({ path: path.join(out, 'lobby.png') })
    // Typing a J into a room name must never be captured as gameplay.
    await page.getByLabel('房间名称', { exact: true }).press('j')
    await page.getByLabel('房间名称', { exact: true }).fill('双人键盘验收')
    await page.getByRole('button', { name: '创建房间', exact: true }).click()
    await page.locator('.brawl-arena').waitFor()
    await page.waitForFunction(() => window.__brawlState?.players[0]?.connected)
    const id = await page.evaluate(() => window.__brawlState.id)
    const roomPath = `/v1/brawl/rooms/${id}`
    const state = async () => (await f.api(roomPath, 'GET', undefined, f.owner.cookie)).data
    await opponent.goto(f.url + '/#brawl')
    await opponent.getByRole('button', { name: '加入', exact: true }).click()
    await opponent.waitForFunction(() => window.__brawlState?.players.length === 2)
    await page.getByRole('button', { name: '准备', exact: true }).click()
    await opponent.getByRole('button', { name: '准备', exact: true }).click()
    await page.getByRole('button', { name: '开始对战', exact: true }).click()
    await page.waitForFunction(() => window.__brawlState?.phase === 'running')
    await opponent.waitForFunction(() => window.__brawlState?.phase === 'running')
    pass('Entertainment entry, independent accounts, room creation/join, readiness and shared countdown')

    const arena = page.locator('.brawl-arena')
    await arena.focus()
    const initialX = (await state()).players.find(p => p.id === one.id).x
    await page.keyboard.down('d')
    await page.waitForFunction(({ id, x }) => window.__brawlState.players.find(p => p.id === id).x > x + 50, { id: one.id, x: initialX })
    await page.keyboard.up('d')
    await page.keyboard.down('w')
    await page.waitForFunction(id => window.__brawlState.players.find(p => p.id === id).y < 270, one.id)
    await page.keyboard.up('w')
    const landedAt = y => page.waitForFunction(({ id, y }) => {
      const p = window.__brawlState.players.find(p => p.id === id)
      return p.grounded && p.y === y
    }, { id: one.id, y })
    await landedAt(235)
    await page.keyboard.press('s')
    await landedAt(340)
    await page.keyboard.down('s')
    await page.waitForFunction(id => window.__brawlState.players.find(p => p.id === id).crouching, one.id)
    await page.keyboard.up('s')
    const afterDrop = (await state()).players.find(p => p.id === one.id)
    assert.equal(afterDrop.y, 340, 'Ground crouch cannot fall through the floor')
    await page.keyboard.down('a')
    await page.waitForFunction(({ id, x }) => window.__brawlState.players.find(p => p.id === id).x < x - 20, { id: one.id, x: afterDrop.x })
    await page.keyboard.up('a')
    await page.keyboard.down('ArrowUp')
    await page.waitForFunction(id => window.__brawlState.players.find(p => p.id === id).y < 270, one.id)
    await page.keyboard.up('ArrowUp')
    await landedAt(235)
    await page.keyboard.press('ArrowDown')
    await landedAt(340)
    await page.keyboard.down('ArrowDown')
    await page.waitForFunction(id => window.__brawlState.players.find(p => p.id === id).crouching, one.id)
    await page.keyboard.up('ArrowDown')
    pass('S and Down each drop through a raised platform; both still crouch on the solid floor')

    // Traverse toward the other fighter on the floor, then attack with real J.
    await page.keyboard.down('ArrowRight')
    await page.waitForFunction(id => {
      const p = window.__brawlState.players.find(p => p.id === id)
      return p.x >= 660 && p.grounded && p.y === 340
    }, one.id)
    await page.keyboard.up('ArrowRight')
    const contactX = (await state()).players.find(p => p.id === one.id).x
    await opponent.locator('.brawl-arena').focus()
    await opponent.keyboard.press('k')
    await opponent.waitForFunction(id => {
      const room = window.__brawlState, p = room.players.find(p => p.id === id)
      return p.stamina === 2 && p.guard_until > room.server_time
    }, two.id)
    await arena.focus()
    await page.keyboard.press('j')
    await opponent.waitForFunction(({ a, d }) => {
      const ps = window.__brawlState.players
      return ps.find(p => p.id === a).hp === 88 && ps.find(p => p.id === d).hp === 96
    }, { a: one.id, d: two.id })
    await page.waitForFunction(({ id, x }) => window.__brawlState.players.find(p => p.id === id).x < x - 65, { id: one.id, x: contactX })
    assert.equal((await state()).players.find(p => p.id === two.id).stamina, 2)
    pass('K blocks one real J: attacker takes 12 damage and travels back, defender takes 4 and spends one charge')
    // Close the knockback gap and check a subsequent unguarded punch still lands.
    await page.keyboard.down('ArrowRight')
    await page.waitForFunction(id => window.__brawlState.players.find(p => p.id === id).x >= 660, one.id)
    await page.keyboard.up('ArrowRight')
    await page.keyboard.down('j')
    await opponent.waitForFunction(id => window.__brawlState.players.find(p => p.id === id).hp <= 76, two.id)
    await page.keyboard.up('j')
    await page.screenshot({ path: path.join(out, 'desktop.png') })
    const hit = (await state()).players.find(p => p.id === two.id)
    assert.ok(hit.hp < 100, 'J punch damages the other account')
    await page.keyboard.down('ArrowLeft')
    await page.waitForFunction(id => window.__brawlState.players.find(p => p.id === id).x < 630, one.id)
    await page.keyboard.up('ArrowLeft')
    pass('Both horizontal arrow keys move the fighter; J applies server-confirmed damage visible to the opponent')

    await page.keyboard.down('d')
    await page.evaluate(() => window.dispatchEvent(new Event('blur')))
    await page.waitForFunction(id => window.__brawlState.players.find(p => p.id === id).vx === 0, one.id)
    await page.keyboard.up('d')
    const stopped = (await state()).players.find(p => p.id === one.id).x
    const stoppedSeq = (await state()).seq
    await page.waitForFunction(seq => window.__brawlState.seq > seq + 15, stoppedSeq)
    assert.equal((await state()).players.find(p => p.id === one.id).x, stopped, 'Blur releases keys instead of stuck movement')

    const popupReady = page.waitForEvent('popup')
    await page.getByRole('button', { name: '迷你独立窗口', exact: true }).click()
    const popup = await popupReady
    popup.on('pageerror', e => errors.push(e.message))
    await popup.locator('.brawl-mini .brawl-arena').waitFor()
    for (const size of [{ width: 480, height: 200 }, { width: 320, height: 140 }, { width: 240, height: 100 }]) {
      await popup.setViewportSize(size)
      await popup.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      const box = await popup.locator('canvas').boundingBox()
      assert.ok(Math.abs(box.width / box.height - 2.4) < .02, 'Arena stays rectangular at 12:5')
      assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= size.width + 1 && box.y + box.height <= size.height + 1)
      const overflow = await popup.evaluate(() => ({ x: document.documentElement.scrollWidth > innerWidth, y: document.documentElement.scrollHeight > innerHeight }))
      assert.deepEqual(overflow, { x: false, y: false }, 'Mini view has no scrollbar or cropped scene')
      for (const selector of ['.rail', '.brawl-header', '.brawl-below', '.brawl-room-heading']) assert.equal(await popup.locator(selector).isVisible(), false)
      if (size.width !== 320) await popup.screenshot({ path: path.join(out, `mini-${size.width}.png`) })
    }
    await popup.locator('.brawl-arena').focus()
    await popup.keyboard.down('a')
    await popup.waitForFunction(id => {
      const p = window.__brawlState.players.find(p => p.id === id)
      return p.controller === window.__brawlConnection && p.vx < 0
    }, one.id)
    await popup.keyboard.up('a')
    await popup.waitForFunction(id => window.__brawlState.players.find(p => p.id === id).vx === 0, one.id)
    const popupX = (await state()).players.find(p => p.id === one.id).x
    await page.waitForFunction(({ id, x }) => Math.abs(window.__brawlState.players.find(p => p.id === id).x - x) < 1, { id: one.id, x: popupX })
    await popup.close()
    await arena.focus()
    await page.keyboard.down('d')
    await page.waitForFunction(id => window.__brawlState.players.find(p => p.id === id).vx > 0, one.id)
    await page.keyboard.up('d')
    pass('Blur clears input; 240×100/320×140/480×200 mini windows fit exactly, operate the same match and hand control back')

    await page.evaluate(() => window.__brawlSocket.close())
    await page.waitForFunction(id => window.__brawlState.players.find(p => p.id === id).connected && window.__brawlSocket.readyState === WebSocket.OPEN, one.id)
    await page.locator('.brawl-header').getByRole('button', { name: '娱乐模式', exact: true }).click()
    await page.getByRole('button', { name: '火柴人大乱斗 · 在线对战' }).click()
    await page.locator('.brawl-arena').waitFor()
    await page.waitForFunction(() => window.__brawlSocket.readyState === WebSocket.OPEN)
    assert.equal((await state()).id, id, 'Returning from entertainment preserves room identity')
    assert.equal(new URL(page.url()).hash, `#brawl=${id}`, 'Room deep link survives navigation')
    pass('Reconnect and KeepAlive navigation restore the current room')

    await opponent.getByRole('button', { name: '离开房间', exact: true }).click()
    await page.waitForFunction(() => window.__brawlState.phase === 'finished')
    assert.deepEqual((await state()).winners, [one.id])
    await page.getByRole('button', { name: '再来一局', exact: true }).click()
    await page.waitForFunction(() => window.__brawlState.phase === 'lobby')
    assert.equal(await page.locator('.brawl-participant').count(), 1)
    assert.equal(await page.getByRole('button', { name: '开始对战', exact: true }).isDisabled(), true)
    for (const size of [{ width: 1264, height: 850 }, { width: 390, height: 780 }]) {
      await page.setViewportSize(size)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
      await page.getByRole('button', { name: '准备', exact: true }).scrollIntoViewIfNeeded()
      assert.equal(await page.getByRole('button', { name: '准备', exact: true }).isVisible(), true)
      if (size.width === 390) await page.screenshot({ path: path.join(out, 'mobile.png') })
    }
    // Four actual seats seen by seat 3, with a custom accent deliberately equal
    // to seat 2. Capture the persistent in-world numbers at the minimum size.
    const invite = (await f.api('/invites', 'POST', { uses: 1 }, f.owner.cookie)).data.token
    const fourthAccount = await f.api('/auth/register', 'POST', { username: 'brawl_fourth', nickname: '四号选手', password: f.password, token: invite })
    const three = await player(f.outsider), four = await player(fourthAccount)
    await three.context.addInitScript(() => localStorage.setItem('linchat-appearance-v1', JSON.stringify({
      version: 1, accent: '#829ec2', background: '#111615', panel: '#1b2220',
    })))
    for (const who of [two, three, four]) {
      await who.page.goto(f.url + '/#brawl')
      await who.page.getByRole('button', { name: '加入', exact: true }).click()
      await who.page.getByRole('button', { name: '准备', exact: true }).click()
    }
    await page.getByRole('button', { name: '准备', exact: true }).click()
    await page.getByRole('button', { name: '开始对战', exact: true }).click()
    const fourMiniReady = three.page.waitForEvent('popup')
    await three.page.getByRole('button', { name: '迷你独立窗口', exact: true }).click()
    const fourMini = await fourMiniReady
    await fourMini.setViewportSize({ width: 240, height: 100 })
    await fourMini.waitForFunction(() => window.__brawlState?.phase === 'running' && window.__brawlState.players.length === 4)
    const reduced = await three.context.newPage()
    await reduced.emulateMedia({ reducedMotion: 'reduce' })
    await reduced.setViewportSize({ width: 240, height: 100 })
    await reduced.goto(fourMini.url())
    await reduced.waitForFunction(() => window.__brawlState?.phase === 'running')
    await fourMini.locator('.brawl-arena').focus()
    await fourMini.keyboard.down('k')
    await fourMini.getByLabel(/你的血量 100\/100，体力 2\/3 格/).waitFor()
    await fourMini.screenshot({ path: path.join(out, 'mini-240-guard.png') })
    await page.waitForFunction(id => window.__brawlState.players.find(p => p.id === id).stamina === 2, three.id)
    const edgeContrast = await fourMini.locator('canvas').evaluate(canvas => {
      const ctx = canvas.getContext('2d')
      const lum = (x, y) => {
        const [r, g, b] = [...ctx.getImageData(x, y, 1, 1).data].slice(0, 3).map(n => n / 255).map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4)
        return .2126 * r + .7152 * g + .0722 * b
      }
      const w = canvas.width / 960
      const contrast = (x, y) => {
        const a = lum(Math.round(x * w), Math.round(y * w)), b = lum(Math.round(x * w), Math.round(y * w) - 4)
        return (Math.max(a, b) + .05) / (Math.min(a, b) + .05)
      }
      return Math.min(contrast(270, 235), contrast(480, 165), contrast(700, 235))
    })
    assert.ok(edgeContrast >= 3, `Actual landing-edge contrast at 240×100: ${edgeContrast.toFixed(2)}:1`)
    await fourMini.getByLabel(/你的血量 100\/100，体力 3\/3 格/).waitFor()
    await fourMini.keyboard.up('k')
    await fourMini.screenshot({ path: path.join(out, 'mini-240-four-seats.png') })
    await four.page.locator('.brawl-arena').focus()
    await four.page.keyboard.down('d')
    await four.page.waitForFunction(id => window.__brawlState.players.find(p => p.id === id).facing === 1, four.id)
    await four.page.keyboard.up('d')
    await Promise.all([fourMini, reduced].map(view => armGuardCapture(view, three.id, four.id)))
    await four.page.keyboard.press('k')
    await fourMini.keyboard.press('l')
    await fourMini.waitForFunction(id => window.__brawlState.waves.some(w => w.owner === id), three.id)
    await fourMini.screenshot({ path: path.join(out, 'mini-240-flame.png') })
    await four.page.waitForFunction(({from,to}) => {
      const ps = window.__brawlState.players
      return ps.find(p => p.id === from).hp === 100 && ps.find(p => p.id === from).stamina === 2 && ps.find(p => p.id === to).hp === 96
    }, {from: three.id, to: four.id}, {timeout:4000})
    await Promise.all([saveGuardCapture(fourMini, out, 'normal'), saveGuardCapture(reduced, out, 'reduced')])
    await reduced.close()
    pass('Back-facing K lights the incoming rim at 240×100 in normal and reduced motion; a blocked wave does not hurt its caster')
    await four.page.keyboard.down('s')
    await four.page.waitForFunction(id => window.__brawlState.players.find(p => p.id === id).crouching, four.id)
    await fourMini.keyboard.press('l')
    await fourMini.waitForFunction(({duck, behind}) => {
      const ps = window.__brawlState.players
      return ps.find(p => p.id === duck).hp === 96 && ps.find(p => p.id === behind).hp === 82
    }, {duck: four.id, behind: two.id})
    await fourMini.keyboard.down('s')
    await fourMini.waitForFunction(id => window.__brawlState.players.find(p => p.id === id).crouching, three.id)
    await fourMini.keyboard.press('l')
    await fourMini.waitForFunction(id => {
      const room = window.__brawlState, p = room.players.find(p => p.id === id)
      return p.attack_pose === 'low_wave' && p.attack_until > room.server_time && room.waves.some(w => w.y === 320)
    }, three.id)
    await fourMini.screenshot({ path: path.join(out, 'mini-240-low-cast.png') })
    await fourMini.waitForFunction(id => window.__brawlState.impacts?.some(h => h.target === id && h.kind === 'wave' && !h.blocked && h.y === 320), four.id)
    await fourMini.screenshot({ path: path.join(out, 'mini-240-low-hit.png') })
    await fourMini.keyboard.press('k')
    await fourMini.getByText('体力不足', { exact: true }).waitFor({ state: 'attached' })
    await fourMini.screenshot({ path: path.join(out, 'mini-240-no-stamina.png') })
    assert.equal(await four.page.getByText('体力不足', { exact: true }).count(), 0, 'Empty feedback belongs only to the caster')
    await four.page.keyboard.up('s')
    await fourMini.keyboard.up('s')
    pass('Real high wave passes over a crouching opponent; a crouched L hits them low, and an empty K only signals on the local stamina meter')
    await fourMini.waitForFunction(id => {
      const r = window.__brawlState, p = r.players.find(p => p.id === id)
      return p.stamina === 1 && p.guard_until <= r.server_time
    }, three.id)
    // Tap K while J is visibly still recovering. The authoritative shield
    // must open on the first legal tick; a dropped key would never open it.
    await fourMini.keyboard.press('j')
    const recovery = await fourMini.waitForFunction(id => {
      const r = window.__brawlState, p = r.players.find(p => p.id === id)
      const left = p.attack_until - (r.server_time + performance.now() - window.__brawlReceived)
      return p.attack_pose === 'punch' && left >= 50 && left <= 90 && p.attack_until
    }, three.id)
    await fourMini.keyboard.press('k')
    const attackEnd = await recovery.jsonValue()
    const opened = await fourMini.waitForFunction(id => {
      const r = window.__brawlState, p = r.players.find(p => p.id === id)
      return p.stamina === 0 && p.guard_until > r.server_time && p.guard_until - 450
    }, three.id)
    assert.ok((await opened.jsonValue()) >= attackEnd && (await opened.jsonValue()) - attackEnd <= 34)
    pass('A real early K tap survives key-up and opens on the first free simulation tick, exactly once')
    await fourMini.close()
    pass(`Four-player 240×100 mini: K spent exactly one charge while held through recharge; landing edges ≥${edgeContrast.toFixed(1)}:1`)
    await page.getByRole('button', { name: '离开房间', exact: true }).click()
    await page.getByRole('button', { name: '创建房间', exact: true }).waitFor()
    assert.deepEqual(errors, [], 'No uncaught browser errors')
    pass('Forfeit settles victory, rematch resets readiness, responsive lobby stays usable and leaving returns to the list')
  } finally {
    await browser?.close()
    await f.stop()
  }
}
main().catch(e => { console.error(e); process.exitCode = 1 })
