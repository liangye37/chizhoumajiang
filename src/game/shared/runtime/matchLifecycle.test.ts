import { describe, expect, it, vi } from 'vitest'
import { createMatchLifecycle } from './matchLifecycle'
import type { TileType } from '../../core/contracts/types'

describe('matchLifecycle', () => {
  it('nextRound 将确定性开局参数转交给下一局 startGame', () => {
    const startGame = vi.fn()
    const lifecycle = createMatchLifecycle({
      state: {
        result: { value: { draw: true } },
        matchFinished: { value: false },
        round: { value: 8 },
        dealer: { value: 0 },
        honba: { value: 0 },
        phase: { value: 'settled' },
        winEffect: { value: null },
        winPresentation: { value: null },
        revealHands: { value: true },
        winningPlayerIndex: { value: -1 },
        players: [{ score: -100 }, {}, {}, {}],
      } as never,
      clearTimers: vi.fn(),
      startGame,
    })
    const opening = {
      initialWall: ['m1' as TileType],
      openingDice: [1, 2] as [number, number],
      openingSecondDice: [3, 4] as [number, number],
    }

    lifecycle.nextRound(opening)

    expect(startGame).toHaveBeenCalledWith(undefined, opening)
  })

  it('finishMatch 主动结束对局并清理定时器，只有结算阶段可以结束', () => {
    const clearTimers = vi.fn()
    const state = {
      result: { value: { draw: true } },
      matchFinished: { value: false },
      round: { value: 3 },
      dealer: { value: 2 },
      honba: { value: 0 },
      phase: { value: 'settled' },
      winEffect: { value: null },
      winPresentation: { value: null },
      revealHands: { value: true },
      winningPlayerIndex: { value: -1 },
      players: [{}, {}, {}, {}],
    }
    const lifecycle = createMatchLifecycle({
      state: state as never,
      clearTimers,
      startGame: vi.fn(),
    })

    state.phase.value = 'thinking'
    lifecycle.finishMatch()
    expect(state.matchFinished.value).toBe(false)
    expect(clearTimers).not.toHaveBeenCalled()

    state.phase.value = 'settled'
    lifecycle.finishMatch()

    expect(clearTimers).toHaveBeenCalledTimes(1)
    expect(state.matchFinished.value).toBe(true)
    expect(state.phase.value).toBe('finished')

    // 重复调用不再重复清理
    lifecycle.finishMatch()
    expect(clearTimers).toHaveBeenCalledTimes(1)

    // 大厅阶段不进入终局
    state.matchFinished.value = false
    state.phase.value = 'lobby'
    lifecycle.finishMatch()
    expect(state.matchFinished.value).toBe(false)
    expect(state.phase.value).toBe('lobby')
  })
})
