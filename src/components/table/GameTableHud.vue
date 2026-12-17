<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, ref, watch } from 'vue'
import MahjongTile from '../MahjongTile.vue'
import PlayerSeat from './PlayerSeat.vue'
import TableActionCue from './TableActionCue.vue'
import TableControlIcon from './TableControlIcon.vue'
import TableInteractionControls from './TableInteractionControls.vue'
import type { TableChatBubble, TableEmoteCue } from './useTableInteractions'
import type { TableInteraction } from '../../game/shared/tableInteractions'
import { splitWinningTile } from '../../game/core/presentation/winEffect'
import { defaultAvatarForSeat } from '../../game/core/presentation/avatar'
import { TILE_TYPES, tileName } from '../../game/core/rules/tiles'
import type { ActionPrompt, Announcement, DealAnimation, GamePhase, LastDiscard, OpeningStage, RoundResult, WaitInfo, WinEffect } from '../../game/core/contracts/gamePort'
import type { GamePlayer, ScoreFlowEvent, TableActionEvent, TileType, WinPresentation } from '../../game/core/contracts/types'
import type { TableThemeName } from './three/tableTheme'
import { createTableLoadRetryController } from './tableLoadRetry'
import { animeAvatarForPlayer } from '../../game/core/presentation/animeAvatarPresentation'
import { displayImageSrc } from '../../game/core/presentation/imagePreload'
import { preloadAnimeCharacterAssets } from '../../game/core/presentation/llmAnimeAssets'
import { animeCharacterAccent } from '../../game/core/presentation/animeCharacterPalette'
import {
  resolveRoundResultPresentation,
  scoreDirection,
} from '../../theme/themeEventPresentation'
import { isWinActionType } from './fx/tableFxTokens'

const MahjongTable3D = defineAsyncComponent(() => import('../MahjongTable3D.vue'))
// 预热 3D 牌桌组件 chunk：首次开局时若等挂载才加载，WebGL 场景初始化会
// 与骰子动画竞争首帧，导致骰子动画被压缩/跳过。应用启动即预取。
void import('../MahjongTable3D.vue')

interface Props {
  themeName: TableThemeName
  players: GamePlayer[]
  user: GamePlayer
  phase: GamePhase
  wall: TileType[]
  wallHeadDrawn: number
  wallCount: number
  currentPlayer: number
  selectedIndex: number
  turnSeconds: number
  lastDiscard: LastDiscard | null
  actionPrompt: ActionPrompt | null
  announcement: Announcement | null
  tableActionEvent: TableActionEvent | null
  scoreFlowEvent: ScoreFlowEvent | null
  result: RoundResult | null
  winEffect: WinEffect | null
  winPresentation: WinPresentation | null
  revealHands: boolean
  matchFinished: boolean
  winningPlayerIndex: number
  dealer: number
  isUserTurn: boolean
  userCanHu: boolean
  matchName: string
  roundLabel: string
  dealAnimation: DealAnimation
  openingStage: OpeningStage | null
  diceValues: number[]
  diceThrowerIndex: number
  userCurrentWaits: WaitInfo | null
  userTingOptions: WaitInfo[]
  userDiscardWaits: WaitInfo | null
  userKongs: TileType[]
  userHasWindKong: boolean
  userCanGreenDraw?: boolean
  userCanPaofeng?: boolean
  userCanRollDice?: boolean
  userCanStraightKong?: boolean
  /** 多人联机模式：显示托管开关按钮 */
  autoPlayEnabled?: boolean
  /** 当前是否已开启托管（联机自动出牌/过牌） */
  autoPlay?: boolean
  /** 联机（房间）对局：结算页的「退出本场」与暂离文案只在这种模式下有意义。 */
  online?: boolean
  secondDice?: [number, number]
  /** 本局钻牌（癞子）集合，未传按白板癞子处理 */
  jokerTiles?: TileType[]
  wildcardTiles?: TileType[]
  /** 本局翻出的指示牌（翻钻） */
  flipTile?: TileType | null
  /** 3D 牌山断点（开局计算），未传按骰子计算 */
  wallBreakIndex?: number
  /** 翻钻所在物理墩（0..67），供 3D 在牌山上翻出指示牌 */
  flipStack?: number
  /** 翻钻墩底张是否已被掷色子翻走（true 时 3D 指示牌落地） */
  flipBottomTaken?: boolean
  /** 剩余牌墙各张的物理张位（0..135），供 3D 精确扣除掷色子翻走的牌 */
  wallSlots?: number[]
  /** AI 大模型吐槽气泡：key=座位绝对索引，value=最近一条（展示层自管理过期） */
  llmBubbles?: Record<number, { text: string; id: number; persistent?: boolean }>
  chatBubbles?: Record<number, TableChatBubble>
  emoteCues?: readonly TableEmoteCue[]
  sendInteraction?: (action: TableInteraction) => boolean
  tingHintEnabled?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  tingHintEnabled: false,
})
const userAnimeStyle = computed(() => props.themeName === 'llmAnime'
  ? { '--anime-accent': animeCharacterAccent(props.user.characterId) }
  : undefined)
const emit = defineEmits<{
  ready: []
  selectTile: [index: number]
  clearSelection: []
  discard: [index: number]
  pass: []
  peng: []
  chi: [chiIndex: number]
  gangFromDiscard: []
  gang: [tile: TileType]
  hu: []
  windKong: []
  greenDraw: []
  paofeng: []
  rollDice: []
  straightKong: []
  toggleAutoPlay: []
  nextRound: []
  returnToLobby: []
  leaveMatch: []
}>()

const tableHudElement = ref<HTMLElement | null>(null)
const tableRevealHands = computed(() => props.revealHands)

async function handleTableReady() {
  tableLoadRetry.succeed()
  tableLoadError.value = ''
  const theme = props.themeName
  const attempt = tableLoadAttempt.value
  if (theme === 'llmAnime') {
    let timeout: ReturnType<typeof setTimeout> | undefined
    try {
      await Promise.race([
        preloadAnimeCharacterAssets(props.players.map(player => player.characterId)),
        new Promise<void>(resolve => { timeout = setTimeout(resolve, 5_000) }),
      ])
    } catch { /* 立绘预热失败时牌桌仍按原始 URL 加载 */ } finally {
      if (timeout !== undefined) clearTimeout(timeout)
    }
  }
  if (theme !== props.themeName || attempt !== tableLoadAttempt.value) return
  tableReady.value = true
  emit('ready')
}

