// Two loopback-only, isolated human seats. This command serves links; it never
// opens a browser or launches an Electron window.
const { fixture, previewSeat } = require('./entertainment-fixture.cjs')
const fs = require('node:fs')
const path = require('node:path')

async function main() {
  const f = await fixture()
  let guest
  try {
    guest = await previewSeat(f.url, f.player.cookie)
    const { data: room } = await f.api('/v1/brawl/rooms', 'POST', { name: '双人练习场' }, f.owner.cookie)
    await f.api(`/v1/brawl/rooms/${room.id}/join`, 'POST', {}, f.player.cookie)
    const ownerOrigin = new URL(f.preview).origin
    const preview = { host: `${ownerOrigin}/#brawl=${room.id}`, guest: `${guest.url}/#brawl=${room.id}`, room: room.id, pid: process.pid }
    const dir = path.resolve('dist/verification/brawl')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'preview.json'), JSON.stringify(preview, null, 2))
    console.log(`房主：${preview.host}\n对手：${preview.guest}`)
    const stop = () => { guest.close(); void f.stop().then(() => process.exit()) }
    process.once('SIGTERM', stop); process.once('SIGINT', stop)
  } catch (e) { guest?.close(); await f.stop(); throw e }
}
main().catch(e => { console.error(e); process.exitCode = 1 })
