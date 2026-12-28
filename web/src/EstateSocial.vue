<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { EstateView } from './estate-types'
const props = defineProps<{ view: EstateView; me: number; enabled: boolean }>()
const emit = defineEmits<{ action: [fields: Record<string, unknown>] }>()
const open = ref(false), to = ref(0), give = ref<number[]>([]), take = ref<number[]>([])
const giveCash = ref(0), takeCash = ref(0), bid = ref(10)
const g = computed(() => props.view.game)
const mine = computed(() => g.value.players.find(p => p.id === props.me))
const targets = computed(() => g.value.players.filter(p => p.id !== props.me && !p.bankrupt))
const canOffer = computed(() => ['estate-v2', 'estate-v3'].includes(g.value.ruleset) && g.value.phase === 'management' && g.value.players[g.value.current].id === props.me && !g.value.trade_used)
const available = (id: number) => props.view.tiles.filter(t => {
  const p = g.value.properties[t.id]; return p.owner === id && p.level === 1 && !p.mortgaged
})
const playerName = (id: number) => g.value.players.find(p => p.id === id)?.name
const tileNames = (ids: number[] | null) => ids?.map(id => props.view.tiles[id].name).join('、') || '无地产'
watch(to, () => { take.value = [] })
watch(() => g.value.id, () => { open.value = false; to.value = 0; give.value = []; take.value = []; giveCash.value = takeCash.value = 0 })
watch(() => g.value.auction?.bid, n => { bid.value = (n || 0) + 10 }, { immediate: true })
function offer() { emit('action', { action: 'trade_offer', to: to.value, give_tiles: give.value, take_tiles: take.value, give_cash: giveCash.value, take_cash: takeCash.value }) }
</script>
<template>
  <section v-if="['estate-v2', 'estate-v3'].includes(g.ruleset)" class="estate-social-actions" aria-label="交易与拍卖">
    <template v-if="g.auction">
      <h3>拍卖 · {{ view.tiles[g.auction.tile].name }}</h3>
      <p>当前最高 {{ g.auction.bid }} · {{ g.auction.bidder ? playerName(g.auction.bidder) : '暂无出价' }}</p>
      <p class="muted">固定20秒，到期最高价成交；每次至少加10。出价不可撤回，未成交前不扣款。</p>
      <form v-if="mine && !mine.bankrupt" @submit.prevent="emit('action', { action: 'bid', amount: bid })">
        <label>我的出价<input v-model.number="bid" type="number" :min="g.auction.bid + 10" :max="mine.cash" required /></label>
        <button class="primary" :disabled="!enabled || !Number.isInteger(bid) || bid < g.auction.bid + 10 || bid > mine.cash">确认出价 · {{ bid }}</button>
        <small>可用现金 {{ mine.cash }}；当前领先者仍需再次加10才能提高出价。</small>
      </form>
      <p v-else class="muted">只读观看竞价，不能代替玩家出价。</p>
    </template>
    <template v-else-if="g.trade">
      <h3>交易提议</h3>
      <p><strong>{{ playerName(g.trade.from) }}提供</strong><br>{{ tileNames(g.trade.give_tiles) }}；现金 {{ g.trade.give_cash }}</p>
      <p><strong>{{ playerName(g.trade.to) }}提供</strong><br>{{ tileNames(g.trade.take_tiles) }}；现金 {{ g.trade.take_cash }}</p>
      <p class="muted">接受后资产立即交换；拒绝、撤回或到期均不转移资产。原掷骰计时不会延长。</p>
      <template v-if="g.trade.to === me">
        <button class="primary" :disabled="!enabled" @click="emit('action', { action: 'trade_accept' })">确认接受交易</button>
        <button class="secondary" :disabled="!enabled" @click="emit('action', { action: 'trade_decline' })">拒绝交易</button>
      </template>
      <button v-else-if="g.trade.from === me" class="secondary" :disabled="!enabled" @click="emit('action', { action: 'trade_cancel' })">撤回交易</button>
      <p v-else class="muted">等待接收方决定。</p>
    </template>
    <template v-else-if="canOffer">
      <button class="secondary" :aria-expanded="open" @click="open = !open">{{ open ? '收起交易表单' : '发起玩家交易' }}</button>
      <form v-if="open" class="estate-trade-form" @submit.prevent="offer">
        <label>交易对象<select v-model.number="to" required><option :value="0" disabled>选择玩家</option><option v-for="p in targets" :key="p.id" :value="p.id">{{ p.token + 1 }}号 {{ p.name }}</option></select></label>
        <fieldset><legend>我提供的地产</legend><p v-if="!available(me).length" class="muted">无可交易地产</p><label v-for="t in available(me)" :key="t.id" class="estate-check-label"><input v-model="give" type="checkbox" :value="t.id" />{{ t.name }}</label></fieldset>
        <label>我支付的现金<input v-model.number="giveCash" type="number" min="0" :max="mine?.cash || 0" required /></label>
        <fieldset><legend>希望对方提供的地产</legend><p v-if="!available(to).length" class="muted">无可交易地产</p><label v-for="t in available(to)" :key="t.id" class="estate-check-label"><input v-model="take" type="checkbox" :value="t.id" />{{ t.name }}</label></fieldset>
        <label>希望对方支付的现金<input v-model.number="takeCash" type="number" min="0" :max="g.players.find(p => p.id === to)?.cash || 0" required /></label>
        <p class="muted">仅限未升级、未抵押地产。每回合一次，20秒内确认，不延长掷骰期限。</p>
        <button class="primary" :disabled="!enabled || !to || !(give.length || take.length || giveCash || takeCash)">发送交易提议</button>
      </form>
    </template>
  </section>
</template>
