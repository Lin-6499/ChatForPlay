// Isolated, real-server acceptance. All processes/windows remain hidden.
const { chromium } = require('playwright-core')
const { fixture } = require('./entertainment-fixture.cjs')
const { spawnSync, spawn } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const out = path.resolve('dist/verification/estate-chance')
const executablePath = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(p => fs.existsSync(p))

async function capture() {
  const { createServer } = await import(pathToFileURL(path.resolve('web/node_modules/vite/dist/node/index.js')).href)
  const module = `
    import { createApp, ref, h } from 'vue'
    import Chance from '/src/EstateChance.vue'
    import '/src/style.css'
    import '/src/estate.css'
    import { applyAppearance, DEFAULT_APPEARANCE } from '/@fs/${path.resolve('desktop/theme.mjs').replaceAll('\\', '/')}'
    applyAppearance(DEFAULT_APPEARANCE)
    createApp({ setup() {
      const now = ref(Date.now()), game = ref(null)
      setInterval(() => { now.value = Date.now() }, 50)
      const draw = () => { const t = Date.now(); now.value = t; game.value = { id: 1, current: 0, players: [{ name: '林同学' }], last_card: '街区节庆：获得150', chance_start_at: t, chance_reveal_at: t + 2400, deadline: t + 8400 } }
      return () => h('main', { class: 'estate-shell', style: 'padding:32px;min-height:100vh' }, [
        h('button', { id: 'draw', onClick: draw }, '抽取机会事件'),
        h('section', { class: 'estate-action', style: 'width:320px;height:360px;margin-top:20px;max-height:none' }, game.value ? h(Chance, { game: game.value, now: now.value }) : h('p', '等待抽取机会事件'))
      ])
    } }).mount('#app')
  `
  const server = await createServer({ root: path.resolve('web'), server: { host: '127.0.0.1', port: 0 },
    plugins: [{ name: 'chance-capture',
      resolveId(id) { if (id === '/__chance.js') return id },
      load(id) { if (id === '/__chance.js') return module },
      configureServer(vite) { vite.middlewares.use((req, res, next) => {
        if (req.url !== '/__chance') return next()
        res.setHeader('Content-Type', 'text/html; charset=utf-8')
        res.end('<!doctype html><html><head><meta charset="UTF-8"></head><body><div id="app"></div><script type="module" src="/__chance.js"></script></body></html>')
      }) },
    }],
  })
  await server.listen()
  try {
    const url = `http://127.0.0.1:${server.httpServer.address().port}/__chance`
    const launcher = path.join(process.env.USERPROFILE, '.config/opencode/skills/impeccable/scripts/impeccable.cmd')
    const browser = await chromium.launch({ executablePath, headless: true })
    try {
      for (const reduced of [false, true]) {
        const page = await browser.newPage({ viewport: { width: 1000, height: 760 }, reducedMotion: reduced ? 'reduce' : 'no-preference' })
        await page.goto(url)
        await page.locator('#draw').click()
        const start = Date.now(), frames = [], images = []
        const dir = path.join(out, reduced ? 'realtime-reduced' : 'realtime-normal')
        fs.mkdirSync(dir, { recursive: true })
        for (const time of [0, 100, 350, 700, 1100, 1500, 1950, 2350, 2550, 3500, 8200]) {
          await page.waitForTimeout(Math.max(0, start + time - Date.now()))
          images.push(await page.locator('.estate-action').screenshot({ path: path.join(dir, `frame-${time}.png`) }))
          frames.push({ at: Date.now() - start, stage: await page.locator('.estate-chance').getAttribute('data-stage'), transform: await page.locator('.estate-chance-strip').evaluate(n => getComputedStyle(n).transform) })
        }
        fs.writeFileSync(path.join(dir, 'report.json'), JSON.stringify({ reducedMotion: reduced, frames, limitation: 'Actual component wall-clock capture. Does not measure low-end hardware or assistive technologies.' }, null, 2))
        const strip = await browser.newPage({ viewport: { width: 960, height: 1440 } })
        await strip.setContent('<body style="margin:0;display:grid;grid-template-columns:repeat(3,320px)">' + images.map(image => `<img style="width:320px" src="data:image/png;base64,${image.toString('base64')}">`).join(''))
        await strip.screenshot({ path: path.join(dir, 'filmstrip.png'), fullPage: true })
        await strip.close(); await page.close()
      }
    } finally { await browser.close() }
    for (const reduced of [false, true]) {
      const args = ['motion-capture', url, '--click', '#draw', '--region', '.estate-action', '--frames', '9', '--out-dir', path.join(out, reduced ? 'reduced' : 'normal'), ...(reduced ? ['--reduced-motion'] : [])]
      const quote = value => "'" + value.replaceAll("'", "''") + "'"
      await new Promise((resolve, reject) => {
        const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '& ' + quote(launcher) + ' ' + args.map(quote).join(' ')], { windowsHide: true, stdio: 'inherit' })
        child.on('error', reject)
        child.on('exit', code => code === 0 ? resolve() : reject(Error('Capture failed: ' + code)))
      })
    }
  } finally { await server.close() }
}