function handleTableLoadError(message: string) {
  tableReady.value = false
  tableLoadRetry.fail(message)
}

function retryTableLoad() {
  tableReady.value = false
  tableLoadError.value = ''
  tableLoadRetry.manualRetry()
}

const userIdentity = ref<HTMLElement | null>(null)
const handRack = ref<HTMLElement | null>(null)
const identityBesideHand = ref(false)
const seatPosition = ['bottom', 'right', 'top', 'left']
const actionCueLabParams = import.meta.env.DEV ? new URLSearchParams(window.location.search) : null
const bubbleLabEnabled = actionCueLabParams?.get('bubbleLab') === '1'
const scoreFlowLabEnabled = actionCueLabParams?.get('scoreFlowLab') === '1'
const actionCueLabType = ref(actionCueLabParams?.get('actionCueLab') as TableActionEvent['type'] | null)
const actionCueLabActor = ref(Math.min(3, Math.max(0, Number(actionCueLabParams?.get('actionCueSeat') ?? 0) || 0)))
const actionCueLabId = ref(-1)
const actionCueLabTypes: ReadonlySet<TableActionEvent['type']> = new Set([
  'peng', 'chi', 'facai',
  'discard-gang', 'concealed-gang', 'added-gang', 'flower-gang', 'wind-kong',
  'paofeng', 'dice-roll',
  'self-draw', 'paofeng-win', 'caught-paofeng', 'straight-kong', 'dice-win',
  'tianhu', 'dihu', 'discard-win', 'robbed-kong-win',
  'draw',
])
const winActionTypes: ReadonlySet<TableActionEvent['type']> = new Set([
  'self-draw', 'paofeng-win', 'caught-paofeng', 'straight-kong', 'dice-win',
  'tianhu', 'dihu', 'discard-win', 'robbed-kong-win',
])
const actionCueLabEvent = computed<TableActionEvent | null>(() => (
  actionCueLabType.value && actionCueLabTypes.has(actionCueLabType.value) && props.players[actionCueLabActor.value]
    ? { id: actionCueLabId.value, type: actionCueLabType.value, actorIndex: actionCueLabActor.value, sourceIndex: null, tile: 'p5', meldIndex: -1 }
    : null
))

// 非阻塞式流局收束演出：当 result.draw 落地时触发冷色流局 2D/3D 动效，不延后结算面板或修改对局阶段。
const drawCueEvent = ref<TableActionEvent | null>(null)
let drawCueSeq = -1000
let drawCueTimer: ReturnType<typeof setTimeout> | undefined
function clearDrawCue() {
  if (drawCueTimer !== undefined) {
    window.clearTimeout(drawCueTimer)
    drawCueTimer = undefined
  }
  drawCueEvent.value = null
}
watch(
  [() => Boolean(props.result?.draw), () => props.result?.presentationKey ?? props.result?.roundLabel ?? ''],
  ([isDraw], previous) => {
    const wasDraw = previous?.[0] ?? false
    if (!isDraw) {
      clearDrawCue()
      return
    }
    if (wasDraw) return
    if (props.tableActionEvent?.type === 'draw' || actionCueLabEvent.value?.type === 'draw') return
    clearDrawCue()
    drawCueEvent.value = {
      id: --drawCueSeq,
      type: 'draw',
      actorIndex: 0,
      sourceIndex: null,
      tile: 'east',
      meldIndex: -1,
    }
    const reduced = typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    drawCueTimer = window.setTimeout(clearDrawCue, reduced ? 520 : 1950)
  },
  { immediate: true },
)

// 二次元主题（llmAnime）：记录最近一次胡牌动作类型；在立绘先行特写结束、winEffect 激活时，
// 同步拉起方案 A 斜切胡牌横幅，形成「立绘先行特写 → 方案 A 同步爆发」完整衔接。
const lastWinActionEvent = ref<TableActionEvent | null>(null)
watch(
  () => props.tableActionEvent,
  (event) => {
    if (event && (winActionTypes.has(event.type) || isWinActionType(event.type))) {
      lastWinActionEvent.value = event
    }
  },
  { immediate: true },
)
watch(
  [() => props.phase, () => props.winEffect, () => props.result],
  ([phase, effect, result]) => {
    if (phase === 'playing' && !effect && !result) {
      lastWinActionEvent.value = null
    }
  },
)

function resolveWinActionTypeForAnimeClimax(effect: WinEffect, result: RoundResult | null): TableActionEvent['type'] {
  if (lastWinActionEvent.value && lastWinActionEvent.value.actorIndex === effect.winnerIndex) {
    return lastWinActionEvent.value.type
  }
  const winType = result && !result.draw ? result.winType : undefined
  switch (winType) {
    case 'paofeng': return 'paofeng-win'
    case 'caught-paofeng': return 'caught-paofeng'
    case 'straight-kong': return 'straight-kong'
    case 'dice-kong': return 'dice-win'
    case 'tianhu': return 'tianhu'
    case 'dihu': return 'dihu'
    case 'robbed-kong': return 'robbed-kong-win'
    case 'discard': return 'discard-win'
    case 'self-draw': return 'self-draw'
    default: return effect.robbedKong ? 'robbed-kong-win' : 'self-draw'
  }
}

const animeClimaxCueEvent = computed<TableActionEvent | null>(() => {
  if (props.themeName !== 'llmAnime' || !props.winEffect || actionCueLabEvent.value) return null
  const effect = props.winEffect
  const type = resolveWinActionTypeForAnimeClimax(effect, props.result)
  return {
    id: 1_000_000 + effect.id,
    type,
    actorIndex: effect.winnerIndex,
    sourceIndex: null,
    tile: effect.tile,
    meldIndex: -1,
  }
})

