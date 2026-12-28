// The initiating webContents is the authority for both origin and Session.
// A directly constructed window avoids Chromium pre-creating a window.open
// guest before Electron applies our BrowserWindow preferences.
function miniTarget(sender, selectedOrigin, room, player) {
  const current = new URL(sender.getURL())
  if (!['http:', 'https:'].includes(current.protocol) || current.origin !== selectedOrigin ||
      ![room, player].every(n => Number.isSafeInteger(n) && n > 0)) throw Error('迷你窗口的来源、房间或玩家无效')
  const url = new URL('/', current.origin)
  url.searchParams.set('brawlMini', '1')
  url.searchParams.set('brawlPlayer', String(player))
  url.hash = `brawl=${room}`
  return url.href
}

function miniPreferences(sender) {
  return { session: sender.session, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true }
}

function createMiniHost(BrowserWindow) {
  let current
  function close() {
    if (current && !current.child.isDestroyed()) current.child.destroy()
    current = undefined
  }
  async function open(sender, origin, room, player) {
    const url = miniTarget(sender, origin, room, player)
    if (!current || current.url !== url || current.child.isDestroyed()) {
      close()
      const child = new BrowserWindow({
        show: false, title: 'LinChat · 火柴人大乱斗', width: 480, height: 200, useContentSize: true,
        minWidth: 240, minHeight: 100, autoHideMenuBar: true, webPreferences: miniPreferences(sender),
      })
      child.removeMenu()
      child.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      const restrict = (event, target) => { if (target !== url) event.preventDefault() }
      child.webContents.on('will-navigate', restrict)
      child.webContents.on('will-redirect', restrict)
      child.webContents.on('will-attach-webview', event => event.preventDefault())
      child.once('closed', () => { if (current?.child === child) current = undefined })
      const [w, h] = child.getSize(), [cw, ch] = child.getContentSize()
      child.setMinimumSize(240 + w - cw, 100 + h - ch)
      child.setAspectRatio(12 / 5)
      current = { child, url, loaded: child.loadURL(url) }
    }
    const entry = current
    try {
      await entry.loaded
      if (current === entry && !entry.child.isDestroyed()) {
        if (entry.child.isMinimized()) entry.child.restore()
        entry.child.show(); entry.child.focus()
      }
    } catch (e) {
      if (current === entry) close()
      throw e
    }
  }
  function openFrom(event, main, origin, room, player) {
    if (!main || event.sender !== main || !event.senderFrame || event.senderFrame !== main.mainFrame ||
        new URL(event.senderFrame.url).origin !== origin) throw Error('迷你窗口仅可从主窗口打开')
    return open(main, origin, room, player)
  }
  return { openFrom, close }
}
module.exports = { miniTarget, miniPreferences, createMiniHost }
