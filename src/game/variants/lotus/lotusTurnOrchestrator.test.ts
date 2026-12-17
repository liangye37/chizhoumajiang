import { describe, expect, it, vi } from 'vitest'
import type { ActionContext } from '../../core/rules/actions'
import type { GamePlayer, TileType } from '../../core/contracts/types'
import type { LotusController } from './lotusControllers'
import { createLotusGameState } from './lotusState'
import { createLotusTurnOrchestrator } from './lotusTurnOrchestrator'

function player(seat: number, hand: TileType[] = [], discards: TileType[] = []): GamePlayer {
  return {
    name: `player-${seat}`,
    avatar: '',
    score: 2000,
    seat,
    hand,
    discards,
    melds: [],
    redCount: 0,
    drawnTileIndex: -1,
  }
}

function createOrchestrator() {
  const state = createLotusGameState()
  state.players.push(
    player(0, ['m5', 'm6', 'p1']),
    player(1),
    player(2),
    player(3, [], ['m4']),
  )
  const tableContext: ActionContext = {
    players: state.players,
    currentPlayer: state.currentPlayer,
    showTableAction: vi.fn(),
    showScoreFlow: vi.fn(),
    playSound: vi.fn(),
  }
  const controllers = Array.from({ length: 4 }, () => ({})) as LotusController[]
  const orchestrator = createLotusTurnOrchestrator({
    state,
    controllers,
    tableContext,
    structuralMeldCount: () => 0,
    drawFor: async () => true,
    performConcealedKong: async () => {},
    performWindKong: async () => {},
    declareAddedKong: () => {},
    settleAddedKong: () => undefined,
    discardTile: () => undefined,
    endDraw: () => undefined,
    endGame: () => undefined,
    announce: () => {},
    later: () => 0,
  })
  return { state, orchestrator }
}

