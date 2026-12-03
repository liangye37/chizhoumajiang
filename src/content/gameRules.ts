import { BASE_SCORE } from '../game/core/rules/rules'
import type { RuleVariant } from '../game/core/rules/ruleVariants'

interface RuleChapter {
  title: string
  paragraphs?: readonly string[]
  table?: { headings: readonly string[]; rows: ReadonlyArray<readonly (string | number)[]> }
}

const fourSeats = '四人使用 136 张牌，万、筒、索各 1～9，东、南、西、北、中、发、白各四张。庄家起手 14 张先打，闲家各 13 张。'
const matchLength = '庄家胡牌或流局时庄家听牌则连庄，否则轮到下家坐庄。'
const dealerFollow = `第一圈三位闲家的第一张弃牌均与庄家首弃相同，庄家向三家各付 ${BASE_SCORE} 分。第一圈被碰、杠或胡打断时，跟庄窗口结束。`
const controls: RuleChapter = {
  title: '出牌与听牌提示',
  paragraphs: ['电脑单击手牌出牌，手机可双击或上滑出牌。听牌提示显示听口和剩余可见张数，其他玩家的暗手不会公开。'],
}

export const windKongDescription = '东南西北各一张，须全部位于本人未副露手牌中，在本人摸牌后的回合一次声明，四张亮明并补摸。风杠本身不破门清，不可抢杠。'

function kongChapter(): RuleChapter {
  const rows = [
    ['明杠', '手中三张同牌，取得别人弃出的第四张（第 1 杠不补牌、先打一张；第 2 杠起尾补一张）', '胡牌最终得分 +1 倍'],
    ['暗杠', '手中四张同牌（唯一暗杠可先留手或放倒不补牌；第 2 杠起尾补一张）', '胡牌最终得分 +2 倍'],
    ['掷色子', '带杠摸牌后只差一张即可胡牌，按剩余墩数投色子从牌尾翻牌（未胡则自动打出并锁定自动摸打至胡）', '胡牌整体 ×4（与杠倍率叠加）'],
    ['直杠', '满足掷色子条件且听所有牌，直接特殊胜利（与掷色子按钮同时出现）', '平胡自摸 ×8（叠加庄家与杠倍率）'],
  ]
  return {
    title: '杠牌、掷色子与直杠',
    paragraphs: [
      '全局禁止加杠（碰过的牌不可再补第四张开杠）。第 1 个明/暗杠不补牌（放倒后本回合需先打出一张牌）；第 2 个及以后的杠视为发动一次「发财」，放倒后从牌尾补摸一张。杠牌成立时不即时收取积分，胡牌时按明杠每次 +1 倍、暗杠每次 +2 倍叠加最终得分。牌墙剩余 4 墩（7-8 张）即流局。',
      '当手上有杠且摸牌后只差一张即可胡牌时（唯一暗杠若尚未放倒，发动时强制放倒），可点击「掷色子」：剩余物理墩数 >12 墩投 2 颗、≤12 墩投 1 颗，未投到有牌的墩则失败并退回正常出牌；投中则从牌尾数第 N 墩翻牌（数到钻墩翻钻牌底张）。翻出牌能胡即整体 ×4；不能胡则自动打出并锁定全自动摸打直至胡牌（同样 ×4，自动摸打期间不补发财、不开杠、别家不能碰杠）。若同时听所有牌，额外显示「直杠」按键可直接按平胡自摸 ×8 特殊胜利。',
    ],
    table: { headings: ['牌型/动作', '条件', '结算'], rows },
  }
}

export const congyangRules: readonly RuleChapter[] = [
  { title: '牌具与场制', paragraphs: [fourSeats, `起始分数 2000，基础结算单位 ${BASE_SCORE}。`, matchLength] },
  { title: '翻钻与替代', paragraphs: [
    '开局翻出指示牌，其同序下一张为钻牌（万能牌）。',
    '红中为替代牌（非真钻时），可当作本局钻牌面参与成牌。',
    '发财（非钻牌时）既可保留在手牌或正常打出进牌河，也可在己方回合点击「发财」按钮将其置旁并从牌尾补摸一张。',
  ] },
  { title: '碰杠与响应', paragraphs: [
    '仅可碰牌、明杠与暗杠（禁止加杠），不能吃牌，东南西北风不可成顺也不可风杠，不支持点炮胡（仅可自摸与抢杠胡）。操作优先级：胡 > 杠 > 碰 > 过；听任意时不可抢杠胡。',
    dealerFollow,
  ] },
  { title: '跑风', paragraphs: [
    '完成 3+3+3+3+2 标准胡牌牌型且将牌对子中至少含有一张钻牌（红中非钻牌时不计）时，可选择发动「跑风」：将对子亮出摆在手牌前方（不进牌河），直接轮到下家摸打。',
    '轮转期间其他家可正常碰、杠，跑风者本人不可碰、杠。若顺利轮回跑风者则跑风成功（暂按双倍结算）；若期间他家自摸或抢杠胡（称为「捉」），由跑风者一人包赔三倍积分给捉胡者；牌墙摸空流局按正常流局处理。',
  ] },
  kongChapter(),
  controls,
]

export const gameRules: Partial<Record<RuleVariant, readonly RuleChapter[]>> = {
  congyang: congyangRules,
}
