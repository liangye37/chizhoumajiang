import { describe, expect, it } from 'vitest'
import type { TileType } from '../../core/contracts/types'
import { sortTilesWithJokers } from '../../core/rules/tiles'
import {
  canChi,
  canPeng,
  canRobKong,
  canWinOnDiscard,
  computeJokers,
  concealedKongs,
  evaluateBasePattern,
  findPaofengPair,
  isAnyWait,
  isQiXingShiSanLan,
  isSevenPairs,
  isShiSanLan,
  isThirteenOrphans,
  isWinningHand,
  nextInSequence,
  scoreFan,
  waitingTiles,
  windKong,
  winPayments,
} from './lotusRules'
import { applyWinScore } from './lotusScoring'

// 通用癞子（避免出现在绝大多数构造手牌中）
const JOKERS: TileType[] = ['white', 'red']
const OTHER: TileType[] = ['north', 'west']

describe('癞子计算', () => {
  it('精牌在手牌排序中固定排在最左侧', () => {
    expect(sortTilesWithJokers(['m3', 'white', 'm1', 'red', 'p2'], ['white', 'red']))
      .toEqual(['red', 'white', 'm1', 'm3', 'p2'])
  })
  it('数牌 9 循环回 1', () => {
    expect(nextInSequence('m9')).toBe('m1')
    expect(nextInSequence('p3')).toBe('p4')
  })
  it('风牌循环：北 → 东', () => {
    expect(nextInSequence('north')).toBe('east')
  })
  it('箭牌循环：白 → 中', () => {
    expect(nextInSequence('white')).toBe('red')
  })
  it('翻钻 = 同序下一张（枞阳单钻规则）', () => {
    expect(computeJokers('m5')).toEqual(['m6'])
    expect(computeJokers('white')).toEqual(['red'])
    expect(sortTilesWithJokers(['white', 'm1', 'm5', 'm6'], computeJokers('m5')))
      .toEqual(['m6', 'm1', 'm5', 'white'])
  })
  it('箭牌翻钻：白板翻出红中钻，绿发翻出白板钻', () => {
    expect(computeJokers('white')).toEqual(['red'])
    expect(computeJokers('green')).toEqual(['white'])
  })
})