const presentedTableActionEvent = computed(() => props.tableActionEvent ?? actionCueLabEvent.value ?? drawCueEvent.value)
const presentedLlmBubbles = computed(() => bubbleLabEnabled
  ? {
      ...props.llmBubbles,
      1: { id: -101, text: '这牌打得真有意思。', persistent: true },
      3: { id: -103, text: '这一张先打掉。', persistent: true },
    }
  : props.llmBubbles)
const presentedScoreFlowEvent = computed<ScoreFlowEvent | null>(() => props.scoreFlowEvent ?? (scoreFlowLabEnabled
  ? { id: -1, deltas: [{ playerIndex: 0, amount: 800 }, { playerIndex: 1, amount: -800 }] }
  : null))
const userNicknameOpen = ref(false)
const tableReady = ref(false)
const canInteract = computed(() => tableReady.value && Boolean(props.sendInteraction))
const userChat = computed(() => props.chatBubbles?.[props.user.seat])
const userBubble = computed(() => userChat.value ?? presentedLlmBubbles.value?.[0])
const tableLoadError = ref('')
const tableLoadAttempt = ref(0)
const tableLoadRetry = createTableLoadRetryController({
  schedule: (callback, delayMs) => window.setTimeout(callback, delayMs),
  cancel: (timer) => window.clearTimeout(timer),
  onRetry: () => {
    tableLoadError.value = ''
    tableLoadAttempt.value += 1
  },
  onExhausted: (message) => {
    tableLoadError.value = message || '牌桌资源加载失败'
  },
})
const hoveredDiscard = ref<TileType | null>(null)
const kongPickerOpen = ref(false)
const chiPickerOpen = ref(false)

watch(() => props.themeName, () => {
  tableLoadRetry.reset()
  tableReady.value = false
  tableLoadError.value = ''
})
watch(() => `${props.themeName}:${props.players.map(player => player.characterId ?? '').join('|')}`, () => {
  if (props.themeName === 'llmAnime') {
    void preloadAnimeCharacterAssets(props.players.map(player => player.characterId)).catch(() => {})
  }
}, { immediate: true })
type ActionCueLabWindow = Window & {
  __setTableActionCueLab?: (type: TableActionEvent['type'] | null, actorIndex?: number) => void
}
const actionCueLabWindow = window as ActionCueLabWindow
const setTableActionCueLab = (type: TableActionEvent['type'] | null, actorIndex = 0) => {
  actionCueLabType.value = type && actionCueLabTypes.has(type) ? type : null
  actionCueLabActor.value = Math.min(3, Math.max(0, Math.trunc(actorIndex) || 0))
  actionCueLabId.value -= 1
}
if (import.meta.env.DEV) actionCueLabWindow.__setTableActionCueLab = setTableActionCueLab
onBeforeUnmount(() => {
  clearDrawCue()
  tableLoadRetry.dispose()
  if (actionCueLabWindow.__setTableActionCueLab === setTableActionCueLab) {
    delete actionCueLabWindow.__setTableActionCueLab
  }
})
const touchStarts = new Map<number, { index: number; x: number; y: number; startedAt: number }>()
let lastTouchTap = { index: -1, time: 0 }
let suppressTileClickUntil = 0

const roundResultPresentation = computed(() => props.result ? resolveRoundResultPresentation(props.result) : null)
const userAvatar = computed(() => displayImageSrc(props.themeName === 'llmAnime'
  ? animeAvatarForPlayer(props.user)
  : props.user.avatar))
const scoreDeltaFor = (playerIndex: number) => presentedScoreFlowEvent.value?.deltas.find((delta) => delta.playerIndex === playerIndex)?.amount ?? 0
const scoreDirectionFor = (playerIndex: number) => scoreDirection(scoreDeltaFor(playerIndex))
const hoveredWaits = computed(() => hoveredDiscard.value
  ? props.userTingOptions.find((option) => option.discard === hoveredDiscard.value) ?? null
  : null)
const activeWaits = computed(() => hoveredWaits.value || props.userDiscardWaits
  || (props.selectedIndex < 0 && !props.isUserTurn ? props.userCurrentWaits : null))
// 托管开关：仅多人联机模式显示；结算/亮相/回大厅等阶段隐藏，其余对局时段（含他人回合）常驻可切换。
const showAutoPlay = computed(() => Boolean(props.autoPlayEnabled)
  && !['lobby', 'win-effect', 'revealing', 'settled', 'finished'].includes(props.phase))
// 操作按钮行与倒计时同行：任一方可见时整行出现。
const showTurnRow = computed(() => Boolean(props.actionPrompt || props.isUserTurn))
const tingDiscardTiles = computed(() => new Set(props.userTingOptions.map((option) => option.discard)))
function isTingDiscard(_index: number, tile: TileType) {
  return props.isUserTurn && tingDiscardTiles.value.has(tile)
}
const displayedUserHand = computed(() => {
  if (props.winPresentation?.winnerIndex !== 0) return props.user.hand
  return splitWinningTile(props.user.hand, props.winPresentation).hand
})
const tableSeatCounts = computed(() => [...props.players]
  .sort((left, right) => left.seat - right.seat)
  .map((player) => ({
    seat: player.seat,
    concealed: player.concealedTileCount ?? player.hand.length,
    // 只公开真实牌面张数，不公开牌值。结算亮牌时它必须追上 concealed；
    // 若仍为 0，说明协议只有 null 暗牌占位，3D 会把该家渲染成空手牌。
    faces: player.hand.length,
    discards: player.discards.length,
    meldTiles: player.melds.reduce((sum, meld) => sum + meld.tiles.length, 0),
  })))
