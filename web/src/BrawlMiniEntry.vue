<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import Brawl from './Brawl.vue'
import type { GameAPI, GameUser } from './game-types'

const props = defineProps<{ api: GameAPI }>()
const expectedPlayer = Number(new URLSearchParams(location.search).get('brawlPlayer')) || 0
const room = location.hash.slice('#brawl='.length)
const user = ref<GameUser | null>(null), username = ref(''), password = ref('')
const phase = ref<'checking' | 'login' | 'network' | 'wrong'>('checking')
const busy = ref(false), editing = ref(false), message = ref('')
let alive = true
function accept(me: GameUser) {
  if (expectedPlayer && expectedPlayer !== me.id) {
    phase.value = 'wrong'; message.value = `此窗口登录的是「${me.nickname}」，不是打开这间房的玩家。`
    return
  }
  password.value = ''; user.value = me
}
async function check() {
  if (busy.value || user.value) return
  busy.value = true; message.value = ''
  try {
    const me = await props.api<GameUser>('/me')
    if (alive) accept(me)
  } catch (e) {
    if (!alive) return
    if ((e as { status?: number }).status === 401) phase.value = 'login'
    else { phase.value = 'network'; message.value = '无法连接服务器，请检查网络后重试。' }
  } finally { busy.value = false }
}
function loginForm() {
  user.value = null; phase.value = 'login'; editing.value = true; message.value = ''
}
async function login() {
  if (busy.value) return
  busy.value = true; message.value = ''
  try {
    await props.api('/auth/login', 'POST', { username: username.value.trim(), password: password.value })
    password.value = ''
    const me = await props.api<GameUser>('/me')
    if (alive) accept(me)
  } catch (e) {
    if (alive) message.value = (e as { status?: number }).status ? (e as Error).message : '网络连接失败，请重试。'
  } finally { busy.value = false }
}
function expired() {
  user.value = null; phase.value = 'login'; editing.value = false; message.value = '登录已过期，请重新登录后返回对局。'
}
function onFocus() { if (alive && !user.value && !editing.value && !document.hidden) void check() }
onMounted(() => { void check(); window.addEventListener('focus', onFocus); document.addEventListener('visibilitychange', onFocus) })
onBeforeUnmount(() => { alive = false; window.removeEventListener('focus', onFocus); document.removeEventListener('visibilitychange', onFocus) })
</script>

<template>
  <Brawl v-if="user" :key="user.id" :me="user" :api="api" @expired="expired" @switch-account="loginForm" />
  <main v-else class="brawl-mini-access" aria-label="迷你窗口登录">
    <p v-if="phase === 'checking'" role="status">正在检查登录状态…</p>
    <template v-else>
      <p v-if="message" role="status">{{ message }}</p>
      <template v-if="editing">
        <form class="form" @submit.prevent="login">
          <p>使用参加房间 {{ room }} 的账号登录此窗口。</p>
          <label>账号<input v-model="username" autocomplete="username" required maxlength="32" /></label>
          <label>密码<input v-model="password" type="password" autocomplete="current-password" required maxlength="72" /></label>
          <button class="primary" :disabled="busy">{{ busy ? '正在连接…' : '登录并返回对局' }}</button>
        </form>
      </template>
      <template v-else-if="phase === 'login' && !message"><p>此窗口尚未登录。请使用参加房间 {{ room }} 的账号。</p></template>
      <button v-if="!editing && phase !== 'network'" class="text-button" @click="loginForm">{{ phase === 'wrong' ? '切换此窗口的账号' : '在此窗口登录' }}</button>
      <button class="text-button" :disabled="busy" @click="check">{{ phase === 'network' ? '重试连接' : '重新检查登录' }}</button>
    </template>
  </main>
</template>
