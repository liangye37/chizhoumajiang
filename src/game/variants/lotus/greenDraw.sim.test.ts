import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TileType } from '../../core/contracts/types'
import { createWall } from '../../core/rules/tiles'
import { useLotusGame } from './lotusGame'
import { canUseGreenDraw } from './lotusRules'
import { decideClaim, decideTurn } from './lotusAi'
import { DEAD_WALL_TILES } from './lotusWall'
import type { LotusController } from './lotusControllers'
import { LotusLlmController } from '../../llm/llmController'
import { LotusRemotePlayerController } from '../../online/host/lotusRemotePlayerController'
import { createMockVibeRoom } from '../../online/host/mockVibeRoom'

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
 * 构造确定性的 136 张环状牌墙（固定 dealer=3, secondDice=[1,1] =>
 * thrower=3, flipStack=15, openingStack=19）。
 * drawOrder[0..52] 发给 4 家起手牌；drawOrder[53] 为 seat0 首次顺摸；
 * 牌尾首次补摸取物理尾墩上层 drawOrder[132]（fromTailIndex=1）。
 */
function buildDeterministicRingWall(options: {
  flipTile?: TileType
  flipBottomTile?: TileType
  seat0Initial: TileType[]
  seat1Initial?: TileType[]
  seat3Initial?: TileType[]
  drawsAfterDeal?: Array<{ offset: number; tile: TileType }>
  tailOverrides?: Array<{ fromTailIndex: number; tile: TileType }>
}) {
  const pool = createWall()
  const take = (tile: TileType) => {
    const idx = pool.indexOf(tile)
    if (idx < 0) throw new Error(`Missing tile ${tile} from pool`)
    return pool.splice(idx, 1)[0]
  }

  const flipTile = take(options.flipTile ?? 'east') // 默认翻东 => 钻牌为南 ('south')，发财非钻牌
  const flipBottom = take(options.flipBottomTile ?? 's7')
  const seat0Initial = options.seat0Initial.map(take)
  const seat1Initial = (options.seat1Initial ?? []).map(take)
  const seat3Initial = (options.seat3Initial ?? []).map(take)
  const drawsAfterDeal = (options.drawsAfterDeal ?? []).map((entry) => ({
    offset: entry.offset,
    tile: take(entry.tile),
  }))
  const tailOverrides = (options.tailOverrides ?? []).map((entry) => ({
    fromTailIndex: entry.fromTailIndex,
    tile: take(entry.tile),
  }))

  const drawOrder: Array<TileType | null> = Array(134).fill(null)
  const dealTargets = [
    3, 3, 3, 3, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2,
    3, 3, 3, 3, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2,
    3, 3, 3, 3, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2,
    3, 0, 1, 2, 3,
  ]
  let s0 = 0
  let s1 = 0
  let s3 = 0
  dealTargets.forEach((seat, idx) => {
    if (seat === 0 && s0 < seat0Initial.length) drawOrder[idx] = seat0Initial[s0++]
    if (seat === 1 && s1 < seat1Initial.length) drawOrder[idx] = seat1Initial[s1++]
    if (seat === 3 && s3 < seat3Initial.length) drawOrder[idx] = seat3Initial[s3++]
  })

  for (const entry of drawsAfterDeal) {
    drawOrder[53 + entry.offset] = entry.tile
  }
  for (const entry of tailOverrides) {
    drawOrder[134 - 1 - entry.fromTailIndex] = entry.tile
  }

  pool.sort((a, b) => (a === 'green' ? 1 : b === 'green' ? -1 : a.localeCompare(b)))
  for (let i = 0; i < drawOrder.length; i += 1) {
    if (!drawOrder[i]) drawOrder[i] = pool.shift()!
  }

  const ring: TileType[] = Array(136)
  const flipStack = 15
  const openingStack = 19
  ring[flipStack * 2] = flipTile
  ring[flipStack * 2 + 1] = flipBottom
  let cursor = 0
  for (let step = 0; step < 68; step += 1) {
    const stack = (openingStack + step) % 68
    if (stack === flipStack) continue
    ring[stack * 2] = drawOrder[cursor++]!
    ring[stack * 2 + 1] = drawOrder[cursor++]!
  }
  return ring
}

