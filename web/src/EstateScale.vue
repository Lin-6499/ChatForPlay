<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
const props = defineProps<{ boardOnly?: boolean }>()
defineEmits<{ popout: [] }>()

const viewport = ref<HTMLElement>()
const stage = ref<HTMLElement>()
const mode = ref<'fit' | 'manual'>('fit')
const manual = ref(100)
const minimum = computed(() => props.boardOnly ? 50 : 80)
const compact = ref(false)
const focusOverride = ref<boolean | null>(null)
const focused = computed(() => props.boardOnly || (focusOverride.value ?? compact.value))
const width = computed(() => props.boardOnly ? 784 : focused.value ? 824 : 1320)
const height = ref(900)
const availableWidth = ref(1320)
const availableHeight = ref(900)
const scale = computed(() => mode.value === 'fit'
  ? Math.max(minimum.value / 100, Math.min(1, availableWidth.value / width.value, availableHeight.value / height.value))
  : manual.value / 100)
const percent = computed(() => Math.round(scale.value * 100))
let observer: ResizeObserver | undefined
function resize() {
  const el = viewport.value, content = stage.value
  const shell = el?.closest<HTMLElement>('.estate-shell')
  if (!el || !content || !shell) return
  const workspace = shell.closest<HTMLElement>('.workspace')
  // Use the stable workspace size, not the shell which grows when navigation
  // is hidden. This prevents focus mode oscillating around the breakpoint.
  compact.value = (workspace?.clientWidth || shell.clientWidth) < 1130 || (workspace?.clientHeight || shell.clientHeight) < 850
  availableWidth.value = Math.max(1, el.clientWidth - 2)
  availableHeight.value = Math.max(240, shell.clientHeight -
    (el.getBoundingClientRect().top - shell.getBoundingClientRect().top + shell.scrollTop) - 16)
  height.value = content.offsetHeight || 900
}
function adjust(delta: number) {
  manual.value = Math.max(minimum.value, Math.min(150, percent.value + delta))
  mode.value = 'manual'
}
function selectScale(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  if (value === 'fit') mode.value = 'fit'
  else { manual.value = Math.max(minimum.value, Math.min(150, Number(value))); mode.value = 'manual' }
}
onMounted(() => {
  observer = new ResizeObserver(resize)
  for (const el of [viewport.value, stage.value, viewport.value?.closest('.estate-shell'), viewport.value?.closest('.workspace'), viewport.value?.previousElementSibling]) {
    if (el) observer.observe(el)
  }
  resize()
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <section class="estate-scale" :class="{ 'is-focused': focused, 'is-small-board': boardOnly && scale < 0.75 }" aria-label="游戏缩放">
    <div v-if="!boardOnly" class="estate-scale-tools">
      <span>{{ focused ? '地产大亨' : '游戏缩放' }}</span>
      <button class="secondary" aria-label="缩小游戏界面" :disabled="percent <= minimum" @click="adjust(-10)">−</button>
      <select aria-label="游戏缩放比例" :value="mode === 'fit' ? 'fit' : String(manual)" @change="selectScale">
        <option value="fit">自动适应</option>
        <option v-if="mode === 'manual' && ![80, 90, 100, 125, 150].includes(manual)" :value="manual">{{ manual }}%</option>
        <option v-for="n in [80, 90, 100, 125, 150]" :key="n" :value="n">{{ n }}%</option>
      </select>
      <button class="secondary" aria-label="放大游戏界面" :disabled="mode === 'manual' && manual >= 150" @click="adjust(10)">+</button>
      <output aria-label="当前缩放比例">{{ percent }}%</output>
      <button class="text-button" @click="mode = 'fit'; focusOverride = null">适应窗口</button>
      <button class="text-button" :aria-pressed="focused" @click="focusOverride = !focused">{{ focused ? '完整界面' : '专注棋盘' }}</button>
      <button class="text-button" @click="$emit('popout')">独立棋盘窗口</button>
      <small v-if="percent === minimum">已到最小比例，可滚动查看</small>
    </div>
    <div ref="viewport" class="estate-scale-viewport" tabindex="0" aria-label="游戏画布，可滚动查看" :style="{ maxHeight: `${availableHeight}px` }">
      <div class="estate-scale-space" :style="{ width: `${width * scale}px`, height: `${height * scale}px` }">
        <div ref="stage" class="estate-scale-stage" :style="{ width: `${width}px`, transform: `scale(${scale})`, '--estate-render-scale': scale }"><slot /></div>
      </div>
    </div>
  </section>
</template>
