<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { BASE_SCORE } from '../game/core/rules/rules'
import { DISCLAIMER_SECTIONS, DISCLAIMER_TITLE } from '../content/disclaimer'
import { congyangRules, gameRules } from '../content/gameRules'
import { DEFAULT_RULE_VARIANT, type RuleVariant } from '../game/core/rules/ruleVariants'
import TableControlIcon from './table/TableControlIcon.vue'

const props = defineProps<{ open: boolean; variant?: RuleVariant }>()
defineEmits(['close'])

const fullRulesDialog = ref<HTMLDialogElement | null>(null)
const fullRulesOpen = ref(false)
const fullRulesId = useId()
const chapters = computed(() => gameRules[props.variant ?? DEFAULT_RULE_VARIANT] ?? congyangRules)

function openFullRules() {
  const dialog = fullRulesDialog.value
  if (!dialog || dialog.open) return
  dialog.showModal()
  fullRulesOpen.value = true
}

watch(() => props.open, (open) => {
  if (!open) fullRulesOpen.value = false
})

const legacyPaymentExamples: Array<{
  title: string
  winner: string
  payments: Array<{ payer: string; amount: number; each?: boolean }>
  total: number
  note?: string
}> = [
  { title: '庄家自摸', winner: '庄家',
    payments: [{ payer: '三位闲家', amount: 400, each: true }], total: 1200 },
  { title: '闲家自摸', winner: '胡牌闲家',
    payments: [{ payer: '庄家', amount: 400 }, { payer: '其余两位闲家', amount: 200, each: true }], total: 800 },
  { title: '捉跑风（跑风者包赔）', winner: '胡牌闲家',
    payments: [{ payer: '跑风者（独自包赔三家之和）', amount: 800 }], total: 800,
    note: '以闲家自摸平胡为例：其余两家不付，由跑风者一人承担原本三家应付的全部积分。' },
  { title: '特殊天地胡（不计庄家）', winner: '胡家',
    payments: [{ payer: '另外三家（不分庄闲）', amount: 1000, each: true }], total: 3000,
    note: '天胡：庄家起手 14 张直接胡牌，三位闲家各付 1000。固定 10 番，不叠加平胡、自摸或庄家翻倍。' },
]

