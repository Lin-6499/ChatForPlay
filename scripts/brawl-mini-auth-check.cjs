const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { chromium } = require('playwright-core')
const { fixture } = require('./entertainment-fixture.cjs')

async function main() {
  const f = await fixture()
  let browser
  try {
    const room = (await f.api('/v1/brawl/rooms','POST',{name:'小窗登录验证'},f.owner.cookie)).data.id
    const route = `/v1/brawl/rooms/${room}`
    await f.api(route+'/join','POST',{},f.player.cookie)
    const player = (await f.api('/me','GET',undefined,f.player.cookie)).data.id
    const url = `${f.url}/?brawlMini=1&brawlPlayer=${player}#brawl=${room}`
    const profile = fs.mkdtempSync(path.resolve('dist/verification/mini-session-'))
    await new Promise((resolve, reject) => {
      const child = spawn(require('electron'), [path.resolve('scripts/brawl-mini-native-check.cjs')], {
        windowsHide:true, stdio:['ignore','inherit','inherit'],
        env:{...process.env, LINCHAT_MINI_FIXTURE:JSON.stringify({url:f.url, room, player, profile, password:f.password})},
      })
      const timer = setTimeout(() => { child.kill(); reject(Error('Windowless IPC test timed out')) }, 40000)
      child.once('error', e => { clearTimeout(timer); reject(e) })
      child.once('exit', code => { clearTimeout(timer); code===0 ? resolve() : reject(Error(`Windowless IPC test exited ${code}`)) })
    })
    const executablePath = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Google/Chrome/Application/chrome.exe'].find(fs.existsSync)
    browser = await chromium.launch({executablePath,headless:true})
    const context = await browser.newContext({viewport:{width:240,height:100}})
    const page = await context.newPage()
    const errors = []; page.on('pageerror', e => errors.push(e.message))
    await page.goto(url)
    await page.getByRole('button',{name:'在此窗口登录'}).waitFor()
    await page.getByRole('button',{name:'重新检查登录'}).click()
    await page.getByRole('button',{name:'在此窗口登录'}).click()
    await page.getByLabel('账号',{exact:true}).fill('demo_player')
    await page.getByLabel('密码',{exact:true}).fill('invalid-password')
    await page.getByRole('button',{name:'登录并返回对局'}).click()
    await page.getByText('账号或密码不正确').waitFor()
    await page.getByLabel('密码',{exact:true}).fill(f.password)
    await page.getByRole('button',{name:'登录并返回对局'}).click()
    await page.locator('.brawl-mini .brawl-arena').waitFor()
    assert.equal(page.url(), url)
    assert.deepEqual(await page.locator('canvas').boundingBox(),{x:0,y:0,width:240,height:100})
    console.log('PASS isolated cookie store can log in at 240×100 and return to the original room')
    await context.clearCookies()
    await page.reload()
    await page.getByRole('button',{name:'在此窗口登录'}).waitFor()
    const setSeat = account => context.addCookies([{name:'linchat_session',value:account.cookie.split('=')[1],url:f.url}])
    await setSeat(f.owner)
    await page.getByRole('button',{name:'重新检查登录'}).click()
    await page.getByText(/不是打开这间房的玩家/).waitFor()
    assert.equal(await page.locator('canvas').count(),0)
    await setSeat(f.player)
    // Same popup/document; retry observes a restored cookie, no reload.
    await page.evaluate(() => { window.__miniDocument = 'original' })
    await page.getByRole('button',{name:'重新检查登录'}).click()
    await page.locator('.brawl-mini .brawl-arena').waitFor()
    assert.equal(await page.evaluate(() => window.__miniDocument),'original')
    await page.route('**/api/me', route => route.abort(), {times:1})
    await page.reload()
    await page.getByText(/无法连接服务器/).waitFor()
    await page.getByRole('button',{name:'重试连接'}).click()
    await page.locator('.brawl-mini .brawl-arena').waitFor()
    const logout = await page.evaluate(() => fetch('/api/auth/logout',{method:'POST',headers:{'X-LinChat':'1'}}).then(r=>r.status))
    assert.equal(logout,200)
    await page.getByRole('button',{name:'在此窗口登录'}).waitFor()
    await page.getByRole('button',{name:'在此窗口登录'}).click()
    await page.getByLabel('账号',{exact:true}).fill('demo_player')
    await page.getByLabel('密码',{exact:true}).fill(f.password)
    await page.getByRole('button',{name:'登录并返回对局'}).click()
    await page.locator('.brawl-mini .brawl-arena').waitFor()
    assert.equal(page.url(),url)
    assert.deepEqual(errors,[])
    console.log('PASS wrong seat blocked, restored cookie/network failure recover without reload; invalidated live session can sign back into the same room')
  } finally { await browser?.close(); await f.stop() }
}
main().catch(e => { console.error(e); process.exitCode=1 })