describe('平胡面子分解', () => {
  it('红中可当本局钻牌面（三万）或红中本身使用，不能当任意万能牌，白板不再作为替身', () => {
    const ordinaryGap: TileType[] = ['m1', 'm2', 'white', 'm4', 'm5', 'm6', 'p3', 'p4', 'p5', 's7', 's7', 's7', 'east', 'east']
    const redAsM3: TileType[] = ['m1', 'm2', 'red', 'm4', 'm5', 'm6', 'p3', 'p4', 'p5', 's7', 's7', 's7', 'east', 'east']
    expect(isWinningHand(ordinaryGap, 0, ['m3'])).toBe(false)
    expect(isWinningHand(redAsM3, 0, ['m3'])).toBe(true)
    expect(isWinningHand(redAsM3, 0, ['p2'])).toBe(false)
  })
  it('标准 4 面子 + 对子（无癞子）', () => {
    const hand: TileType[] = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'p2', 'p3', 'p4', 's7', 's7', 's7', 'east', 'east']
    expect(isWinningHand(hand, 0, JOKERS)).toBe(true)
  })
  it('癞子补顺子缺张', () => {
    const hand: TileType[] = ['m1', 'm2', 'north', 'm4', 'm5', 'm6', 'p2', 'p3', 'p4', 's7', 's7', 's7', 's9', 's9']
    expect(isWinningHand(hand, 0, ['north', 'white'])).toBe(true)
  })
  it('癞子补刻子缺张', () => {
    const hand: TileType[] = ['east', 'east', 'north', 'm4', 'm5', 'm6', 'p2', 'p3', 'p4', 's7', 's7', 's7', 's9', 's9']
    expect(isWinningHand(hand, 0, ['north', 'white'])).toBe(true)
  })
  it('两张癞子做将牌', () => {
    const hand: TileType[] = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'p2', 'p3', 'p4', 's7', 's7', 's7', 'north', 'white']
    expect(isWinningHand(hand, 0, ['north', 'white'])).toBe(true)
  })
  it('单张 + 1 癞子做将牌', () => {
    const hand: TileType[] = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'p2', 'p3', 'p4', 's7', 's7', 's7', 'east', 'north']
    expect(isWinningHand(hand, 0, ['north', 'white'])).toBe(true)
  })
  it('乱风顺不成立：东南西三风不明顺（风牌只能成刻子或将）', () => {
    const hand: TileType[] = ['east', 'south', 'west', 'm4', 'm5', 'm6', 'p2', 'p3', 'p4', 's7', 's7', 's7', 'north', 'north']
    expect(isWinningHand(hand, 0, JOKERS)).toBe(false)
  })
  it('东 + 2 癞子成刻子（不依赖乱风顺也成立）', () => {
    const hand: TileType[] = ['east', 'north', 'white', 'm4', 'm5', 'm6', 'p2', 'p3', 'p4', 's7', 's7', 's7', 's9', 's9']
    expect(isWinningHand(hand, 0, ['north', 'white'])).toBe(true)
  })
  it('东刻子与单风共存：风牌不被凑成乱风顺', () => {
    const hand: TileType[] = ['east', 'east', 'east', 'south', 'west', 'north', 'm1', 'm2', 'm3', 'p1', 'p2', 'p3', 's9', 's9']
    expect(isWinningHand(hand, 0, JOKERS)).toBe(false)
  })
  it('风牌不足以成刻子时不误判为胡', () => {
    // 东南西北各 1：无乱风顺可用，单风与 s1,s5 无法再成面子/对子
    const hand: TileType[] = ['east', 'south', 'west', 'north', 'm1', 'm2', 'm3', 'p1', 'p2', 'p3', 's1', 's5', 's9', 's9']
    expect(isWinningHand(hand, 0, JOKERS)).toBe(false)
  })
  it('三元顺不成立：中发白不能组成一组面子（箭牌只能成刻子或将）', () => {
    const hand: TileType[] = ['red', 'green', 'white', 'm1', 'm2', 'm3', 'p1', 'p2', 'p3', 's7', 's7', 's7', 's9', 's9']
    expect(isWinningHand(hand, 0, OTHER)).toBe(false)
  })
  it('三元顺不成立：发白 + 1 癞子不能拼成中发白顺子', () => {
    const hand: TileType[] = ['green', 'white', 'north', 'm1', 'm2', 'm3', 'p1', 'p2', 'p3', 's7', 's7', 's7', 's9', 's9']
    expect(isWinningHand(hand, 0, ['north'])).toBe(false)
  })
  it('回归：钻牌四筒时，双红中 + 发财既不当万能牌也不成三元顺，不误判为胡', () => {
    const hand: TileType[] = ['p5', 'p6', 'p7', 's2', 's2', 's3', 's4', 's5', 'east', 'east', 'east', 'red', 'red', 'green']
    expect(isWinningHand(hand, 0, ['p4'])).toBe(false)
  })
  it('有副露时按 11 张判定', () => {
    const hand: TileType[] = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 's7', 's7', 's7', 'east', 'east']
    expect(isWinningHand(hand, 1, JOKERS)).toBe(true)
  })
  it('副露数与实际张数不符则不胡', () => {
    const hand: TileType[] = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 's7', 's7', 's7', 'east', 'east', 'north', 'south']
    expect(isWinningHand(hand, 1, JOKERS)).toBe(false)
  })
})

describe('七对子', () => {
  it('7 个自然对', () => {
    const hand: TileType[] = ['m1', 'm1', 'm2', 'm2', 'm3', 'm3', 'p1', 'p1', 'p2', 'p2', 's7', 's7', 'east', 'east']
    expect(isSevenPairs(hand, JOKERS)).toBe(true)
  })
  it('6 对 + 2 癞子成对', () => {
    const hand: TileType[] = ['m1', 'm1', 'm2', 'm2', 'm3', 'm3', 'p1', 'p1', 'p2', 'p2', 's7', 's7', 'north', 'white']
    expect(isSevenPairs(hand, ['north', 'white'])).toBe(true)
  })
  it('6 对 + 单张 + 1 癞子配对', () => {
    const hand: TileType[] = ['m1', 'm1', 'm2', 'm2', 'm3', 'm3', 'p1', 'p1', 'p2', 'p2', 's7', 's7', 'east', 'north']
    expect(isSevenPairs(hand, ['north', 'white'])).toBe(true)
  })
  it('刻子拆成对 + 单张，需癞子补', () => {
    const hand: TileType[] = ['m1', 'm1', 'm1', 'm2', 'm2', 'p1', 'p1', 'p2', 'p2', 'p3', 'p3', 's7', 's7', 'north']
    expect(isSevenPairs(hand, ['north', 'white'])).toBe(true)
  })
  it('2 个单张无癞子则不成', () => {
    const hand: TileType[] = ['m1', 'm1', 'm2', 'm2', 'm3', 'm3', 'p1', 'p1', 'p2', 'p2', 's7', 's7', 'east', 'north']
    expect(isSevenPairs(hand, JOKERS)).toBe(false)
  })
  it('13 张不成七对', () => {
    const hand: TileType[] = ['m1', 'm1', 'm2', 'm2', 'm3', 'm3', 'p1', 'p1', 'p2', 'p2', 's7', 's7', 'east']
    expect(isSevenPairs(hand, JOKERS)).toBe(false)
  })
})

