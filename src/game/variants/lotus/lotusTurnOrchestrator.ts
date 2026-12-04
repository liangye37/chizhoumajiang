// 「莲花麻将」回合/响应编排。弃牌响应优先级：胡 > 杠 > 碰 > 吃（仅下家），单响拦胡。
import { removeLastDiscard } from '../../core/rules/actions'
import { performDiscardGang, performPeng, type ActionContext } from '../../core/rules/actions'
import { sortTilesWithJokers, tileName } from '../../core/rules/tiles'
import { PACE_MS } from '../../core/local/localGameConfig'
import type { TileType } from '../../core/contracts/types'
import type { LotusController, LotusHuAction, LotusTurnContext } from './lotusControllers'
import {
  canChi,
  canUseGreenDraw,
  canWinOnDiscard,
  countKongMelds,
  evaluateKongDiceEligibility,
  findPaofengPair,
  matchingCount,
  type ChiMeld,
  LOTUS_RULESET,
  windKong,
} from './lotusRules'
import {
  buildRemainingPhysicalStacks,
  countRemainingPhysicalStacks,
  diceCountForRemainingStacks,
  isLotusWallExhausted,
  selectDiceFlipFromTail,
} from './lotusWall'
import type { LotusEndGameOptions, LotusGameState } from './lotusState'
import type { LotusTurnAction } from './lotusControllers'
import { createTurnRunner, type TurnOptions } from '../../shared/runtime/turnRunner'
import type { RuleSet } from '../../core/rules/ruleset'
import type { FollowDealerTracker } from '../../shared/runtime/followDealer'
import { createLlmContextSource } from '../../core/controllers/llmContext'
import { isLocalLlmSeat } from '../../core/presentation/localLlmVoiceRegistry'

interface ClaimCandidate {
  playerIndex: number
  canPeng: boolean
  canGang: boolean
  chiOptions: ChiMeld[]
}

interface LotusTurnOrchestratorOptions {
  state: LotusGameState
  controllers: LotusController[]
  tableContext: ActionContext
  structuralMeldCount(playerIndex: number): number
  drawFor(playerIndex: number, fromTail?: boolean): Promise<boolean>
  /** 从牌头直接摸一张牌（不触发发财补摸，供掷色子自动摸打锁定态使用）。 */
  takeHeadTileDirect?: () => TileType | null
  /** 掷色子动画等待（可选，instant/无头模式可跳过）。 */
  playDiceAnimation?: (playerIndex: number, dice: number[]) => Promise<void>
  /** 自动摸打落牌间隔（可选）。 */
  waitAutoStep?: () => Promise<void>
  /** 发财置旁后补摸间隔（可选，instant/无头模式可跳过）。 */
  waitGreenDraw?: () => Promise<void>
  /** 单颗骰子随机源（1..6，测试可注入确定性值）。 */
  rollDie?: () => number
  /** 回放钩子：掷色子翻牌与自动摸打产生的摸牌/出牌事件。 */
  onAutoDraw?: (playerIndex: number, tile: TileType, fromTail: boolean) => void
  onAutoDiscard?: (playerIndex: number, tile: TileType, id: number) => void
  performConcealedKong(playerIndex: number, tile: TileType, options?: { noContinue?: boolean }): Promise<void>
  performWindKong(playerIndex: number): Promise<void>
  declareAddedKong(playerIndex: number, meldIndex: number, tile: TileType): void
  settleAddedKong(playerIndex: number): unknown
  discardTile(playerIndex: number, handIndex: number): unknown
  endDraw(): unknown
  endGame(winnerIndex: number, options?: LotusEndGameOptions): unknown
  announce(text: string, tone?: string): void
  later(callback: () => void, delay: number): number
  ruleset?: RuleSet
  /** 跟庄跟踪器：吃/碰/杠/胡等打断第一圈的动作发生时使其失效。 */
  followDealer?: FollowDealerTracker
}

