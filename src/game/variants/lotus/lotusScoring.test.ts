import { describe, expect, it } from 'vitest'
import type { GamePlayer } from '../../core/contracts/types'
import { applyKongScore, applyWinScore } from './lotusScoring'
import { openingWinPayments, winPayments } from './lotusRules'

function makePlayers(): GamePlayer[] {
  return [0, 1, 2, 3].map((seat) => ({
    name: `p${seat}`,
    avatar: '',
    score: 2000,
    seat,
    hand: [],
    discards: [],
    melds: [],
    redCount: 0,
    drawnTileIndex: -1,
  }))
}

describe('杠牌不即时收取积分（applyKongScore）', () => {
  it('加杠、明杠、暗杠均不即时变动分数且返回空明细', () => {
    const players = makePlayers()
    expect(applyKongScore(players, 0, 'added')).toEqual([])
    expect(applyKongScore(players, 2, 'discard', 1)).toEqual([])
    expect(applyKongScore(players, 1, 'concealed')).toEqual([])
    expect(players.map(({ score }) => score)).toEqual([2000, 2000, 2000, 2000])
  })
})

describe('胡牌收付（applyWinScore）', () => {
  it('庄家自摸：三闲各 4H，共12H', () => {
    const players = makePlayers()
    const totalWon = applyWinScore(players, 0, winPayments(1, { winnerIsDealer: true, selfDrawStyle: true }), 0)
    expect(totalWon).toBe(1200)
    expect(players.map(({ score }) => score)).toEqual([3200, 1600, 1600, 1600])
  })

  it('庄家点炮给闲家：庄 4H + 两闲各 1H，共6H', () => {
    const players = makePlayers()
    const totalWon = applyWinScore(players, 1, winPayments(1, { winnerIsDealer: false, selfDrawStyle: false }), 0, 0)
    expect(totalWon).toBe(600)
    expect(players.map(({ score }) => score)).toEqual([1600, 2600, 1900, 1900])
  })

  it('闲家自摸：庄 4H + 两闲各 2H，共8H', () => {
    const players = makePlayers()
    const totalWon = applyWinScore(players, 1, winPayments(1, { winnerIsDealer: false, selfDrawStyle: true }), 0)
    expect(totalWon).toBe(800)
    expect(players.map(({ score }) => score)).toEqual([1600, 2800, 1800, 1800])
  })

  it('闲家点庄家：点炮者 4H + 两闲各 2H，共8H', () => {
    const players = makePlayers()
    const totalWon = applyWinScore(players, 0, winPayments(1, { winnerIsDealer: true, selfDrawStyle: false }), 0, 1)
    expect(totalWon).toBe(800)
    expect(players.map(({ score }) => score)).toEqual([2800, 1600, 1800, 1800])
  })

  it('闲家点闲家：庄 2H + 点炮者 2H + 另一闲 1H，共5H', () => {
    const players = makePlayers()
    const totalWon = applyWinScore(players, 2, winPayments(1, { winnerIsDealer: false, selfDrawStyle: false }), 0, 1)
    expect(totalWon).toBe(500)
    expect(players.map(({ score }) => score)).toEqual([1800, 1800, 2500, 1900])
  })

  it('天胡（庄家）：三家各付底分×10（1000），赢家实收 3000', () => {
    const players = makePlayers()
    const totalWon = applyWinScore(players, 0, openingWinPayments(), 0)
    expect(totalWon).toBe(3000)
    expect(players.map(({ score }) => score)).toEqual([5000, 1000, 1000, 1000])
  })

  it('地胡：庄家点炮也不翻倍，庄家那一笔同样只付 1000', () => {
    const players = makePlayers()
    // 地胡 = 闲家（1）胡庄家（0）的首弃：dealerIndex 与 sourceIndex 都是 0。
    const totalWon = applyWinScore(players, 1, openingWinPayments(), 0, 0)
    expect(totalWon).toBe(3000)
    expect(players.map(({ score }) => score)).toEqual([1000, 5000, 1000, 1000])
  })
})