describe('十三烂 / 七星十三烂', () => {
  const validShiSanLan: TileType[] = ['m1', 'm4', 'm7', 'p2', 'p5', 'p8', 's1', 's4', 's7', 'east', 'south', 'west', 'north', 'red']
  it('同花色相邻至少差 3', () => {
    expect(isShiSanLan(validShiSanLan)).toBe(true)
  })
  it('同花色出现差 1 则不成立', () => {
    const hand: TileType[] = ['m1', 'm2', 'm7', 'p2', 'p5', 'p8', 's1', 's4', 's7', 'east', 'south', 'west', 'north', 'red']
    expect(isShiSanLan(hand)).toBe(false)
  })
  it('精牌可以替代冲突牌面', () => {
    const hand: TileType[] = ['m1', 'm2', 'm7', 'p2', 'p5', 'p8', 's1', 's4', 's7', 'east', 'south', 'west', 'north', 'white']
    expect(isShiSanLan(hand, ['m2', 'white'])).toBe(true)
    expect(isShiSanLan(hand)).toBe(false)
  })
  it('重复牌不成立', () => {
    const hand: TileType[] = ['m1', 'm1', 'm7', 'p2', 'p5', 'p8', 's1', 's4', 's7', 'east', 'south', 'west', 'north', 'red']
    expect(isShiSanLan(hand)).toBe(false)
  })
  it('字牌 south 不误判为数牌（s1-s3 差 2 应判不成立）', () => {
    const hand: TileType[] = ['m1', 'm4', 'm7', 'p2', 'p5', 'p8', 's1', 's3', 's6', 's9', 'east', 'south', 'red', 'green']
    expect(isShiSanLan(hand)).toBe(false)
  })
  it('七星十三烂：七字全有', () => {
    const hand: TileType[] = ['east', 'south', 'west', 'north', 'red', 'green', 'white', 'm1', 'm4', 'm7', 'p2', 'p5', 'p8', 's1']
    expect(isQiXingShiSanLan(hand)).toBe(true)
    expect(evaluateBasePattern(hand, 0, JOKERS)).toEqual({ pattern: 'qiXing', fan: 4 })
  })
  it('七星十三烂：精牌可替补冲突牌面', () => {
    const hand: TileType[] = ['east', 'south', 'west', 'north', 'red', 'green', 'white', 'm1', 'm2', 'm7', 'p2', 'p5', 'p8', 's1']
    const jokers: TileType[] = ['m2', 'm3']
    // m1-m2 差 1 冲突，但 m2 是精牌可替补 → 仍成立七星。
    expect(isQiXingShiSanLan(hand, jokers, [], ['white'])).toBe(true)
    expect(evaluateBasePattern(hand, 0, jokers, [], ['white'])).toEqual({ pattern: 'qiXing', fan: 4 })
  })
  it('七星十三烂：七字允许精牌替补（缺 white 由精牌替补）', () => {
    // 物理缺 white，但精牌 m2 可替补成 white → 仍成立七星。
    const hand: TileType[] = ['east', 'south', 'west', 'north', 'red', 'green', 'm1', 'm4', 'm7', 'p2', 'p5', 'p8', 's1', 'm2']
    const jokers: TileType[] = ['m2', 'm3']
    expect(isQiXingShiSanLan(hand, jokers, [], ['white'])).toBe(true)
    expect(evaluateBasePattern(hand, 0, jokers, [], ['white'])).toEqual({ pattern: 'qiXing', fan: 4 })
  })
  it('缺一字且无精可替补时仍算十三烂（2 番）', () => {
    // 物理缺 white；本局精牌为 red（红中在手上作精），替补只能补一个字，凑不齐七字。
    const hand: TileType[] = ['east', 'south', 'west', 'north', 'red', 'green', 'm1', 'm4', 'm7', 'p2', 'p5', 'p8', 's1', 's4']
    expect(isQiXingShiSanLan(hand)).toBe(false)
    expect(isShiSanLan(hand)).toBe(true)
    expect(evaluateBasePattern(hand, 0, JOKERS)).toEqual({ pattern: 'shiSanLan', fan: 2 })
  })
})