const rules = computed(() => {
  return [
    ['多端兼容', '电脑端：鼠标单击出牌、移动端：手机双击出牌或上滑出牌'],
    ['翻钻癞子', '骰子翻出指示牌，其同序下一张为钻牌（万能牌），可代替任意牌完成对子、刻子或顺子。'],
    ['只碰不吃', '可以碰牌、明杠、暗杠，不能吃牌、不能加杠（碰过的牌不能再加杠）；东南西北风不可成顺也不可风杠放倒。第 1 个杠不补牌（先打一张），第 2 个及以后的杠视同发财从牌尾补摸一张。杠牌不即时收分，胡牌时明杠每次最终得分 +1 倍、暗杠每次 +2 倍。操作优先级：胡 > 杠 > 碰 > 过。'],
    ['红中替代', '红中是本局替代牌（非真钻时），可当作本局钻牌面参与成牌。'],
    ['发财摸尾', '发财（非钻牌时）既可留在手里或正常打出进牌河，也可在己方回合点击「发财」按钮将其放置在手牌旁边，并从牌墙尾部（与正常摸牌方向相反）补摸一张。'],
    ['带杠掷色子', '手上有 1 个或多个杠（唯一暗杠可先留手里拆打，发动时强制放倒）且摸牌后只差一张即可胡牌时，可发动「掷色子」：剩余物理牌堆 >12 墩投 2 颗，否则投 1 颗（未投到有牌的墩则失败并继续正常出牌）。按点数从牌尾数墩翻出 1 张牌（数到钻墩则翻钻牌底张），能胡立刻结算并整体 ×4（与杠倍率叠加）；不能胡则自动打出并进入全自动摸打直至胡牌（同样整体 ×4，期间不补发财、不开杠，别家不能碰杠）。牌墙剩 4 墩（7-8 张）即流局。'],
    ['直杠', '满足「掷色子」条件且手牌听所有牌（听任意）时，同时显示「掷色子」与「直杠」按键；选择「直杠」无需掷色子直接特殊胜利，按平胡自摸 ×8 结算（叠加庄家与明/暗杠加倍）。'],
    ['胡牌牌型', '平胡、七对子、十三烂、七星十三烂、十三幺等特殊牌型按完整副露与胡牌张重新判型。'],
    ['胡牌来源', '仅支持自摸胡（含跑风成功、掷色子翻牌胡、直杠特殊胜利），不支持点炮胡与抢杠胡；池州麻将不额外计杠上开花，发财补尾自摸按普通自摸计。'],
    ['面子规则', '钻牌可补缺张、做将；红中按替代牌参与判定；发财作为钻牌时可按普通牌面/钻牌参与；字牌（东南西北中发白）仅可作刻子或将牌，不可成顺。'],
    ['跑风规则', '完成 3+3+3+3+2 标准牌型且将牌对子含真钻牌（红中非钻时不计）时，可将对子亮出放手牌前发动跑风并轮转一圈。轮转中他家可碰杠但跑风者不可；轮回跑风者则成功（双倍结算）；期间他家自摸/掷色子/直杠胡为「捉」，由跑风者一人包赔三家总分给捉胡者；摸空流局时跑风者视为听牌。'],
    ['收付方式', '每次自摸胡牌，另外三家分别向胡家付款（庄家应付或应收双倍）；若触发「捉跑风」，则由跑风者独自包赔三家应付总分。'],
    ['起始分数', '每位玩家起始 2000 分，基础结算单位 100；单机与联机均为无限局，允许负分继续累计，每局结算后可随时点击「结束本场」查看最终排名（联机由房主结束）。'],
  ]
})

const panelTitle = computed(() => '池州麻将玩法')
const baseNote = computed(() => `基础分 ${BASE_SCORE} 分 · 番数×底分，按身份收付`)
</script>

