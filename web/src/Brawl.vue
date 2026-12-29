<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref } from 'vue'
import BrawlArena from './BrawlArena.vue'
import Icon from './Icon.vue'
import type { GameAPI, GameUser } from './game-types'
import type { BrawlInput, BrawlRoom, BrawlSummary } from './brawl-types'
import { brawlPhases } from './brawl-types'
import './brawl.css'

const props = defineProps<{ me: GameUser; api: GameAPI }>()
const emit = defineEmits<{ back: []; expired: []; switchAccount: [] }>()
const mini = new URLSearchParams(location.search).get('brawlMini') === '1'
const rooms = ref<BrawlSummary[]>([]), room = ref<BrawlRoom | null>(null), loading = ref(true), busy = ref(false), error = ref('')
const name = ref(`${props.me.nickname}的擂台`.slice(0, 40)), connected = ref(false), connectionID = ref(''), fatal = ref(false)
const roomID = ref(Number(location.hash.match(/^#brawl=(\d+)$/)?.[1]) || 0)
const active = ref(true)
const forbidden = ref(false)
const myPlayer = computed(() => room.value?.players.find(p => p.id === props.me.id))
const controlling = computed(() => !!connectionID.value && myPlayer.value?.controller === connectionID.value)
const owner = computed(() => room.value?.owner_id === props.me.id)
const canStart = computed(() => connected.value && (room.value?.players.length || 0) >= 2 && room.value?.players.every(p => p.ready && p.connected))
let socket: WebSocket | undefined, retry: ReturnType<typeof setTimeout> | undefined, listTimer: ReturnType<typeof setInterval>
let disposed = false, generation = 0, seq = 0, attempts = 0, listed = false
const route = (suffix = '') => `/v1/brawl/rooms/${roomID.value}${suffix}`
const explain = (e: unknown) => e instanceof Error ? e.message : '连接失败，请重试'

function accept(value: BrawlRoom) {
  if (value.id !== roomID.value || (room.value?.id === value.id && value.seq < room.value.seq)) return
  room.value = value
}
async function refreshList() {
  if (!active.value || roomID.value || listed) return
  listed = true
  try { rooms.value = await props.api<BrawlSummary[]>('/v1/brawl/rooms'); error.value = '' }
  catch (e) { error.value = explain(e) }
  finally { listed = false; loading.value = false }
}
function disconnect() {
  generation++; clearTimeout(retry)
  const old = socket; socket = undefined
  old?.close(); connected.value = false; connectionID.value = ''
}
async function reconnect() {
  if (!active.value || disposed || !roomID.value) return
  const current = generation
  try {
    const value = await props.api<BrawlRoom>(route())
    if (generation !== current || disposed || !active.value) return
    accept(value); fatal.value = false; error.value = ''; connect()
  } catch (e) {
    if (generation !== current || disposed || !active.value) return
    error.value = explain(e)
    const status = (e as { status?: number }).status
    if (mini && status === 401) { disconnect(); emit('expired'); return }
    forbidden.value = status === 403
    if ([401, 403, 404].includes(status || 0)) fatal.value = true
    else retry = setTimeout(() => void reconnect(), Math.min(5000, 700 * 2 ** Math.min(attempts++, 3)))
  } finally { loading.value = false }
}
function connect() {
  if (socket || !roomID.value || !active.value || disposed) return
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/api/ws/brawl/${roomID.value}`)
  socket = ws; seq = 0
  ws.onmessage = event => {
    if (socket !== ws) return
    try {
      const data = JSON.parse(event.data)
      if (data.type === 'brawl.hello') { connectionID.value = data.connection_id; connected.value = true; attempts = 0; error.value = '' }
      if (data.type === 'brawl.state') accept(data.room)
    } catch { /* Ignore messages outside this protocol. */ }
  }
  ws.onclose = () => {
    if (socket !== ws) return
    socket = undefined; connected.value = false; connectionID.value = ''
    if (active.value && !disposed) retry = setTimeout(() => void reconnect(), Math.min(5000, 500 * 2 ** Math.min(attempts++, 3)))
  }
  ws.onerror = () => ws.close()
}
function send(type: 'input' | 'claim' | 'release', value?: BrawlInput) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type, seq: ++seq, ...value }))
}
async function run(task: () => Promise<void>) {
  if (busy.value) return
  busy.value = true; error.value = ''
  try { await task() } catch (e) { error.value = explain(e) }
  finally { busy.value = false; loading.value = false }
}
function enter(value: BrawlRoom) {
  disconnect(); roomID.value = value.id; room.value = value; fatal.value = false
  history.replaceState(null, '', `#brawl=${value.id}`)
  connect()
}
function create() {
  void run(async () => { enter(await props.api<BrawlRoom>('/v1/brawl/rooms', 'POST', { name: name.value.trim() })) })
}
function join(item: BrawlSummary) {
  void run(async () => { enter(await props.api<BrawlRoom>(`/v1/brawl/rooms/${item.id}${item.joined ? '' : '/join'}`, item.joined ? 'GET' : 'POST', item.joined ? undefined : {})) })
}
function action(action: string, ready = false) {
  void run(async () => { accept(await props.api<BrawlRoom>(route('/actions'), 'POST', { action, ready })) })
}
function list() {
  disconnect(); room.value = null; roomID.value = 0; fatal.value = false; loading.value = true
  history.replaceState(null, '', '#brawl')
  void refreshList()
}
function leave() {
  void run(async () => { await props.api(route('/actions'), 'POST', { action: 'leave' }); list() })
}
async function popout() {
  send('release')
  error.value = ''
  if (window.linchatDesktop?.openBrawlMini) {
    try { await window.linchatDesktop.openBrawlMini(roomID.value, props.me.id) }
    catch { error.value = '未能打开迷你窗口，请回到当前房间后重试。' }
    return
  }
  const url = new URL(location.href)
  url.searchParams.set('brawlMini', '1')
  url.searchParams.set('brawlPlayer', String(props.me.id))
  url.hash = `brawl=${roomID.value}`
  const popup = window.open(url.href, `linchat-brawl-${roomID.value}`, 'popup,width=480,height=200,resizable=yes,scrollbars=no')
  if (popup) popup.opener = null
  else error.value = '独立窗口未能打开，请允许本站弹出窗口后重试。'
}
function back() { history.replaceState(null, '', '#entertainment'); emit('back') }
onMounted(() => {
  if (roomID.value) void reconnect(); else void refreshList()
  listTimer = setInterval(() => { if (!document.hidden) void refreshList() }, 3000)
})
onActivated(() => {
  if (active.value) return
  active.value = true
  if (roomID.value) {
    history.replaceState(null, '', `#brawl=${roomID.value}`)
    if (!socket) void reconnect()
  } else void refreshList()
})
onDeactivated(() => { active.value = false; disconnect() })
onBeforeUnmount(() => { disposed = true; disconnect(); clearInterval(listTimer) })
</script>

<template>
  <section class="brawl-shell" :class="{ 'brawl-mini': mini }" aria-label="火柴人大乱斗">
    <header v-if="!mini" class="brawl-header">
      <div><button class="text-button" @click="back"><Icon name="arrow" :size="15" />娱乐模式</button><h1>火柴人大乱斗</h1><p>2–4 人在线 · 横向平台对战</p></div>
      <div v-if="room" class="brawl-header-actions"><button class="game-button" @click="popout">迷你独立窗口</button><button class="text-button" :disabled="busy" @click="leave">离开房间</button></div>
    </header>
    <div v-if="error && (!mini || fatal || !room)" class="brawl-error error" role="alert">{{ error }}<button v-if="roomID" class="text-button" @click="fatal && !mini ? list() : reconnect()">{{ fatal && !mini ? '返回房间列表' : '重新连接' }}</button><button v-else class="text-button" @click="refreshList">重新加载</button><button v-if="mini && forbidden" class="text-button" @click="emit('switchAccount')">使用其他账号登录</button></div>
    <p v-if="loading && !room" class="brawl-loading" role="status">正在连接擂台…</p>
    <template v-else-if="room && !fatal">
      <div v-if="!mini" class="brawl-room-heading"><h2>{{ room.name }}</h2><span class="brawl-status" role="status"><i class="status-dot" :class="{ offline: !connected }"></i>{{ connected ? brawlPhases[room.phase] : '重新连接中' }} · 房间 {{ room.id }}</span></div>
      <div class="brawl-field">
        <BrawlArena v-if="active" :room="room" :me="me.id" :connected="connected" :controlling="controlling" :mini="mini" @claim="send('claim')" @release="send('release')" @input="send('input', $event)" />
      </div>
      <div v-if="!mini" class="brawl-below">
        <p class="brawl-key-hint">点击场景开始操控。<kbd>A</kbd><kbd>D</kbd> / <kbd>←</kbd><kbd>→</kbd> 移动，<kbd>W</kbd> / <kbd>↑</kbd> 跳跃，<kbd>S</kbd> / <kbd>↓</kbd> 下平台或在地面下蹲，<kbd>J</kbd> 出拳，<kbd>K</kbd> 全向格挡，<kbd>L</kbd> 火焰波。<kbd>Esc</kbd> 释放键盘。<br />
          同在地面时，蹲下能躲过高波。对手也蹲着？按住 <kbd>S</kbd> 再点 <kbd>L</kbd> 发低波，对手得跳开或格挡。</p>
        <div class="brawl-participants">
          <div v-for="p in room.players" :key="p.id" class="brawl-participant" :data-player="p.id">
            <span class="brawl-seat" :class="`brawl-seat-${p.slot}`">{{ p.slot + 1 }}</span>
            <div><strong>{{ p.name }}{{ p.id === me.id ? '（你）' : '' }}</strong><small>{{ p.left ? '已离开' : !p.connected ? '离线 · 可重连' : room.phase === 'lobby' ? p.ready ? '已准备' : '未准备' : `${p.lives} 条命 · ${p.kos} 次击倒` }}{{ room.owner_id === p.id ? ' · 房主' : '' }}</small></div>
          </div>
          <span v-if="room.phase === 'lobby' && room.players.length < 4" class="brawl-open-seat">还可加入 {{ 4 - room.players.length }} 位朋友</span>
        </div>
        <div v-if="room.phase === 'lobby'" class="brawl-ready-row">
          <button class="game-button" :disabled="busy || !connected" :aria-pressed="myPlayer?.ready" @click="action('ready', !myPlayer?.ready)">{{ myPlayer?.ready ? '取消准备' : '准备' }}</button>
          <button v-if="owner" class="primary" :disabled="busy || !canStart" @click="action('start')">开始对战</button>
          <span>{{ room.players.length < 2 ? '朋友在同一服务器的娱乐模式中加入此房间。' : canStart ? owner ? '大家已准备，可以开战。' : '等待房主开始。' : '等待所有玩家上线并准备。' }}</span>
        </div>
        <div v-else-if="room.phase === 'finished'" class="brawl-ready-row"><button v-if="owner" class="primary" :disabled="busy" @click="action('rematch')">再来一局</button><span v-else>等待房主开启下一局。</span></div>
        <details class="brawl-rules">
          <summary>玩法与迷你窗口</summary>
          <p>站在平台上点 S 或 ↓ 可穿过脚下这一层；在地面按住则下蹲，受到的拳击伤害减半。按 J 出拳，按住可连续攻击。拳击和火焰波直接命中都会把对手轻轻推开。</p>
          <p>点 K 开启 0.45 秒全向护盾，期间可连续格挡。盾边亮起的位置就是攻击来的方向。挡拳时，出拳者被弹开并扣 12 血，你扣 4 血；挡火焰波时，你只扣 4 血，发波者不受反伤或击退。</p>
          <p>点 L 朝面向的方向发射火焰波，命中扣 18 血。站着发高波，在地面蹲着发低波。K 和 L 各耗 1 格体力，共用 3 格，每 4 秒回一格。</p>
          <p>快能出招时可以提前约 0.1 秒点 K 或 L，只记最后点的那个。没体力时，你的体力条会亮一下；回满一格后要再按一次。</p>
          <p>每人 3 条命、每局 2 分钟。血量耗尽扣一条命，还有剩余命数就从出生点回场。最后存活者获胜；时间到则依次比较命数、血量和击倒数，相同则并列获胜。</p>
          <p>迷你窗口只显示 12:5 战斗场景，最小内容区为 240×100。点击场景或用 Tab 聚焦接管键盘；切到其他应用会松开按键，对局继续。断线可重连，20 秒未回来视为淘汰。房间属于临时对局，服务重启后重新建房。</p>
        </details>
      </div>
    </template>
    <div v-else-if="!loading && !mini" class="brawl-lobby">
      <section class="brawl-room-list" aria-label="在线房间">
        <header><h2>加入朋友的擂台</h2><button class="text-button" @click="refreshList">刷新</button></header>
        <div v-if="!rooms.length && !error" class="brawl-empty"><p>还没有人开场。</p><span>创建房间，让同一服务器的朋友加入，一起准备开战。</span></div>
        <div v-for="item in rooms" :key="item.id" class="brawl-room-row">
          <div><h3>{{ item.name }}</h3><p>{{ brawlPhases[item.phase] }} · {{ item.count }}/4 人 · 房间 {{ item.id }}</p></div>
          <button class="game-button" :disabled="busy || (!item.joined && (item.count >= 4 || item.phase !== 'lobby'))" @click="join(item)">{{ item.joined ? '返回房间' : item.phase !== 'lobby' ? '已开战' : item.count >= 4 ? '已满' : '加入' }}</button>
        </div>
      </section>
      <form class="brawl-create form" @submit.prevent="create">
        <h2>新建擂台</h2><label>房间名称<input v-model="name" maxlength="40" required autocomplete="off" /></label>
        <p>每人 3 条命，一局 2 分钟。至少两位玩家准备后，由房主开始。</p>
        <button class="primary" :disabled="busy || !name.trim()">{{ busy ? '正在创建…' : '创建房间' }}</button>
        <p class="brawl-create-keys"><b>WASD / 方向键</b> 移动、跳跃、下平台或下蹲<br /><b>J</b> 出拳 · <b>K</b> 全向格挡 · <b>L</b> 火焰波</p>
      </form>
    </div>
    <p v-else-if="mini && !loading && !error" class="brawl-loading">请在主窗口加入房间，再打开迷你窗口。</p>
  </section>
</template>