describe('十三幺', () => {
  const terminals: TileType[] = ['m1', 'm9', 'p1', 'p9', 's1', 's9', 'east', 'south', 'west', 'north', 'red', 'green', 'white']
  it('13 种幺九/字牌全有且其一成对', () => {
    expect(isThirteenOrphans([...terminals, 'm1'])).toBe(true)
    expect(evaluateBasePattern([...terminals, 'm1'], 0, JOKERS)).toEqual({ pattern: 'thirteenOrphans', fan: 8 })
  })
  it('十三幺：精牌可替补缺失的幺九牌', () => {
    // 缺 s9，由精牌 m2 替补成 s9；m3 替补成对子。
    const hand: TileType[] = [...terminals.filter((tile) => tile !== 's9'), 'm2', 'm3']
    const jokers: TileType[] = ['m2', 'm3']
    expect(isThirteenOrphans(hand, jokers, [], ['white'])).toBe(true)
    expect(evaluateBasePattern(hand, 0, jokers, [], ['white'])).toEqual({ pattern: 'thirteenOrphans', fan: 8 })
  })
  it('缺一种幺九且无精可替补不成立', () => {
    const hand: TileType[] = [...terminals.filter((tile) => tile !== 's9'), 'east', 'west']
    expect(isThirteenOrphans(hand)).toBe(false)
  })
  it('重复的非幺九牌不成立', () => {
    expect(isThirteenOrphans([...terminals, 'm2'])).toBe(false)
  })
})

