import { afterEach, describe, expect, it, vi } from 'vitest'
import type { GamePlayer } from '../../core/contracts/types'
import { registerLocalLlmVoiceSeat, resetLocalLlmVoiceRegistryForTests } from '../../core/presentation/localLlmVoiceRegistry'
import { createLotusGameState } from './lotusState'
import type { LotusEndGameOptions } from './lotusState'
import { createLotusSettlement } from './lotusSettlement'
import { WIN_CUE_EXIT_DURATION, WIN_CUE_LEAD_DURATION, WIN_EFFECT_DURATION, WIN_EFFECT_SOUND_DELAY, WIN_REVEAL_DURATION } from '../../core/presentation/winEffect'
import { DISCARD_WIN_EFFECT_DELAY } from '../../shared/settlement/settlementTimeline'

function player(seat: number, hand: GamePlayer['hand'] = []): GamePlayer {
  return {
    name: `P${seat}`, avatar: '', score: 1000, seat, hand,
    discards: [], melds: [], redCount: 0, drawnTileIndex: hand.length - 1,
  }
}

afterEach(() => resetLocalLlmVoiceRegistryForTests())

async function flushPromises() {
  for (let index = 0; index < 5; index += 1) await Promise.resolve()
}

function startWinEffect(scheduled: Array<{ callback: () => void; delay: number }>) {
  scheduled.find((item) => item.delay === WIN_CUE_LEAD_DURATION + WIN_CUE_EXIT_DURATION)!.callback()
}

describe('lotusSettlement LLM voice isolation', () => {
  it('LLM 赢家在胡牌成立后立即启动策略感言，并保留胡牌特效音', async () => {
    const state = createLotusGameState()
    state.phase.value = 'thinking'
    state.players.push(
      player(0),
      player(1, ['m1', 'm1', 'm1', 'm2', 'm3', 'm4', 'p2', 'p3', 'p4', 's2', 's3', 's4', 'east', 'east']),
      player(2), player(3),
    )
    const announce = vi.fn()
    registerLocalLlmVoiceSeat(1, '高冷', announce)
    const playSound = vi.fn()
    const scheduled: Array<{ callback: () => void; delay: number }> = []
    const settlement = createLotusSettlement({
      state,
      clearTimers: vi.fn(),
      later: (callback, delay) => { scheduled.push({ callback, delay }); return scheduled.length },
      playSound,
      showTableAction: vi.fn(),
      structuralMeldCount: () => 0,
      getRoundLabel: () => '东一局',
    })

    settlement.endGame(1, { selfDraw: true })

    await flushPromises()
    expect(announce).toHaveBeenCalledTimes(1)
    expect(playSound).not.toHaveBeenCalledWith('zimo.mp3')
    startWinEffect(scheduled)
    scheduled.find((item) => item.delay === WIN_EFFECT_SOUND_DELAY)!.callback()
    expect(playSound).toHaveBeenCalledWith('hu_effect_sound.mp3', 0.72)
    scheduled.find((item) => item.delay === WIN_EFFECT_DURATION)!.callback()
    scheduled.find((item) => item.delay === WIN_REVEAL_DURATION)!.callback()
    await flushPromises()
    expect(state.phase.value).toBe('settled')
  })

  it.each([
    ['self-draw', { selfDraw: true } as LotusEndGameOptions, ['m1', 'm1', 'm1', 'm2', 'm3', 'm4', 'p2', 'p3', 'p4', 's2', 's3', 's4', 'east', 'east'] as GamePlayer['hand']],
    ['discard-win', { sourceFrom: 2, winTile: 'east' } as LotusEndGameOptions, ['m1', 'm1', 'm1', 'm2', 'm3', 'm4', 'p2', 'p3', 'p4', 's2', 's3', 's4', 'east'] as GamePlayer['hand']],
    ['robbed-kong-win', { robbedKong: true, robbedKongPlayerIndex: 2, winTile: 'east' } as LotusEndGameOptions, ['m1', 'm1', 'm1', 'm2', 'm3', 'm4', 'p2', 'p3', 'p4', 's2', 's3', 's4', 'east'] as GamePlayer['hand']],
  ] as const)('胡牌成立后立即启动 %s 赛后感言，完成后放行结算', async (expectedType, endOptions, hand) => {
    const state = createLotusGameState()
    state.phase.value = 'thinking'
    state.players.push(
      player(0), player(1, [...hand]),
      { ...player(2), discards: ['east'] }, player(3),
    )
    const order: string[] = []
    const scheduled: Array<{ callback: () => void; delay: number }> = []
    const settlement = createLotusSettlement({
      state,
      clearTimers: () => { order.push('clear') },
      later: (callback, delay) => { scheduled.push({ callback, delay }); return scheduled.length },
      playSound: vi.fn(),
      showTableAction: vi.fn(),
      structuralMeldCount: () => 0,
      getRoundLabel: () => '东一局',
      isLlmVoiceSeat: () => true,
      announceLlmRoundReactions: ({ winnerIndex, winType }) => {
        order.push(`announce:${winnerIndex}:${winType}`)
      },
    })

    settlement.endGame(1, endOptions)

    expect(order).toEqual(['clear', `announce:1:${expectedType}`])
    await flushPromises()
    scheduled.find((item) => item.delay === DISCARD_WIN_EFFECT_DELAY)?.callback()
    startWinEffect(scheduled)
    scheduled.find((item) => item.delay === WIN_EFFECT_DURATION)!.callback()
    scheduled.find((item) => item.delay === WIN_REVEAL_DURATION)!.callback()
    await flushPromises()
    expect(order).toEqual(['clear', `announce:1:${expectedType}`])
    expect(state.phase.value).toBe('settled')
  })

  it('does not let the single-player registry announce a human win in a headless online game', async () => {
    const state = createLotusGameState()
    state.phase.value = 'thinking'
    state.players.push(
      player(0),
      player(1, ['m1', 'm1', 'm1', 'm2', 'm3', 'm4', 'p2', 'p3', 'p4', 's2', 's3', 's4', 'east', 'east']),
      player(2), player(3),
    )
    const leakedSinglePlayerAnnouncement = vi.fn()
    registerLocalLlmVoiceSeat(1, '高冷', leakedSinglePlayerAnnouncement)
    const onlineAnnouncement = vi.fn()
    const scheduled: Array<{ callback: () => void; delay: number }> = []
    const settlement = createLotusSettlement({
      state,
      clearTimers: vi.fn(),
      later: (callback, delay) => { scheduled.push({ callback, delay }); return scheduled.length },
      playSound: vi.fn(),
      showTableAction: vi.fn(),
      structuralMeldCount: () => 0,
      getRoundLabel: () => '东一局',
      isLlmVoiceSeat: () => false,
      announceLlmRoundReactions: onlineAnnouncement,
    })

    settlement.endGame(1, { selfDraw: true })

    expect(onlineAnnouncement).toHaveBeenCalledWith({ winnerIndex: 1, winType: 'self-draw' })
    startWinEffect(scheduled)
    scheduled.find((item) => item.delay === WIN_EFFECT_DURATION)!.callback()
    scheduled.find((item) => item.delay === WIN_REVEAL_DURATION)!.callback()
    await flushPromises()
    expect(onlineAnnouncement).toHaveBeenCalledTimes(1)
    expect(leakedSinglePlayerAnnouncement).not.toHaveBeenCalled()
  })
})