describe('莲花麻将吃牌副露', () => {
  it('保留上家实际打出的牌作为吃副露的 meld.tile', () => {
    const { state, orchestrator } = createOrchestrator()
    const meld = { kind: 'sequence' as const, tiles: ['m4', 'm5', 'm6'] as TileType[] }

    orchestrator.performChi(0, meld, 'm4', 3)

    expect(state.players[3].discards).toEqual([])
    expect(state.players[0].melds).toEqual([{
      type: 'chi',
      tile: 'm4',
      from: 3,
      tiles: ['m4', 'm5', 'm6'],
    }])
  })

  it('可胡且同时可碰杠吃时合并询问，并在胡牌优先级确认后执行所选动作', async () => {
    const { state } = createOrchestrator()
    state.players[0].hand = [
      'm5', 'm5', 'm5', 'm3', 'm3', 'm4', 'm4',
      'm6', 'm6', 'p1', 'p1', 's1', 's1',
    ]
    state.players[3].discards = ['m5']
    state.jokerTiles.value = ['white']
    let responseContext: Parameters<LotusController['requestClaim']>[0] | null = null
    const responseController: LotusController = {
      requestTurn: async () => ({ kind: 'discard', handIndex: 0 }),
      requestDiscardHu: async () => ({ kind: 'pass' }),
      requestClaim: async (context) => {
        responseContext = context
        return { kind: 'peng' }
      },
      requestChi: async () => ({ kind: 'pass' }),
      requestRobKong: async () => 'pass',
    }
    // createOrchestrator controllers are replaceable through their shared array only before construction,
    // so build a fresh orchestrator with the response-aware controller.
    const tableContext: ActionContext = {
      players: state.players,
      currentPlayer: state.currentPlayer,
      showTableAction: vi.fn(),
      showScoreFlow: vi.fn(),
      playSound: vi.fn(),
    }
    const controllers = [responseController, responseController, responseController, responseController]
    const responseOrchestrator = createLotusTurnOrchestrator({
      state, controllers, tableContext,
      structuralMeldCount: () => 0,
      drawFor: async () => true,
      performConcealedKong: async () => {},
      performWindKong: async () => {},
      declareAddedKong: () => {},
      settleAddedKong: () => undefined,
      discardTile: () => undefined,
      endDraw: () => undefined,
      endGame: () => undefined,
      announce: () => {},
      later: (callback) => { callback(); return 0 },
    })

    responseOrchestrator.routeDiscard(3, 'm5')
    await Promise.resolve()
    await Promise.resolve()

    expect(responseContext).toMatchObject({ canPeng: true, canGang: true })
    expect(responseContext?.chiOptions).toHaveLength(0)
    expect(state.players[0].melds).toContainEqual({
      type: 'peng', tile: 'm5', from: 3, tiles: ['m5', 'm5', 'm5'],
    })
  })

  it('精牌弃出后仍可按普通牌面被碰', async () => {
    const state = createLotusGameState()
    state.players.push(
      player(0, ['m4', 'm4', 'p1']),
      player(1),
      player(2),
      player(3, [], ['m4']),
    )
    state.jokerTiles.value = ['m4']
    const responseController: LotusController = {
      requestTurn: async () => ({ kind: 'discard', handIndex: 0 }),
      requestDiscardHu: async () => ({ kind: 'pass' }),
      requestClaim: async () => ({ kind: 'peng' }),
      requestChi: async () => ({ kind: 'pass' }),
      requestRobKong: async () => 'pass',
    }
    const controllers = [responseController, responseController, responseController, responseController]
    const tableContext: ActionContext = {
      players: state.players,
      currentPlayer: state.currentPlayer,
      showTableAction: vi.fn(),
      showScoreFlow: vi.fn(),
      playSound: vi.fn(),
    }
    const orchestrator = createLotusTurnOrchestrator({
      state, controllers, tableContext,
      structuralMeldCount: () => 0,
      drawFor: async () => true,
      performConcealedKong: async () => {},
      performWindKong: async () => {},
      declareAddedKong: () => {},
      settleAddedKong: () => undefined,
      discardTile: () => undefined,
      endDraw: () => undefined,
      endGame: () => undefined,
      announce: () => {},
      later: (callback) => { callback(); return 0 },
    })

    orchestrator.routeDiscard(3, 'm4')
    await Promise.resolve()
    await Promise.resolve()

    expect(state.players[0].melds).toContainEqual({
      type: 'peng', tile: 'm4', from: 3, tiles: ['m4', 'm4', 'm4'],
    })
  })

  it('枞阳禁止吃牌：不能胡且不能碰杠时，即使顺子可吃也不触发吃牌询问', async () => {
    const state = createLotusGameState()
    state.players.push(
      player(0, ['m8', 'm9', 'p1']),
      player(1),
      player(2),
      player(3, [], ['m7']),
    )
    let claimContext: Parameters<LotusController['requestClaim']>[0] | null = null
    const responseController: LotusController = {
      requestTurn: async () => ({ kind: 'discard', handIndex: 0 }),
      requestDiscardHu: async () => ({ kind: 'pass' }),
      requestClaim: async (context) => {
        claimContext = context
        return { kind: 'pass' }
      },
      requestChi: async () => ({ kind: 'pass' }),
      requestRobKong: async () => 'pass',
    }
    const controllers = [responseController, responseController, responseController, responseController]
    const tableContext: ActionContext = {
      players: state.players,
      currentPlayer: state.currentPlayer,
      showTableAction: vi.fn(),
      showScoreFlow: vi.fn(),
      playSound: vi.fn(),
    }
    const orchestrator = createLotusTurnOrchestrator({
      state, controllers, tableContext,
      structuralMeldCount: () => 0,
      drawFor: async () => true,
      performConcealedKong: async () => {},
      performWindKong: async () => {},
      declareAddedKong: () => {},
      settleAddedKong: () => undefined,
      discardTile: () => undefined,
      endDraw: () => undefined,
      endGame: () => undefined,
      announce: () => {},
      later: () => 0,
    })

    orchestrator.routeDiscard(3, 'm7')
    await Promise.resolve()
    await Promise.resolve()

    expect(claimContext).toBeNull()
  })
  it('全局优先级：杠 > 碰 > 吃（远家杠优先于近家碰，近家碰优先于吃）', async () => {
    const state = createLotusGameState()
    state.players.push(
      player(0, ['m5', 'm5', 'p1']),       // 下家（距离1）：能碰
      player(1, ['m3', 'm4', 'p9']),       // 距离2：能吃 m3+m4+m5
      player(2, ['m5', 'm5', 'm5', 'p9']), // 距离3：能明杠
      player(3, [], ['m5']),               // 弃牌者
    )
    state.jokerTiles.value = ['white']
    const claimCalls: number[] = []
    const controllerFor = (index: number): LotusController => ({
      requestTurn: async () => ({ kind: 'discard', handIndex: 0 }),
      requestDiscardHu: async () => ({ kind: 'pass' }),
      requestClaim: async () => {
        claimCalls.push(index)
        return index === 2 ? { kind: 'gang' } : index === 0 ? { kind: 'peng' } : { kind: 'pass' }
      },
      requestChi: async () => ({ kind: 'pass' }),
      requestRobKong: async () => 'pass',
    })
    const tableContext: ActionContext = {
      players: state.players,
      currentPlayer: state.currentPlayer,
      showTableAction: vi.fn(),
      showScoreFlow: vi.fn(),
      playSound: vi.fn(),
    }
    const orchestrator = createLotusTurnOrchestrator({
      state,
      controllers: [controllerFor(0), controllerFor(1), controllerFor(2), controllerFor(3)],
      tableContext,
      structuralMeldCount: () => 0,
      drawFor: async () => true,
      performConcealedKong: async () => {},
      performWindKong: async () => {},
      declareAddedKong: () => {},
      settleAddedKong: () => undefined,
      discardTile: () => undefined,
      endDraw: () => undefined,
      endGame: () => undefined,
      announce: () => {},
      later: () => 0,
    })

    orchestrator.routeDiscard(3, 'm5')
    await Promise.resolve()
    await Promise.resolve()

    // 远家（座位2）杠优先：只有它被询问并完成杠，近家碰/吃玩家未被问到。
    expect(claimCalls).toEqual([2])
    expect(state.players[2].melds).toContainEqual({
      type: 'gang', tile: 'm5', from: 3, tiles: ['m5', 'm5', 'm5', 'm5'],
    })
    expect(state.players[0].melds).toEqual([])
  })

  it('AI 策略上下文只提供牌河和明牌，不包含其他玩家暗手', async () => {
    const state = createLotusGameState()
    state.players.push(
      player(0, ['m7', 'm7', 'p1']),
      player(1, ['s9']),
      player(2, ['p9']),
      player(3, [], ['m7']),
    )
    let claimContext: Parameters<LotusController['requestClaim']>[0] | null = null
    const responseController: LotusController = {
      requestTurn: async () => ({ kind: 'discard', handIndex: 0 }),
      requestDiscardHu: async () => ({ kind: 'pass' }),
      requestClaim: async (context) => {
        claimContext = context
        return { kind: 'pass' }
      },
      requestChi: async () => ({ kind: 'pass' }),
      requestRobKong: async () => 'pass',
    }
    const tableContext: ActionContext = {
      players: state.players,
      currentPlayer: state.currentPlayer,
      showTableAction: vi.fn(),
      showScoreFlow: vi.fn(),
      playSound: vi.fn(),
    }
    const orchestrator = createLotusTurnOrchestrator({
      state,
      controllers: [responseController, responseController, responseController, responseController],
      tableContext,
      structuralMeldCount: () => 0,
      drawFor: async () => true,
      performConcealedKong: async () => {},
      performWindKong: async () => {},
      declareAddedKong: () => {},
      settleAddedKong: () => undefined,
      discardTile: () => undefined,
      endDraw: () => undefined,
      endGame: () => undefined,
      announce: () => {},
      later: () => 0,
    })

    orchestrator.routeDiscard(3, 'm7')
    await Promise.resolve()
    await Promise.resolve()

    expect(claimContext?.publicTiles).toEqual(['m7'])
    expect(claimContext?.publicTiles).not.toContain('s9')
    expect(claimContext?.publicTiles).not.toContain('p9')
  })
})