export function createLotusTurnOrchestrator(options: LotusTurnOrchestratorOptions) {
  const { state } = options
  const ruleset = options.ruleset ?? LOTUS_RULESET
  let runner!: ReturnType<typeof createTurnRunner<LotusGameState, LotusController, LotusTurnAction>>
  // v1.1 LLM 适配：局况/可见牌/请求版本元数据（莲花：翻精为万能、白板为替代牌面）。
  const llm = createLlmContextSource(state, {
    jokerTiles: () => state.jokerTiles.value,
    wildcardTiles: () => state.wildcardTiles.value,
  })

  function hasSettled() {
    return state.phase.value === 'settled'
  }

  function interruptFollow() {
    options.followDealer?.interrupt()
  }

  function seatDistance(from: number, to: number) {
    return (to - from + state.players.length) % state.players.length
  }

  function canWinDiscard(playerIndex: number, tile: TileType) {
    const player = state.players[playerIndex]
    if (!player) return false
    // 听任意只能自摸：全听口（单吊精）不提供点炮胡（地胡依附点炮一并失效）。
    return canWinOnDiscard(
      player.hand,
      tile,
      options.structuralMeldCount(playerIndex),
      state.jokerTiles.value,
      (state.jokerTiles.value.includes(tile) || state.wildcardTiles.value.includes(tile)) ? [tile] : [],
      state.wildcardTiles.value,
    )
  }

  function canRobKong(playerIndex: number, tile: TileType) {
    const player = state.players[playerIndex]
    if (!player) return false
    return ruleset.win.canRobKong(
      player.hand,
      tile,
      options.structuralMeldCount(playerIndex),
      { jokers: state.jokerTiles.value, jokerSubstitutes: state.wildcardTiles.value },
    )
  }

  function emitLockedAutoDiscard(playerIndex: number, tile: TileType) {
    const player = state.players[playerIndex]
    const id = Date.now()
    player.discards.push(tile)
    player.drawnTileIndex = -1
    state.lastDiscard.value = { tile, from: playerIndex, id }
    options.onAutoDiscard?.(playerIndex, tile, id)
    options.tableContext.playSound('dapai.mp3', 0.8)
    state.phase.value = 'checking'
    // 掷色子翻出后自动打出及后续自动摸打出的牌：不触发发财补摸，别家不能碰/杠，直接进入下家回合。
    options.later(() => { void beginTurn((playerIndex + 1) % state.players.length) }, PACE_MS.afterDiscardToNextTurn)
  }

  async function runLockedAutoTurn(playerIndex: number) {
    if (hasSettled()) return
    state.currentPlayer.value = playerIndex
    state.phase.value = 'drawing'
    state.actionPrompt.value = null
    state.selectedIndex.value = -1
    state.userDrewThisTurn.value = false
    clearDrawSource()

    const takeHead = options.takeHeadTileDirect ?? (() => {
      if (isLotusWallExhausted(state.wall.value, state.wallSlots.value)) return null
      state.wallHeadDrawn.value += 1
      if (state.wallSlots.value.length === state.wall.value.length) {
        state.wallSlots.value.shift()
      }
      return state.wall.value.shift() ?? null
    })
    const drawnTile = takeHead()
    if (!drawnTile) {
      options.endDraw()
      return
    }
    const player = state.players[playerIndex]
    player.hand = [...player.hand, drawnTile]
    player.drawnTileIndex = player.hand.length - 1
    options.onAutoDraw?.(playerIndex, drawnTile, false)
    options.tableContext.playSound('give.mp3', 0.7)

    const canWin = ruleset.win.isWinningHand(player.hand, options.structuralMeldCount(playerIndex), {
      jokers: state.jokerTiles.value,
      jokerSubstitutes: state.wildcardTiles.value,
    })
    if (canWin) {
      interruptFollow()
      const caughtPaofengSeat = state.paofengSeat.value !== null && playerIndex !== state.paofengSeat.value
        ? state.paofengSeat.value
        : undefined
      if (caughtPaofengSeat !== undefined) {
        state.paofengSeat.value = null
        options.announce(`${player.name} 捉!`, 'red')
      }
      options.endGame(playerIndex, {
        selfDraw: true,
        diceKongWin: true,
        winTile: drawnTile,
        winHand: [...player.hand],
        ...(caughtPaofengSeat !== undefined ? { caughtPaofengSeat } : {}),
      })
      return
    }

    if (options.waitAutoStep) {
      await options.waitAutoStep()
      if (hasSettled()) return
    }
    // 自动摸打：不能胡、不能补发财、不能杠，直接打出刚刚摸到的牌
    player.hand = player.hand.slice(0, -1)
    emitLockedAutoDiscard(playerIndex, drawnTile)
  }

  function beginTurn(playerIndex: number, turnOptions: TurnOptions = {}) {
    state.turnForbidDice.value = Boolean(turnOptions.forbidDice)
    if (state.paofengSeat.value === playerIndex && !hasSettled()) {
      const pfPlayer = state.players[playerIndex]
      const winHand = [...pfPlayer.hand, ...(pfPlayer.paofengPair ?? [])]
      state.paofengSeat.value = null
      options.announce(`${pfPlayer.name} 跑风成功!`, 'gold')
      options.endGame(playerIndex, {
        selfDraw: true,
        paofengSuccess: true,
        winHand,
      })
      return
    }
    if (state.diceLockedSeats.value.includes(playerIndex) && !hasSettled()) {
      return runLockedAutoTurn(playerIndex)
    }
    return runner.beginTurn(playerIndex, turnOptions)
  }

  // ── 弃牌响应：胡 > 杠 > 碰 > 吃（仅下家），单响 ─────────────────────────

  function findHu(from: number, tile: TileType): number[] {
    return state.players
      .map((player, playerIndex) => ({
        playerIndex,
        distance: seatDistance(from, playerIndex),
        canHu: playerIndex !== from && canWinDiscard(playerIndex, tile),
      }))
      .filter(({ canHu }) => canHu)
      .sort((a, b) => a.distance - b.distance)
      .map(({ playerIndex }) => playerIndex)
  }

  function routeDiscard(from: number, tile: TileType) {
    const isFirstDiscard = state.roundFirstDiscard.value
    state.roundFirstDiscard.value = false
    const huPlayers = findHu(from, tile)
    if (huPlayers.length) {
      void offerHu(huPlayers, from, tile, isFirstDiscard, new Map())
      return
    }
    continueClaims(from, tile)
  }

  async function offerHu(
    list: number[],
    from: number,
    tile: TileType,
    isFirstDiscard: boolean,
    decisions: Map<number, LotusHuAction>,
  ) {
    const [playerIndex, ...remaining] = list
    if (playerIndex === undefined) {
      continueClaims(from, tile, decisions)
      return
    }
    const player = state.players[playerIndex]
    const count = matchingCount(player.hand, tile)
    const chiOptions = playerIndex === (from + 1) % state.players.length
      ? canChi(player.hand, tile, state.jokerTiles.value)
      : []
    const dihu = isFirstDiscard && from === state.dealer.value
    const ctx = {
      hand: player.hand,
      exposedMelds: options.structuralMeldCount(playerIndex),
      tile,
      from,
      dihu,
      jokers: state.jokerTiles.value,
      canPeng: count >= 2,
      canGang: count >= 3,
      chiOptions,
      visibleTiles: visibleTilesFor(playerIndex),
      ruleset,
    }
    const action = await options.controllers[playerIndex].requestDiscardHu(ctx)
    if (hasSettled()) return
    if (action.kind !== 'win' || !canWinDiscard(playerIndex, tile)) {
      decisions.set(playerIndex, action)
      if (action.kind === 'win') decisions.set(playerIndex, { kind: 'pass' })
      void offerHu(remaining, from, tile, isFirstDiscard, decisions)
      return
    }
    interruptFollow()
    options.announce(`${player.name} 胡!`, 'red')
    options.endGame(playerIndex, { winTile: tile, dihu, winHand: [...player.hand, tile], sourceFrom: from })
  }

  /** 精牌弃出后按普通牌面参与杠 → 碰 → 吃（下家）响应。 */
  function continueClaims(from: number, tile: TileType, decisions = new Map<number, LotusHuAction>()) {
    const claimants = findClaims(from, tile)
    if (claimants.length) {
      void offerNextClaim(claimants, tile, from, decisions)
      return
    }
    options.later(() => { void beginTurn((from + 1) % state.players.length) }, PACE_MS.afterDiscardToNextTurn)
  }

  function findClaims(from: number, tile: TileType): ClaimCandidate[] {
    return state.players
      .map((player, playerIndex) => ({
        playerIndex,
        count: matchingCount(player.hand, tile),
        chiOptions: playerIndex === (from + 1) % state.players.length
          ? canChi(player.hand, tile, state.jokerTiles.value)
          : [],
        distance: seatDistance(from, playerIndex),
      }))
      .filter(({ playerIndex, count, chiOptions }) => (
        playerIndex !== from
        && playerIndex !== state.paofengSeat.value
        && !state.diceLockedSeats.value.includes(playerIndex)
        && (count >= 2 || chiOptions.length > 0)
      ))
      // 全局优先级：杠(1) > 碰(2) > 吃(3)，同级再按座位距离（对齐后端 find_claims）。
      .sort((a, b) => {
        const pa = a.count >= 3 ? 1 : a.count >= 2 ? 2 : 3
        const pb = b.count >= 3 ? 1 : b.count >= 2 ? 2 : 3
        return pa !== pb ? pa - pb : a.distance - b.distance
      })
      .map(({ playerIndex, count, chiOptions }) => ({
        playerIndex,
        canPeng: count >= 2,
        canGang: count >= 3,
        chiOptions,
      }))
  }

  function visibleTilesFor(playerIndex: number) {
    const flip = state.flipTile.value ? [state.flipTile.value] : []
    return [
      ...flip,
      ...state.players.flatMap((player, index) => index === playerIndex
        ? [
            ...player.hand,
            ...player.melds.flatMap((meld) => meld.tiles),
            ...player.discards,
            ...(player.greenDiscards ?? []),
            ...(player.paofengPair ?? []),
          ]
        : [
            ...player.discards,
            ...player.melds.flatMap((meld) => meld.tiles),
            ...(player.greenDiscards ?? []),
            ...(player.paofengPair ?? []),
          ]),
    ]
  }

  function publicTilesFor(_playerIndex: number) {
    const flip = state.flipTile.value ? [state.flipTile.value] : []
    return [
      ...flip,
      ...state.players.flatMap((player) => [
        ...player.discards,
        ...player.melds.flatMap((meld) => meld.tiles),
        ...(player.greenDiscards ?? []),
        ...(player.paofengPair ?? []),
      ]),
    ]
  }

  function upperLastDiscardFor(playerIndex: number) {
    const upperIndex = (playerIndex - 1 + state.players.length) % state.players.length
    return state.players[upperIndex]?.discards.at(-1)
  }

  function earlyRoundFor(playerIndex: number) {
    return state.players[playerIndex]?.discards.length < 2
  }

  async function offerNextClaim(
    claimants: ClaimCandidate[],
    tile: TileType,
    from: number,
    decisions = new Map<number, LotusHuAction>(),
  ) {
    const [claimant, ...remainingClaims] = claimants
    if (!claimant) {
      options.later(() => { void beginTurn((from + 1) % state.players.length) }, PACE_MS.afterDiscardToNextTurn)
      return
    }
    const player = state.players[claimant.playerIndex]
    const decided = decisions.get(claimant.playerIndex)
    if (decided) {
      if (decided.kind === 'gang' && claimant.canGang) {
        const hadKongBefore = countKongMelds(state.players[claimant.playerIndex].melds) > 0
        interruptFollow()
        performDiscardGang(options.tableContext, claimant.playerIndex, tile, from)
        options.later(
          () => { void beginTurn(claimant.playerIndex, hadKongBefore ? { fromTail: true } : { skipDraw: true }) },
          PACE_MS.afterClaimGang,
        )
        return
      }
      if (decided.kind === 'peng' && claimant.canPeng) {
        interruptFollow()
        performPeng(options.tableContext, claimant.playerIndex, tile, from)
        options.later(() => { void beginTurn(claimant.playerIndex, { skipDraw: true, afterClaim: 'peng' }) }, PACE_MS.skipDrawPengDelay)
        return
      }
      if (decided.kind === 'chi' && claimant.chiOptions.some((option) => option.tiles.join(',') === decided.meld.tiles.join(','))) {
        performChi(claimant.playerIndex, decided.meld, tile, from)
        options.later(() => { void beginTurn(claimant.playerIndex, { skipDraw: true, afterClaim: 'chi' }) }, PACE_MS.afterClaimPeng)
        return
      }
      return offerNextClaim(remainingClaims, tile, from, decisions)
    }
      const ctx = {
        ...llm.meta(claimant.playerIndex, 'claim'),
        hand: player.hand,
        exposedMelds: options.structuralMeldCount(claimant.playerIndex),
        canPeng: claimant.canPeng,
        canGang: claimant.canGang,
        tile,
        from,
        chiOptions: claimant.chiOptions,
        jokers: state.jokerTiles.value,
        visibleTiles: visibleTilesFor(claimant.playerIndex),
        publicTiles: publicTilesFor(claimant.playerIndex),
        upperLastDiscard: upperLastDiscardFor(claimant.playerIndex),
        earlyRound: earlyRoundFor(claimant.playerIndex),
        wallCount: state.wall.value.length,
        remainingStacks: countRemainingPhysicalStacks(state.wall.value, state.wallSlots.value),
      }
    const action = await options.controllers[claimant.playerIndex].requestClaim(ctx)
    if (hasSettled()) return

    switch (action.kind) {
      case 'pass':
        return offerNextClaim(remainingClaims, tile, from, decisions)
      case 'gang': {
        if (!claimant.canGang) return offerNextClaim(remainingClaims, tile, from, decisions)
        const hadKongBefore = countKongMelds(state.players[claimant.playerIndex].melds) > 0
        interruptFollow()
        performDiscardGang(options.tableContext, claimant.playerIndex, tile, from)
        options.later(
          () => { void beginTurn(claimant.playerIndex, hadKongBefore ? { fromTail: true } : { skipDraw: true }) },
          PACE_MS.afterClaimGang,
        )
        return
      }
      case 'peng':
        if (!claimant.canPeng) return offerNextClaim(remainingClaims, tile, from, decisions)
        interruptFollow()
        performPeng(options.tableContext, claimant.playerIndex, tile, from)
        if (action.discardIndex !== undefined) {
          options.later(
            () => { options.discardTile(claimant.playerIndex, action.discardIndex!) },
            PACE_MS.afterClaimPeng,
          )
        } else {
          options.later(
            () => { void beginTurn(claimant.playerIndex, { skipDraw: true, afterClaim: 'peng' }) },
            PACE_MS.skipDrawPengDelay,
          )
        }
        return
      case 'chi':
        console.log('枞阳规则：不能吃牌')
        return offerNextClaim(remainingClaims, tile, from, decisions)
    }
  }

  /** 吃：枞阳规则禁用吃牌。 */
  function offerChi(_from: number, _tile: TileType, _decisions = new Map<number, LotusHuAction>()) {
    console.log('枞阳规则：不能吃牌')
  }

  async function requestChi(playerIndex: number, chiOptions: ChiMeld[], tile: TileType, from: number) {
    const player = state.players[playerIndex]
    const action = await options.controllers[playerIndex].requestChi({
      ...llm.meta(playerIndex, 'claim'),
      hand: player.hand,
      tile,
      from,
      chiOptions,
      jokers: state.jokerTiles.value,
      ruleset,
    })
    if (hasSettled()) return
    if (action.kind === 'pass') {
      options.later(() => { void beginTurn(playerIndex) }, PACE_MS.afterDiscardToNextTurn)
      return
    }
    if (!chiOptions.some((option) => option.tiles.join(',') === action.meld.tiles.join(','))) {
      options.later(() => { void beginTurn(playerIndex) }, PACE_MS.afterDiscardToNextTurn)
      return
    }
    performChi(playerIndex, action.meld, tile, from)
    options.later(
      () => { void beginTurn(playerIndex, { skipDraw: true, afterClaim: 'chi' }) },
      PACE_MS.afterClaimPeng,
    )
  }

  function performChi(playerIndex: number, meld: ChiMeld, tile: TileType, from: number) {
    interruptFollow()
    const player = state.players[playerIndex]
    player.drawnTileIndex = -1
    removeLastDiscard(state.players[from].discards, tile)
    meld.tiles.forEach((item) => {
      if (item === tile) return
      const index = player.hand.indexOf(item)
      if (index >= 0) player.hand.splice(index, 1)
    })
    player.hand = sortTilesWithJokers(player.hand, state.jokerTiles.value)
    player.melds.push({ type: 'chi', tile, from, tiles: meld.tiles })
    state.currentPlayer.value = playerIndex
    options.tableContext.showTableAction('chi', playerIndex, from, tile, player.melds.length - 1)
    if (!isLocalLlmSeat(playerIndex)) options.tableContext.playSound('chi.mp3')
  }

  // ── 加杠 / 抢杠 ────────────────────────────────────────────────

  function findRobbers(kongPlayerIndex: number, tile: TileType) {
    return state.players
      .map((player, playerIndex) => ({
        playerIndex,
        distance: seatDistance(kongPlayerIndex, playerIndex),
        canRob: playerIndex !== kongPlayerIndex && canRobKong(playerIndex, tile),
      }))
      .filter(({ canRob }) => canRob)
      .sort((a, b) => a.distance - b.distance)
      .map(({ playerIndex }) => playerIndex)
  }

  function requestAddedKong(playerIndex: number, meldIndex: number, tile: TileType) {
    const [robberIndex, ...remainingRobbers] = findRobbers(playerIndex, tile)
    options.declareAddedKong(playerIndex, meldIndex, tile)
    if (robberIndex === undefined) {
      options.later(() => { options.settleAddedKong(playerIndex) }, PACE_MS.beforeRobKong)
      return
    }
    state.pendingKong.value = { playerIndex, meldIndex, tile, remainingRobbers }
    options.later(() => { void offerRobKong(robberIndex) }, PACE_MS.beforeRobKong)
  }

  async function offerRobKong(robberIndex: number) {
    const kong = state.pendingKong.value
    if (!kong || hasSettled()) return
    const robber = state.players[robberIndex]
    const action = await options.controllers[robberIndex].requestRobKong({
      hand: robber.hand,
      exposedMelds: options.structuralMeldCount(robberIndex),
      tile: kong.tile,
      from: kong.playerIndex,
      jokers: state.jokerTiles.value,
    })
    if (hasSettled() || state.pendingKong.value !== kong) return
    // 抢杠响应来自远端客户端，必须在收到 hu 后再次用房主状态验牌。
    if (action === 'pass' || !canRobKong(robberIndex, kong.tile)) {
      const [nextRobber, ...remaining] = kong.remainingRobbers
      if (nextRobber === undefined) return options.settleAddedKong(kong.playerIndex)
      state.pendingKong.value = { ...kong, remainingRobbers: remaining }
      options.later(() => { void offerRobKong(nextRobber) }, PACE_MS.betweenRobKongs)
      return
    }
    const caughtPaofengSeat = state.paofengSeat.value !== null && robberIndex !== state.paofengSeat.value
      ? state.paofengSeat.value
      : undefined
    if (caughtPaofengSeat !== undefined) state.paofengSeat.value = null
    options.announce(
      caughtPaofengSeat !== undefined
        ? `${state.players[robberIndex].name} 捉!`
        : `${state.players[robberIndex].name} 抢杠胡!`,
      'red',
    )
    state.pendingKong.value = null
    options.later(() => {
      options.endGame(robberIndex, {
        robbedKong: true,
        robbedKongPlayerIndex: kong.playerIndex,
        winTile: kong.tile,
        winHand: [...robber.hand, kong.tile],
        sourceFrom: kong.playerIndex,
        ...(caughtPaofengSeat !== undefined ? { caughtPaofengSeat } : {}),
      })
    }, PACE_MS.betweenRobKongs)
  }

  // ── 杠后补摸来源标记（杠上开花） ─────────────────────────────

  function markDrawSource(playerIndex: number, fromTail: boolean) {
    runner.markDrawSource(playerIndex, fromTail)
  }

  function clearDrawSource() {
    runner.clearDrawSource()
  }

  function isKongDraw(playerIndex: number) {
    return runner.isKongDraw(playerIndex)
  }

  runner = createTurnRunner<LotusGameState, LotusController, LotusTurnAction>({
    state,
    controllers: options.controllers,
    drawFor: options.drawFor,
    endDraw: options.endDraw,
    isWallExhausted: () => isLotusWallExhausted(state.wall.value, state.wallSlots.value),
    buildContext: (player, playerIndex, turnOptions, kongBloom) => ({
      ...llm.meta(playerIndex, 'turn'),
      hand: player.hand,
      melds: player.melds,
      exposedMelds: options.structuralMeldCount(playerIndex),
      kongBloom,
      // 庄家首回合 preDrawn：引擎跳摸，但对远端视作已摸牌（天胡判定）。
      skipDraw: Boolean(turnOptions.skipDraw) && !Boolean(turnOptions.preDrawn),
      forbidDice: Boolean(turnOptions.forbidDice),
      isDealer: playerIndex === state.dealer.value,
      jokers: state.jokerTiles.value,
      visibleTiles: visibleTilesFor(playerIndex),
      publicTiles: publicTilesFor(playerIndex),
      upperLastDiscard: upperLastDiscardFor(playerIndex),
      earlyRound: earlyRoundFor(playerIndex),
      wallCount: state.wall.value.length,
      remainingStacks: countRemainingPhysicalStacks(state.wall.value, state.wallSlots.value),
      afterKong: Boolean(turnOptions.fromTail),
      turnOrigin: turnOptions.fromTail ? 'kong-draw'
        : turnOptions.afterClaim ?? (turnOptions.preDrawn ? 'opening' : 'draw'),
      drawnTile: !turnOptions.skipDraw && player.drawnTileIndex >= 0
        ? player.hand[player.drawnTileIndex] ?? null : null,
      ruleset,
    }),
    requestTurn: (controller, context) => controller.requestTurn(context as LotusTurnContext),
    handleAction: async (action, playerIndex, player, turnOptions, api) => {
        switch (action.kind) {
          case 'win': {
            if (!ruleset.win.isWinningHand(player.hand, options.structuralMeldCount(playerIndex), {
              jokers: state.jokerTiles.value,
              jokerSubstitutes: state.wildcardTiles.value,
            })) {
              return options.discardTile(playerIndex, player.hand.length - 1)
            }
            interruptFollow()
            const caughtPaofengSeat = state.paofengSeat.value !== null && playerIndex !== state.paofengSeat.value
              ? state.paofengSeat.value
              : undefined
            if (caughtPaofengSeat !== undefined) {
              state.paofengSeat.value = null
              options.announce(`${player.name} 捉!`, 'red')
            }
            return options.endGame(playerIndex, {
              selfDraw: true,
              // 池州麻将不额外设杠上开花 ×2（已有明杠+1倍/暗杠+2倍），发财补尾亦按普通自摸计。
              kongBloom: false,
              winHand: [...player.hand],
              ...(caughtPaofengSeat !== undefined ? { caughtPaofengSeat } : {}),
            })
          }
          case 'green-draw': {
            if (
              state.diceLockedSeats.value.includes(playerIndex)
              || !canUseGreenDraw(player.hand, state.jokerTiles.value)
              || isLotusWallExhausted(state.wall.value, state.wallSlots.value)
            ) {
              return options.discardTile(playerIndex, player.hand.length - 1)
            }
            const greenIndex = player.drawnTileIndex >= 0 && player.hand[player.drawnTileIndex] === 'green'
              ? player.drawnTileIndex
              : player.hand.lastIndexOf('green')
            if (greenIndex < 0) {
              return options.discardTile(playerIndex, player.hand.length - 1)
            }
            const [greenTile] = player.hand.splice(greenIndex, 1)
            player.hand = sortTilesWithJokers(player.hand, state.jokerTiles.value)
            player.drawnTileIndex = -1
            player.greenDiscards = [...(player.greenDiscards ?? []), greenTile]
            options.announce(`${player.name} 发财!`, 'gold')
            options.tableContext.playSound('dapai.mp3', 0.8)
            if (options.waitGreenDraw) {
              await options.waitGreenDraw()
              if (api.hasSettled()) return
            }
            const forbidDice = Boolean(turnOptions.forbidDice)
              || (Boolean(turnOptions.skipDraw) && !Boolean(turnOptions.preDrawn) && turnOptions.afterClaim !== 'peng')
            return beginTurn(playerIndex, { fromTail: true, ...(forbidDice ? { forbidDice: true } : {}) })
          }
          case 'paofeng': {
            const effectiveSkipDraw = Boolean(turnOptions.skipDraw) && !Boolean(turnOptions.preDrawn)
            const pair = state.paofengSeat.value === null && !effectiveSkipDraw
              ? findPaofengPair(player.hand, options.structuralMeldCount(playerIndex), state.jokerTiles.value)
              : null
            if (!pair) {
              return options.discardTile(playerIndex, player.hand.length - 1)
            }
            interruptFollow()
            for (const tile of pair) {
              const idx = player.hand.indexOf(tile)
              if (idx >= 0) player.hand.splice(idx, 1)
            }
            player.paofengPair = [...pair]
            player.drawnTileIndex = -1
            player.hand = sortTilesWithJokers(player.hand, state.jokerTiles.value)
            state.paofengSeat.value = playerIndex
            options.announce(`${player.name} 跑风!`, 'gold')
            if (!isLocalLlmSeat(playerIndex)) options.tableContext.playSound('dapai.mp3', 0.85)
            const nextPlayer = (playerIndex + 1) % state.players.length
            options.later(() => { void beginTurn(nextPlayer) }, PACE_MS.afterDiscardToNextTurn)
            return
          }
          case 'straight-kong': {
            const effectiveSkipDraw = Boolean(turnOptions.skipDraw) && !Boolean(turnOptions.preDrawn)
            if (effectiveSkipDraw || turnOptions.forbidDice || state.diceLockedSeats.value.includes(playerIndex)) {
              return options.discardTile(playerIndex, player.hand.length - 1)
            }
            const eligibility = evaluateKongDiceEligibility(
              player.hand,
              player.melds,
              state.jokerTiles.value,
              state.wildcardTiles.value,
            )
            if (!eligibility.canStraightKong) {
              return options.discardTile(playerIndex, player.hand.length - 1)
            }
            interruptFollow()
            if (eligibility.autoConcealedKongTile) {
              await options.performConcealedKong(playerIndex, eligibility.autoConcealedKongTile, { noContinue: true })
              if (api.hasSettled()) return
            }
            const caughtPaofengSeat = state.paofengSeat.value !== null && playerIndex !== state.paofengSeat.value
              ? state.paofengSeat.value
              : undefined
            if (caughtPaofengSeat !== undefined) {
              state.paofengSeat.value = null
              options.announce(`${player.name} 捉!`, 'red')
            } else {
              options.announce(`${player.name} 直杠!`, 'gold')
            }
            return options.endGame(playerIndex, {
              selfDraw: true,
              straightKongWin: true,
              winHand: [...player.hand],
              ...(caughtPaofengSeat !== undefined ? { caughtPaofengSeat } : {}),
            })
          }
          case 'roll-dice': {
            const effectiveSkipDraw = Boolean(turnOptions.skipDraw) && !Boolean(turnOptions.preDrawn)
            if (effectiveSkipDraw || turnOptions.forbidDice || state.diceLockedSeats.value.includes(playerIndex)) {
              return options.discardTile(playerIndex, player.hand.length - 1)
            }
            const eligibility = evaluateKongDiceEligibility(
              player.hand,
              player.melds,
              state.jokerTiles.value,
              state.wildcardTiles.value,
            )
            if (!eligibility.canRollDice) {
              return options.discardTile(playerIndex, player.hand.length - 1)
            }
            interruptFollow()
            if (eligibility.autoConcealedKongTile) {
              await options.performConcealedKong(playerIndex, eligibility.autoConcealedKongTile, { noContinue: true })
              if (api.hasSettled()) return
            }
            const stacks = buildRemainingPhysicalStacks(
              state.wall.value,
              state.wallSlots.value,
              state.openingStack.value,
              state.flipStack.value,
              state.flipBottomTile.value,
            )
            const diceCount = diceCountForRemainingStacks(stacks.length)
            const rollOne = options.rollDie ?? (() => Math.floor(Math.random() * 6) + 1)
            const dice = diceCount === 2 ? [rollOne(), rollOne()] : [rollOne()]
            const diceTotal = dice.reduce((sum, value) => sum + value, 0)

            state.diceThrowerIndex.value = playerIndex
            state.diceValues.value = dice
            state.openingStage.value = 'dice'
            options.announce(
              `${player.name} 掷色子 ${diceCount === 2 ? `${dice[0]}+${dice[1]}=${diceTotal}` : `${diceTotal}`}点`,
              'gold',
            )
            if (options.playDiceAnimation) {
              await options.playDiceAnimation(playerIndex, dice)
            }
            state.openingStage.value = null
            if (api.hasSettled()) return

            const selection = selectDiceFlipFromTail(stacks, diceTotal)
            if (!selection.hit) {
              options.announce(`${player.name} 未投到有牌的墩，继续出牌`)
              return beginTurn(playerIndex, { skipDraw: true })
            }

            if (selection.wallSlotIndex >= 0) {
              state.wall.value.splice(selection.wallSlotIndex, 1)
              if (state.wallSlots.value.length === state.wall.value.length + 1) {
                state.wallSlots.value.splice(selection.wallSlotIndex, 1)
              }
            }
            if (selection.isFlipBottom) {
              state.flipBottomTile.value = null
            }
            const flippedTile = selection.tile
            options.announce(`${player.name} 翻出 ${tileName(flippedTile)}`, 'gold')

            const candidateHand = [...player.hand, flippedTile]
            const canWin = ruleset.win.isWinningHand(candidateHand, options.structuralMeldCount(playerIndex), {
              jokers: state.jokerTiles.value,
              jokerSubstitutes: state.wildcardTiles.value,
            })
            if (canWin) {
              player.hand = candidateHand
              player.drawnTileIndex = player.hand.length - 1
              options.onAutoDraw?.(playerIndex, flippedTile, true)
              const caughtPaofengSeat = state.paofengSeat.value !== null && playerIndex !== state.paofengSeat.value
                ? state.paofengSeat.value
                : undefined
              if (caughtPaofengSeat !== undefined) {
                state.paofengSeat.value = null
                options.announce(`${player.name} 捉!`, 'red')
              }
              return options.endGame(playerIndex, {
                selfDraw: true,
                diceKongWin: true,
                winTile: flippedTile,
                winHand: [...player.hand],
                ...(caughtPaofengSeat !== undefined ? { caughtPaofengSeat } : {}),
              })
            }

            // 先入再出同步回放折叠状态，保证每帧手牌/牌河/牌墙总数守恒
            player.hand = candidateHand
            player.drawnTileIndex = player.hand.length - 1
            options.onAutoDraw?.(playerIndex, flippedTile, true)
            player.hand = player.hand.slice(0, -1)
            if (!state.diceLockedSeats.value.includes(playerIndex)) {
              state.diceLockedSeats.value = [...state.diceLockedSeats.value, playerIndex]
            }
            emitLockedAutoDiscard(playerIndex, flippedTile)
            return
          }
          case 'added-kong':
            // 池州/枞阳规则全局禁止加杠：碰过的牌不能再加杠。
            return options.discardTile(playerIndex, player.hand.length - 1)
          case 'concealed-kong': {
            if (!ruleset.win.concealedKongs(player.hand, { jokers: state.jokerTiles.value }).includes(action.tile)) {
              return options.discardTile(playerIndex, player.hand.length - 1)
            }
            const hadKongBefore = countKongMelds(player.melds) > 0
            interruptFollow()
            await options.performConcealedKong(playerIndex, action.tile, { noContinue: true })
            if (api.hasSettled()) return
            return beginTurn(playerIndex, hadKongBefore ? { fromTail: true } : { skipDraw: true })
          }
          case 'wind-kong':
            if (!windKong(player.hand, state.jokerTiles.value)) {
              return options.discardTile(playerIndex, player.hand.length - 1)
            }
            interruptFollow()
          await options.performWindKong(playerIndex)
          if (api.hasSettled()) return
          return beginTurn(playerIndex, { fromTail: true })
          case 'discard': {
            const reqIdx = Number.isInteger(action.handIndex)
              && action.handIndex >= 0
              && action.handIndex < player.hand.length
              ? action.handIndex
              : player.hand.length - 1
            return options.discardTile(playerIndex, reqIdx)
          }
      }
    },
  })

  return {
    beginTurn,
    routeDiscard,
    performChi,
    requestAddedKong,
    markDrawSource,
    clearDrawSource,
    isKongDraw,
  }
}