describe('番数与收付', () => {
  const pingHu: TileType[] = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'p2', 'p3', 'p4', 's7', 's7', 's7', 'east', 'east']
  const sevenPairs: TileType[] = ['m1', 'm1', 'm2', 'm2', 'm3', 'm3', 'p1', 'p1', 'p2', 'p2', 's7', 's7', 'east', 'east']

  it('天胡：10 番，三家各付底分×10，不计庄/自摸', () => {
    const score = scoreFan(pingHu, 0, JOKERS, {
      dealer: true, selfDraw: true, robbedKong: false, kongBloom: false, tianhu: true, dihu: false,
    })!
    expect(score.fan).toBe(10)
    expect(score.patterns).toEqual([{ label: '天胡', multiplier: 10 }])
    expect(score.settlement).toEqual({ H: 1000, dealerPays: 1000, nonDealerPays: 1000, total: 3000, flat: true })
  })
  it('地胡：10 番，庄家那一笔也不翻倍（不计点炮者 ×2）', () => {
    const score = scoreFan(pingHu, 0, JOKERS, {
      dealer: false, selfDraw: false, robbedKong: false, kongBloom: false, tianhu: false, dihu: true,
    })!
    expect(score.fan).toBe(10)
    expect(score.patterns).toEqual([{ label: '地胡', multiplier: 10 }])
    expect(score.settlement).toEqual({ H: 1000, dealerPays: 1000, nonDealerPays: 1000, total: 3000, flat: true })
  })
  it('收付表四行', () => {
    expect(winPayments(1, { winnerIsDealer: false, selfDrawStyle: false })).toEqual({ H: 100, dealerPays: 200, nonDealerPays: 100, total: 500 })
    expect(winPayments(1, { winnerIsDealer: false, selfDrawStyle: false, discarderIsDealer: true })).toEqual({ H: 100, dealerPays: 200, nonDealerPays: 100, total: 600 })
    expect(winPayments(1, { winnerIsDealer: true, selfDrawStyle: false })).toEqual({ H: 100, dealerPays: 0, nonDealerPays: 200, total: 800 })
    expect(winPayments(1, { winnerIsDealer: false, selfDrawStyle: true })).toEqual({ H: 100, dealerPays: 400, nonDealerPays: 200, total: 800 })
    expect(winPayments(1, { winnerIsDealer: true, selfDrawStyle: true })).toEqual({ H: 100, dealerPays: 0, nonDealerPays: 400, total: 1200 })
  })
  it('闲家点闲家平胡：庄 2H + 点炮闲家 2H + 另一闲家 1H', () => {
    const score = scoreFan(pingHu, 0, JOKERS, {
      dealer: false, selfDraw: false, robbedKong: false, kongBloom: false, tianhu: false, dihu: false,
    })!
    expect(score.fan).toBe(1)
    expect(score.settlement).toEqual({ H: 100, dealerPays: 200, nonDealerPays: 100, total: 500 })
  })
  it('庄家自摸七对子：×2(自摸)×2(庄) 且收 12H', () => {
    const score = scoreFan(sevenPairs, 0, JOKERS, {
      dealer: true, selfDraw: true, robbedKong: false, kongBloom: false, tianhu: false, dihu: false,
    })!
    expect(score.fan).toBe(8)
    expect(score.settlement.total).toBe(2400)
  })
  it('池州麻将不额外设抢杠胡或杠上开花 ×2：番数与结算分保持一致', () => {
    const robbed = scoreFan(pingHu, 0, JOKERS, {
      dealer: false, selfDraw: false, robbedKong: true, kongBloom: false, tianhu: false, dihu: false,
    })!
    expect(robbed.fan).toBe(2)
    expect(robbed.patterns.map((item) => item.label)).toEqual(['平胡', '自摸'])
    expect(robbed.settlement.total).toBe(800)

    const bloom = scoreFan(pingHu, 0, JOKERS, {
      dealer: false, selfDraw: false, robbedKong: false, kongBloom: true, tianhu: false, dihu: false,
    })!
    expect(bloom.fan).toBe(2)
    expect(bloom.patterns.map((item) => item.label)).toEqual(['平胡', '自摸'])
    expect(bloom.settlement.total).toBe(800)
  })
})

describe('吃 / 碰 / 杠合法性', () => {
  it('枞阳规则禁止吃牌：canChi 恒返回空数组', () => {
    expect(canChi(['m2', 'm3', 'm5', 'm6'], 'm4', JOKERS)).toEqual([])
    expect(canChi(['south', 'west', 'north'], 'east', JOKERS)).toEqual([])
    expect(canChi(['green', 'white'], 'red', OTHER)).toEqual([])
  })
  it('碰：精牌也按普通牌面处理', () => {
    expect(canPeng(['east', 'east'], 'east', JOKERS)).toBe(true)
    expect(canPeng(['east'], 'east', JOKERS)).toBe(false)
    expect(canPeng(['north', 'north'], 'north', ['north', 'white'])).toBe(true)
  })
  it('暗杠允许精牌按普通牌面使用', () => {
    expect(concealedKongs(['white', 'white', 'white', 'white', 'm1'], ['north', 'white'])).toEqual(['white'])
    expect(concealedKongs(['m1', 'm1', 'm1', 'm1'], ['north', 'white'])).toEqual(['m1'])
  })
  it('风杠不成立：东南西北各一张也不可风杠放倒', () => {
    expect(windKong(['east', 'south', 'west', 'north'], JOKERS)).toBe(false)
    expect(windKong(['east', 'south', 'west'], JOKERS)).toBe(false)
    expect(windKong(['east', 'south', 'west', 'north'], ['north', 'white'])).toBe(false)
  })
  it('抢杠判定复用胡牌逻辑', () => {
    const hand: TileType[] = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'p2', 'p3', 'p4', 's7', 's7', 's7', 'east']
    expect(canRobKong(hand, 'east', 0, JOKERS)).toBe(true)
  })

  it('红中作为替代牌时可当本局钻牌面（三万）参与顺子，不可替代其他牌面', () => {
    const hand: TileType[] = ['m1', 'm2', 'red', 'm5', 'm6', 'm7', 'p2', 'p3', 'p4', 's7', 's7', 's7', 'east', 'east']
    expect(isWinningHand(hand, 0, ['m3'])).toBe(true)
    expect(isWinningHand(hand, 0, ['m4'])).toBe(false)
  })
})

