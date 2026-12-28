// User-requested local interactive preview; isolated fixture accounts only.
const { fixture } = require('./entertainment-fixture.cjs')
const { randomUUID } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { startPreviewBots } = require('./estate-preview-bots.cjs')
const http = require('node:http')
const net = require('node:net')

async function main() {
  const f = await fixture()
  const invitation = (await f.api('/invites', 'POST', { uses: 4 }, f.owner.cookie)).data
  const extra = []
  for (let i = 0; i < 4; i++) extra.push(await f.api('/auth/register', 'POST', {
    username: `preview_social_${i}`, nickname: ['阿禾（陪玩）', '小舟（陪玩）', '夏末（陪玩）', '预览观众'][i],
    password: f.password, token: invitation.token,
  }))
  const botCookies = [f.player.cookie, f.outsider.cookie, ...extra.slice(0, 3).map(a => a.cookie)]
  let state = (await f.api('/v1/estate/rooms', 'POST', {
    client_id: randomUUID(), title: '第二阶段 · 六人社交预览', capacity: 6, allow_spectators: true,
  }, f.owner.cookie)).data
  const id = state.game.id
  const route = `/v1/estate/rooms/${id}`
  for (const cookie of botCookies) {
    state = (await f.api(route + '/join', 'POST', {
      client_id: randomUUID(), version: state.game.version,
    }, cookie)).data
  }
  const accounts = new Map()
  for (const cookie of botCookies) {
    const user = (await f.api('/me', 'GET', undefined, cookie)).data
    accounts.set(user.id, cookie)
  }
  const stopBots = startPreviewBots({
    accounts,
    read: async () => (await f.api(`/v1/estate/matches/${id}`, 'GET', undefined, f.owner.cookie)).data,
    send: async (body, cookie) => f.api(`/v1/estate/matches/${id}/actions`, 'POST', body, cookie),
    onError: e => console.error('Preview companion:', e.message),
  })
  // Keep the initial room ready for the user to start at their own pace.
  for (const cookie of botCookies) {
    state = (await f.api(route + '/ready', 'POST', {
      client_id: randomUUID(), version: state.game.version, ready: true,
    }, cookie)).data
  }
  await f.api(route + '/watch', 'POST', { client_id: randomUUID(), version: state.game.version }, extra[3].cookie)
  // A second loopback-only origin authenticates exclusively as the spectator.
  // It never shares the human preview cookie with the read-only tab.
  const targetURL = new URL(f.url)
  const spectator = http.createServer((req, res) => {
    const headers = { ...req.headers, host: targetURL.host, cookie: extra[3].cookie }
    if (headers.origin === `http://127.0.0.1:${spectator.address().port}`) headers.origin = f.url
    const upstream = http.request(f.url + req.url, { method: req.method, headers }, response => {
      res.writeHead(response.statusCode, response.headers); response.pipe(res)
    })
    upstream.on('error', () => { res.writeHead(502); res.end() }); req.pipe(upstream)
  })
  spectator.on('upgrade', (req, socket, head) => {
    const upstream = net.connect(Number(targetURL.port), '127.0.0.1', () => {
      const headers = { ...req.headers, host: targetURL.host, origin: f.url, cookie: extra[3].cookie }
      upstream.write(`${req.method} ${req.url} HTTP/1.1\r\n${Object.entries(headers).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n`)
      if (head.length) upstream.write(head)
      socket.pipe(upstream); upstream.pipe(socket)
    })
    upstream.on('error', () => socket.destroy()); socket.on('error', () => upstream.destroy()); socket.on('close', () => upstream.destroy())
  })
  await new Promise(resolve => spectator.listen(0, '127.0.0.1', resolve))
  const spectatorURL = `http://127.0.0.1:${spectator.address().port}/#estate=${id}`
  const url = f.preview.replace(/#.*$/, `#estate=${id}`)
  fs.mkdirSync(path.resolve('dist/verification/estate'), { recursive: true })
  fs.writeFileSync(path.resolve('dist/verification/estate/preview.json'), JSON.stringify({
    url, spectatorURL, room: id, pid: process.pid, isolated: true, autoCompanions: true, players: 6,
  }, null, 2))
  console.log(`Estate preview ready: ${url}`)
  console.log(`Read-only spectator: ${spectatorURL}`)
  const stop = () => { stopBots(); spectator.closeAllConnections(); spectator.close(); void f.stop().then(() => process.exit()) }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
}
main().catch(e => { console.error(e); process.exitCode = 1 })