// 听任意只能自摸（2026-10 规则）：全听口（单吊精）时引擎不提供点炮胡与抢杠询问。
describe('莲花麻将听任意仅自摸', () => {
  // 4 面子 + 单吊精 m5（翻精 m5 → 精为 m5/m6）：补任意牌都成胡 → 听任意。
  const ANY_WAIT: TileType[] = [
    'm1', 'm2', 'm3', 's1', 's2', 's3', 'p1', 'p2', 'p3',
    'east', 'east', 'east', 'm5',
  ]
  const PLAIN_TENPAI: TileType[] = [
    'm1', 'm2', 'm3', 's1', 's2', 's3', 'p1', 'p2', 'p3',
    'east', 'east', 'east', 's7',
  ]

  function rig(hand: TileType[], hooks: {
    onHu?: () => void
    onRob?: () => void
    endGame?: () => void
    declareAddedKong?: () => void
  } = {}) {
    const state = createLotusGameState()
    state.players.push(
      player(0, [...hand]),
      player(1),
      player(2),
      player(3, [], ['s7']),
    )
    state.jokerTiles.value = ['m5', 'm6']
    const controller: LotusController = {
      requestTurn: async () => ({ kind: 'discard', handIndex: 0 }),
      requestDiscardHu: async () => { hooks.onHu?.(); return { kind: 'win' } },
      requestClaim: async () => ({ kind: 'pass' }),
      requestChi: async () => ({ kind: 'pass' }),
      requestRobKong: async () => { hooks.onRob?.(); return 'win' },
    }
    const tableContext: ActionContext = {
      players: state.players,
      currentPlayer: state.currentPlayer,
      showTableAction: vi.fn(),
      showScoreFlow: vi.fn(),
      playSound: vi.fn(),
    }
    const orchestrator = createLotusTurnOrchestrator({
      state,
      controllers: [controller, controller, controller, controller],
      tableContext,
      structuralMeldCount: () => 0,
      drawFor: async () => true,
      performConcealedKong: async () => {},
      performWindKong: async () => {},
      declareAddedKong: () => { hooks.declareAddedKong?.() },
      settleAddedKong: () => undefined,
      discardTile: () => undefined,
      endDraw: () => undefined,
      endGame: () => { hooks.endGame?.() },
      announce: () => {},
      // 抢杠询问经 later 调度：立即执行回调（与本文件既有响应测试同法）。
      later: (callback) => { callback(); return 0 },
    })
    return { state, orchestrator }
  }

  it('听任意：弃牌补进成胡也不询问吃胡', async () => {
    let huAsked = false
    const { orchestrator } = rig(ANY_WAIT, { onHu: () => { huAsked = true } })
    orchestrator.routeDiscard(3, 's7')
    await Promise.resolve()
    await Promise.resolve()
    expect(huAsked).toBe(false)
  })

  it('普通单骑听：枞阳规则禁止点炮胡，不询问也不结算', async () => {
    let huAsked = false
    let settled = false
    const { orchestrator } = rig(PLAIN_TENPAI, {
      onHu: () => { huAsked = true },
      endGame: () => { settled = true },
    })
    orchestrator.routeDiscard(3, 's7')
    await Promise.resolve()
    await Promise.resolve()
    expect(huAsked).toBe(false)
    expect(settled).toBe(false)
  })

  it('听任意：补杠不产生抢杠询问，直接走补杠结算', () => {
    let robAsked = false
    let declared = false
    const { orchestrator } = rig(ANY_WAIT, {
      onRob: () => { robAsked = true },
      declareAddedKong: () => { declared = true },
    })
    orchestrator.requestAddedKong(3, 0, 's7')
    expect(declared).toBe(true)
    expect(robAsked).toBe(false)
  })

  it('普通单骑听：抢杠询问照常', () => {
    let robAsked = false
    const { orchestrator } = rig(PLAIN_TENPAI, { onRob: () => { robAsked = true } })
    orchestrator.requestAddedKong(3, 0, 's7')
    expect(robAsked).toBe(true)
  })
})