describe('听牌', () => {
  it('无听口手牌返回空数组', () => {
    const hand: TileType[] = ['m3', 'm4', 'm5', 's2', 's3', 's4', 'east', 'south', 'p9', 'white', 's5']
    expect(waitingTiles(hand.filter((_, index) => index !== 3), 1, ['p2'])).toEqual([])
    expect(waitingTiles(hand.filter((_, index) => index !== 8), 1, ['p2'])).toEqual([])
    expect(waitingTiles(hand.filter((_, index) => index !== 10), 1, ['p2'])).toEqual([])
  })
  it('列出补入后能胡的牌（单骑听东，或补入癞子与东成对）', () => {
    const hand: TileType[] = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'p2', 'p3', 'p4', 's7', 's7', 's7', 'east']
    expect(waitingTiles(hand, 0, JOKERS)).toEqual(['east', 'red', 'white'])
  })
  it('癞子面也可以是听口（补入增加癞子数）', () => {
    const hand: TileType[] = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'p2', 'p3', 'p4', 's7', 's7', 's7', 'north']
    expect(waitingTiles(hand, 0, ['north', 'white'])).toContain('north')
  })
})

// 听任意只能自摸（2026-10 规则）：听口覆盖全部 34 种（典型是单吊精）时，
// 点炮胡（含地胡）与抢杠胡均不成立，仅摸牌成胡可胡。
describe('枞阳禁止点炮胡与听任意仅自摸', () => {
  const FAN_JOKERS = computeJokers('m5')   // ['m6']
  // 4 面子 + 单吊钻 m6：补任意牌都能与钻成对 → 听全部 34 种。
  const ANY_WAIT: TileType[] = [
    'm1', 'm2', 'm3', 's1', 's2', 's3', 'p1', 'p2', 'p3',
    'east', 'east', 'east', 'm6',
  ]
  // 同型但单骑 s7：普通听口（s7 + 钻牌），远未全听。
  const PLAIN_TENPAI: TileType[] = [
    'm1', 'm2', 'm3', 's1', 's2', 's3', 'p1', 'p2', 'p3',
    'east', 'east', 'east', 's7',
  ]

  it('单吊钻覆盖全部 34 种听口 → isAnyWait；普通单骑不是', () => {
    expect(isAnyWait(ANY_WAIT, 0, FAN_JOKERS)).toBe(true)
    expect(waitingTiles(ANY_WAIT, 0, FAN_JOKERS)).toHaveLength(34)
    expect(isAnyWait(PLAIN_TENPAI, 0, FAN_JOKERS)).toBe(false)
  })

  it('枞阳规则禁止点炮胡：canWinOnDiscard 恒返回 false（自摸判定不受影响）', () => {
    expect(isWinningHand([...ANY_WAIT, 's7'], 0, FAN_JOKERS)).toBe(true)
    expect(canWinOnDiscard(ANY_WAIT, 's7', 0, FAN_JOKERS)).toBe(false)
    expect(canWinOnDiscard(PLAIN_TENPAI, 's7', 0, FAN_JOKERS)).toBe(false)
    expect(canWinOnDiscard(PLAIN_TENPAI, 'p4', 0, FAN_JOKERS)).toBe(false)
  })

  it('听任意不可抢杠胡；普通听口抢杠照旧', () => {
    expect(canRobKong(ANY_WAIT, 's7', 0, FAN_JOKERS)).toBe(false)
    expect(canRobKong(ANY_WAIT, 'm6', 0, FAN_JOKERS)).toBe(false)
    expect(canRobKong(PLAIN_TENPAI, 's7', 0, FAN_JOKERS)).toBe(true)
    expect(canRobKong(PLAIN_TENPAI, 'p4', 0, FAN_JOKERS)).toBe(false)
  })
})

