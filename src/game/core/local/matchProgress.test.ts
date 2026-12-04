import { describe, expect, it } from 'vitest'
import { advanceMatchState } from './matchProgress'

type AdvanceMatchInput = Parameters<typeof advanceMatchState>[0]

const base: Omit<AdvanceMatchInput, 'result'> = {
  round: 1,
  dealer: 0,
  honba: 0,
  matchType: 'east',
  scores: [1000, 1000, 1000, 1000],
}

describe('场次推进', () => {
  it('庄家和牌时连庄并增加本场', () => {
    expect(advanceMatchState({ ...base, result: { winnerIndex: 0 } })).toEqual({
      round: 1, dealer: 0, honba: 1, finished: false,
    })
  })

  it('闲家和牌时进入下一局并顺移庄位', () => {
    expect(advanceMatchState({ ...base, honba: 2, result: { winnerIndex: 2 } })).toEqual({
      round: 2, dealer: 1, honba: 0, finished: false,
    })
  })

  it('无限局不设局数上限，超过 4 局、8 局以及负分时均不自动结束', () => {
    const roundFour = { ...base, round: 4, dealer: 3, result: { winnerIndex: 1 } }
    expect(advanceMatchState(roundFour)).toMatchObject({ round: 5, dealer: 0, honba: 0, finished: false })
    expect(advanceMatchState({ ...roundFour, matchType: 'hanchan' })).toMatchObject({ round: 5, dealer: 0, honba: 0, finished: false })
    expect(advanceMatchState({
      ...base,
      round: 8,
      dealer: 3,
      matchType: 'hanchan',
      scores: [-1200, 3400, 2800, 3000],
      result: { winnerIndex: 1 },
    })).toMatchObject({ round: 9, dealer: 0, honba: 0, finished: false })
  })

  it('流局且庄家听牌 → 连庄（round/dealer 不变，honba+1）', () => {
    expect(advanceMatchState({ ...base, result: { draw: true, dealerTenpai: true } })).toEqual({
      round: 1, dealer: 0, honba: 1, finished: false,
    })
  })

  it('流局且庄家未听牌 → 下庄（庄位轮转）', () => {
    expect(advanceMatchState({ ...base, result: { draw: true, dealerTenpai: false } })).toEqual({
      round: 2, dealer: 1, honba: 0, finished: false,
    })
  })
})
