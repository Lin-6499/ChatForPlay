<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { EstateGame } from './estate-types'

const props = defineProps<{ game: EstateGame; now: number }>()
const names = ['街区节庆', '商业奖励', '交通补贴', '社区返利', '市政维修', '临时账单', '设施维护', '市场回暖', '商务出行', '城市漫步', '临时检查', '租金保障']
const title = computed(() => props.game.last_card.split('：')[0])
const effect = computed(() => props.game.last_card.split('：').slice(1).join('：'))
const stage = computed(() => props.now < (props.game.chance_start_at || 0) ? 'arriving' : props.now < (props.game.chance_reveal_at || 0) ? 'spinning' : 'revealed')
const seconds = computed(() => Math.max(0, Math.ceil((props.game.deadline - props.now) / 1000)))
const target = computed(() => Math.max(0, names.indexOf(title.value)))
// Three full deck passes settle on the authoritative event, never a local draw.
const strip = computed(() => [...names, ...names, ...names, ...names])
const elapsed = computed(() => Math.max(0, props.now - (props.game.chance_start_at || 0)))
const initialElapsed = ref(0)
watch(() => `${props.game.id}:${props.game.chance_start_at}:${stage.value}`, () => {
  if (stage.value === 'spinning') initialElapsed.value = elapsed.value
}, { immediate: true })
</script>

<template>
  <section class="estate-chance" :data-stage="stage" aria-label="机会事件抽奖">
    <h3>{{ stage === 'arriving' ? '即将抽取机会事件' : stage === 'spinning' ? '机会事件 · 抽取中' : '抽中机会事件' }}</h3>
    <p class="estate-chance-player">{{ game.players[game.current]?.name }}的机会牌</p>
    <div class="estate-chance-window" aria-hidden="true">
      <div v-if="stage !== 'arriving'" :key="`${game.id}-${game.chance_start_at}`" class="estate-chance-strip"
        :class="{ spinning: stage === 'spinning' }"
        :style="{ '--reel-stop': `${-(24 + target) * 52}px`, '--reel-delay': `${-initialElapsed}ms` }">
        <div v-for="(name, i) in strip" :key="i">{{ name }}</div>
      </div>
      <div v-else class="estate-chance-wait">等待棋子抵达</div>
    </div>
    <div class="estate-chance-result" role="status" aria-live="polite" aria-atomic="true">
      <template v-if="stage === 'revealed'"><strong>{{ title }}</strong><p>{{ effect }}</p></template>
      <p v-else>{{ stage === 'arriving' ? '抵达机会格后开始抽取。' : '事件滚动中，停稳后揭晓结果。' }}</p>
    </div>
    <p class="estate-chance-timing">{{ stage === 'revealed' ? seconds > 0 ? `结果展示 · ${seconds} 秒后结算` : '正在结算事件…' : '抽取期间不会进入下一位玩家回合' }}</p>
  </section>
</template>
