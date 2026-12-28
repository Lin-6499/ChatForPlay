const { chromium } = require('playwright-core')
const { fixture } = require('./entertainment-fixture.cjs')
const { randomUUID } = require('node:crypto')
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
async function main() {
  const f = await fixture()
  let browser
  const out = path.resolve('dist/verification/estate-bank')
  fs.mkdirSync(out, { recursive: true })
  const results = [], errors = []
  const pass = text => { results.push(text); console.log('PASS', text) }
  try {
    let state = (await f.api('/v1/estate/rooms', 'POST', {
      client_id: randomUUID(), title: '城市银行 · 验证样例', capacity: 2,
    }, f.owner.cookie)).data
    const id = state.game.id, match = `/v1/estate/matches/${id}`
    await f.api(`/v1/estate/rooms/${id}/join`, 'POST', { client_id: randomUUID(), version: state.game.version }, f.player.cookie)
    function seed(stage = '') {
      const result = spawnSync('go', ['test', '-run', '^TestEstateBankUIFixture$', '-count=1', '.'], {
        env: { ...process.env, LINCHAT_ESTATE_BANK_DATA: f.data, LINCHAT_ESTATE_BANK_STAGE: stage },
        windowsHide: true, encoding: 'utf8', timeout: 120000,
      })
      assert.equal(result.status, 0, result.stdout + result.stderr)
    }
    seed()
    const read = async () => (await f.api(match, 'GET', undefined, f.owner.cookie)).data
    const executablePath = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(p => fs.existsSync(p))
    browser = await chromium.launch({ executablePath, headless: true })
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
    await context.addCookies([{ name: 'linchat_session', value: f.owner.cookie.split('=')[1], url: f.url }])
    const page = await context.newPage()
    page.on('pageerror', e => errors.push(e.message))
    await page.goto(f.url + `/#estate=${id}`)
    await page.getByRole('button', { name: '银行', exact: true }).click()
    const bank = page.getByLabel('银行服务', { exact: true })
    const localRecovery = bank.locator('.estate-bank-recovery')
    async function assertRecoveryInViewport() {
      // These assertions never scroll. Recovery must already be discoverable
      // where the user was interacting, not brought into view by click().
      await localRecovery.waitFor()
      const button = localRecovery.getByRole('button', { name: '重试原请求', exact: true })
      const box = await button.boundingBox(), size = page.viewportSize()
      assert.ok(box && box.y >= 0 && box.y + box.height <= size.height, 'bank recovery is off-screen')
      assert.ok(await button.evaluate(n => {
        const b = n.getBoundingClientRect()
        return n.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))
      }), 'bank recovery is covered by another element')
    }
    await bank.getByLabel('借款金额', { exact: true }).selectOption('500')
    await bank.getByRole('button', { name: '查看借款确认', exact: true }).click()
    assert.equal((await read()).game.players[0].cash, 2000, 'first confirmation step borrowed without consent')
    await page.screenshot({ path: path.join(out, 'loan-confirm-desktop.png') })
    let firstID, secondID
    await page.route(`**/api${match}/actions`, async route => {
      firstID = route.request().postDataJSON().client_id
      await route.fetch(); await route.abort('failed')
    }, { times: 1 })
    await bank.getByRole('button', { name: '确认借款500，应还550', exact: true }).click()
    await assertRecoveryInViewport()
    await page.screenshot({ path: path.join(out, 'local-recovery-desktop.png') })
    await page.route(`**/api${match}/actions`, async route => {
      secondID = route.request().postDataJSON().client_id
      await route.continue()
    }, { times: 1 })
    await localRecovery.getByRole('button', { name: '重试原请求', exact: true }).click()
    await bank.getByText('本金 500 · 固定利息 50 · 已还 0', { exact: true }).waitFor()
    assert.equal(firstID, secondID)
    state = await read()
    assert.equal(state.game.players[0].cash, 2500)
    assert.equal(state.game.bank_ledger.filter(e => e.kind === '贷款发放').length, 1)
    assert.equal(state.scores.find(s => s.id === state.game.players[0].id).loan_debt, 550)
    pass('Borrowing requires explicit cost confirmation; lost-response retry grants only one loan and records the full liability')
    await page.setViewportSize({ width: 390, height: 844 })
    await bank.getByLabel('本次还款', { exact: true }).fill('50')
    let partialID, partialRetryID
    await page.route(`**/api${match}/actions`, async route => {
      partialID = route.request().postDataJSON().client_id
      await route.fetch(); await route.abort('failed')
    }, { times: 1 })
    await bank.getByRole('button', { name: '确认还款 · 50', exact: true }).click()
    await assertRecoveryInViewport()
    await page.screenshot({ path: path.join(out, 'local-recovery-mobile.png') })
    await page.route(`**/api${match}/actions`, async route => {
      partialRetryID = route.request().postDataJSON().client_id
      await route.continue()
    }, { times: 1 })
    await localRecovery.getByRole('button', { name: '重试原请求', exact: true }).click()
    assert.equal(partialID, partialRetryID)
    await bank.getByText('本金 500 · 固定利息 50 · 已还 50', { exact: true }).waitFor()
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.reload()
    await page.getByRole('button', { name: '银行', exact: true }).click()
    await bank.getByText('本金 500 · 固定利息 50 · 已还 50', { exact: true }).waitFor()
    await bank.getByRole('button', { name: '填入可还金额', exact: true }).click()
    await bank.getByRole('button', { name: '确认还款 · 500', exact: true }).click()
    await bank.getByText('已结清，本局不能再次借款。', { exact: true }).waitFor()
    assert.equal((await read()).game.players[0].cash, 1950)
    assert.equal(await bank.getByLabel('借款金额', { exact: true }).count(), 0)
    pass('Partial and full early repayment survive reload and never reopen the one-loan-per-game allowance')
    pass('Dropped borrow and mobile repayment responses expose an already-visible, unobscured local original-request retry without scrolling')
    await bank.getByRole('button', { name: '抵押 晨光巷 · 100', exact: true }).click()
    await bank.getByRole('button', { name: '赎回 晨光巷 · 110', exact: true }).waitFor()
    await bank.getByRole('button', { name: '赎回 晨光巷 · 110', exact: true }).click()
    await bank.getByRole('button', { name: '抵押 晨光巷 · 100', exact: true }).waitFor()
    state = await read()
    assert.equal(state.game.players[0].cash, 1940)
    assert.deepEqual(state.game.bank_ledger.map(e => e.amount), [500, -50, -500, 100, -110])
    await bank.getByLabel('银行往来明细', { exact: true }).scrollIntoViewIfNeeded()
    await page.screenshot({ path: path.join(out, 'bank-ledger-desktop.png') })
    pass('Central mortgage/redemption uses server quotes and bank ledger matches actual money changes')
    seed('due')
    await page.reload()
    await page.getByRole('button', { name: '银行', exact: true }).click()
    await bank.getByText('贷款已到期，请在偿债阶段拆建或抵押；凑够后自动偿还，再继续本回合。', { exact: true }).waitFor()
    await page.setViewportSize({ width: 390, height: 844 })
    await bank.getByRole('button', { name: '抵押 晨光巷 · 100', exact: true }).scrollIntoViewIfNeeded()
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.screenshot({ path: path.join(out, 'due-mobile.png') })
    await bank.getByRole('button', { name: '抵押 晨光巷 · 100', exact: true }).click()
    await bank.getByText('已结清，本局不能再次借款。', { exact: true }).waitFor()
    state = await read()
    assert.equal(state.game.phase, 'management')
    assert.equal(state.game.players[0].cash, 50)
    assert.equal(state.game.players[0].turns, 4)
    pass('Mature debt is covered by real mortgage proceeds, repaid once, and resumes the same turn on mobile')
    assert.deepEqual(errors, [])
    fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify({ results, errors }, null, 2))
  } finally { if (browser) await browser.close(); await f.stop() }
}
main().catch(e => { console.error(e); process.exitCode = 1 })
