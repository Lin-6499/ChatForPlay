// Isolated real-server scale/interaction regression; never opens a visible window.
const { chromium } = require('playwright-core')
const { fixture } = require('./entertainment-fixture.cjs')
const { randomUUID } = require('node:crypto')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

async function main() {
  const f = await fixture()
  let browser
  const out = path.resolve('dist/verification/estate-scale')
  fs.mkdirSync(out, { recursive: true })
  try {
    let state = (await f.api('/v1/estate/rooms', 'POST', { client_id: randomUUID(), title: '等比例缩放验收', capacity: 2 }, f.owner.cookie)).data
    const id = state.game.id, room = `/v1/estate/rooms/${id}`
    for (const [operation, cookie] of [['join', f.player.cookie], ['ready', f.player.cookie], ['ready', f.owner.cookie], ['start', f.owner.cookie]]) {
      state = (await f.api(`${room}/${operation}`, 'POST', { client_id: randomUUID(), version: state.game.version, ready: true }, cookie)).data
    }
    const executablePath = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(p => fs.existsSync(p))
    browser = await chromium.launch({ executablePath, headless: true })
    const context = await browser.newContext({ reducedMotion: 'reduce' })
    const ownerID = (await f.api('/me', 'GET', undefined, f.owner.cookie)).data.id
    const actor = state.game.players[state.game.current].id === ownerID ? f.owner : f.player
    await context.addCookies([{ name: 'linchat_session', value: actor.cookie.split('=')[1], url: f.url }])
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await page.goto(`${f.url}/#estate=${id}`)
    await page.locator('.estate-scale-stage').waitFor()
    const frames = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    const dimensions = () => page.evaluate(() => {
      const box = selector => {
        const b = document.querySelector(selector).getBoundingClientRect()
        return { x: b.x, y: b.y, width: b.width, height: b.height }
      }
      const stage = document.querySelector('.estate-scale-stage')
      const viewport = document.querySelector('.estate-scale-viewport')
      return { board: box('.estate-board'), pawn: box('.estate-cell-pawns .estate-token'), players: box('.estate-players'),
        scale: new DOMMatrix(getComputedStyle(stage).transform).a,
        viewport: box('.estate-scale-viewport'), scrollWidth: viewport.scrollWidth, clientWidth: viewport.clientWidth,
        focused: document.querySelector('.estate-scale').classList.contains('is-focused'),
        overflow: document.documentElement.scrollWidth > innerWidth }
    })
    for (const size of [{ width: 1440, height: 1000 }, { width: 820, height: 600 }, { width: 390, height: 780 }]) {
      await page.setViewportSize(size)
      await page.getByRole('button', { name: '适应窗口', exact: true }).click()
      await page.getByRole('button', { name: '回合操作', exact: true }).click()
      await frames()
      const d = await dimensions()
      assert.equal(await page.locator('.estate-board-center .estate-action').count(), 1, 'Turn operations live inside the board')
      assert.equal(await page.locator('.estate-right .estate-action').count(), 0, 'No separate operation panel consumes space')
      assert.ok(Math.abs(d.board.width - d.board.height) < 1, 'Board remains square')
      assert.ok(Math.abs(d.board.width / d.scale - 784) < 1, 'Board geometry is unchanged')
      assert.ok(Math.abs(d.pawn.width / d.scale - 16) < 1, 'Pawn uses the same scale')
      assert.ok(d.scale >= 0.8, 'Automatic fit never shrinks below readable floor')
      assert.ok(!d.overflow, 'Overflow stays inside the game viewport')
      assert.ok(d.viewport.y + d.viewport.height <= size.height + 1, 'Auto fit fits available height')
      if (size.width < 1130) {
        assert.ok(d.focused, 'Compact windows enter board focus mode')
        assert.equal(await page.locator('.estate-players').isVisible(), false)
        assert.equal(await page.locator('.estate-social').isVisible(), false)
        assert.equal(await page.locator('.estate-header').isVisible(), false)
        assert.equal(await page.locator('.rail').isVisible(), false)
        assert.equal(await page.locator('.estate-action').isVisible(), true)
      } else assert.ok(d.players.x < d.board.x, 'Large windows retain side panels')
      await page.screenshot({ path: path.join(out, `fit-${size.width}.png`) })
      await page.locator('.estate-cell').nth(3).click()
      assert.ok(await page.locator('.estate-cell').nth(3).evaluate(el => el.classList.contains('selected')), 'Scaled hit target selects the intended tile')
    }
    await page.getByLabel('游戏缩放比例', { exact: true }).selectOption('100')
    await frames()
    assert.equal((await dimensions()).scale, 1)
    await page.getByRole('button', { name: '放大游戏界面', exact: true }).click()
    await frames()
    assert.equal((await dimensions()).scale, 1.1)
    await page.getByRole('button', { name: '缩小游戏界面', exact: true }).click()
    await frames()
    assert.equal((await dimensions()).scale, 1)
    await page.getByRole('button', { name: '适应窗口', exact: true }).click()
    await frames()
    assert.equal((await dimensions()).scale, 0.8)
    assert.ok(await page.getByRole('button', { name: '缩小游戏界面', exact: true }).isDisabled())
    await page.getByRole('button', { name: '完整界面', exact: true }).click()
    await frames()
    assert.equal(await page.locator('.estate-header').isVisible(), true)
    assert.equal(await page.locator('.estate-players').isVisible(), true)
    assert.equal((await dimensions()).scale, 0.8)
    await page.getByRole('button', { name: '适应窗口', exact: true }).click()
    await frames()
    assert.equal((await dimensions()).focused, true)
    await page.getByRole('button', { name: '回合操作', exact: true }).click()
    const beforeTrade = await dimensions()
    await page.getByRole('button', { name: '发起玩家交易', exact: true }).click()
    await page.getByRole('button', { name: '展开回合操作', exact: true }).click()
    await page.getByRole('dialog', { name: '棋盘操作详情' }).waitFor()
    await page.getByRole('button', { name: '发送交易提议', exact: true }).scrollIntoViewIfNeeded()
    const afterTrade = await dimensions()
    assert.equal(afterTrade.board.height, beforeTrade.board.height, 'Long forms do not grow the board')
    assert.ok(await page.locator('.estate-board-center').evaluate(el => getComputedStyle(el).overflowY === 'hidden' && el.scrollTop === 0), 'Board centre does not vertically scroll')
    assert.ok(await page.getByRole('dialog').evaluate(el => el.contains(document.querySelector('.estate-trade-form'))), 'Long form remains accessible in expanded dialog')
    await page.screenshot({ path: path.join(out, 'central-trade-mobile.png') })
    await page.getByRole('button', { name: '收起交易表单', exact: true }).click()
    await page.getByRole('button', { name: '关闭', exact: true }).click()
    await page.setViewportSize({ width: 1000, height: 900 })
    const popupReady = page.waitForEvent('popup')
    await page.getByRole('button', { name: '独立棋盘窗口', exact: true }).click()
    const popup = await popupReady
    await popup.locator('.estate-board-only .estate-board').waitFor()
    assert.ok(new URL(popup.url()).searchParams.get('estateBoard') === '1')
    for (const selector of ['.estate-header', '.rail', '.estate-scale-tools', '.estate-players', '.estate-social', '.estate-replay', '.estate-bank']) {
      assert.equal(await popup.locator(selector).isVisible(), false, `${selector} is absent from independent board view`)
    }
    const popupBounds = await popup.locator('.estate-board').boundingBox()
    assert.ok(Math.abs(popupBounds.width - popupBounds.height) < 1)
    assert.equal(await popup.locator('.estate-board-center .estate-action').count(), 1)
    const screenFont = () => popup.locator('.estate-action > p').first().evaluate(el => {
      const stage = el.closest('.estate-scale-stage')
      return parseFloat(getComputedStyle(el).fontSize) * new DOMMatrix(getComputedStyle(stage).transform).a
    })
    const initialFont = await screenFont()
    assert.ok(initialFont >= 16, 'Default central text stays readable in screen pixels')
    await popup.getByRole('button', { name: '放大中央文字', exact: true }).click()
    const largerFont = await screenFont()
    assert.ok(largerFont > initialFont + 2, 'Text control enlarges actual text')
    assert.equal((await popup.locator('.estate-board').boundingBox()).width, popupBounds.width, 'Font size does not enlarge board')
    await popup.setViewportSize({ width: 660, height: 780 })
    await popup.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    assert.ok(Math.abs(await screenFont() - largerFont) < 0.1, 'Window shrink does not shrink central text')
    await popup.screenshot({ path: path.join(out, 'independent-large-type.png') })
    for (const size of [{ width: 500, height: 600 }, { width: 440, height: 480 }]) {
      await popup.setViewportSize(size)
      await popup.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      const small = await popup.locator('.estate-board').boundingBox()
      assert.ok(small.width <= size.width && small.height <= size.height, 'Small popup fits the whole square')
      assert.ok(Math.abs(small.width - small.height) < 1)
      assert.ok(Math.abs(await screenFont() - largerFont) < 0.1, 'Smaller board retains chosen central text size')
      assert.ok(await popup.locator('.estate-scale').evaluate(el => el.classList.contains('is-small-board')))
      assert.ok(await popup.locator('.estate-cell-info strong').first().evaluate(el => {
        const scale = new DOMMatrix(getComputedStyle(el.closest('.estate-scale-stage')).transform).a
        return parseFloat(getComputedStyle(el).fontSize) * scale >= 10.9
      }), 'Tile names stay readable at small sizes')
      assert.ok(await popup.locator('.estate-board-center').evaluate(el => el.scrollTop === 0 && getComputedStyle(el).overflowY === 'hidden'))
      await popup.screenshot({ path: path.join(out, `independent-small-${size.width}.png`) })
    }
    await popup.reload()
    await popup.locator('.estate-board').waitFor()
    assert.equal(await popup.getByLabel('当前中央字号').textContent(), '140%')
    await popup.getByRole('button', { name: '缩小中央文字', exact: true }).click()
    await popup.setViewportSize({ width: 820, height: 860 })
    await popup.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    await popup.screenshot({ path: path.join(out, 'independent-board.png') })
    const beforeRoll = (await f.api(`/v1/estate/matches/${id}`, 'GET', undefined, actor.cookie)).data.game.events.filter(e => e.text.includes('掷出')).length
    await popup.getByRole('button', { name: '掷骰', exact: true }).click()
    await popup.waitForFunction(() => !document.querySelector('.estate-roll'))
    await page.waitForFunction(() => !document.querySelector('.estate-roll'))
    const afterRoll = (await f.api(`/v1/estate/matches/${id}`, 'GET', undefined, actor.cookie)).data.game.events.filter(e => e.text.includes('掷出')).length
    assert.equal(afterRoll, beforeRoll + 1, 'Independent window operates the same match and syncs one authoritative roll to the parent')
    await popup.close()
    assert.equal(await page.locator('.estate-board').count(), 1, 'Closing board window leaves original game intact')
    assert.deepEqual(errors, [])
    console.log('PASS proportional geometry, 80% floor, focus/restore, zoom, central tabs without scrolling, expanded forms and independent square board window')
  } finally { await browser?.close(); await f.stop() }
}
main().catch(e => { console.error(e); process.exitCode = 1 })
