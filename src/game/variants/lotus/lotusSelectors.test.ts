import { describe, expect, it } from 'vitest'
import type { GamePlayer, TileType } from '../../core/contracts/types'
import { TILE_TYPES } from '../../core/rules/tiles'
import { waitingTiles } from './lotusRules'
import { createLotusSelectors } from './lotusSelectors'
import { createLotusGameState } from './lotusState'

function player(seat: number, hand: TileType[] = []): GamePlayer {
  return {
    name: `player-${seat}`,
    avatar: '',
    score: 2000,
    seat,
    hand,
    discards: [],
    melds: [],
    redCount: 0,
    drawnTileIndex: -1,
  }
}

describe('莲花麻将听牌提示', () => {
  it('听任意（34 种全胡）时 any=true，提示显示「听任意」', () => {
    const state = createLotusGameState()
    state.jokerTiles.value = ['m4']
    state.wildcardTiles.value = ['m4']
    state.phase.value = 'discard'
    state.players.push(
      // 3 顺 + 东刻 + 单钻牌：补入任意牌都能成胡
      player(0, ['m1', 'm2', 'm3', 'p1', 'p2', 'p3', 's1', 's2', 's3', 'east', 'east', 'east', 'm4']),
      player(1),
      player(2),
      player(3),
    )
    // 前置：这手牌确实「听任意」——34 种候选全部能胡。
    expect(waitingTiles(state.players[0].hand, 0, ['m4'])).toHaveLength(TILE_TYPES.length)
    const selectors = createLotusSelectors(state)
    expect(selectors.userCurrentWaits.value?.any).toBe(true)
  })

  it('非全听时不显示「听任意」（any=false）', () => {
    const state = createLotusGameState()
    state.jokerTiles.value = ['m3', 'm4']
    state.wildcardTiles.value = ['white']
    state.phase.value = 'discard'
    state.players.push(
      // 单骑听 east：只有 east 与精面可补
      player(0, ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'p2', 'p3', 'p4', 's7', 's7', 's7', 'east']),
      player(1),
      player(2),
      player(3),
    )
    const selectors = createLotusSelectors(state)
    expect(selectors.userCurrentWaits.value?.any).toBe(false)
    expect(selectors.userCurrentWaits.value?.tiles.length).toBeGreaterThan(0)
  })

  it('可见剩余张数扣除 flipTile、各家 greenDiscards 与 paofengPair', () => {
    const state = createLotusGameState()
    state.flipTile.value = 'east'
    state.jokerTiles.value = ['south']
    state.wildcardTiles.value = ['red']
    state.phase.value = 'discard'
    state.players.push(
      player(0, ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'p2', 'p3', 'p4', 's7', 's7', 's7', 'east']),
      { ...player(1), paofengPair: ['south', 'east'] },
      { ...player(2), greenDiscards: ['green'] },
      player(3),
    )
    const selectors = createLotusSelectors(state)
    const eastWait = selectors.userCurrentWaits.value?.tiles.find((item) => item.tile === 'east')
    // 4 张东风 - 自己手牌 1 - 翻钻指示牌 1 - 他家跑风对子 1 = 仅剩 1 张
    expect(eastWait?.remaining).toBe(1)
    const southWait = selectors.userCurrentWaits.value?.tiles.find((item) => item.tile === 'south')
    // 4 张南风 - 他家跑风对子 1 = 剩 3 张
    expect(southWait?.remaining).toBe(3)
  })
})
