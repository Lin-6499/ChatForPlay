<script setup lang="ts">
import { onMounted, ref } from 'vue'
import type { GameAPI } from './game-types'
const props = defineProps<{ api: GameAPI }>()
const emit = defineEmits<{ enter: [id: number] }>()
const records = ref<{ played: number; wins: number; limit: number; matches: { id: number; title: string; rank: number; total: number; bankrupt: boolean; players: number }[] } | null>(null)
const error = ref(''), busy = ref(false)
async function load() {
  busy.value = true; error.value = ''
  try { records.value = await props.api('/v1/estate/records') }
  catch (e) { error.value = e instanceof Error ? e.message : '战绩读取失败' }
  finally { busy.value = false }
}
onMounted(load)
</script>
<template>
  <section class="estate-records" aria-label="我的战绩">
    <h2>我的战绩</h2>
    <p v-if="error" class="estate-error" role="alert">{{ error }}</p>
    <p v-if="busy" role="status">正在读取战绩…</p>
    <template v-if="records"><p class="muted">最近{{ records.limit }}场以内已完成对局：{{ records.played }}场 · 第一名{{ records.wins }}次（含并列）</p>
      <p v-if="!records.matches.length">尚无已完成对局。玩完一局后会显示结果。</p>
      <button v-for="m in records.matches" :key="m.id" class="estate-room-row" @click="emit('enter', m.id)"><span><strong>{{ m.title }}</strong><small>{{ m.players }}人 · 第{{ m.rank }}名{{ m.bankrupt ? ' · 破产' : '' }} · 净资产{{ m.total }}</small></span><span>查看 / 复盘</span></button>
    </template>
    <button class="text-button" :disabled="busy" @click="load">刷新战绩</button>
  </section>
</template>