const tableSeatsData = computed(() => tableSeatCounts.value.map((entry) => entry.seat).join(','))
const tableConcealedData = computed(() => tableSeatCounts.value.map((entry) => entry.concealed).join(','))
const tableFaceCountsData = computed(() => tableSeatCounts.value.map((entry) => entry.faces).join(','))
const tableDiscardsData = computed(() => tableSeatCounts.value.map((entry) => entry.discards).join(','))
const tableMeldTilesData = computed(() => tableSeatCounts.value.map((entry) => entry.meldTiles).join(','))
// 摸牌位：手牌比基准（13 - 3×非花副露数）多一张时，把多出的那张视为「摸牌」并留间隙。
// 与 3D 牌桌 tableTilePresenter 规则一致：drawnTileIndex 有效时用它，否则取末张。
// 覆盖 14/11/8/5/2 张（副露 0-4 副）场景——碰/杠后跳摸时 drawnTileIndex 为 -1，也要据此留间隙。
const userDrawnIndex = computed(() => {
  if (props.revealHands) return -1
  const hand = displayedUserHand.value
  const rawDrawn = props.user.drawnTileIndex
  const meldCount = props.user.melds.filter((meld) => meld.type !== 'flower').length
  const baseHand = 13 - 3 * meldCount
  if (rawDrawn >= 0 && rawDrawn < hand.length) return rawDrawn
  return hand.length > baseHand ? hand.length - 1 : -1
})

// 开启听牌提示时，将非真钻红中按本局钻牌面排入对应花色位置（摸牌位仍保留在最右侧）。
const displayedHandEntries = computed(() => {
  const hand = displayedUserHand.value
  const drawn = userDrawnIndex.value
  const entries = hand.map((tile, realIndex) => ({
    tile,
    realIndex,
    isDrawn: drawn === realIndex,
  }))
  const joker = props.jokerTiles?.[0]
  const shouldSubstituteRed = Boolean(props.tingHintEnabled && joker && !props.jokerTiles?.includes('red'))
  if (!shouldSubstituteRed || !joker) return entries

  const jokerSet = new Set(props.jokerTiles ?? [])
  const jokerOrder = TILE_TYPES.indexOf(joker)
  const sortKey = (tile: TileType) => {
    if (jokerSet.has(tile)) return -100 + TILE_TYPES.indexOf(tile)
    if (tile === 'red') return jokerOrder + 0.5
    return TILE_TYPES.indexOf(tile)
  }
  const standing = entries.filter((entry) => !entry.isDrawn)
  const drawnEntry = entries.find((entry) => entry.isDrawn)
  standing.sort((a, b) => sortKey(a.tile) - sortKey(b.tile) || a.realIndex - b.realIndex)
  return drawnEntry ? [...standing, drawnEntry] : standing
})

watch([userIdentity, handRack], ([identity, rack], _, onCleanup) => {
  if (!identity || !rack) return
  const measure = () => {
    const firstTile = rack.firstElementChild
    identityBesideHand.value = Boolean(firstTile
      && identity.getBoundingClientRect().right + 8 <= firstTile.getBoundingClientRect().left)
  }
  const observer = new ResizeObserver(measure)
  observer.observe(identity)
  observer.observe(rack)
  const stop = watch([() => displayedUserHand.value.length, userDrawnIndex], measure, { immediate: true, flush: 'post' })
  onCleanup(() => {
    observer.disconnect()
    stop()
  })
}, { flush: 'post' })

watch(() => props.tingHintEnabled, (enabled) => { if (!enabled) hoveredDiscard.value = null })
watch(() => props.userKongs, (kongs) => { if (!kongs.length) kongPickerOpen.value = false })
watch(() => props.actionPrompt, () => { chiPickerOpen.value = false })

function usesFinePointer() {
  return window.matchMedia('(hover: hover) and (pointer: fine)').matches
}

function previewDesktopWaits(tile: TileType, index: number) {
  if (!props.tingHintEnabled || !usesFinePointer() || !isTingDiscard(index, tile)) return
  hoveredDiscard.value = tile
}

function clearDesktopWaits() {
  if (!usesFinePointer() || !hoveredDiscard.value) return
  hoveredDiscard.value = null
}

function beginTileGesture(index: number, event: PointerEvent) {
  if (!['touch', 'pen'].includes(event.pointerType)) return
  touchStarts.set(event.pointerId, { index, x: event.clientX, y: event.clientY, startedAt: performance.now() })
  ;(event.currentTarget as HTMLElement)?.setPointerCapture?.(event.pointerId)
}

function finishTileGesture(index: number, event: PointerEvent) {
  const start = touchStarts.get(event.pointerId)
  touchStarts.delete(event.pointerId)
  if (!start || start.index !== index || !props.isUserTurn) return
  const deltaX = event.clientX - start.x
  const upwardDistance = -(event.clientY - start.y)
  if (upwardDistance >= 28 && upwardDistance > Math.abs(deltaX) * 1.15 && performance.now() - start.startedAt < 700) {
    suppressTileClickUntil = performance.now() + 500
    lastTouchTap = { index: -1, time: 0 }
    hoveredDiscard.value = null
    emit('discard', index)
  }
}

function cancelTileGesture(event: PointerEvent) {
  touchStarts.delete(event.pointerId)
}

function handleTileActivation(index: number, event?: PointerEvent) {
  if (!props.isUserTurn) return
  const now = performance.now()
  if (now < suppressTileClickUntil) return
  const isTouch = event?.pointerType === 'touch' || event?.pointerType === 'pen' || !usesFinePointer()
  if (!isTouch) {
    hoveredDiscard.value = null
    emit('discard', index)
    return
  }
  if (lastTouchTap.index === index && now - lastTouchTap.time <= 360) {
    lastTouchTap = { index: -1, time: 0 }
    emit('discard', index)
    return
  }
  lastTouchTap = { index, time: now }
  emit('selectTile', index)
}

function clearMobileSelection(event: PointerEvent) {
  if (usesFinePointer() || props.selectedIndex < 0 || event.pointerType === 'mouse') return
  const target = event.target as HTMLElement
  if (target.closest('.hand-tile-slot, .waiting-tip, .table-controls')) return
  emit('clearSelection')
  lastTouchTap = { index: -1, time: 0 }
}

function toggleKongPicker() {
  if (kongPickerOpen.value) return void (kongPickerOpen.value = false)
  if (props.userKongs.length === 1) emit('gang', props.userKongs[0])
  else if (props.userKongs.length > 1) kongPickerOpen.value = true
}

