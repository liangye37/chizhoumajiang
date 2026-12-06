import { afterEach, describe, expect, it, vi } from 'vitest'
import { useLotusGame, type LotusGame } from './lotusGame'

// 整局模拟：用假定时器驱动完整对局（3 个 AI 玩家自动行动、0 号人类座位由倒计时
// 自动出牌/自动过牌），验证莲花麻将闭环能稳定打完：不卡死、分数守恒。

function stubWindow() {
  vi.useFakeTimers()
  vi.stubGlobal('window', {
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
  })
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/**
 * 牌数守恒（莲花麻将）：仅翻精指示牌（顶层 1 张）移出牌墙，底张留在牌墙可摸，
 * 其余 135 张在「牌墙 + 各家手牌 + 各家副露 + 各家弃牌」间流转，总数恒为 135。
 * 该不变量对碰/吃/杠/抢杠都成立，能捕获牌的重复/丢失。
 */
function checkTileConservation(game: LotusGame) {
  const wall = game.wall.value.length
  const hands = game.players.reduce((sum, player) => sum + player.hand.length, 0)
  const melds = game.players.reduce(
    (sum, player) => sum + player.melds.reduce((m, meld) => m + (meld.tiles?.length ?? 0), 0),
    0,
  )
  const discards = game.players.reduce((sum, player) => sum + player.discards.length, 0)
  const greenDiscards = game.players.reduce((sum, player) => sum + (player.greenDiscards?.length ?? 0), 0)
  const inPlay = wall + hands + melds + discards + greenDiscards
  const winningDisplay = game.winPresentation.value?.discardWin ? 1 : 0
  expect(inPlay + winningDisplay, `牌数不守恒: wall=${wall} hands=${hands} melds=${melds} discards=${discards} greenDiscards=${greenDiscards} win=${winningDisplay}`).toBe(135)
  game.players.forEach((player) => {
    expect(player.hand.length).toBeLessThanOrEqual(20)
  })
}

async function playOneMatch(targetRound = 5, maxSteps = 8000) {
  const game = useLotusGame({ playSound: () => {}, playSoundAndWait: async () => {} })
  const startPromise = game.startGame('east')
  const settledRounds: string[] = []
  let steps = 0
  while (steps < maxSteps) {
    steps += 1
    if (game.matchFinished.value || game.phase.value === 'finished') break
    if (game.phase.value === 'settled') {
      settledRounds.push(String(game.round.value))
      checkTileConservation(game)
      if (game.round.value >= targetRound) {
        game.finishMatch()
        continue
      }
      game.nextRound()
      continue
    }
    if (game.phase.value === 'lobby') break
    await vi.advanceTimersByTimeAsync(1000)
  }
  await startPromise
  return {
    finished: game.matchFinished.value || game.phase.value === 'finished',
    steps,
    phase: game.phase.value,
    round: game.round.value,
    settledRounds,
    scores: game.players.map((player) => ({ name: player.name, score: player.score })),
  }
}

describe('池州麻将整局模拟：无限局推进与主动结束', () => {
  it('无限局可突破 4 局继续打并由 finishMatch 正常结束，且步数与分数守恒', async () => {
    stubWindow()
    const result = await playOneMatch(5)
    expect(result.finished).toBe(true)
    expect(result.steps).toBeLessThan(8000)
    expect(result.phase === 'finished' || result.phase === 'settled').toBe(true)
    expect(result.round).toBeGreaterThanOrEqual(5)
    expect(result.settledRounds.length).toBeGreaterThanOrEqual(5)
    // 分数守恒：4 名玩家起始各 2000，任意时刻总和应为 8000
    expect(result.scores.reduce((sum, player) => sum + player.score, 0)).toBe(8000)
  }, 60_000)

  it('连续开启新场次可干净重置并正常打完结束', async () => {
    stubWindow()
    const result = await playOneMatch(1, 3000)
    expect(result.finished).toBe(true)
    expect(result.steps).toBeLessThan(3000)
    expect(result.settledRounds.length).toBeGreaterThanOrEqual(1)
    expect(result.scores.reduce((sum, player) => sum + player.score, 0)).toBe(8000)
  }, 30_000)
})