async function main() {
  fs.mkdirSync(out, { recursive: true })
  if (process.argv.includes('--capture-only')) { await capture(); return }
  const f = await fixture()
  let browser
  const errors = [], results = []
  try {
    browser = await chromium.launch({ executablePath, headless: true })
    for (const [name, width, reduced] of [['desktop', 1440, false], ['mobile', 390, false], ['reduced-desktop', 1440, true]]) {
      const seed = spawnSync('go', ['test', '-run', '^TestEstateUIFixtures$', '-count=1', '.'], {
        env: { ...process.env, LINCHAT_ESTATE_FIXTURE_DATA: f.data }, encoding: 'utf8', windowsHide: true, timeout: 120000,
      })
      assert.equal(seed.status, 0, seed.stderr + seed.stdout)
      const id = JSON.parse(fs.readFileSync(path.join(f.data, 'estate-ui-fixtures.json'), 'utf8')).chance
      const read = async () => (await f.api(`/v1/estate/matches/${id}`, 'GET', undefined, f.owner.cookie)).data
      const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: reduced ? 'reduce' : 'no-preference' })
      await context.addCookies([{ name: 'linchat_session', value: f.owner.cookie.split('=')[1], url: f.url }])
      const page = await context.newPage()
      page.on('pageerror', e => errors.push(e.message))
      await page.goto(f.url + `/#estate=${id}`)
      const chance = page.getByLabel('机会事件抽奖', { exact: true })
      await chance.waitFor()
      const before = (await read()).game
      assert.equal(before.phase, 'chance_draw')
      assert.equal(before.players[0].cash, 2000)
      const waitUntil = async t => { await page.waitForTimeout(Math.max(0, t - Date.now())) }
      await waitUntil(before.chance_start_at + 300)
      await page.locator('.estate-chance[data-stage="spinning"]').waitFor()
      await page.screenshot({ path: path.join(out, `${name}-spinning.png`) })
      const animationCount = await chance.locator('.estate-chance-strip').evaluate(el => el.getAnimations().length)
      assert.equal(animationCount > 0, !reduced)
      assert.equal(await chance.locator('.estate-chance-result').textContent().then(t => t.includes('获得150')), false)
      await page.reload()
      await chance.waitFor()
      const restored = (await read()).game
      assert.equal(restored.last_card, before.last_card)
      assert.equal(restored.deadline, before.deadline)
      await waitUntil(before.chance_reveal_at + 200)
      await page.locator('.estate-chance[data-stage="revealed"]').waitFor()
      await chance.getByText('获得150', { exact: true }).waitFor()
      await page.screenshot({ path: path.join(out, `${name}-result.png`) })
      const resultBox = await chance.locator('.estate-chance-result').boundingBox()
      assert.ok(resultBox && resultBox.y >= 0 && resultBox.y + resultBox.height <= 900, 'result is visible without scrolling')
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      assert.equal((await read()).game.players[0].cash, 2000, 'effect is not applied before reading')
      await waitUntil(before.chance_reveal_at + 5100)
      assert.equal((await read()).game.phase, 'chance_draw', 'keeps result for at least six seconds')
      await chance.getByText('获得150', { exact: true }).waitFor()
      await waitUntil(before.deadline + 1100)
      const after = (await read()).game
      assert.equal(after.players[0].cash, 2150)
      assert.equal(after.events.filter(e => e.text === '机会卡 · 街区节庆：获得150').length, 1)
      assert.equal(after.deck, undefined)
      results.push(`${name}: visible reel/result, six-second read, reload preserves draw/deadline, one settlement`)
      console.log('PASS', results.at(-1))
      await context.close()
    }
    assert.deepEqual(errors, [])
    const files = ['estate_rules.go', 'web/src/Estate.vue', 'web/src/EstateChance.vue', 'web/src/estate-types.ts', 'web/src/estate.css', 'dist/server/linchat-windows-amd64.exe',
      ...fs.readdirSync('web/dist/assets').map(name => `web/dist/assets/${name}`)]
    const hashes = Object.fromEntries(files.map(file => [file, createHash('sha256').update(fs.readFileSync(file)).digest('hex')]))
    fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify({ results, errors, hashes }, null, 2))
  } finally { if (browser) await browser.close(); await f.stop() }
  if (process.argv.includes('--capture')) await capture()
}
main().catch(error => { console.error(error); process.exitCode = 1 })