function chooseKong(tile: TileType) {
  kongPickerOpen.value = false
  emit('gang', tile)
}

function toggleChiPicker() {
  const options = props.actionPrompt?.chiOptions ?? []
  if (options.length === 1) emit('chi', 0)
  else if (options.length > 1) chiPickerOpen.value = !chiPickerOpen.value
}

function chooseChi(index: number) {
  chiPickerOpen.value = false
  emit('chi', index)
}

function onAvatarError(entry: GamePlayer) {
  const fallback = defaultAvatarForSeat(entry.seat)
  if (entry.avatar !== fallback) entry.avatar = fallback
}
</script>

<template>
  <div
    ref="tableHudElement"
    class="game-table-hud"
    :data-table-theme="themeName"
    :data-phase="phase"
    :data-opening-stage="openingStage ?? ''"
    :data-dice-values="diceValues.join(',')"
    :data-dice-thrower-index="diceThrowerIndex"
    :data-wall-break-index="wallBreakIndex ?? -1"
    :data-flip-stack="flipStack ?? -1"
    :data-wall-count="wallCount"
    :data-wall-head-drawn="wallHeadDrawn"
    :data-deal-serial="dealAnimation.serial"
    :data-deal-count="dealAnimation.count"
    :data-win-effect-id="winEffect?.id ?? -1"
    :data-win-effect-winner="winEffect?.winnerIndex ?? -1"
    :data-win-effect-tile="winEffect?.tile ?? ''"
    :data-table-seats="tableSeatsData"
    :data-concealed-counts="tableConcealedData"
    :data-revealed-face-counts="tableFaceCountsData"
    :data-reveal-hands="tableRevealHands ? 1 : 0"
    :data-match-finished="matchFinished ? 1 : 0"
    :data-round-result-kind="roundResultPresentation?.kind ?? ''"
    :data-round-result-strength="roundResultPresentation?.strength ?? ''"
    :data-discard-counts="tableDiscardsData"
    :data-meld-tile-counts="tableMeldTilesData"
    @pointerdown="clearMobileSelection"
  >
    <MahjongTable3D
      :key="`${themeName}:${tableLoadAttempt}`"
      :theme-name="themeName"
      :players="players" :local-seat="user.seat" :current-player="currentPlayer" :last-discard="lastDiscard"
      :wall="wall" :wall-head-drawn="wallHeadDrawn" :wall-count="wallCount"
      :horses="result?.horses" :reveal-hands="tableRevealHands" :winner-index="winningPlayerIndex"
      :joker-tiles="jokerTiles" :wildcard-tiles="wildcardTiles"
      :win-effect="winEffect" :win-presentation="winPresentation" :deal-animation="dealAnimation"
      :opening-stage="openingStage" :dice-values="diceValues" :dealer-index="dealer" :dice-thrower-index="diceThrowerIndex"
      :table-action-event="presentedTableActionEvent"
      :wall-break-index="wallBreakIndex"
      :flip-tile="flipTile"
      :flip-stack="flipStack"
      :flip-bottom-taken="flipBottomTaken"
      :wall-slots="wallSlots"
      :ting-hint-enabled="tingHintEnabled"
      @ready="handleTableReady"
      @load-error="handleTableLoadError"
    />
    <Transition name="table-loading">
      <div
        v-if="!tableReady" class="table-loading" :class="{ 'has-error': tableLoadError }"
        :role="tableLoadError ? 'alert' : 'status'" aria-live="polite"
      >
        <div class="table-loading-card" :class="{ error: tableLoadError }">
          <template v-if="tableLoadError">
            <strong>牌桌资源加载失败</strong>
            <span>请检查网络后重试</span>
            <button type="button" @click="retryTableLoad">重试</button>
          </template>
          <template v-else>
            <span class="table-loading-spinner" aria-hidden="true"></span>
            <span>牌桌资源加载中…</span>
          </template>
        </div>
      </div>
    </Transition>
    <Transition name="flip-cue">
      <div
        v-if="flipTile" key="flip" class="flip-indicator"
        aria-label="翻钻与钻牌"
      >
        <div class="flip-indicator-head">
          <span>翻钻</span>
          <MahjongTile :tile="flipTile" :joker-tiles="jokerTiles" :wildcard-tiles="wildcardTiles" :replace-red-with-joker="tingHintEnabled" :theme-name="themeName" small disabled />
          <em>{{ tileName(flipTile) }}</em>
          <template v-if="jokerTiles?.length">
            <span class="flip-joker-label">钻牌</span>
            <MahjongTile v-for="tile in jokerTiles" :key="tile" :tile="tile" :joker-tiles="jokerTiles" :wildcard-tiles="wildcardTiles" :replace-red-with-joker="tingHintEnabled" :theme-name="themeName" small disabled />
            <em>{{ jokerTiles.map(tileName).join('、') }}</em>
          </template>
        </div>
      </div>
    </Transition>
    <!-- 快捷语使用绝对座位，大模型气泡继续按本家视角索引。 -->
    <PlayerSeat
      v-for="(player, index) in players.slice(1)" :key="player.seat" :player="player"
      nickname-on-tap
      :position="seatPosition[index + 1]" :active="currentPlayer === index + 1"
      :action-active="tableActionEvent?.actorIndex === index + 1" :score-delta="scoreDeltaFor(index + 1)"
      :score-flow-id="presentedScoreFlowEvent?.id" :dealer="dealer === index + 1"
      :avatar-override="themeName === 'llmAnime' ? animeAvatarForPlayer(player) : undefined"
      :theme-name="themeName"
      :bubble="chatBubbles?.[player.seat] ?? presentedLlmBubbles?.[index + 1]"
      :quick-chat-bubble="Boolean(chatBubbles?.[player.seat])"
    />

    <div ref="userIdentity" class="user-identity" :data-table-seat="user.seat" :class="{ active: currentPlayer === 0, 'action-active': tableActionEvent?.actorIndex === 0, 'nickname-open': userNicknameOpen, 'beside-hand': identityBesideHand }" :style="userAnimeStyle">
      <span v-if="dealer === 0" class="dealer-badge">庄</span>
      <button type="button" class="avatar-button"
        :aria-label="`查看${user.name}的昵称`" :aria-expanded="userNicknameOpen"
        @click.stop="userNicknameOpen = !userNicknameOpen" @keydown.esc="userNicknameOpen = false" @blur="userNicknameOpen = false">
        <img class="avatar" :src="userAvatar" :alt="`${user.name}头像`" @error="onAvatarError(user)" />
      </button>
      <div class="player-info"><strong><span class="player-name">{{ user.name }}</span></strong><span>{{ user.score }}</span></div>
      <Transition name="nickname-reveal">
        <div v-if="userNicknameOpen" class="nickname-popover user-nickname-popover" role="status" aria-live="polite">{{ user.name }}</div>
      </Transition>
      <Transition name="llm-bubble">
        <div
          v-if="userBubble"
          :key="`${userChat ? 'chat' : 'llm'}:${userBubble.id}`"
          class="llm-bubble user-llm-bubble"
          :class="{ 'quick-chat-bubble': userChat }"
          :data-quick-chat-seat="userChat ? user.seat : undefined"
          role="status"
          aria-live="polite"
        >{{ userBubble.text }}</div>
      </Transition>
    </div>
    <Transition name="score-flow">
      <strong
        v-if="scoreDeltaFor(0)"
        :key="`${presentedScoreFlowEvent?.id}-0`"
        class="score-delta user-score-delta"
        :class="scoreDirectionFor(0)"
        :data-score-direction="scoreDirectionFor(0)"
      >{{ scoreDeltaFor(0) > 0 ? '+' : '' }}{{ scoreDeltaFor(0) }}</strong>
    </Transition>

    <Transition name="table-action" mode="out-in">
      <TableActionCue
        v-if="presentedTableActionEvent"
        :key="presentedTableActionEvent.id"
        :event="presentedTableActionEvent"
        :player="players[presentedTableActionEvent.actorIndex]"
        :position="seatPosition[presentedTableActionEvent.actorIndex]"
        :theme-name="themeName"
        :force-scheme-a="presentedTableActionEvent.type === 'draw'"
      />
    </Transition>
    <Transition name="table-action" mode="out-in">
      <TableActionCue
        v-if="animeClimaxCueEvent"
        :key="`anime-climax-${animeClimaxCueEvent.id}`"
        :event="animeClimaxCueEvent"
        :player="players[animeClimaxCueEvent.actorIndex]"
        :position="seatPosition[animeClimaxCueEvent.actorIndex]"
        :theme-name="themeName"
        :force-scheme-a="true"
      />
    </Transition>
    <Transition name="announce">
      <div v-if="announcement" :key="announcement.id" class="announcement" :class="announcement.tone"><span>{{ announcement.text }}</span></div>
    </Transition>
    <Transition name="opening-cue" mode="out-in">
      <div v-if="openingStage === 'start'" key="start" class="opening-overlay start-cue"><span>{{ roundLabel }}</span><strong>对局开始</strong><i></i></div>
    </Transition>

    <section class="user-area">
      <div ref="handRack" class="hand-rack" :class="{ playable: isUserTurn, dealing: phase === 'dealing', 'has-melds': user.melds.length }">
        <div
          v-for="entry in displayedHandEntries" :key="`${entry.tile}-${entry.realIndex}`" class="hand-tile-slot"
          :class="{ drawn: entry.isDrawn, 'ting-discard': isTingDiscard(entry.realIndex, entry.tile) }"
          @mouseenter="previewDesktopWaits(entry.tile, entry.realIndex)" @mouseleave="clearDesktopWaits"
          @pointerdown.stop="beginTileGesture(entry.realIndex, $event)" @pointerup.stop="finishTileGesture(entry.realIndex, $event)" @pointercancel="cancelTileGesture"
        >
          <span class="hand-hit-area" aria-hidden="true"></span>
          <span v-if="tingHintEnabled && isTingDiscard(entry.realIndex, entry.tile)" class="ting-arrow" aria-hidden="true"></span>
          <MahjongTile :tile="entry.tile" :joker-tiles="jokerTiles" :wildcard-tiles="wildcardTiles" :replace-red-with-joker="tingHintEnabled" :theme-name="themeName" :selected="selectedIndex === entry.realIndex" :drawn="entry.isDrawn" :disabled="!isUserTurn" @choose="handleTileActivation(entry.realIndex, $event)" />
        </div>
      </div>
    </section>

    <div v-if="showTurnRow || showAutoPlay || canInteract" class="table-controls" :class="{ 'kong-picker-open': kongPickerOpen || chiPickerOpen }">
      <div v-if="showTurnRow" class="turn-action-row">
        <div class="action-bar">
          <template v-if="actionPrompt?.type === 'claim'">
            <button v-if="actionPrompt.canHu" class="action action-badge action-hu hu" data-action-role="major" @click="$emit('hu')"><b>胡</b></button>
            <button v-if="actionPrompt.canPeng" class="action action-badge action-peng primary" data-action-role="primary" @click="$emit('peng')"><b>碰</b></button>
            <button v-if="actionPrompt.canGang" class="action action-badge action-gang primary" data-action-role="primary" @click="$emit('gangFromDiscard')"><b>杠</b></button>
            <button v-if="actionPrompt.chiOptions?.length" class="action action-badge action-chi primary" data-action-role="primary" @click="toggleChiPicker"><b>吃</b></button>
            <button class="action action-badge action-pass pass" data-action-role="danger" @click="$emit('pass')"><b>过</b></button>
          </template>
          <template v-else-if="actionPrompt?.type === 'response'">
            <button v-if="actionPrompt.canPeng" class="action action-badge action-peng primary" data-action-role="primary" @click="$emit('peng')"><b>碰</b></button>
            <button v-if="actionPrompt.canGang" class="action action-badge action-gang primary" data-action-role="primary" @click="$emit('gangFromDiscard')"><b>杠</b></button>
            <button v-if="actionPrompt.chiOptions?.length" class="action action-badge action-chi primary" data-action-role="primary" @click="toggleChiPicker"><b>吃</b></button>
            <button v-if="actionPrompt.canHu" class="action action-badge action-hu hu" data-action-role="major" @click="$emit('hu')"><b>胡</b></button>
            <button class="action action-badge action-pass pass" data-action-role="danger" @click="$emit('pass')"><b>过</b></button>
          </template>
          <template v-else-if="actionPrompt?.type === 'rob' || actionPrompt?.type === 'hu'">
            <button class="action action-badge action-hu hu" data-action-role="major" @click="$emit('hu')"><b>胡</b></button>
            <button class="action action-badge action-pass pass" data-action-role="danger" @click="$emit('pass')"><b>过</b></button>
          </template>
          <template v-else-if="actionPrompt?.type === 'chi'">
            <button class="action action-badge action-chi primary" data-action-role="primary" @click="toggleChiPicker"><b>吃</b></button>
            <button class="action action-badge action-pass pass" data-action-role="danger" @click="$emit('pass')"><b>过</b></button>
          </template>
          <template v-else>
            <button v-if="userKongs.length" class="action action-badge action-gang primary" :class="{ 'action-wide': kongPickerOpen }" data-action-role="primary" @click="toggleKongPicker"><b>{{ kongPickerOpen ? '取消' : '杠' }}</b></button>
            <button v-if="userCanGreenDraw" class="action action-badge action-green-draw action-wide primary" data-action-role="primary" @click="$emit('greenDraw')"><b>发财</b></button>
            <button v-if="userCanPaofeng" class="action action-badge action-paofeng action-wide primary" data-action-role="major" @click="$emit('paofeng')">
              <svg class="action-badge-icon" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M3 9h11.5a3 3 0 1 0-2.6-4.5" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" />
                <path d="M2 13.5h15.5a2.8 2.8 0 1 1-2.4 4.2" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" />
                <path d="M5 18h6.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity=".78" />
              </svg>
              <b>跑风</b>
            </button>
            <button v-if="userCanRollDice" class="action action-badge action-roll-dice action-wide primary" data-action-role="major" @click="$emit('rollDice')">
              <svg class="action-badge-icon" viewBox="0 0 24 24" aria-hidden="true">
                <rect x="4" y="4" width="16" height="16" rx="3.2" fill="none" stroke="currentColor" stroke-width="2" />
                <circle cx="9" cy="9" r="1.4" fill="currentColor" />
                <circle cx="15" cy="9" r="1.4" fill="currentColor" />
                <circle cx="12" cy="12" r="1.4" fill="currentColor" />
                <circle cx="9" cy="15" r="1.4" fill="currentColor" />
                <circle cx="15" cy="15" r="1.4" fill="currentColor" />
              </svg>
              <b>掷色子</b>
            </button>
            <button v-if="userCanStraightKong" class="action action-badge action-straight-kong action-wide hu" data-action-role="major" @click="$emit('straightKong')">
              <b>直杠</b>
            </button>
            <button v-if="userCanHu" class="action action-badge action-hu hu" data-action-role="major" @click="$emit('hu')"><b>胡</b></button>
          </template>
        </div>
        <div v-if="(isUserTurn || actionPrompt) && turnSeconds > 0" class="turn-timer" :class="{ 'prompt-timer': actionPrompt, 'is-urgent': turnSeconds <= 5 }"><span>{{ turnSeconds }}</span></div>
      </div>
      <div v-if="showAutoPlay || canInteract" class="table-persistent-actions">
        <button v-if="showAutoPlay" type="button" class="action autoplay-action" data-action-role="secondary"
          :aria-pressed="Boolean(autoPlay)" :aria-label="autoPlay ? '取消机器人托管，恢复手动操作' : '开启机器人托管，自动出牌与过牌'"
          :title="autoPlay ? '机器人托管中：点击恢复手动' : '点击机器人托管：到您的回合自动出牌/过牌'"
          @click="$emit('toggleAutoPlay')"
        ><TableControlIcon name="autoplay" /></button>
        <TableInteractionControls v-if="canInteract && sendInteraction" :send="sendInteraction" />
      </div>
    </div>
    <div v-if="tingHintEnabled && activeWaits" class="waiting-tip compact-waiting-tip">
      <template v-if="activeWaits.any"><strong>听任意</strong><em>仅自摸</em><em>{{ activeWaits.remaining }}张</em></template>
      <template v-else><div class="waiting-tiles"><div v-for="item in activeWaits.tiles" :key="item.tile"><MahjongTile :tile="item.tile" :joker-tiles="jokerTiles" :wildcard-tiles="wildcardTiles" :replace-red-with-joker="tingHintEnabled" :theme-name="themeName" small disabled /><small>{{ item.remaining }}张</small></div></div></template>
    </div>

    <Transition name="modal">
      <div v-if="kongPickerOpen && userKongs.length" class="result-backdrop kong-picker-backdrop" role="dialog" aria-modal="true" aria-labelledby="kong-picker-title" @click.self="kongPickerOpen = false">
        <section class="result-card kong-picker-card"><h2 id="kong-picker-title">请选择想要杠的牌</h2><div class="kong-picker-tiles"><MahjongTile v-for="tile in userKongs" :key="tile" :tile="tile" :joker-tiles="jokerTiles" :wildcard-tiles="wildcardTiles" :replace-red-with-joker="tingHintEnabled" :theme-name="themeName" class="kong-picker-tile" @choose="chooseKong(tile)" /></div></section>
      </div>
    </Transition>
    <Transition name="modal">
      <div v-if="chiPickerOpen && actionPrompt?.chiOptions?.length" class="result-backdrop kong-picker-backdrop" role="dialog" aria-modal="true" aria-labelledby="chi-picker-title" @click.self="chiPickerOpen = false">
        <section class="result-card kong-picker-card">
          <h2 id="chi-picker-title">请选择吃牌组合</h2>
          <div class="kong-picker-tiles chi-picker-options">
            <button v-for="(option, chiIndex) in actionPrompt.chiOptions" :key="chiIndex" class="chi-picker-option" @click="chooseChi(chiIndex)">
              <MahjongTile v-for="tile in option.tiles" :key="tile" :tile="tile" :joker-tiles="jokerTiles" :wildcard-tiles="wildcardTiles" :replace-red-with-joker="tingHintEnabled" :theme-name="themeName" small disabled />
            </button>
          </div>
        </section>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.game-table-hud { display: contents; }