function passiveController(discardPicker?: (hand: TileType[]) => number): LotusController {
  return {
    async requestTurn(ctx) {
      const idx = discardPicker ? discardPicker(ctx.hand) : ctx.hand.length - 1
      return { kind: 'discard', handIndex: idx }
    },
    async requestDiscardHu() { return { kind: 'pass' } },
    async requestClaim() { return { kind: 'pass' } },
    async requestChi() { return { kind: 'pass' } },
    async requestRobKong() { return 'pass' },
  }
}

async function advanceUntilUserTurn(game: ReturnType<typeof useLotusGame>, maxSteps = 40) {
  for (let i = 0; i < maxSteps; i += 1) {
    if (game.isUserTurn.value) return
    await vi.advanceTimersByTimeAsync(200)
  }
  throw new Error(`Did not reach user turn; phase=${game.phase.value}, current=${game.currentPlayer.value}`)
}

describe('发财可选正常打出或点击按钮补牌尾', () => {
  it('摸到发财不再自动补牌，而是正常进入手牌并激活「发财」按钮；点击按钮置旁并从牌尾补摸', async () => {
    stubWindow()
    const ringWall = buildDeterministicRingWall({
      flipTile: 'east', // 钻牌 south，发财非钻牌
      seat0Initial: ['m1', 'm2', 'm3', 'p1', 'p2', 'p3', 's1', 's2', 's3', 'm5', 'm6', 'm7', 'west'],
      drawsAfterDeal: [{ offset: 0, tile: 'green' }],
      // 首次尾摸取物理尾墩上层 drawOrder[132]（fromTailIndex = 1）
      tailOverrides: [{ fromTailIndex: 1, tile: 'west' }],
    })
    const game = useLotusGame({
      instantOpening: true,
      headless: true,
      countdownEnabled: false,
      playSound: () => {},
      playSoundAndWait: async () => {},
      aiControllers: [passiveController(), passiveController(), passiveController()],
    })

    await game.startGame('east', {
      initialWall: ringWall,
      openingSecondDice: [1, 1],
      dealer: 3,
    })
    await advanceUntilUserTurn(game)

    // 摸到发财直接进入手牌，不自动移入 greenDiscards
    expect(game.players[0].hand).toHaveLength(14)
    expect(game.players[0].hand[game.players[0].drawnTileIndex]).toBe('green')
    expect(game.players[0].greenDiscards).toEqual([])
    expect(game.capabilities.value.greenDraw?.available).toBe(true)

    const wallBefore = game.wall.value.length
    game.capabilities.value.greenDraw!.execute()
    await vi.advanceTimersByTimeAsync(50)

    // 触发「发财」后：发财置旁到 greenDiscards，从牌尾补摸到 'west'，牌墙减少 1，手牌仍 14 张并可自摸胡
    expect(game.players[0].greenDiscards).toEqual(['green'])
    expect(game.players[0].discards).toEqual([])
    expect(game.wall.value.length).toBe(wallBefore - 1)
    expect(game.players[0].hand).toHaveLength(14)
    expect(game.players[0].hand[game.players[0].drawnTileIndex]).toBe('west')
    expect(game.capabilities.value.greenDraw?.available).toBe(false)
    expect(game.userCanHu.value).toBe(true)
  })

  it('发财可以正常打出进入牌河，不触发补尾牌，也不会强制改打发财', async () => {
    stubWindow()
    const ringWall = buildDeterministicRingWall({
      flipTile: 'east',
      seat0Initial: ['green', 'm1', 'm2', 'm3', 'p1', 'p2', 'p3', 's1', 's2', 's3', 'm5', 'm6', 'west'],
      drawsAfterDeal: [{ offset: 0, tile: 'north' }],
    })
    const game = useLotusGame({
      instantOpening: true,
      headless: true,
      countdownEnabled: false,
      playSound: () => {},
      playSoundAndWait: async () => {},
      aiControllers: [passiveController(), passiveController(), passiveController()],
    })

    await game.startGame('east', {
      initialWall: ringWall,
      openingSecondDice: [1, 1],
      dealer: 3,
    })
    await advanceUntilUserTurn(game)

    // 1. 先打出一张非发财牌（north）：发财应继续保留在手牌中，不被强制打出
    const northIdx = game.players[0].hand.indexOf('north')
    expect(northIdx).toBeGreaterThanOrEqual(0)
    game.userDiscard(northIdx)
    await vi.advanceTimersByTimeAsync(10)
    expect(game.players[0].discards).toContain('north')
    expect(game.players[0].greenDiscards).toEqual([])
    expect(game.players[0].hand).toContain('green')

    // 2. 下一轮轮回本家，选择正常打出发财：发财应进入普通牌河 discards，而非 greenDiscards
    await advanceUntilUserTurn(game)
    const greenIdx = game.players[0].hand.indexOf('green')
    expect(greenIdx).toBeGreaterThanOrEqual(0)
    const wallBeforeDiscard = game.wall.value.length
    game.userDiscard(greenIdx)
    await vi.advanceTimersByTimeAsync(10)

    expect(game.players[0].discards).toContain('green')
    expect(game.players[0].greenDiscards).toEqual([])
    expect(game.wall.value.length).toBe(wallBeforeDiscard)
    expect(game.players[0].hand).toHaveLength(13)
  })

  it('发财作为钻牌（翻红中）或牌墙剩余不超过死墙时，不显示「发财」按钮', async () => {
    stubWindow()
    const ringWall = buildDeterministicRingWall({
      flipTile: 'red', // 翻红中 => 钻牌为发财 ('green')
      seat0Initial: ['green', 'm1', 'm2', 'm3', 'p1', 'p2', 'p3', 's1', 's2', 's3', 'm5', 'm6', 'west'],
      drawsAfterDeal: [{ offset: 0, tile: 'north' }],
    })
    const game = useLotusGame({
      instantOpening: true,
      headless: true,
      countdownEnabled: false,
      playSound: () => {},
      playSoundAndWait: async () => {},
      aiControllers: [passiveController(), passiveController(), passiveController()],
    })

    await game.startGame('east', {
      initialWall: ringWall,
      openingSecondDice: [1, 1],
      dealer: 3,
    })
    await advanceUntilUserTurn(game)

    expect(game.jokerTiles.value).toEqual(['green'])
    expect(canUseGreenDraw(game.players[0].hand, game.jokerTiles.value)).toBe(false)
    expect(game.capabilities.value.greenDraw?.available).toBe(false)

    // 非钻牌但牌墙只剩死墙时也不显示
    const ringWall2 = buildDeterministicRingWall({
      flipTile: 'east',
      seat0Initial: ['green', 'm1', 'm2', 'm3', 'p1', 'p2', 'p3', 's1', 's2', 's3', 'm5', 'm6', 'west'],
      drawsAfterDeal: [{ offset: 0, tile: 'north' }],
    })
    const game2 = useLotusGame({
      instantOpening: true,
      headless: true,
      countdownEnabled: false,
      playSound: () => {},
      playSoundAndWait: async () => {},
      aiControllers: [passiveController(), passiveController(), passiveController()],
    })
    await game2.startGame('east', {
      initialWall: ringWall2,
      openingSecondDice: [1, 1],
      dealer: 3,
    })
    await advanceUntilUserTurn(game2)
    expect(game2.capabilities.value.greenDraw?.available).toBe(true)
    game2.wall.value = game2.wall.value.slice(0, DEAD_WALL_TILES)
    expect(game2.capabilities.value.greenDraw?.available).toBe(false)
  })

  it('AI 遇到非钻发财就立即补花，牌墙无余牌或发财为钻时正常弃牌', () => {
    const hand: TileType[] = ['m1', 'm2', 'm3', 'p1', 'p2', 'p3', 's1', 's2', 's3', 'm5', 'm5', 'm6', 'm7', 'green']
    expect(decideTurn({
      hand, melds: [], exposedMelds: 0, kongBloom: false, jokers: ['white'], wallCount: 40,
    })).toEqual({ kind: 'green-draw' })

    // 即使手牌里有其他孤张且默认不会先打发财，只要持有非钻发财也立即补花
    const looseHandWithGreen: TileType[] = [
      'm1', 'm2', 'm9', 'p1', 'p4', 'p9', 's2', 's5', 's8', 'east', 'south', 'west', 'north', 'green',
    ]
    expect(decideTurn({
      hand: looseHandWithGreen, melds: [], exposedMelds: 0, kongBloom: false, jokers: ['white'], wallCount: 40,
    })).toEqual({ kind: 'green-draw' })

    expect(decideTurn({
      hand, melds: [], exposedMelds: 0, kongBloom: false, jokers: ['white'], wallCount: DEAD_WALL_TILES,
    }).kind).toBe('discard')

    const nonWinHandWithJokerGreen: TileType[] = [
      'm1', 'm2', 'm3', 'p1', 'p2', 'p3', 's1', 's2', 's3', 'm5', 'm9', 'p9', 'north', 'green',
    ]
    const jokerDecision = decideTurn({
      hand: nonWinHandWithJokerGreen, melds: [], exposedMelds: 0, kongBloom: false, jokers: ['green'], wallCount: 40,
    })
    expect(jokerDecision.kind).toBe('discard')
  })

  it('AI 碰牌后手牌含非钻发财时，不直接带 discardIndex 弃牌而交由下拍补花', () => {
    const hand: TileType[] = ['m1', 'm2', 'm3', 'p1', 'p2', 'p3', 's1', 's2', 's3', 'm5', 'm5', 'p9', 'green']
    const claim = decideClaim({
      hand,
      exposedMelds: 0,
      tile: 'm5',
      from: 1,
      canGang: false,
      canPeng: true,
      chiOptions: [],
      jokers: ['white'],
      wallCount: 40,
    })
    expect(claim).toEqual({ kind: 'peng' })
  })

  it('LLM AI 遇到可补花的非钻发财时直接短路返回 green-draw', async () => {
    const controller = new LotusLlmController({
      providerType: 'openai',
      baseUrl: 'http://127.0.0.1:1',
      apiKey: 'test-key',
      model: 'test-model',
      style: '稳健',
      timeoutMs: 100,
    })
    const action = await controller.requestTurn({
      hand: ['m1', 'm2', 'm9', 'p1', 'p4', 'p9', 's2', 's5', 's8', 'east', 'south', 'west', 'north', 'green'],
      melds: [],
      exposedMelds: 0,
      kongBloom: false,
      skipDraw: false,
      isDealer: false,
      jokers: ['white'],
      wallCount: 40,
    })
    expect(action).toEqual({ kind: 'green-draw' })
  })

  it('联机远端控制器在 turn_request 携带 canGreenDraw 并映射 green_draw 动作', async () => {
    const room = createMockVibeRoom(true)
    const controller = new LotusRemotePlayerController(room, 'peer-1')

    const pending = controller.requestTurn({
      hand: ['green', 'm1', 'm2', 'm3', 'p1', 'p2', 'p3', 's1', 's2', 's3', 'm5', 'm5', 'm6', 'm7'],
      melds: [],
      exposedMelds: 0,
      kongBloom: false,
      skipDraw: false,
      isDealer: false,
      jokers: ['south'],
      wallCount: 40,
    })

    const request = room.sent[0].message as { kind: string; ctx: { canGreenDraw?: boolean } }
    expect(request.kind).toBe('turn_request')
    expect(request.ctx.canGreenDraw).toBe(true)

    room.emit('peer-1', { type: 'green_draw' })
    await expect(pending).resolves.toEqual({ kind: 'green-draw' })
  })
})
