<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
const props = defineProps<{ selected: number; phase: string; boardOnly?: boolean }>()
const fontPercent = ref(120)
try {
  const saved = Number(localStorage.getItem('linchat-estate-board-font'))
  if ([100, 120, 140, 160].includes(saved)) fontPercent.value = saved
} catch {}
function changeFont(delta: number) {
  fontPercent.value = Math.max(100, Math.min(160, fontPercent.value + delta))
  try { localStorage.setItem('linchat-estate-board-font', String(fontPercent.value)) } catch {}
  void nextTick(measure)
}
const tab = ref<'actions' | 'details'>('actions')
const inline = ref<HTMLElement>()
const content = ref<HTMLElement>()
const dialogContent = ref<HTMLElement>()
const dialog = ref<HTMLDialogElement>()
const expanded = ref(false), overflow = ref(false)
let observer: ResizeObserver | undefined
function measure() {
  if (!expanded.value && inline.value && content.value) overflow.value = content.value.offsetHeight > inline.value.clientHeight + 1
}
async function expand() {
  expanded.value = true
  await nextTick()
  dialog.value?.showModal()
}
function close() { dialog.value?.close(); expanded.value = false; void nextTick(measure) }
watch(() => props.selected, () => { tab.value = 'details' })
watch(() => props.phase, () => { tab.value = 'actions' })
watch(tab, () => { void nextTick(measure) })
onMounted(async () => {
  await nextTick()
  observer = new ResizeObserver(measure)
  if (inline.value) observer.observe(inline.value)
  if (content.value) observer.observe(content.value)
  measure()
})
onBeforeUnmount(() => { observer?.disconnect(); dialog.value?.close() })
</script>
<template>
  <div class="estate-center" :style="{ '--estate-type-scale': fontPercent / 100 }">
    <nav class="estate-center-tabs" aria-label="棋盘中央内容">
      <button :aria-pressed="tab === 'actions'" @click="tab = 'actions'">回合操作</button>
      <button :aria-pressed="tab === 'details'" @click="tab = 'details'">地块详情</button>
      <button class="text-button" @click="expand">展开内容</button>
    </nav>
    <div v-if="boardOnly" class="estate-font-tools" role="group" aria-label="中央文字大小">
      <span>字号</span>
      <button class="secondary" aria-label="缩小中央文字" :disabled="fontPercent <= 100" @click="changeFont(-20)">A−</button>
      <output aria-label="当前中央字号">{{ fontPercent }}%</output>
      <button class="secondary" aria-label="放大中央文字" :disabled="fontPercent >= 160" @click="changeFont(20)">A+</button>
    </div>
    <div ref="inline" class="estate-center-inline">
      <Teleport v-if="inline && dialogContent" :to="expanded ? dialogContent : inline">
        <div ref="content" class="estate-center-content" :class="{ 'needs-expansion': overflow && !expanded }" :inert="overflow && !expanded">
          <div v-show="tab === 'actions'"><slot name="actions" /></div>
          <div v-show="tab === 'details'" class="estate-center-details"><slot /></div>
        </div>
      </Teleport>
      <div v-if="overflow && !expanded" class="estate-center-overflow">
        <p>内容较多，请展开查看和操作。</p>
        <button class="primary" @click="expand">展开{{ tab === 'actions' ? '回合操作' : '地块详情' }}</button>
      </div>
    </div>
    <dialog ref="dialog" class="estate-center-dialog" aria-label="棋盘操作详情" @close="expanded = false; nextTick(measure)">
      <header><h2>{{ tab === 'actions' ? '回合操作' : '地块详情' }}</h2><button class="secondary" @click="close">关闭</button></header>
      <div ref="dialogContent"></div>
    </dialog>
  </div>
</template>