@media (hover: none) and (pointer: coarse) and (orientation: landscape),
       (orientation: landscape) and (max-width: 1024px) and (max-height: 460px) {
  .turn-action-row { position: relative; }
}

/* 翻钻指示牌（桌面右上角；桌面端始终完整显示，完全接入五套主题令牌） */
.flip-indicator {
  position: absolute;
  top: max(5%, calc(var(--safe-top) + var(--topbar-height) + var(--hud-gap)));
  right: calc(var(--table-box-left) + max(18px, var(--safe-right) + 10px));
  z-index: 30;
  display: grid;
  gap: 5px;
  padding: 7px 12px;
  border-radius: 11px;
  background: var(--theme-panel-glass, var(--theme-panel));
  border: 1px solid var(--theme-border-strong, var(--theme-border));
  box-shadow: var(--theme-card-shadow, 0 6px 20px rgba(0, 0, 0, 0.45));
  backdrop-filter: blur(8px);
  cursor: default;
}
.flip-indicator-head {
  display: flex;
  align-items: center;
  gap: 7px;
}
.flip-indicator-head > span {
  padding: 2px 6px;
  border: 1px solid var(--theme-badge-border, var(--theme-border-subtle));
  border-radius: 5px;
  background: var(--theme-badge-bg, var(--theme-panel-elevated));
  font-size: 12px;
  font-weight: 800;
  color: var(--theme-accent-text);
  letter-spacing: .12em;
  line-height: 1.2;
}
.flip-indicator-head > .flip-joker-label {
  position: relative;
  margin-left: 12px;
  border-color: color-mix(in oklab, var(--theme-accent-secondary) 68%, var(--theme-border));
  color: var(--theme-text);
  background: color-mix(in oklab, var(--theme-accent-secondary) 24%, var(--theme-panel));
}
.flip-indicator-head > .flip-joker-label::before {
  content: "→";
  position: absolute;
  left: -13px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--theme-accent-text);
  font-size: 11px;
  font-weight: 800;
  opacity: .82;
  pointer-events: none;
}
.flip-indicator-head > em {
  font-style: normal;
  font-size: 13px;
  font-weight: 700;
  color: var(--theme-text);
  letter-spacing: .04em;
}

