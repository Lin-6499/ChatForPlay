<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { EstateView } from './estate-types'
const props = defineProps<{ view: EstateView; me: number; enabled: boolean; seconds: number; requestError: string; unconfirmed: boolean; sending: boolean }>()
const emit = defineEmits<{ action: [fields: Record<string, unknown>]; retry: [] }>()
const open = ref(false), amount = ref(100), repay = ref(100), confirmBorrow = ref(false), mineOnly = ref(true)
const root = ref<HTMLElement>()
defineExpose({ show: async () => { open.value = true; await nextTick(); root.value?.scrollIntoView({ block: 'start' }) } })
const g = computed(() => props.view.game)
const player = computed(() => g.value.players.find(p => p.id === props.me))
const myTurn = computed(() => !!player.value && !player.value.bankrupt && g.value.players[g.value.current]?.id === props.me)
const loansEnabled = computed(() => g.value.ruleset === 'estate-v3')
const balance = computed(() => player.value?.loan?.status === 'active' ? player.value.loan.principal + player.value.loan.interest - player.value.loan.repaid : 0)
const canLoan = computed(() => loansEnabled.value && myTurn.value && g.value.phase === 'management')
const assets = computed(() => props.view.tiles.filter(t => g.value.properties[t.id].owner === props.me))
const entries = computed(() => (g.value.bank_ledger || []).filter(e => !mineOnly.value || e.user_id === props.me))
const income = computed(() => entries.value.reduce((n, e) => n + Math.max(0, -e.amount), 0))
const payout = computed(() => entries.value.reduce((n, e) => n + Math.max(0, e.amount), 0))
const impact = (id: number, action: 'sell' | 'mortgage') => {
  const list = action === 'sell' ? props.view.quotes[id].sell_rents : props.view.quotes[id].mortgage_rents
  return list.map(c => `${props.view.tiles[c.tile].name}租金 ${c.before} → ${c.after}`).join('；') || '租金无变化'
}
watch(amount, () => { confirmBorrow.value = false })
watch(() => g.value.phase, () => { confirmBorrow.value = false })
watch(() => g.value.id, () => { open.value = false; confirmBorrow.value = false; mineOnly.value = true })
function bankAction(action: string, tile?: number) { emit('action', { action, ...(tile === undefined ? {} : { tile }) }) }
</script>
<template>
  <section ref="root" class="estate-bank" aria-label="银行服务">
    <button class="secondary" :aria-expanded="open" @click="open = !open">{{ open ? '收起银行' : '银行 · 贷款与抵押' }}</button>
    <template v-if="open">
      <h2>城市银行</h2>
      <div v-if="!sending && (unconfirmed || requestError)" class="estate-error estate-bank-recovery" role="alert">
        <span>{{ requestError || '有一笔操作结果待确认，后续操作暂不可用；请用原请求重试。' }}</span>
        <button class="secondary" @click="emit('retry')">{{ unconfirmed ? '重试原请求' : '重新读取' }}</button>
      </div>
      <p v-if="sending" role="status">正在提交操作，请稍候…</p>
      <p v-if="g.deadline" class="estate-warning">当前阶段剩余 {{ seconds }} 秒 · 打开银行不会暂停回合</p>
      <p class="muted">本局虚拟货币 · 系统银行不限资金，无存款利息。玩家之间的租金和交易不算银行收支。</p>
      <section class="estate-bank-loan" aria-label="贷款服务">
        <h3>{{ player ? '我的贷款' : '贷款规则 · 观战只读' }}</h3>
        <p v-if="player">可用现金 <strong>{{ player.cash }}</strong> · 未还贷款 <strong>{{ balance }}</strong></p>
        <p v-if="!loansEnabled" class="muted">旧版房间不启用贷款，地产抵押与赎回仍可使用。新建银行规则房间可借款。</p>
        <p v-else class="muted">每人每局一次，100–500（100的倍数）；固定利息10%，不复利。借款后第3个个人回合开始时到期，提前还款也按约定利息计算。未还欠款会从净资产扣除。</p>
        <template v-if="player?.loan">
          <p>本金 {{ player.loan.principal }} · 固定利息 {{ player.loan.interest }} · 已还 {{ player.loan.repaid }}</p>
          <p>{{ player.loan.status === 'repaid' ? '已结清，本局不能再次借款。' : player.loan.status === 'written_off' ? '破产已核销，本局不能再次借款。' : `第${player.loan.due_turn}个个人回合开始到期，当前已到第${player.turns}个。` }}</p>
          <p v-if="g.phase === 'finished' && balance" class="muted">对局已结束：剩余本息已从净资产扣除，不再继续执行回合扣款。</p>
          <form v-if="balance && canLoan" class="estate-bank-form" @submit.prevent="emit('action', { action: 'repay', amount: repay })">
            <label>本次还款<input v-model.number="repay" type="number" min="1" :max="Math.min(balance, player.cash)" required /></label>
            <button class="secondary" type="button" @click="repay = Math.min(balance, player.cash)">填入可还金额</button>
            <button class="primary" :disabled="!enabled || !Number.isInteger(repay) || repay < 1 || repay > balance || repay > player.cash">确认还款 · {{ repay }}</button>
          </form>
          <p v-if="g.debt_kind === 'loan' && myTurn" class="estate-warning">贷款已到期，请在偿债阶段拆建或抵押；凑够后自动偿还，再继续本回合。</p>
        </template>
        <form v-else-if="canLoan" class="estate-bank-form" @submit.prevent="confirmBorrow ? emit('action', { action: 'borrow', amount }) : (confirmBorrow = true)">
          <label>借款金额<select v-model.number="amount" aria-label="借款金额"><option v-for="n in [100, 200, 300, 400, 500]" :key="n" :value="n">{{ n }}</option></select></label>
          <p>到账 {{ amount }} · 固定利息 {{ amount / 10 }} · 合计应还 <strong>{{ amount + amount / 10 }}</strong><br>第{{ (player?.turns || 0) + 3 }}个个人回合开始扣还。</p>
          <p v-if="confirmBorrow" class="estate-warning">请确认：此笔占用本局唯一一次贷款机会；到期无力偿还会清算资产，仍不足则破产。</p>
          <button class="primary" :disabled="!enabled">{{ confirmBorrow ? `确认借款${amount}，应还${amount + amount / 10}` : '查看借款确认' }}</button>
        </form>
        <p v-else-if="loansEnabled && player && !player.loan" class="muted">轮到你且处于掷骰前管理阶段时可申请贷款；偿债阶段不能临时借款。</p>
      </section>
      <section v-if="player" class="estate-bank-assets" aria-label="我的抵押资产">
        <h3>我的抵押与建筑</h3><p class="muted">掷骰前可管理；偿债时只可拆建、抵押。抵押地产不收租，可能使同组加成失效。</p>
        <p v-if="!assets.length">尚无可管理地产。</p>
        <article v-for="t in assets" :key="t.id">
          <h4>{{ t.name }} · {{ g.properties[t.id].mortgaged ? '已抵押' : `${g.properties[t.id].level}级` }}</h4>
          <template v-if="g.properties[t.id].level > 1">
            <p>拆一级回收 {{ view.quotes[t.id].sell_income }} · {{ impact(t.id, 'sell') }}</p>
            <button class="secondary" :disabled="!enabled || !myTurn || !['management', 'debt'].includes(g.phase)" @click="bankAction('sell', t.id)">拆除一级建筑</button>
          </template>
          <template v-else-if="!g.properties[t.id].mortgaged">
            <p>抵押可得 {{ view.quotes[t.id].mortgage_income }} · {{ impact(t.id, 'mortgage') }}</p>
            <button class="secondary" :disabled="!enabled || !myTurn || !['management', 'debt'].includes(g.phase)" @click="bankAction('mortgage', t.id)">抵押 {{ t.name }} · {{ view.quotes[t.id].mortgage_income }}</button>
          </template>
          <template v-else>
            <p>赎回需付 {{ view.quotes[t.id].redeem_cost }}，含抵押本金10%手续费。</p>
            <button class="secondary" :disabled="!enabled || !myTurn || g.phase !== 'management' || player.cash < view.quotes[t.id].redeem_cost" @click="bankAction('redeem', t.id)">赎回 {{ t.name }} · {{ view.quotes[t.id].redeem_cost }}</button>
          </template>
        </article>
      </section>
      <section class="estate-bank-ledger" aria-label="银行往来明细">
        <h3>银行往来明细</h3>
        <label v-if="player" class="estate-check-label"><input v-model="mineOnly" type="checkbox" />只看我的银行往来</label>
        <button v-else class="text-button" @click="mineOnly = false">查看全局银行往来</button>
        <p class="muted">当前筛选：银行收到 {{ income }} · 银行支付 {{ payout }}。仅记录本功能更新后的往来，不代表银行余额。</p>
        <p class="muted">明细正数为玩家到账，负数为玩家向银行付款；欠款变化另列。</p>
        <p v-if="!entries.length">暂无银行往来记录。</p>
        <ol><li v-for="e in [...entries].reverse()" :key="e.seq"><span>{{ new Date(e.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }} · {{ g.players.find(p => p.id === e.user_id)?.name }} · {{ e.kind }}</span><strong>{{ e.amount >= 0 ? '+' : '' }}{{ e.amount }}</strong><small v-if="e.loan_delta">欠款变化 {{ e.loan_delta > 0 ? '+' : '' }}{{ e.loan_delta }}</small></li></ol>
      </section>
    </template>
  </section>
</template>