describe('莲花麻将四墩流局（7–8 张）', () => {
  it('剩余 5 墩 8 张时仍可正常摸走第 5 墩余牌，剩 4 墩 7 张时才触发流局', async () => {
    const state = createLotusGameState()
    state.players.splice(0, state.players.length, ...[0, 1, 2, 3].map((id) => player(id, ['m1', 'm2', 'm3'])))
    state.phase.value = 'thinking'
    state.wallSlots.value = [
      { tile: 'p1', stackIndex: 63, layer: 0 },
      { tile: 'm1', stackIndex: 64, layer: 1 },
      { tile: 'm2', stackIndex: 64, layer: 0 },
      { tile: 'm3', stackIndex: 65, layer: 1 },
      { tile: 'm4', stackIndex: 65, layer: 0 },
      { tile: 'm5', stackIndex: 66, layer: 1 },
      { tile: 'm6', stackIndex: 66, layer: 0 },
      { tile: 'm7', stackIndex: 67, layer: 0 },
    ]
    state.wall.value = state.wallSlots.value.map((slot) => slot.tile)

    const endDraw = vi.fn()
    const drawFor = vi.fn(async () => {
      state.wallSlots.value.shift()
      state.wall.value.shift()
      return true
    })
    const discardTile = vi.fn()
    const controller: LotusController = {
      requestTurn: async () => ({ kind: 'discard', handIndex: 0 }),
      requestDiscardHu: async () => ({ kind: 'pass' }),
      requestClaim: async () => ({ kind: 'pass' }),
      requestChi: async () => ({ kind: 'pass' }),
      requestRobKong: async () => 'pass',
    }
    const tableContext: ActionContext = {
      players: state.players,
      currentPlayer: state.currentPlayer,
      showTableAction: vi.fn(),
      showScoreFlow: vi.fn(),
      playSound: vi.fn(),
    }
    const orchestrator = createLotusTurnOrchestrator({
      state,
      controllers: [controller, controller, controller, controller],
      tableContext,
      structuralMeldCount: () => 0,
      drawFor,
      performConcealedKong: async () => {},
      performWindKong: async () => {},
      declareAddedKong: () => undefined,
      settleAddedKong: () => undefined,
      discardTile,
      endDraw,
      endGame: () => undefined,
      announce: () => {},
      later: (callback) => { callback(); return 0 },
    })

    // 5 墩 8 张：允许摸牌
    await orchestrator.beginTurn(0)
    expect(drawFor).toHaveBeenCalledTimes(1)
    expect(discardTile).toHaveBeenCalledTimes(1)
    expect(endDraw).not.toHaveBeenCalled()
    expect(state.wall.value).toHaveLength(7)

    // 4 墩 7 张：下家摸牌前直接流局
    await orchestrator.beginTurn(1)
    expect(drawFor).toHaveBeenCalledTimes(1)
    expect(endDraw).toHaveBeenCalledTimes(1)
  })

  it('直杠特殊胜利命中场内跑风者时触发捉跑风并清除 paofengSeat', async () => {
    const state = createLotusGameState()
    state.phase.value = 'thinking'
    state.players.push(
      player(0),
      player(1, ['m1', 'm2', 'm3', 's1', 's2', 's3', 'p1', 'p2', 'p3', 'white']),
      player(2),
      player(3),
    )
    state.players[1].melds = [{ type: 'gang', tile: 'east', from: 0, tiles: ['east', 'east', 'east', 'east'] }]
    state.jokerTiles.value = ['white']
    state.paofengSeat.value = 0

    const endGame = vi.fn()
    const announce = vi.fn()
    const controller: LotusController = {
      requestTurn: async () => ({ kind: 'straight-kong' }),
      requestDiscardHu: async () => ({ kind: 'pass' }),
      requestClaim: async () => ({ kind: 'pass' }),
      requestChi: async () => ({ kind: 'pass' }),
      requestRobKong: async () => 'pass',
    }
    const tableContext: ActionContext = {
      players: state.players,
      currentPlayer: state.currentPlayer,
      showTableAction: vi.fn(),
      showScoreFlow: vi.fn(),
      playSound: vi.fn(),
    }
    const orchestrator = createLotusTurnOrchestrator({
      state,
      controllers: [controller, controller, controller, controller],
      tableContext,
      structuralMeldCount: (seat) => state.players[seat].melds.length,
      drawFor: async () => true,
      performConcealedKong: async () => {},
      performWindKong: async () => {},
      declareAddedKong: () => undefined,
      settleAddedKong: () => undefined,
      discardTile: () => undefined,
      endDraw: () => undefined,
      endGame,
      announce,
      later: (callback) => { callback(); return 0 },
    })

    await orchestrator.beginTurn(1, { skipDraw: true, preDrawn: true })

    expect(state.paofengSeat.value).toBeNull()
    expect(endGame).toHaveBeenCalledWith(1, expect.objectContaining({
      selfDraw: true,
      straightKongWin: true,
      caughtPaofengSeat: 0,
    }))
    expect(announce).not.toHaveBeenCalled()
  })

  it('发财补尾后自摸不触发杠上开花（kongBloom 恒为 false）', async () => {
    const state = createLotusGameState()
    state.phase.value = 'thinking'
    state.players.push(
      player(0, ['m1', 'm2', 'm3', 's1', 's2', 's3', 'p1', 'p2', 'p3', 'east', 'east', 'east', 's7', 'green']),
      player(1),
      player(2),
      player(3),
    )
    state.jokerTiles.value = ['white']
    state.wall.value = Array(20).fill('s7')

    let turnCall = 0
    const endGame = vi.fn()
    const announce = vi.fn()
    const controller: LotusController = {
      requestTurn: async () => {
        turnCall += 1
        return turnCall === 1 ? { kind: 'green-draw' } : { kind: 'win' }
      },
      requestDiscardHu: async () => ({ kind: 'pass' }),
      requestClaim: async () => ({ kind: 'pass' }),
      requestChi: async () => ({ kind: 'pass' }),
      requestRobKong: async () => 'pass',
    }
    const tableContext: ActionContext = {
      players: state.players,
      currentPlayer: state.currentPlayer,
      showTableAction: vi.fn(),
      showScoreFlow: vi.fn(),
      playSound: vi.fn(),
    }
    const orchestrator = createLotusTurnOrchestrator({
      state,
      controllers: [controller, controller, controller, controller],
      tableContext,
      structuralMeldCount: () => 0,
      drawFor: async (seat) => {
        state.players[seat].hand.push('s7')
        state.players[seat].drawnTileIndex = state.players[seat].hand.length - 1
        return true
      },
      performConcealedKong: async () => {},
      performWindKong: async () => {},
      declareAddedKong: () => undefined,
      settleAddedKong: () => undefined,
      discardTile: () => undefined,
      endDraw: () => undefined,
      endGame,
      announce,
      later: (callback) => { callback(); return 0 },
    })

    await orchestrator.beginTurn(0, { skipDraw: true, preDrawn: true })

    expect(tableContext.showTableAction).toHaveBeenCalledWith('facai', 0, null, 'green', -1)
    expect(announce).not.toHaveBeenCalled()
    expect(endGame).toHaveBeenCalledWith(0, expect.objectContaining({
      selfDraw: true,
      kongBloom: false,
    }))
  })

  it('跑风不再重复弹旧版动作公告，仅触发 paofeng 桌面动作', async () => {
    const state = createLotusGameState()
    state.phase.value = 'thinking'
    state.players.push(
      player(0, ['m1', 'm2', 'm3', 's1', 's2', 's3', 'p1', 'p2', 'p3', 'east', 'east', 'east', 'white', 's7']),
      player(1),
      player(2),
      player(3),
    )
    state.jokerTiles.value = ['white']

    const announce = vi.fn()
    const tableContext: ActionContext = {
      players: state.players,
      currentPlayer: state.currentPlayer,
      showTableAction: vi.fn(),
      showScoreFlow: vi.fn(),
      playSound: vi.fn(),
    }
    const controller: LotusController = {
      requestTurn: async () => ({ kind: 'paofeng' }),
      requestDiscardHu: async () => ({ kind: 'pass' }),
      requestClaim: async () => ({ kind: 'pass' }),
      requestChi: async () => ({ kind: 'pass' }),
      requestRobKong: async () => 'pass',
    }
    const orchestrator = createLotusTurnOrchestrator({
      state,
      controllers: [controller, controller, controller, controller],
      tableContext,
      structuralMeldCount: () => 0,
      drawFor: async () => true,
      performConcealedKong: async () => {},
      performWindKong: async () => {},
      declareAddedKong: () => undefined,
      settleAddedKong: () => undefined,
      discardTile: () => undefined,
      endDraw: () => undefined,
      endGame: vi.fn(),
      announce,
      later: () => 0,
    })

    await orchestrator.beginTurn(0, { skipDraw: true, preDrawn: true })

    expect(state.paofengSeat.value).toBe(0)
    expect(tableContext.showTableAction).toHaveBeenCalledWith('paofeng', 0, null, 'white', -1)
    expect(announce).not.toHaveBeenCalled()
  })

  it('掷色子不再重复弹旧版点数公告，仅在翻出未胡牌时保留翻牌结果提示', async () => {
    const state = createLotusGameState()
    state.phase.value = 'thinking'
    state.players.push(
      player(0, ['m1', 'm2', 'm3', 's1', 's2', 's3', 'p1', 'p2', 'p3', 's7']),
      player(1),
      player(2),
      player(3),
    )
    state.players[0].melds = [{ type: 'gang', tile: 'east', from: 1, tiles: ['east', 'east', 'east', 'east'] }]
    state.jokerTiles.value = ['white']
    state.wall.value = Array(20).fill('p9')

    const announce = vi.fn()
    const tableContext: ActionContext = {
      players: state.players,
      currentPlayer: state.currentPlayer,
      showTableAction: vi.fn(),
      showScoreFlow: vi.fn(),
      playSound: vi.fn(),
    }
    const controller: LotusController = {
      requestTurn: async () => ({ kind: 'roll-dice' }),
      requestDiscardHu: async () => ({ kind: 'pass' }),
      requestClaim: async () => ({ kind: 'pass' }),
      requestChi: async () => ({ kind: 'pass' }),
      requestRobKong: async () => 'pass',
    }
    const orchestrator = createLotusTurnOrchestrator({
      state,
      controllers: [controller, controller, controller, controller],
      tableContext,
      structuralMeldCount: (seat) => state.players[seat].melds.length,
      drawFor: async () => true,
      performConcealedKong: async () => {},
      performWindKong: async () => {},
      declareAddedKong: () => undefined,
      settleAddedKong: () => undefined,
      discardTile: () => undefined,
      endDraw: () => undefined,
      endGame: vi.fn(),
      announce,
      rollDie: () => 2,
      later: () => 0,
    })

    await orchestrator.beginTurn(0, { skipDraw: true, preDrawn: true })

    expect(tableContext.showTableAction).toHaveBeenCalledWith('dice-roll', 0, null, 'm1', -1)
    expect(announce).toHaveBeenCalledTimes(1)
    expect(announce).toHaveBeenCalledWith('player-0 翻出 九筒', 'gold')
  })
})