/* 移动端（窄屏/矮屏）：翻钻指示牌紧凑展示，不遮挡任何座位。 */
@media (hover: none) and (pointer: coarse) and (orientation: landscape),
       (orientation: landscape) and (max-width: 1024px) and (max-height: 460px) {
  .flip-indicator {
    top: calc(var(--safe-top) + var(--topbar-height) + var(--hud-gap));
    right: calc(var(--safe-right) + 10px);
    left: auto;
    box-sizing: border-box;
    min-width: 44px;
    min-height: 44px;
    max-width: calc(100cqw - var(--safe-left) - var(--safe-right) - 20px);
    gap: 2px;
    padding: 3px 7px;
    border-radius: 9px;
    backdrop-filter: none;
  }
  .flip-indicator-head { min-width: 0; flex-wrap: nowrap; gap: 4px; }
  .flip-indicator-head > span { padding: 1px 4px; font-size: 11px; letter-spacing: .04em; }
  .flip-indicator-head > .flip-joker-label { margin-left: 9px; }
  .flip-indicator-head > .flip-joker-label::before { left: -10px; font-size: 10px; }
  .flip-indicator-head > .mahjong-tile.small {
    --tile-width: clamp(18px, 4.8vw, 22px);
    top: 0;
  }
  .flip-indicator-head > em { flex: 0 0 auto; font-size: 11px; white-space: nowrap; }
}

