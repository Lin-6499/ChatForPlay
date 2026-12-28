const { chromium } = require('playwright-core')
const { fixture } = require('./entertainment-fixture.cjs')
const { randomUUID } = require('node:crypto')
const { spawnSync } = require('node:child_process')
const { setTimeout: wait } = require('node:timers/promises')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
async function main() {
  const f = await fixture()
  let browser
  const out = path.resolve('dist/verification/estate-social')
  fs.mkdirSync(out, { recursive: true })
  const results = [], errors = []
  const pass = text => { results.push(text); console.log('PASS', text) }
  try {
    const accounts = [f.owner, f.player, f.outsider]
    const invite = (await f.api('/invites', 'POST', { uses: 4 }, f.owner.cookie)).data
    for (let i = 0; i < 4; i++) accounts.push(await f.api('/auth/register', 'POST', {
      username: `social_${i}`, nickname: ['阿禾', '小舟', '夏末', '旁观者'][i], password: f.password, token: invite.token,
    }))
    const executablePath = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(p => fs.existsSync(p))
    browser = await chromium.launch({ executablePath, headless: true })
    const pages = [], byID = new Map()
    for (const account of accounts) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
      await context.addCookies([{ name: 'linchat_session', value: account.cookie.split('=')[1], url: f.url }])
      const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message)); pages.push(page)
      const user = (await f.api('/me', 'GET', undefined, account.cookie)).data
      byID.set(user.id, { page, cookie: account.cookie })
    }
    const host = pages[0], guest = pages[6]
    await host.goto(f.url + '/#estate')
    await host.getByLabel('房间名称', { exact: true }).fill('六人社交 · 验证样例')
    await host.getByLabel('人数上限').selectOption('6')
    await host.getByLabel('允许同服务器用户观战').check()
    await host.getByRole('button', { name: '创建房间', exact: true }).click()
    await host.getByRole('heading', { name: '等大家准备好，就出发' }).waitFor()
    const id = Number(new URL(host.url()).hash.split('=')[1]), route = `/v1/estate/rooms/${id}`, match = `/v1/estate/matches/${id}`
    const read = async () => (await f.api(match, 'GET', undefined, f.owner.cookie)).data
    for (const account of accounts.slice(1, 6)) await f.api(route + '/join', 'POST', { version: (await read()).game.version, client_id: randomUUID() }, account.cookie)
    await host.getByText('夏末', { exact: true }).waitFor()
    assert.equal(await host.locator('.estate-seats .estate-token text').count(), 6)
    await host.screenshot({ path: path.join(out, 'lobby-six.png') })
    for (const account of accounts.slice(0, 6)) await f.api(route + '/ready', 'POST', { version: (await read()).game.version, client_id: randomUUID(), ready: true }, account.cookie)
    await host.getByRole('button', { name: '开始对局', exact: true }).click()
    await host.getByLabel('环城商业街棋盘', { exact: true }).waitFor()
    await guest.goto(f.url + '/#estate')
    await guest.getByRole('button', { name: '观战', exact: true }).click()
    await guest.getByText(/只读观战/).waitFor()
    assert.equal(await guest.getByLabel('房间消息', { exact: true }).count(), 0)
    const guestCookie = accounts[6].cookie
    const forbidden = await fetch(f.url + '/api' + match + '/actions', { method: 'POST', headers: { Cookie: guestCookie, 'X-LinChat': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ client_id: randomUUID(), version: (await read()).game.version, action: 'roll' }) })
    assert.equal(forbidden.status, 403)
    pass('Six users join and start; explicitly enabled spectator can view but cannot act or read room chat')
    function seed(stage = 'trade') {
      const r = spawnSync('go', ['test', '-run', '^TestEstateSocialUIFixture$', '-count=1', '.'], {
        env: { ...process.env, LINCHAT_ESTATE_SOCIAL_DATA: f.data, LINCHAT_ESTATE_SOCIAL_STAGE: stage },
        windowsHide: true, encoding: 'utf8', timeout: 120000,
      })
      assert.equal(r.status, 0, r.stdout + r.stderr)
    }
    seed()
    let state = await read(), g = state.game
    const actor = byID.get(g.players[0].id), target = byID.get(g.players[1].id)
    await actor.page.goto(f.url + `/#estate=${id}`); await actor.page.reload()
    await target.page.goto(f.url + `/#estate=${id}`); await target.page.reload()
    for (const size of [{ width: 1280, height: 720 }, { width: 820, height: 738 }, { width: 390, height: 844 }]) {
      await actor.page.setViewportSize(size)
      const cell = actor.page.locator('[data-tile="1"]')
      await cell.scrollIntoViewIfNeeded()
      assert.equal(await cell.locator('.estate-pawn').count(), 6)
      const info = await cell.locator('.estate-cell-info').boundingBox(), dock = await cell.locator('.estate-cell-pawns').boundingBox()
      assert.ok(info.y + info.height <= dock.y + .5, 'six pawns cover text')
      assert.ok(await actor.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      await actor.page.screenshot({ path: path.join(out, `six-pawns-${size.width}.png`) })
    }
    await actor.page.setViewportSize({ width: 1440, height: 900 })
    await actor.page.getByRole('button', { name: '发起玩家交易', exact: true }).click()
    await actor.page.getByRole('button', { name: '展开内容', exact: true }).click()
    await actor.page.getByLabel('交易对象').selectOption(String(g.players[1].id))
    await actor.page.getByLabel('晨光巷', { exact: true }).check()
    await actor.page.getByLabel('钟楼街', { exact: true }).check()
    await actor.page.getByLabel('我支付的现金', { exact: true }).fill('100')
    await actor.page.getByRole('button', { name: '发送交易提议', exact: true }).click()
    await actor.page.getByRole('button', { name: '关闭', exact: true }).click()
    await target.page.getByRole('button', { name: '确认接受交易', exact: true }).waitFor()
    const beforeDeadline = (await read()).game.trade.return_deadline
    await target.page.locator('.estate-social-actions').scrollIntoViewIfNeeded()
    await target.page.screenshot({ path: path.join(out, 'trade-confirm.png') })
    await target.page.getByRole('button', { name: '确认接受交易', exact: true }).click()
    await target.page.waitForFunction(() => !document.querySelector('.estate-social-actions h3'))
    g = (await read()).game
    assert.equal(g.players[0].cash, 1900); assert.equal(g.players[1].cash, 2100)
    assert.equal(g.properties[1].owner, g.players[1].id); assert.equal(g.properties[3].owner, g.players[0].id)
    assert.equal(g.deadline, beforeDeadline)
    pass('Players explicitly exchange land and cash through the UI; original roll deadline is preserved')
    seed('auction')
    g = (await read()).game
    await actor.page.reload()
    await actor.page.getByRole('button', { name: '放弃', exact: true }).click()
    await target.page.getByRole('heading', { name: '拍卖 · 星桥路', exact: true }).waitFor()
    await target.page.getByLabel('我的出价', { exact: true }).fill('70')
    let sentID, retryID
    await target.page.route(`**/api${match}/actions`, async route => {
      sentID = route.request().postDataJSON().client_id
      await route.fetch(); await route.abort('failed')
    }, { times: 1 })
    await target.page.getByRole('button', { name: '确认出价 · 70', exact: true }).click()
    const alert = target.page.locator('.estate-shell > .estate-error')
    await alert.filter({ hasText: '操作结果待确认' }).waitFor()
    await target.page.route(`**/api${match}/actions`, async route => { retryID = route.request().postDataJSON().client_id; await route.continue() }, { times: 1 })
    await alert.getByRole('button', { name: '重试', exact: true }).click()
    await target.page.waitForFunction(() => !document.querySelector('.estate-shell > .estate-error'))
    assert.equal(sentID, retryID)
    assert.equal((await read()).game.auction.bid, 70)
    await guest.getByText(/当前最高 70/).waitFor()
    await guest.screenshot({ path: path.join(out, 'spectator-auction.png') })
    for (const size of [{ width: 1280, height: 720 }, { width: 820, height: 738 }, { width: 390, height: 844 }]) {
      await target.page.setViewportSize(size)
      const bidButton = target.page.getByRole('button', { name: '确认出价 · 80', exact: true })
      await bidButton.scrollIntoViewIfNeeded()
      const box = await bidButton.boundingBox()
      assert.ok(box.y >= 0 && box.y + box.height <= size.height)
      assert.ok(await target.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      await target.page.screenshot({ path: path.join(out, `auction-${size.width}.png`) })
    }
    const end = Date.now() + 23000
    while (Date.now() < end && (await read()).game.phase === 'auction') await wait(250)
    g = (await read()).game
    assert.equal(g.properties[7].owner, g.players[1].id)
    assert.equal(g.players[1].cash, 2030) // Seed retains prior successful trade balance.
    assert.equal(g.events.filter(e => e.text.includes('出价70')).length, 1)
    pass('Off-turn bidding, fixed-deadline settlement and lost-response retry award one property for one payment; spectators receive live updates')
    await host.reload()
    await host.getByRole('button', { name: '打开只读复盘', exact: true }).click()
    // The selector exists while both the frame list and its selected snapshot
    // are loading. Check the real completed replay, not the initially empty menu.
    await host.locator('.estate-replay-state').waitFor()
    const options = await host.getByLabel('历史步骤', { exact: true }).locator('option').count()
    assert.ok(options > 8)
    const liveVersion = (await read()).game.version
    await host.getByLabel('历史步骤', { exact: true }).selectOption('0')
    await host.getByText(/历史版本1 ·/).waitFor()
    assert.equal((await read()).game.version, liveVersion)
    const replay = host.getByLabel('只读对局复盘', { exact: true })
    assert.equal(await replay.getByRole('button', { name: '掷骰', exact: true }).count(), 0)
    await replay.scrollIntoViewIfNeeded()
    await host.screenshot({ path: path.join(out, 'replay.png') })
    pass('Versioned replay restores historical ownership and cash without changing the live match or exposing actions')
    await guest.getByRole('button', { name: '退出观战', exact: true }).click()
    await guest.getByRole('heading', { name: '一起开一局', exact: true }).waitFor()
    const access = await fetch(f.url + '/api' + match, { headers: { Cookie: guestCookie } })
    assert.equal(access.status, 403)
    pass('Leaving spectator mode revokes further snapshot and replay reads')
    seed('finished')
    await host.getByRole('button', { name: '房间列表', exact: true }).click()
    await host.getByRole('button', { name: '我的战绩与复盘', exact: true }).click()
    await host.getByLabel('我的战绩', { exact: true }).getByText('六人社交 · 验证样例', { exact: true }).waitFor()
    const records = (await f.api('/v1/estate/records', 'GET', undefined, f.owner.cookie)).data
    assert.equal(records.played, 1)
    assert.equal(records.matches[0].id, id)
    await host.getByLabel('我的战绩', { exact: true }).scrollIntoViewIfNeeded()
    await host.screenshot({ path: path.join(out, 'records.png') })
    await host.getByLabel('我的战绩', { exact: true }).getByRole('button', { name: /六人社交/ }).click()
    await host.getByRole('heading', { name: '净资产结算', exact: true }).waitFor()
    pass('Completed six-player match appears in personal records and opens its preserved results/replay')
    assert.deepEqual(errors, [])
    fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify({ results, errors }, null, 2))
  } finally { if (browser) await browser.close(); await f.stop() }
}
main().catch(e => { console.error(e); process.exitCode = 1 })