describe('天地胡收付（10 番 · 每家 底分×10）', () => {
  const PINGHU: GamePlayer['hand'] = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'p2', 'p3', 'p4', 's7', 's7', 's7', 'east', 'east']

  function setupSettlement() {
    const state = createLotusGameState()
    state.phase.value = 'thinking'
    state.dealer.value = 0
    state.players.push(
      player(0), player(1), player(2), player(3),
    )
    const scheduled: Array<{ callback: () => void; delay: number }> = []
    const settlement = createLotusSettlement({
      state,
      clearTimers: vi.fn(),
      later: (callback, delay) => { scheduled.push({ callback, delay }); return scheduled.length },
      playSound: vi.fn(),
      showTableAction: vi.fn(),
      structuralMeldCount: () => 0,
      getRoundLabel: () => '东一局',
    })
    return { state, scheduled, settlement }
  }

  async function runToSettled(scheduled: Array<{ callback: () => void; delay: number }>) {
    await flushPromises()
    scheduled.find((item) => item.delay === DISCARD_WIN_EFFECT_DELAY)?.callback()
    startWinEffect(scheduled)
    scheduled.find((item) => item.delay === WIN_EFFECT_DURATION)!.callback()
    scheduled.find((item) => item.delay === WIN_REVEAL_DURATION)!.callback()
    await flushPromises()
  }

  it('天胡：庄家起手胡，三家各付 1000', async () => {
    const { state, scheduled, settlement } = setupSettlement()
    state.players[0].hand = [...PINGHU]
    state.players[0].drawnTileIndex = PINGHU.length - 1

    settlement.endGame(0, { tianhu: true, selfDraw: true, winHand: [...PINGHU], winTile: 'east' })
    await runToSettled(scheduled)

    expect(state.phase.value).toBe('settled')
    expect(state.result.value).toMatchObject({
      winType: 'tianhu', multiplier: 10, points: 1000, totalWon: 3000,
      details: [{ label: '天胡', multiplier: 10 }],
    })
    expect(state.players.map(({ score }) => score)).toEqual([4000, 0, 0, 0])
  })

  it('地胡：闲家胡庄家首弃，庄家那一笔不翻倍，三家各付 1000', async () => {
    const { state, scheduled, settlement } = setupSettlement()
    // 闲家 1 听 east：10 张面子 + 单张 east。
    state.players[1].hand = PINGHU.slice(0, 13)
    state.players[1].drawnTileIndex = -1
    // 庄家 0 的首弃就是 east（地胡的来源）。
    state.players[0].discards = ['east']

    settlement.endGame(1, { dihu: true, winTile: 'east', winHand: [...PINGHU], sourceFrom: 0 })
    await runToSettled(scheduled)

    expect(state.result.value).toMatchObject({
      winType: 'dihu', multiplier: 10, points: 1000, totalWon: 3000,
      details: [{ label: '地胡', multiplier: 10 }],
    })
    // 庄家（同时是点炮者）只付 1000，没有 ×2。
    expect(state.players.map(({ score }) => score)).toEqual([0, 4000, 0, 0])
  })

  it('胡牌者自身的明/暗杠在胡牌结算时计入最终得分加倍，他家杠牌不计', async () => {
    const { state, scheduled, settlement } = setupSettlement()
    // 闲家 1 有 1 个明杠 + 1 个暗杠（2 副露），手牌 8 张成平胡；庄家 0 也有 1 个暗杠但不应计入闲家 1。
    state.players[0].melds = [{ type: 'angang', tile: 'p9', tiles: ['p9', 'p9', 'p9', 'p9'] }]
    state.players[1].melds = [
      { type: 'gang', tile: 'm9', from: 0, tiles: ['m9', 'm9', 'm9', 'm9'] },
      { type: 'angang', tile: 's9', tiles: ['s9', 's9', 's9', 's9'] },
    ]
    const winnerHand: GamePlayer['hand'] = ['m2', 'm3', 'm4', 'p2', 'p3', 'p4', 'east', 'east']
    state.players[1].hand = [...winnerHand]
    state.players[1].drawnTileIndex = winnerHand.length - 1

    const settlementWithMelds = createLotusSettlement({
      state,
      clearTimers: vi.fn(),
      later: (callback, delay) => { scheduled.push({ callback, delay }); return scheduled.length },
      playSound: vi.fn(),
      showTableAction: vi.fn(),
      structuralMeldCount: (seat) => state.players[seat].melds.length,
      getRoundLabel: () => '东一局',
    })
    void settlement

    settlementWithMelds.endGame(1, { selfDraw: true, winHand: [...winnerHand], winTile: 'east' })
    await runToSettled(scheduled)

    // 闲家自摸平胡基础 total = 800（×2 自摸），叠加 1 明杠(+1) + 1 暗杠(+2) → ×4，最终 3200 分、总倍数 ×8。
    expect(state.result.value).toMatchObject({
      multiplier: 8,
      totalWon: 3200,
    })
    expect(state.result.value?.details?.at(-1)).toEqual({ label: '杠牌(明1暗1)', multiplier: 4 })
    expect(state.players.map(({ score }) => score)).toEqual([-600, 4200, 200, 200])
  })

  it('跑风玩家在荒庄流局时仍视为听牌（庄家跑风流局保庄）', async () => {
    const { state, settlement } = setupSettlement()
    // 庄家 0 已跑风：对子抽离至 paofengPair，手牌仅剩 12 张完整面子
    state.players[0].hand = ['m1', 'm2', 'm3', 's1', 's2', 's3', 'p1', 'p2', 'p3', 'east', 'east', 'east']
    state.players[0].paofengPair = ['white', 's7']
    state.jokerTiles.value = ['white']

    settlement.endDraw()
    await flushPromises()

    expect(state.result.value?.draw).toBe(true)
    expect(state.result.value?.tenpai).toContain(0)
    expect(state.result.value?.dealerTenpai).toBe(true)
  })

  it('捉跑风：由跑风者一人包赔三家总分（1× totalWon），明细标「捉跑风（包赔）」无 ×3', async () => {
    const { state, scheduled, settlement } = setupSettlement()
    state.players[1].hand = [...PINGHU]
    state.players[1].drawnTileIndex = PINGHU.length - 1

    settlement.endGame(1, { selfDraw: true, winHand: [...PINGHU], winTile: 'east', caughtPaofengSeat: 2 })
    await runToSettled(scheduled)

    expect(state.result.value).toMatchObject({
      winType: 'caught-paofeng',
      multiplier: 2,
      totalWon: 800,
    })
    expect(state.result.value?.details).toContainEqual({ label: '捉跑风（包赔）' })
    // 跑风者(座位2)独自包赔三家之和 800 分，其余闲/庄不扣分
    expect(state.players.map(({ score }) => score)).toEqual([1000, 1800, 200, 1000])
  })
})