describe('跑风规则', () => {
  it('3+3+3+3+2 且将牌对子含真钻牌时可发动跑风（含双钻）', () => {
    const hand: TileType[] = ['m1', 'm2', 'm3', 's1', 's2', 's3', 'p1', 'p2', 'p3', 'east', 'east', 'east', 'white', 's7']
    expect(findPaofengPair(hand, 0, ['white'])).toEqual(['white', 's7'])

    const doubleJoker: TileType[] = ['m1', 'm2', 'm3', 's1', 's2', 's3', 'p1', 'p2', 'p3', 'east', 'east', 'east', 'white', 'white']
    const doublePair = findPaofengPair(doubleJoker, 0, ['white'])
    expect(doublePair).not.toBeNull()
    expect(doublePair!.includes('white')).toBe(true)
  })

  it('红中不是钻牌时红中+非钻牌不可跑风；红中是钻牌时红中+任意牌可跑风', () => {
    const handWithRedPair: TileType[] = ['m1', 'm2', 'm3', 's1', 's2', 's3', 'p1', 'p2', 'p3', 'east', 'east', 'east', 'red', 's7']
    expect(findPaofengPair(handWithRedPair, 0, ['white'])).toBeNull()
    expect(findPaofengPair(handWithRedPair, 0, ['red'])).toEqual(['red', 's7'])
  })

  it('跑风成功按双倍结算；被捉时由跑风者一人包赔三份给捉胡者', () => {
    const hand: TileType[] = ['m1', 'm2', 'm3', 's1', 's2', 's3', 'p1', 'p2', 'p3', 'east', 'east', 'east', 'white', 's7']
    const normal = scoreFan(hand, 0, ['white'], {
      dealer: false, selfDraw: true, robbedKong: false, kongBloom: false, tianhu: false, dihu: false,
    })!
    const paofeng = scoreFan(hand, 0, ['white'], {
      dealer: false, selfDraw: true, robbedKong: false, kongBloom: false, tianhu: false, dihu: false, paofengSuccess: true,
    })!
    expect(paofeng.fan).toBe(normal.fan * 2)
    expect(paofeng.settlement.total).toBe(normal.settlement.total * 2)

    const players = [0, 1, 2, 3].map((seat) => ({
      name: `P${seat}`, avatar: '', score: 2000, seat, hand: [], discards: [], melds: [], redCount: 0, drawnTileIndex: -1,
    }))
    const totalWon = applyWinScore(players, 1, normal.settlement, 0, null, 2)
    expect(totalWon).toBe(normal.settlement.total)
    expect(players[1].score).toBe(2000 + normal.settlement.total)
    expect(players[2].score).toBe(2000 - normal.settlement.total)
    expect(players[0].score).toBe(2000)
    expect(players[3].score).toBe(2000)
  })
})

describe('杠牌最终得分加倍', () => {
  it('胡牌者明/补杠每次 +1 倍、暗杠每次 +2 倍，叠加到最终得分与总倍数', () => {
    const hand: TileType[] = ['m1', 'm2', 'm3', 's1', 's2', 's3', 'p1', 'p2', 'p3', 'east', 'east']
    const baseFlags = {
      dealer: false, selfDraw: true, robbedKong: false, kongBloom: false, tianhu: false, dihu: false,
    }
    const base = scoreFan(hand, 1, ['white'], baseFlags)!
    const oneExposed = scoreFan(hand, 1, ['white'], { ...baseFlags, exposedKongCount: 1 })!
    const oneConcealed = scoreFan(hand, 1, ['white'], { ...baseFlags, concealedKongCount: 1 })!
    const mixed = scoreFan(hand, 2, ['white'], { ...baseFlags, exposedKongCount: 1, concealedKongCount: 1 })
    const mixedHand: TileType[] = ['m1', 'm2', 'm3', 's1', 's2', 's3', 'east', 'east']
    const mixedScore = scoreFan(mixedHand, 2, ['white'], { ...baseFlags, exposedKongCount: 1, concealedKongCount: 1 })!

    expect(oneExposed.fan).toBe(base.fan * 2)
    expect(oneExposed.settlement.total).toBe(base.settlement.total * 2)
    expect(oneExposed.patterns.at(-1)).toEqual({ label: '明杠', multiplier: 2 })

    expect(oneConcealed.fan).toBe(base.fan * 3)
    expect(oneConcealed.settlement.total).toBe(base.settlement.total * 3)
    expect(oneConcealed.patterns.at(-1)).toEqual({ label: '暗杠', multiplier: 3 })

    expect(mixed).toBeNull()
    expect(mixedScore.fan).toBe(base.fan * 4)
    expect(mixedScore.settlement.total).toBe(base.settlement.total * 4)
    expect(mixedScore.patterns.at(-1)).toEqual({ label: '杠牌(明1暗1)', multiplier: 4 })
  })
})