<template>
  <Transition name="panel">
    <aside v-if="open" class="rules-panel">
      <header>
        <div>
          <h2>{{ panelTitle }}</h2>
        </div>
        <button type="button" aria-label="关闭规则" @click="$emit('close')">×</button>
      </header>
      <button type="button" class="rules-source-trigger" aria-haspopup="dialog" :aria-controls="fullRulesId" @click="openFullRules">
        查看完整规则
      </button>
      <div class="rule-list">
        <article v-for="(rule, index) in rules" :key="rule[0]">
          <b>{{ String(index + 1).padStart(2, '0') }}</b>
          <div>
            <h3>{{ rule[0] }}</h3><p>{{ rule[1] }}</p>
            <section v-if="rule[0] === '收付方式'" class="legacy-payment-examples" aria-label="平胡分数流向">
              <p class="legacy-payment-intro">以下以平胡 1 番、无杠、底分 100 分为例；若胡牌者本局开杠，按明杠每次 +1 倍、暗杠每次 +2 倍叠加最终得分（不额外计杠上开花）。其他普通牌型按基础番数同比增加；天胡按第 4 例平收。</p>
              <ol>
                <li v-for="example in legacyPaymentExamples" :key="example.title">
                  <h4>{{ example.title }}</h4>
                  <p v-for="payment in example.payments" :key="payment.payer" class="legacy-payment-flow">
                    {{ payment.payer }} → {{ example.winner }}：<strong>{{ payment.each ? '各' : '' }}{{ payment.amount }}分</strong>
                  </p>
                  <p class="legacy-payment-total">{{ example.winner }}合计收入：+{{ example.total }}分</p>
                  <p v-if="example.note" class="legacy-payment-note">{{ example.note }}</p>
                </li>
              </ol>
            </section>
          </div>
        </article>
      </div>
      <div class="rule-note">{{ baseNote }}</div>
      <section class="disclaimer-block" aria-label="用户声明">
        <h3>{{ DISCLAIMER_TITLE }}</h3>
        <template v-for="(section, index) in DISCLAIMER_SECTIONS" :key="index">
          <h4 v-if="section.title">{{ section.title }}</h4>
          <p v-if="section.body">{{ section.body }}</p>
          <ol v-if="section.list?.length">
            <li v-for="(item, itemIndex) in section.list" :key="itemIndex">{{ item }}</li>
          </ol>
        </template>
      </section>
    </aside>
  </Transition>

  <dialog v-if="open" :id="fullRulesId" ref="fullRulesDialog" class="rules-source-dialog"
    :aria-labelledby="`${fullRulesId}-title`" @close="fullRulesOpen = false" @click.self="fullRulesDialog?.close()">
    <header class="rules-source-header">
      <h2 :id="`${fullRulesId}-title`">{{ panelTitle }} · 完整规则</h2>
      <button type="button" aria-label="关闭完整规则" autofocus @click="fullRulesDialog?.close()">
        <TableControlIcon name="close" />
      </button>
    </header>
    <div v-if="fullRulesOpen" class="rules-source-scroll" role="region" aria-label="规则正文" tabindex="0">
      <section v-for="chapter in chapters" :key="chapter.title">
        <h3>{{ chapter.title }}</h3>
        <p v-for="paragraph in chapter.paragraphs" :key="paragraph">{{ paragraph }}</p>
        <div v-if="chapter.table" class="rules-source-table">
          <table :aria-label="chapter.title">
            <thead><tr><th v-for="heading in chapter.table.headings" :key="heading" scope="col">{{ heading }}</th></tr></thead>
            <tbody>
              <tr v-for="row in chapter.table.rows" :key="row[0]">
                <td v-for="(cell, index) in row" :key="index">{{ cell }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  </dialog>
</template>

<style scoped>
.rules-source-trigger {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  min-height: var(--control-hit-target);
  margin-bottom: 14px;
  padding: 9px 14px;
  border: 1px solid var(--theme-badge-border, var(--theme-border));
  border-radius: 10px;
  background: var(--theme-badge-bg, var(--theme-panel));
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, .1), 0 6px 16px rgba(0, 0, 0, .24);
  color: var(--theme-accent-text);
  text-align: left;
  font-weight: 800;
  letter-spacing: .06em;
  cursor: pointer;
  transition: border-color .16s ease, background .16s ease, transform .16s ease;
}
.rules-source-trigger::after {
  content: "›";
  font-size: 18px;
  line-height: 1;
  opacity: .82;
}
.rules-source-trigger:hover {
  border-color: var(--theme-accent);
  background: color-mix(in oklab, var(--theme-accent) 14%, var(--theme-panel-elevated));
  transform: translateY(-1px);
}
.rules-source-dialog {
  position: fixed;
  inset: var(--safe-top) var(--safe-right) var(--safe-bottom) var(--safe-left);
  width: min(880px, calc(100vw - var(--safe-left) - var(--safe-right) - 24px));
  height: min(760px, calc(100dvh - var(--safe-top) - var(--safe-bottom) - 24px));
  max-width: none;
  max-height: none;
  margin: auto;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--theme-border-strong, var(--theme-border));
  border-radius: 15px;
  background: var(--theme-panel-glass, var(--theme-panel));
  color: var(--theme-text);
  color-scheme: dark;
  box-shadow: var(--theme-card-shadow, 0 22px 64px #000a);
}
.rules-source-dialog[open] { display: flex; flex-direction: column; }
.rules-source-dialog::backdrop { background: rgba(2, 8, 6, .78); backdrop-filter: blur(5px); }
.rules-source-header {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 14px 8px 20px;
  border-bottom: 1px solid var(--theme-border-subtle, var(--theme-border));
  background: color-mix(in oklab, var(--theme-panel-elevated) 92%, var(--theme-panel));
}
.rules-source-header h2 { margin: 0; color: var(--theme-text); font-size: 17px; letter-spacing: .08em; line-height: 1.3; }
.rules-source-header button {
  display: grid;
  place-items: center;
  flex: none;
  width: var(--control-hit-target);
  height: var(--control-hit-target);
  padding: 0;
  border: 1px solid var(--theme-border-subtle, var(--theme-border));
  border-radius: 9px;
  background: var(--theme-panel);
  color: var(--theme-text);
  cursor: pointer;
  transition: border-color .16s ease, background .16s ease;
}
.rules-source-header button:hover {
  border-color: var(--theme-accent);
  background: var(--theme-panel-elevated);
}
.rules-source-dialog :focus-visible { outline: 2px solid var(--theme-accent); outline-offset: -2px; }
.rules-source-scroll {
  --scrollbar-thumb: var(--theme-accent);
  --scrollbar-track: var(--theme-panel);
  flex: 1;
  min-height: 0;
  padding: clamp(14px, 3vw, 28px);
  overflow: auto;
  overscroll-behavior: contain;
  font-size: 15px;
  line-height: 1.72;
  overflow-wrap: anywhere;
  scrollbar-width: auto;
  scrollbar-color: var(--scrollbar-thumb) var(--scrollbar-track);
}
@supports not (scrollbar-color: auto) {
  .rules-source-scroll::-webkit-scrollbar { width: 10px; }
  .rules-source-scroll::-webkit-scrollbar-track { background: var(--scrollbar-track); border-radius: 8px; }
  .rules-source-scroll::-webkit-scrollbar-thumb { background: var(--scrollbar-thumb); border-radius: 8px; }
}
.rules-source-scroll section + section { margin-top: 24px; }
.rules-source-scroll h3 {
  margin: 0 0 .6em;
  padding-bottom: .3em;
  border-bottom: 1px solid var(--theme-border-subtle, var(--theme-border));
  color: var(--theme-accent-text);
  font-size: 1.22em;
  letter-spacing: .06em;
}
.rules-source-scroll p { margin: .65em 0; }
.rules-source-table { margin-top: 12px; overflow-x: auto; border-radius: 8px; }
.rules-source-table table { width: 100%; border-collapse: collapse; font-size: .94em; font-variant-numeric: tabular-nums; }
.rules-source-table :is(th, td) {
  min-width: 4em;
  padding: .5em .68em;
  border: 1px solid var(--theme-border-subtle, color-mix(in oklab, var(--theme-border) 55%, transparent));
  text-align: left;
  vertical-align: top;
}
.rules-source-table th { background: color-mix(in oklab, var(--theme-panel-elevated) 90%, var(--theme-surface)); color: var(--theme-accent-text); font-weight: 800; }
.rules-source-table tbody tr:nth-child(even) { background: color-mix(in oklab, var(--theme-panel-elevated) 38%, transparent); }

