import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Meld, TileType } from '../../core/contracts/types'
import { createWall } from '../../core/rules/tiles'
import { resolveRoundResultPresentation } from '../../../theme/themeEventPresentation'
import { useLotusGame } from './lotusGame'
import { evaluateKongDiceEligibility, scoreFan } from './lotusRules'
import {
  buildDrawOrderWall,
  buildDrawOrderWallSlots,
  buildRemainingPhysicalStacks,
  DEAD_WALL_TILES,
  diceCountForRemainingStacks,
  resolveFlip,
  resolveOpeningFromDice,
  selectDiceFlipFromTail,
} from './lotusWall'
import type { LotusController } from './lotusControllers'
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
 * thrower=3, 下家 seat=0 跳过 1 墩 => flipStack=15, openingStack=19）。
 * 牌墙发牌顺序从 stack=19 顺时针跳过 stack=15：
 * - drawOrder[0..52] 发给 4 家起手牌（庄家 seat=3 14 张，其余 13 张）
 * - drawOrder[53..] 为后续顺摸张；末尾为牌尾。
 */
function buildDeterministicRingWall(options: {
  flipTile?: TileType
  flipBottomTile?: TileType
  seat0Initial: TileType[]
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

  const flipTile = take(options.flipTile ?? 'green') // 默认翻绿发 => 钻牌为白板 ('white')
  const flipBottom = take(options.flipBottomTile ?? 's7')
  const seat0Initial = options.seat0Initial.map(take)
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
  let s3 = 0
  dealTargets.forEach((seat, idx) => {
    if (seat === 0 && s0 < seat0Initial.length) drawOrder[idx] = seat0Initial[s0++]
    if (seat === 3 && s3 < seat3Initial.length) drawOrder[idx] = seat3Initial[s3++]
  })

  for (const entry of drawsAfterDeal) {
    drawOrder[53 + entry.offset] = entry.tile
  }
  for (const entry of tailOverrides) {
    drawOrder[134 - 1 - entry.fromTailIndex] = entry.tile
  }

  // 用剩余牌填满空槽（尽量避免绿发干扰自动补花）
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

describe('带杠掷色子与直杠纯规则 / 牌墙 / 计分', () => {
  it('流局死墙为 4 墩（8 张），掷色子颗数按 >12 墩投 2 颗、否则投 1 颗', () => {
    expect(DEAD_WALL_TILES).toBe(8)
    expect(diceCountForRemainingStacks(13)).toBe(2)
    expect(diceCountForRemainingStacks(12)).toBe(1)
    expect(diceCountForRemainingStacks(8)).toBe(1)
    expect(diceCountForRemainingStacks(7)).toBe(1)
    expect(diceCountForRemainingStacks(5)).toBe(1)
  })

  it('从牌尾数第 N 墩翻牌：上层优先、命中钻墩直接翻钻底张、超墩数投空失败', () => {
    const ring = buildDeterministicRingWall({
      flipTile: 'green',
      flipBottomTile: 'm9',
      seat0Initial: ['m1', 'm2', 'm3', 'p1', 'p2', 'p3', 's1', 's2', 's3', 'east', 'east', 'east', 's7'],
    })
    const flip = resolveFlip(ring, 3, [1, 1])
    expect(flip.flipStack).toBe(15)
    expect(flip.flipBottomTile).toBe('m9')

    const openingStack = resolveOpeningFromDice(3, [1, 1])
    expect(openingStack).toBe(19)
    const wall = buildDrawOrderWall(ring, openingStack, flip.flipStack)
    const slots = buildDrawOrderWallSlots(ring, openingStack, flip.flipStack)

    // 物理环顺序从 openingStack=19 顺时针：19..67, 0..14, 15(flipStack), 16, 17, 18
    // 所以从牌尾(18)倒数：1=18, 2=17, 3=16, 4=15(flipStack!)
    const stacks = buildRemainingPhysicalStacks(wall, slots, openingStack, flip.flipStack, flip.flipBottomTile)
    expect(stacks.length).toBe(68)
    expect(stacks[stacks.length - 4].isFlipStack).toBe(true)

    const hitFlip = selectDiceFlipFromTail(stacks, 4)
    expect(hitFlip).toEqual({
      hit: true,
      tile: 'm9',
      isFlipBottom: true,
      stackIndex: 15,
      wallSlotIndex: 128,
    })

    const hitTailTop = selectDiceFlipFromTail(stacks, 1)
    expect(hitTailTop.hit).toBe(true)
    if (hitTailTop.hit) {
      expect(hitTailTop.isFlipBottom).toBe(false)
      expect(hitTailTop.stackIndex).toBe(18)
      expect(hitTailTop.tile).toBe(ring[18 * 2])
    }

    // 仅剩 5 墩时投出 6 点 => 投空失败
    const shortStacks = stacks.slice(-5)
    expect(selectDiceFlipFromTail(shortStacks, 6)).toEqual({ hit: false })
  })

  it('带杠资格判定：已放倒 1 杠剩 10 张听牌 / 听所有牌，及唯一暗杠在手未放倒 14 张', () => {
    const exposedGang: Meld[] = [{ type: 'gang', tile: 'east', tiles: ['east', 'east', 'east', 'east'], from: 1 }]
    // 10 张普通听牌（听 s7）
    const partial = evaluateKongDiceEligibility(
      ['m1', 'm2', 'm3', 'p1', 'p2', 'p3', 's1', 's2', 's3', 's7'],
      exposedGang,
      ['white'],
    )
    expect(partial.canRollDice).toBe(true)
    expect(partial.canStraightKong).toBe(false)
    expect(partial.autoConcealedKongTile).toBeNull()

    // 10 张单吊钻牌（听所有牌）=> 同时满足掷色子与直杠
    const allWaits = evaluateKongDiceEligibility(
      ['m1', 'm2', 'm3', 'p1', 'p2', 'p3', 's1', 's2', 's3', 'white'],
      exposedGang,
      ['white'],
    )
    expect(allWaits.canRollDice).toBe(true)
    expect(allWaits.canStraightKong).toBe(true)
    expect(allWaits.autoConcealedKongTile).toBeNull()

    // 未放倒唯一暗杠在手（14 张 = 4 张暗杠 + 10 张单吊钻牌）=> 自动识别待强制放倒暗杠
    const concealedInHand = evaluateKongDiceEligibility(
      ['east', 'east', 'east', 'east', 'm1', 'm2', 'm3', 'p1', 'p2', 'p3', 's1', 's2', 's3', 'white'],
      [],
      ['white'],
    )
    expect(concealedInHand.canRollDice).toBe(true)
    expect(concealedInHand.canStraightKong).toBe(true)
    expect(concealedInHand.autoConcealedKongTile).toBe('east')
  })

  it('计分倍率：掷色子整体 ×4 叠加杠倍率，直杠按平胡自摸 ×8 叠加庄家与杠倍率', () => {
    const winHand: TileType[] = ['m1', 'm2', 'm3', 'p1', 'p2', 'p3', 's1', 's2', 's3', 's7', 's7']
    const baseSelfDraw = scoreFan(winHand, 1, ['white'], {
      dealer: false, selfDraw: true, robbedKong: false, kongBloom: false, tianhu: false, dihu: false,
      exposedKongCount: 1,
    })!
    const diceKong = scoreFan(winHand, 1, ['white'], {
      dealer: false, selfDraw: true, robbedKong: false, kongBloom: false, tianhu: false, dihu: false,
      diceKongWin: true,
      exposedKongCount: 1,
    })!
    expect(diceKong.fan).toBe(baseSelfDraw.fan * 4)
    expect(diceKong.settlement.total).toBe(baseSelfDraw.settlement.total * 4)
    expect(diceKong.patterns).toContainEqual({ label: '掷色子', multiplier: 4 })

    // 直杠：手牌仅 10 张（无第 11 张），按平胡自摸 ×8 + 暗杠(×3)
    const tenHand: TileType[] = ['m1', 'm2', 'm3', 'p1', 'p2', 'p3', 's1', 's2', 's3', 'white']
    const straight = scoreFan(tenHand, 1, ['white'], {
      dealer: false, selfDraw: true, robbedKong: false, kongBloom: false, tianhu: false, dihu: false,
      straightKongWin: true,
      concealedKongCount: 1,
    })!
    // 基础闲自摸 total=800，×8=6400，暗杠 +2 倍 (×3) => 19200；fan = 1 * 2(自摸) * 8(直杠) * 3(暗杠) = 48
    expect(straight.fan).toBe(48)
    expect(straight.settlement.total).toBe(19200)
    expect(straight.patterns).toContainEqual({ label: '直杠', multiplier: 8 })
    expect(straight.patterns).toContainEqual({ label: '暗杠', multiplier: 3 })
  })
})

describe('带杠掷色子与直杠端到端对局模拟', () => {
  it('第 1 个明杠不补牌、当拍必须先打一张（不弹按钮），下次摸牌后才弹掷色子，翻中钻底张直接 4× 胡牌', async () => {
    stubWindow()
    // 庄家 seat=3 首弃 'east'，seat=0 明杠（第 1 杠），不补牌，打出 'p9' 后剩 9 张，
    // 下轮 seat=0 摸入 's7' 变 10 张（听 s7），掷色子投出 2+2=4 恰好命中翻钻墩（stack 15），
    // 翻出钻底张 's7' 直接胡牌 4×！
    const ring = buildDeterministicRingWall({
      flipTile: 'green', // 钻牌 = white
      flipBottomTile: 's7',
      seat0Initial: [
        'east', 'east', 'east',
        'm1', 'm2', 'm3',
        'p1', 'p2', 'p3',
        's1', 's2', 's3',
        'p9',
      ],
      seat3Initial: [
        'east', 'm4', 'm5', 'm6', 'p4', 'p5', 'p6', 's4', 's5', 's6', 'south', 'west', 'north', 'm9',
      ],
      drawsAfterDeal: [
        { offset: 0, tile: 'm8' }, // seat=1 摸
        { offset: 1, tile: 'p8' }, // seat=2 摸
        { offset: 2, tile: 's8' }, // seat=3 摸
        { offset: 3, tile: 's7' }, // seat=0 下轮摸入 => 10 张听 s7！
      ],
    })

    const game = useLotusGame({
      instantOpening: true,
      headless: true,
      countdownEnabled: false,
      rollDie: () => 2, // 剩余 >12 墩投 2 颗 => 2+2=4 => 精确命中 flipStack(15) 钻底张 s7
      aiControllers: [
        passiveController(),
        passiveController(),
        passiveController((hand) => Math.max(0, hand.indexOf('east'))), // seat=3 优先打 east 给 seat=0 明杠
      ],
    })

    const startPromise = game.startGame('east', {
      dealer: 3,
      initialWall: ring,
      openingDice: [1, 1],
      openingSecondDice: [1, 1],
    })
    await vi.advanceTimersByTimeAsync(2000)
    await startPromise

    // seat=3 打出 east，seat=0 收到明杠提示
    expect(game.actionPrompt.value?.type).toBe('claim')
    expect(game.actionPrompt.value?.canGang).toBe(true)
    const wallBeforeFirstGang = game.wall.value.length

    // seat=0 执行第 1 个明杠：不补牌、当拍不能弹掷色子，必须先打出一张牌！
    game.userGangFromDiscard()
    await vi.advanceTimersByTimeAsync(1000)

    expect(game.wall.value.length).toBe(wallBeforeFirstGang) // 第 1 个杠不补牌
    expect(game.players[0].hand.length).toBe(10)
    expect(game.isUserTurn.value).toBe(true)
    expect(game.capabilities.value.rollDice?.available).toBe(false)
    expect(game.capabilities.value.straightKong?.available).toBe(false)

    // seat=0 打出孤张 p9 => 手牌剩 9 张
    const p9Idx = game.players[0].hand.indexOf('p9')
    expect(p9Idx).toBeGreaterThanOrEqual(0)
    game.userDiscard(p9Idx)
    await vi.advanceTimersByTimeAsync(3000)

    // 轮转一圈回到 seat=0 摸入 s7 => 手牌变 10 张听 s7，此时弹出「掷色子」（不弹「直杠」）
    expect(game.isUserTurn.value).toBe(true)
    expect(game.players[0].hand.length).toBe(10)
    expect(game.capabilities.value.rollDice?.available).toBe(true)
    expect(game.capabilities.value.straightKong?.available).toBe(false)

    // 发动掷色子 => 2+2=4 翻出钻底张 s7 直接胡牌（4× + 明杠 ×2）
    game.capabilities.value.rollDice?.execute()
    await vi.advanceTimersByTimeAsync(5000)

    expect(game.phase.value).toBe('settled')
    expect(game.result.value?.winnerIndex).toBe(0)
    expect(game.result.value?.winType).toBe('dice-kong')
    expect(game.result.value?.diceKongWin).toBe(true)
    expect(resolveRoundResultPresentation(game.result.value).label).toBe('掷色子')
    expect(game.result.value?.details).toContainEqual({ label: '掷色子', multiplier: 4 })
    expect(game.result.value?.details).toContainEqual({ label: '明杠', multiplier: 2 })
  })

  it('掷色子翻出不能胡（含非钻发财）自动打出且他家不可碰杠，随后锁定全自动摸打直至 4× 胡牌', async () => {
    stubWindow()
    // seat=0 已有暗杠（先留在手里），摸牌后 14 张，点击掷色子强制放倒暗杠；
    // 牌尾倒数第 2 墩上层是 'green'（非钻发财）=> 翻出不能胡且不补发财，自动打出，
    // 即使下家 seat=1 手里有多张牌也不可碰杠；此后 seat=0 进入自动摸打，
    // 下一轮自动摸入 'm9'（不能胡）自动打出，再下一轮自动摸入 's7' 直接胡牌 4×！
    const ring = buildDeterministicRingWall({
      flipTile: 'green', // 钻牌 = white，绿发本身不是钻牌！
      flipBottomTile: 'p9',
      seat0Initial: [
        'east', 'east', 'east', 'east',
        'm1', 'm2', 'm3',
        'p1', 'p2', 'p3',
        's1', 's2', 's3',
      ],
      seat3Initial: [
        'm4', 'm5', 'm6', 'p4', 'p5', 'p6', 's4', 's5', 's6', 'south', 'west', 'north', 'm7', 'm8',
      ],
      drawsAfterDeal: [
        { offset: 0, tile: 's7' }, // seat=0 第 1 次摸牌 => 4 east + 9 面子 + s7 (14 张，听 s7)
        { offset: 1, tile: 'm4' }, // seat=1 摸
        { offset: 2, tile: 'p4' }, // seat=2 摸
        { offset: 3, tile: 's4' }, // seat=3 摸
        { offset: 4, tile: 'm9' }, // seat=0 自动摸打第 1 次：摸 m9 不能胡 => 自动打出
        { offset: 5, tile: 'm5' }, // seat=1 摸
        { offset: 6, tile: 'p5' }, // seat=2 摸
        { offset: 7, tile: 's5' }, // seat=3 摸
        { offset: 8, tile: 's7' }, // seat=0 自动摸打第 2 次：摸 s7 直接胡牌 4×！
      ],
      tailOverrides: [
        // 牌尾倒数第 2 墩（stack 17）上层 => drawOrder 下标 134 - 4 = 130 (fromTailIndex = 3)
        { fromTailIndex: 3, tile: 'green' },
      ],
    })

    const game = useLotusGame({
      instantOpening: true,
      headless: true,
      countdownEnabled: false,
      rollDie: () => 1, // 2 颗 => 1+1=2 => 命中牌尾第 2 墩（stack 17）上层 'green'
      aiControllers: [
        passiveController(),
        passiveController(),
        passiveController(),
      ],
    })

    const startPromise = game.startGame('east', {
      dealer: 3,
      initialWall: ring,
      openingDice: [1, 1],
      openingSecondDice: [1, 1],
    })
    await vi.advanceTimersByTimeAsync(2500)
    await startPromise

    expect(game.isUserTurn.value).toBe(true)
    expect(game.players[0].hand.length).toBe(14)
    expect(game.players[0].melds.length).toBe(0)
    expect(game.capabilities.value.rollDice?.available).toBe(true)
    expect(game.capabilities.value.straightKong?.available).toBe(false)

    // 点击掷色子 => 强制放倒 east 暗杠 => 翻出 green 不能胡 => 不补发财直接自动打出 => 自动摸打至摸 s7 胡 4×
    game.capabilities.value.rollDice?.execute()
    await vi.advanceTimersByTimeAsync(8000)

    expect(game.players[0].melds.some((m) => m.type === 'angang' && m.tile === 'east')).toBe(true)
    expect(game.players[0].discards).toContain('green')
    expect(game.players[0].discards).toContain('m9')
    expect(game.players[0].greenDiscards ?? []).toHaveLength(0) // 掷色子翻出的发财不触发发财补摸
    expect(game.phase.value).toBe('settled')
    expect(game.result.value?.winnerIndex).toBe(0)
    expect(game.result.value?.winType).toBe('dice-kong')
    expect(game.result.value?.details).toContainEqual({ label: '掷色子', multiplier: 4 })
    expect(game.result.value?.details).toContainEqual({ label: '暗杠', multiplier: 3 })
  })

  it('听所有牌且手里有唯一暗杠时，同时出现「掷色子」与「直杠」，点击直杠强制放倒并按平胡自摸 ×8 叠加暗杠结算', async () => {
    stubWindow()
    const ring = buildDeterministicRingWall({
      flipTile: 'green', // 钻牌 = white
      flipBottomTile: 'm9',
      seat0Initial: [
        'east', 'east', 'east', 'east',
        'm1', 'm2', 'm3',
        'p1', 'p2', 'p3',
        's1', 's2', 's3',
      ],
      seat3Initial: [
        'm4', 'm5', 'm6', 'p4', 'p5', 'p6', 's4', 's5', 's6', 'south', 'west', 'north', 'm7', 'm8',
      ],
      drawsAfterDeal: [
        { offset: 0, tile: 'white' }, // seat=0 摸入钻牌 white => 4 east + 9 面子 + 1 钻 => 听所有牌！
      ],
    })

    const game = useLotusGame({
      instantOpening: true,
      headless: true,
      countdownEnabled: false,
      aiControllers: [
        passiveController(),
        passiveController(),
        passiveController(),
      ],
    })

    const startPromise = game.startGame('east', {
      dealer: 3,
      initialWall: ring,
      openingDice: [1, 1],
      openingSecondDice: [1, 1],
    })
    await vi.advanceTimersByTimeAsync(2500)
    await startPromise

    expect(game.isUserTurn.value).toBe(true)
    expect(game.capabilities.value.rollDice?.available).toBe(true)
    expect(game.capabilities.value.straightKong?.available).toBe(true)

    game.capabilities.value.straightKong?.execute()
    await vi.advanceTimersByTimeAsync(5000)

    expect(game.players[0].melds.some((m) => m.type === 'angang' && m.tile === 'east')).toBe(true)
    expect(game.phase.value).toBe('settled')
    expect(game.result.value?.winnerIndex).toBe(0)
    expect(game.result.value?.winType).toBe('straight-kong')
    expect(game.result.value?.straightKongWin).toBe(true)
    expect(resolveRoundResultPresentation(game.result.value).label).toBe('直杠')
    // 平胡(1) × 自摸(2) × 直杠(8) × 暗杠(3) = 48 番，闲家自摸总分 800 × 8 × 3 = 19200
    expect(game.result.value?.multiplier).toBe(48)
    expect(game.result.value?.totalWon).toBe(19200)
  })

  it('第 2 个暗杠视为发动一次发财：放倒后从牌尾补摸一张，且剩余 ≤7 墩投空失败时退回本回合正常出牌', async () => {
    stubWindow()
    const ring = buildDeterministicRingWall({
      flipTile: 'green', // 钻牌 = white
      flipBottomTile: 'm9',
      seat0Initial: [
        'east', 'east', 'east', 'east',
        'south', 'south', 'south', 'south',
        'm1', 'm2', 'm3',
        'p1', 'p2',
      ],
      seat3Initial: [
        'm4', 'm5', 'm6', 'p4', 'p5', 'p6', 's4', 's5', 's6', 'west', 'north', 'm7', 'm8', 'p8',
      ],
      drawsAfterDeal: [
        { offset: 0, tile: 'p3' }, // seat=0 第 1 次摸牌 => 4 east + 4 south + m123 + p123 (14 张)
        { offset: 1, tile: 's1' },
        { offset: 2, tile: 's2' },
        { offset: 3, tile: 's3' },
        { offset: 4, tile: 'p7' }, // seat=0 第 2 次摸牌 => 4 south + m123 + p12 + p7
      ],
      tailOverrides: [
        // 牌尾最后一墩上层（fromTailIndex=1）放普通牌，避免触发连续发财补摸影响牌墙张数断言
        { fromTailIndex: 1, tile: 's8' },
      ],
    })

    const game = useLotusGame({
      instantOpening: true,
      headless: true,
      countdownEnabled: false,
      rollDie: () => 6, // 仅剩 5 墩时投出 6 点 => 投空失败
      aiControllers: [
        passiveController(),
        passiveController(),
        passiveController(),
      ],
    })

    const startPromise = game.startGame('east', {
      dealer: 3,
      initialWall: ring,
      openingDice: [1, 1],
      openingSecondDice: [1, 1],
    })
    await vi.advanceTimersByTimeAsync(2500)
    await startPromise

    // 主动放倒第 1 个暗杠 east：不补牌，本回合必须先打一张
    const wallBefore1 = game.wall.value.length
    game.userGang('east')
    await vi.advanceTimersByTimeAsync(500)
    expect(game.wall.value.length).toBe(wallBefore1)
    expect(game.players[0].hand.length).toBe(10)
    expect(game.capabilities.value.rollDice?.available).toBe(false)

    // 打出一张 p3（剩 9 张），轮转回来再摸一张（变 10 张）
    const p3Idx = game.players[0].hand.indexOf('p3')
    game.userDiscard(p3Idx)
    await vi.advanceTimersByTimeAsync(2500)

    // 此时已有 1 个暗杠 east，主动放倒第 2 个暗杠 south => 视同发财，从牌尾补摸 1 张！
    const wallBefore2 = game.wall.value.length
    game.userGang('south')
    await vi.advanceTimersByTimeAsync(500)
    expect(game.wall.value.length).toBe(wallBefore2 - 1)
    expect(game.players[0].hand.length).toBe(7) // 10 - 4 + 1 = 7 张

    // 构造剩余 5 墩（wall 留 8 张即 4 墩 + 翻钻墩 1 墩 = 共 5 物理墩），手牌设为 7 张听 s7
    game.wall.value.splice(0, game.wall.value.length - 8)
    game.players[0].hand.splice(0, game.players[0].hand.length, 'm1', 'm2', 'm3', 'p1', 'p2', 'p3', 's7')
    await vi.advanceTimersByTimeAsync(50)

    expect(game.capabilities.value.rollDice?.available).toBe(true)
    game.capabilities.value.rollDice?.execute()
    await vi.advanceTimersByTimeAsync(500)

    // 剩余 5 墩投出 6 点 => 投空失败，仍停留在 seat=0 本回合正常出牌（手牌仍 7 张，未进入自动摸打锁定）
    expect(game.phase.value).toBe('discard')
    expect(game.isUserTurn.value).toBe(true)
    expect(game.players[0].hand.length).toBe(7)
    expect(game.capabilities.value.rollDice?.available).toBe(false)
  })

  it('联机远端控制器：turn_request 下发 canRollDice / canStraightKong，并正确接收 roll_dice / straight_kong 且拦截加杠', async () => {
    const room = createMockVibeRoom(true)
    const controller = new LotusRemotePlayerController(room, 'peer-1')
    const turnPromise = controller.requestTurn({
      hand: ['m1', 'm2', 'm3', 'p1', 'p2', 'p3', 's1', 's2', 's3', 'white'],
      melds: [{ type: 'gang', tile: 'east', tiles: ['east', 'east', 'east', 'east'], from: 2 }],
      exposedMelds: 1,
      kongBloom: false,
      skipDraw: false,
      isDealer: false,
      jokers: ['white'],
    })

    const request = room.sent[0].message as { kind: string; ctx: { canRollDice?: boolean; canStraightKong?: boolean } }
    expect(request.kind).toBe('turn_request')
    expect(request.ctx.canRollDice).toBe(true)
    expect(request.ctx.canStraightKong).toBe(true)

    room.emit('peer-1', { type: 'straight_kong' })
    expect(await turnPromise).toEqual({ kind: 'straight-kong' })

    const rollPromise = controller.requestTurn({
      hand: ['m1', 'm2', 'm3', 'p1', 'p2', 'p3', 's1', 's2', 's3', 's7'],
      melds: [{ type: 'gang', tile: 'east', tiles: ['east', 'east', 'east', 'east'], from: 2 }],
      exposedMelds: 1,
      kongBloom: false,
      skipDraw: false,
      isDealer: false,
      jokers: ['white'],
    })
    room.emit('peer-1', { type: 'roll_dice' })
    expect(await rollPromise).toEqual({ kind: 'roll-dice' })

    // 验证加杠消息被拦截回退为弃牌
    const addedPromise = controller.requestTurn({
      hand: ['east', 'm1', 'm2', 'm3', 'p1', 'p2', 'p3', 's1', 's2', 's3', 's7'],
      melds: [{ type: 'peng', tile: 'east', tiles: ['east', 'east', 'east'], from: 2 }],
      exposedMelds: 1,
      kongBloom: false,
      skipDraw: false,
      isDealer: false,
      jokers: ['white'],
    })
    room.emit('peer-1', { type: 'gang', kind: 'added', tile: 'east' })
    expect(await addedPromise).toEqual({ kind: 'discard', handIndex: 10 })
  })
})
