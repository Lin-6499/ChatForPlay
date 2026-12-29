<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { BrawlInput, BrawlRoom } from './brawl-types'
import { neutralBrawlInput } from './brawl-types'
import { arenaInk, drawArena, type ArenaInk } from './brawl-renderer'

const props = defineProps<{ room: BrawlRoom; me: number; connected: boolean; controlling: boolean; mini: boolean }>()
const emit = defineEmits<{ input: [value: BrawlInput]; claim: []; release: [] }>()
const canvas = ref<HTMLCanvasElement>(), arena = ref<HTMLElement>()
const engaged = ref(false), menu = ref(false), clock = ref(Date.now())
const pressed = new Set<string>()
const actions: Record<string, keyof BrawlInput> = {
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  KeyW: 'jump', ArrowUp: 'jump', KeyS: 'crouch', ArrowDown: 'crouch', KeyJ: 'attack', KeyK: 'guard', KeyL: 'wave',
}
let frame = 0, heartbeat: ReturnType<typeof setInterval>, observer: ResizeObserver | undefined, themeObserver: MutationObserver | undefined
let previous: BrawlRoom | null = null, received = performance.now(), width = 960, height = 400, ink: ArenaInk
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const countdown = computed(() => Math.max(1, Math.ceil((props.room.start_at - clock.value) / 1000)))
const mePlayer = computed(() => props.room.players.find(p => p.id === props.me))
const emptyPress = computed(() => props.room.phase === 'running' && (mePlayer.value?.empty_until ?? 0) > clock.value)
const result = computed(() => !props.room.winners.length ? '本局平局' :
  props.room.winners.length > 1 ? '并列获胜' : `${props.room.players.find(p => p.id === props.room.winners[0])?.name || '玩家'}获胜`)
function send() {
  const value = neutralBrawlInput()
  for (const code of pressed) { const action = actions[code]; if (action) value[action] = true }
  emit('input', value)
}
function release() {
  pressed.clear(); send(); engaged.value = false; emit('release')
}
function claim() {
  if (!props.connected || menu.value) return
  engaged.value = true; emit('claim')
}
function engage() {
  menu.value = false
  arena.value?.focus({ preventScroll: true })
  claim()
}
function key(event: KeyboardEvent, down: boolean) {
  if (event.code === 'Escape' && down) {
    event.preventDefault(); release(); menu.value = !menu.value
    return
  }
  if (!actions[event.code] || event.altKey || event.ctrlKey || event.metaKey || event.isComposing || menu.value) return
  event.preventDefault()
  if (down) {
    if (event.repeat) return
    if (!engaged.value) claim()
    pressed.add(event.code)
  } else pressed.delete(event.code)
  send()
}
function scheduleFrame() {
  if (!frame && !document.hidden) frame = requestAnimationFrame(draw)
}
function visible() {
  if (document.hidden) { release(); cancelAnimationFrame(frame); frame = 0 }
  else scheduleFrame()
}
function resize() {
  if (!canvas.value) return
  const rect = canvas.value.getBoundingClientRect()
  width = rect.width; height = rect.height
  const dpr = Math.min(2, devicePixelRatio || 1)
  canvas.value.width = Math.max(1, Math.round(width * dpr))
  canvas.value.height = Math.max(1, Math.round(height * dpr))
  ink = arenaInk(canvas.value)
  scheduleFrame()
}
function draw(time: number) {
  frame = 0
  const ctx = canvas.value?.getContext('2d')
  if (ctx && width && height && ink && !document.hidden) {
    ctx.setTransform(canvas.value!.width / width, 0, 0, canvas.value!.height / height, 0, 0)
    const elapsed = Math.max(0, time - received)
    clock.value = props.room.server_time + Math.min(elapsed, 1000)
    drawArena(ctx, props.room, previous, Math.min(1, elapsed / 67), clock.value, width, height, ink, props.me, reduced.matches)
  }
  if (props.connected && (props.room.phase === 'running' || props.room.phase === 'countdown'
    || props.room.impacts?.some(hit => hit.until > clock.value))) scheduleFrame()
}
watch(() => props.room, (value, old) => {
  previous = old?.round === value.round ? old : null
  received = performance.now()
  scheduleFrame()
})
watch(() => props.controlling, (value, old) => { if (old && !value) { pressed.clear(); engaged.value = false } })
watch(() => props.connected, connected => { if (!connected) release(); scheduleFrame() })
watch(() => props.room.phase, () => { pressed.clear(); send() })
onMounted(() => {
  resize(); observer = new ResizeObserver(resize); if (canvas.value) observer.observe(canvas.value)
  themeObserver = new MutationObserver(() => { if (canvas.value) { ink = arenaInk(canvas.value); scheduleFrame() } })
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class'] })
  heartbeat = setInterval(() => { if (pressed.size && engaged.value && props.connected && props.room.phase === 'running') send() }, 100)
  window.addEventListener('blur', release)
  document.addEventListener('visibilitychange', visible)
})
onBeforeUnmount(() => {
  release(); cancelAnimationFrame(frame); clearInterval(heartbeat); observer?.disconnect(); themeObserver?.disconnect()
  window.removeEventListener('blur', release); document.removeEventListener('visibilitychange', visible)
})
</script>

<template>
  <div ref="arena" class="brawl-arena" tabindex="0" role="group" aria-label="大乱斗战斗场景。A D 或左右键移动，W 或上键跳跃，S 或下键在平台上下落、在地面下蹲，J 出拳，K 全向格挡，L 发射火焰波，Esc 释放键盘"
    :class="{ 'has-control': engaged && controlling }" @pointerdown.self="engage" @focus="claim" @blur="release" @keydown="key($event, true)" @keyup="key($event, false)">
    <canvas ref="canvas" :aria-label="mePlayer ? `战场：你的血量 ${mePlayer.hp}/100，体力 ${mePlayer.stamina}/3 格，剩余 ${mePlayer.lives} 条命` : '横向平台与火柴人战场'" @pointerdown="engage">实时战斗画面，请使用支持 Canvas 的浏览器。</canvas>
    <span class="visually-hidden" role="status">{{ emptyPress ? '体力不足' : '' }}</span>
    <div v-if="!connected" class="brawl-arena-notice" role="status"><span>连接中…</span></div>
    <div v-else-if="room.phase === 'countdown'" class="brawl-countdown" aria-live="polite">{{ countdown }}</div>
    <div v-else-if="room.phase === 'finished'" class="brawl-arena-notice brawl-result" role="status"><strong>{{ result }}</strong><span v-if="!mini">在下方开启下一局</span></div>
    <div v-else-if="menu" class="brawl-arena-notice"><button class="primary" @click.stop="engage">继续操控</button><span>对局仍在进行</span></div>
    <button v-else-if="!mini && room.phase === 'running' && !engaged && mePlayer && mePlayer.lives > 0" class="brawl-engage" @click.stop="engage">点击操控</button>
    <span v-if="room.phase === 'running' && mePlayer?.lives === 0" class="brawl-eliminated" role="status">已淘汰 · 观战中</span>
  </div>
</template>
