import { describe, expect, it, vi } from 'vitest'
import { createLotusOpening } from './lotusOpening'
import { createLotusGameState } from './lotusState'

describe('lotusOpening 第 1 局连庄保庄', () => {
  it('round === 1 且 honba > 0 时沿用原庄家，不重新掷第一次骰子覆盖庄家', async () => {
    const state = createLotusGameState()
    state.round.value = 1
    state.honba.value = 1
    state.dealer.value = 2
    state.players.push(
      { name: 'P0', avatar: '', score: 2000, seat: 0, hand: [], discards: [], melds: [], redCount: 0, drawnTileIndex: -1 },
      { name: 'P1', avatar: '', score: 2000, seat: 1, hand: [], discards: [], melds: [], redCount: 0, drawnTileIndex: -1 },
      { name: 'P2', avatar: '', score: 2000, seat: 2, hand: [], discards: [], melds: [], redCount: 0, drawnTileIndex: -1 },
      { name: 'P3', avatar: '', score: 2000, seat: 3, hand: [], discards: [], melds: [], redCount: 0, drawnTileIndex: -1 },
    )

    const beginTurn = vi.fn()
    const opening = createLotusOpening({
      state,
      clearTimers: vi.fn(),
      takeTile: () => state.wall.value.shift() ?? null,
      wait: async () => {},
      later: (cb) => { cb(); return 0 },
      playSound: vi.fn(),
      playSoundAndWait: async () => {},
      announce: vi.fn(),
      getRoundLabel: () => '第1局',
      beginTurn,
      endGame: vi.fn(),
      automaticOpeningWin: false,
    })

    // 刻意不传 startOptions.dealer，模拟 nextRound() 在第 1 局连庄时的真实调用
    await opening.start(undefined, { openingSecondDice: [2, 3] })

    expect(state.firstDice.value).toBeNull()
    expect(state.dealer.value).toBe(2)
    expect(state.diceThrowerIndex.value).toBe(2)
    expect(state.secondDice.value).toEqual([2, 3])
    expect(beginTurn).toHaveBeenCalledWith(2, { skipDraw: true, preDrawn: true })
  })
})
