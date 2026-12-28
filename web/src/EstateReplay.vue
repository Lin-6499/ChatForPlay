<script setup lang="ts">
import { ref, watch } from 'vue'
import type { GameAPI } from './game-types'
import { phaseNames, type EstateView } from './estate-types'
import EstateBoard from './EstateBoard.vue'
const props = defineProps<{ api: GameAPI; id: number }>()
const frames = ref<{ version: number; round: number; phase: string; event_seq: number }[]>([])
const index = ref(0), selected = ref(0), snapshot = ref<EstateView | null>(null)
const busy = ref(false), error = ref(''), open = ref(false)
let generation = 0
async function loadFrames() {
  const gen = ++generation; busy.value = true; error.value = ''
  try {
    const data = await props.api<typeof frames.value>(`/v1/estate/matches/${props.id}/replay`)
    if (gen !== generation) return
    frames.value = data; index.value = Math.max(0, data.length - 1)
    await seek(index.value)
  } catch (e) { if (gen === generation) error.value = e instanceof Error ? e.message : '复盘读取失败' }
  finally { if (gen === generation) busy.value = false }
}
async function seek(n: number) {
  const frame = frames.value[n]; if (!frame) return
  const gen = ++generation; busy.value = true; error.value = ''
  try {
    const data = await props.api<EstateView>(`/v1/estate/matches/${props.id}/replay?version=${frame.version}`)
    if (gen !== generation) return
    snapshot.value = data; index.value = n
  } catch (e) { if (gen === generation) error.value = e instanceof Error ? e.message : '复盘读取失败' }
  finally { if (gen === generation) busy.value = false }
}
watch(open, v => { if (v) void loadFrames() })
watch(() => props.id, () => { generation++; open.value = false; snapshot.value = null; frames.value = [] })
</script>
<template>
  <section class="estate-replay" aria-label="只读对局复盘">
    <button class="secondary" :aria-expanded="open" @click="open = !open">{{ open ? '收起复盘' : '打开只读复盘' }}</button>
    <template v-if="open">
      <h2>历史复盘 · 不影响当前对局</h2>
      <p class="muted">从本次升级后的保存点开始记录；不含房间聊天或未抽牌堆。</p>
      <p v-if="error" class="estate-error" role="alert">{{ error }}<button class="text-button" @click="loadFrames">重读复盘</button></p>
      <div class="estate-replay-controls">
        <button class="secondary" :disabled="busy || index <= 0" @click="seek(index - 1)">上一步</button>
        <label>历史步骤<select aria-label="历史步骤" :value="index" :disabled="busy" @change="seek(Number(($event.target as HTMLSelectElement).value))"><option v-for="(f, i) in frames" :key="f.version" :value="i">版本{{ f.version }} · 第{{ f.round }}轮 · {{ phaseNames[f.phase] }}</option></select></label>
        <button class="secondary" :disabled="busy || index >= frames.length - 1" @click="seek(index + 1)">下一步</button>
        <button class="text-button" :disabled="busy" @click="loadFrames">读取最新保存点</button>
      </div>
      <p v-if="busy" role="status">正在读取历史…</p>
      <p v-else-if="!frames.length">此局暂时没有可复盘的保存点。</p>
      <template v-if="snapshot">
        <p class="estate-replay-state">历史版本{{ snapshot.game.version }} · {{ snapshot.game.events.at(-1)?.text }}</p>
        <div class="estate-replay-balances"><span v-for="p in snapshot.game.players" :key="p.id">{{ p.token + 1 }}号 {{ p.name }}：现金{{ p.cash }}</span></div>
        <div class="estate-board-scroll"><EstateBoard :view="snapshot" :selected="selected" :animate="false" @select="selected = $event"><div class="estate-detail"><h2>{{ snapshot.tiles[selected].name }}</h2><p>历史地主：{{ snapshot.game.players.find(p => p.id === snapshot?.game.properties[selected].owner)?.name || '银行 / 公共区域' }}</p><p>历史租金：{{ snapshot.rents[selected] }}</p></div></EstateBoard></div>
      </template>
    </template>
  </section>
</template>