.legacy-payment-examples {
  margin-top: 12px;
  padding: 10px 12px;
  border: 1px solid var(--theme-border-subtle, rgba(255,255,255,.12));
  border-radius: 8px;
  background: color-mix(in oklab, var(--theme-panel) 72%, transparent);
}
.legacy-payment-examples .legacy-payment-intro { font-size: 12px; }
.legacy-payment-examples ol { margin: 10px 0 0; padding-left: 20px; }
.legacy-payment-examples li { padding: 9px 0; border-top: 1px solid var(--theme-border-subtle, rgba(255,255,255,.12)); }
.legacy-payment-examples li::marker { color: var(--theme-accent-text, #b18c48); font-weight: 700; }
.legacy-payment-examples h4 { margin: 0 0 5px; color: var(--theme-text, #f0dfba); font-size: 13px; }
.legacy-payment-examples .legacy-payment-flow { overflow-wrap: anywhere; font-size: 12px; font-variant-numeric: tabular-nums; }
.legacy-payment-flow strong { color: var(--theme-text, #f0dfba); white-space: nowrap; }
.legacy-payment-examples .legacy-payment-total { margin-top: 5px; color: var(--theme-accent-text, #c2aa73); font-weight: 800; font-size: 12px; font-variant-numeric: tabular-nums; }
.legacy-payment-examples .legacy-payment-note { margin-top: 4px; font-size: 11px; }
</style>