/* 平板（≥1024×768）：翻钻指示牌回到桌面标准尺寸 */
@container (min-width: 1024px) and (min-height: 768px) {
  .flip-indicator {
    top: max(5%, calc(var(--safe-top) + var(--topbar-height) + var(--hud-gap)));
    right: calc(var(--table-box-left) + max(18px, var(--safe-right) + 10px));
    left: auto;
    min-width: 0;
    min-height: 0;
    max-width: none;
    gap: 5px;
    padding: 7px 12px;
    border-radius: 11px;
  }
  .flip-indicator-head { gap: 7px; }
  .flip-indicator-head > span { padding: 2px 6px; font-size: 12px; letter-spacing: .12em; }
  .flip-indicator-head > .flip-joker-label { margin-left: 12px; }
  .flip-indicator-head > .flip-joker-label::before { left: -13px; font-size: 11px; }
  .flip-indicator-head > .mahjong-tile.small { --tile-width: clamp(20px, 2.15vw, 33px); }
  .flip-indicator-head > em { font-size: 13px; }
}

.chi-option-tiles { display: inline-flex; gap: 2px; margin-left: 4px; vertical-align: middle; }
.chi-action { gap: 2px; }
.chi-picker-options { align-items: stretch; }
.chi-picker-option {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 10px 12px;
  border: 1px solid var(--theme-badge-border, var(--theme-border-subtle));
  border-radius: 10px;
  background: var(--theme-badge-bg, var(--theme-panel-elevated));
  box-shadow: 0 6px 16px rgba(0, 0, 0, .28), inset 0 1px 0 rgba(255, 255, 255, .1);
  cursor: pointer;
  transition: transform .16s ease, border-color .16s ease, background .16s ease, box-shadow .16s ease;
}
.chi-picker-option:hover,
.chi-picker-option:focus-visible {
  border-color: var(--theme-accent);
  background: color-mix(in oklab, var(--theme-accent) 16%, var(--theme-panel-elevated));
  box-shadow: 0 8px 20px rgba(0, 0, 0, .36), 0 0 0 1px color-mix(in oklab, var(--theme-accent) 42%, transparent);
  transform: translateY(-2px);
}
</style>
