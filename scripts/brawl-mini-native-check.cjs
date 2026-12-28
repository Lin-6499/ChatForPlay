// Executed only by brawl-mini-auth-check with a fresh profile and loopback fixture.
// Real Electron Sessions, renderers, preload and IPC, but NO native BrowserWindow.
const { app, WebContentsView, BrowserWindow, session, ipcMain } = require('electron')
const { EventEmitter } = require('node:events')
const path = require('node:path')
const assert = require('node:assert/strict')
const { createMiniHost } = require('../desktop/brawl-mini.cjs')
const cfg = JSON.parse(process.env.LINCHAT_MINI_FIXTURE)
assert.equal(new URL(cfg.url).hostname, '127.0.0.1')
app.setPath('userData', cfg.profile)
app.disableHardwareAcceleration()
app.on('browser-window-created', () => { throw Error('Native desktop windows forbidden in this check') })
app.on('window-all-closed', () => {})
app.whenReady().then(async () => {
  const views = []
  let last, shows = 0, sentResolve
  const invoked = new Promise(resolve => { sentResolve = resolve })
  function view(prefs) {
    const v = new WebContentsView({ webPreferences: prefs })
    views.push(v)
    return v.webContents
  }
  class Windowless extends EventEmitter {
    constructor(options) {
      super(); assert.equal(options.show, false)
      this.webContents = view(options.webPreferences); last = this
    }
    getSize() { return [480, 200] }
    getContentSize() { return [480, 200] }
    loadURL(url) { return this.webContents.loadURL(url) }
    removeMenu() {} setMinimumSize() {} setAspectRatio() {} focus() {}
    show() { shows++ }
    isMinimized() { return false }
    isDestroyed() { return this.webContents.isDestroyed() }
    destroy() { this.webContents.close(); this.emit('closed') }
  }
  const host = createMiniHost(Windowless)
  try {
    // Use a non-default named session: a hard-coded partition in the child fails this test.
    const ses = session.fromPartition('persist:isolated-main')
    const parent = view({ session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, preload: path.resolve('desktop/preload.cjs') })
    ipcMain.handle('appearance:get', () => null)
    ipcMain.handle('window:chrome', () => ({ enabled: false }))
    ipcMain.handle('updates:state', () => null)
    ipcMain.handle('brawl:open-mini', async (event, room, player) => {
      await host.openFrom(event, parent, cfg.url, room, player); sentResolve()
    })
    // Start on a different document: navigating only from "/" to "/#brawl=N"
    // would keep the pre-login Vue instance rather than boot a signed-in room.
    await parent.loadURL(cfg.url + '/favicon.svg')
    const login = await parent.executeJavaScript(`fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json','X-LinChat':'1'},body:${JSON.stringify(JSON.stringify({username: 'demo_player', password:cfg.password}))}}).then(r=>r.status)`)
    assert.equal(login, 200)
    await parent.loadURL(cfg.url + '/#brawl=' + cfg.room)
    const waitElement = selector => `new Promise((resolve,reject)=>{const test=()=>document.querySelector(${JSON.stringify(selector)});if(test())return resolve(true);const t=setTimeout(()=>{obs.disconnect();reject(Error('Missing '+${JSON.stringify(selector)}))},10000);const obs=new MutationObserver(()=>{if(test()){clearTimeout(t);obs.disconnect();resolve(true)}});obs.observe(document.documentElement,{childList:true,subtree:true})})`
    await parent.executeJavaScript(waitElement('.brawl-header-actions .game-button'))
    await parent.executeJavaScript("document.querySelector('.brawl-header-actions .game-button').click()")
    await invoked
    assert.equal(last.webContents.session, parent.session)
    await last.webContents.executeJavaScript(waitElement('.brawl-mini .brawl-arena'))
    const id = await last.webContents.executeJavaScript("fetch('/api/me').then(r=>r.json()).then(u=>u.id)")
    assert.equal(id, cfg.player)
    assert.equal(await last.webContents.executeJavaScript('typeof window.linchatDesktop'), 'undefined')
    assert.equal(shows, 1); assert.equal(BrowserWindow.getAllWindows().length, 0)
    console.log('PASS non-admin player: production preload/IPC opens original room in the exact originating Electron session; zero desktop windows')
  } finally {
    host.close()
    for (const v of views) if (!v.webContents.isDestroyed()) v.webContents.close()
  }
}).then(() => app.exit(0), e => { console.error(e.message); app.exit(1) })
