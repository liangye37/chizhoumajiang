<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, ref, shallowRef, watch } from 'vue'
import WinEffectLab from './components/dev/WinEffectLab.vue'
import GameShellHeader from './components/shell/GameShellHeader.vue'
import OrientationGate from './components/shell/OrientationGate.vue'
import GameTableHud from './components/table/GameTableHud.vue'
import { useTableInteractions } from './components/table/useTableInteractions'
import LobbyView from './components/lobby/LobbyView.vue'
import LlmSettingsPanel from './components/llm/LlmSettingsPanel.vue'
import SettlementOverlay from './components/settlement/SettlementOverlay.vue'
import ReplayListView from './components/replay/ReplayListView.vue'
import { useLotusGame } from './game/variants/lotus/lotusGame'
import { createLotusLlmControllers } from './game/llm/runtime'
import { createLotusLegacyDecisionSink } from './game/replay/analysis/lotusLegacyAdapter'
import { lotusLegacyAnalysisConfig } from './game/replay/analysis/lotusLegacyConfig'
import { readLlmSettings } from './game/llm/config'
import type { LlmControllerStats } from './game/llm/llmController'
import { createActiveGamePort, type GameMode } from './game/core/contracts/activeGamePort'
import { tableHandScope, tableInteractionsActive, type TableInteraction, type TableInteractionEvent } from './game/shared/tableInteractions'
import { useVibeRemoteGame } from './game/online/useVibeRemoteGame'
import { initVibeHub } from './game/online/vibe/vibeClient'
import { createRemoteLobbyController } from './game/online/orchestration/remoteLobbyController'
import { useRemoteContinueCountdown } from './game/online/presentation/useRemoteContinueCountdown'
import { useAudio } from './game/core/presentation/useAudio'
import type { MatchType, TileType } from './game/core/contracts/types'
import { DEFAULT_RULE_VARIANT, getRuleVariant, type RuleVariant } from './game/core/rules/ruleVariants'
import type { TableThemeName } from './components/table/three/tableTheme'
import {
  readTableThemePreference,
  resolveInitialTableTheme,
  shouldAutoUseLlmTheme,
} from './components/table/three/tableThemePreference'
import {
  themePresentationByName,
  themePresentationCssVariables,
} from './theme/themePresentation'
import {
  readAnimeCharacterPreference,
  saveAnimeCharacterPreference,
} from './game/llm/animeCharacterPreference'
import type { CharacterId } from './game/llm/animeCharacters'
import { createAnimeFixedTtsExecutor } from './game/llm/animeFixedTtsExecutor'
import { defaultAvatarForSeat } from './game/core/presentation/avatar'
import { preloadAnimeCharacterAssets } from './game/core/presentation/llmAnimeAssets'
import { ensureGameAssetDemands } from './startup/gameAssets'
import type { PlayerSeed } from './game/shared/runtime/localOpening'
import { useReplayRecorder } from './game/replay/useReplayRecorder'
import { createAnalysisStorage } from './game/replay/analysis/storage'
import { createAnalysisSession, reconcileAnalysisWithReplay } from './game/replay/analysis/session'
import type { AnalysisSeatControl } from './game/replay/analysis/types'
import type { ReplayMatch, ReplayRound } from './game/replay/types'

// 规则面板只在首次打开时加载；牌桌的 Three.js 场景由 GameTableHud 延迟加载。
const RulesPanel = defineAsyncComponent(() => import('./components/RulesPanel.vue'))
// 回放视图会拉起 3D 牌桌，按需加载。
const ReplayViewer = defineAsyncComponent(() => import('./components/replay/ReplayViewer.vue'))
const robotIconUrl = `${import.meta.env.BASE_URL}img/robot.svg`

const rulesOpen = ref(false)
const resultVisible = ref(true)
const selectedMatch = ref<MatchType>('east')
const selectedRule = ref<RuleVariant>(DEFAULT_RULE_VARIANT)
const gameTableReady = ref(false)
let tableReadyPromise: Promise<void> | null = null
let tableReadyResolve: (() => void) | null = null

function waitForTableReady() {
  if (gameTableReady.value) return Promise.resolve()
  if (!tableReadyPromise) {
    tableReadyPromise = new Promise<void>((resolve) => { tableReadyResolve = resolve })
  }
  return tableReadyPromise
}

function handleTableReady() {
  gameTableReady.value = true
  tableReadyResolve?.()
  tableReadyResolve = null
  tableReadyPromise = null
}

function resetTableReady() {
  gameTableReady.value = false
  // 解除已取消开局留下的等待，避免旧时间线永久挂起。
  tableReadyResolve?.()
  tableReadyResolve = null
  tableReadyPromise = null
}
const initialThemeCandidate = new URLSearchParams(window.location.search).get('theme')
const initialTableTheme = resolveInitialTableTheme(initialThemeCandidate, readTableThemePreference())
const tableThemeName = ref<TableThemeName>(initialTableTheme.theme)
const explicitTableThemeSelected = ref(initialTableTheme.explicit)
const themePresentation = computed(() => themePresentationByName(tableThemeName.value))
const themePresentationStyle = computed(() => themePresentationCssVariables(themePresentation.value))
if (initialThemeCandidate !== null && initialThemeCandidate !== initialTableTheme.theme) {
  const canonicalUrl = new URL(window.location.href)
  canonicalUrl.searchParams.set('theme', initialTableTheme.theme)
  window.history.replaceState(window.history.state, '', canonicalUrl)
}
const winEffectLab = import.meta.env.DEV && new URLSearchParams(window.location.search).has('winEffectLab')
const { playEffect, playEffectAndWait, startBgm } = useAudio()
const tableInteractions = useTableInteractions(playEffect)
const { bubbles: chatBubbles, cues: emoteCues } = tableInteractions

// 局域网联机：使用本机 LAN 信令（selfHost）；本地 dev 回退 mock。
void initVibeHub()

const gameMode = ref<GameMode>('local')
// AI 大模型（单机人机座位 1-3）：仅大厅可配置；保存后立即装配到下一次开局。
const llmOpen = ref(false)
const llmMessages = ref<string[]>([])
/** 普通吐槽 4 秒消失；深思状态 persistent=true，直到结果返回/超时才清除或被结果台词替换。 */
const llmBubbles = ref<Record<number, { text: string; id: number; persistent?: boolean }>>({})
let llmBubbleSeq = 0
const llmHook = {
  onLlmMessage: (seat: number, text: string) => {
    llmMessages.value.push(text)
    if (llmMessages.value.length > 8) llmMessages.value.shift()
    const id = (llmBubbleSeq += 1)
    llmBubbles.value = { ...llmBubbles.value, [seat]: { text, id } }
    window.setTimeout(() => {
      if (llmBubbles.value[seat]?.id === id) {
        const next = { ...llmBubbles.value }
        delete next[seat]
        llmBubbles.value = next
      }
    }, 4000)
  },
  onLlmStatus: (seat: number, active: boolean, text = '让我想想怎么打。') => {
    if (active) {
      // 同一次流式思考复用节点，只直接替换当前安全进度内容。
      const id = llmBubbles.value[seat]?.persistent
        ? llmBubbles.value[seat].id
        : (llmBubbleSeq += 1)
      llmBubbles.value = { ...llmBubbles.value, [seat]: { text, id, persistent: true } }
      return
    }
    if (llmBubbles.value[seat]?.persistent) {
      const next = { ...llmBubbles.value }
      delete next[seat]
      llmBubbles.value = next
    }
  },
}
const createFixedTtsExecutor = () => createAnimeFixedTtsExecutor(undefined, {
  onLine: (event, request) => {
    if (request.kind === 'result') llmHook.onLlmMessage(event.seat, request.normalizedText)
  },
})
const localAnimeFixedTts = createFixedTtsExecutor()
const lotusAnimeFixedTts = createFixedTtsExecutor()
const remoteAnimeFixedTts = createFixedTtsExecutor()
watch(tableThemeName, (theme) => {
  // 二次元主题：角色头像与鸣牌/胡牌立绘在开局前预热，避免首次出现时闪烁/延迟；
  // immediate 让 `?theme=llmAnime` 直接进入（或恢复上次主题）也预取。
  if (theme === 'llmAnime') {
    void preloadAnimeCharacterAssets()
    return
  }
  localAnimeFixedTts.cancel()
  lotusAnimeFixedTts.cancel()
  remoteAnimeFixedTts.cancel()
}, { immediate: true })
/**
 * 翻钻癞子的分析接缝（§4/§5）：**必须在 `createLotusLlmControllers` 之前建好** ——
 * 控制器拿 `aiControllers` 入参构造，钩子得在那之前就位；反过来让引擎暴露钩子会绕成
 * "引擎要控制器、控制器要引擎"的循环依赖。所以接缝由 App 侧创建一次，
 * 引擎只用 `windowOpened/windowClosed` 告诉它"该座位在飞的是哪个窗口"。
 *
 * `recorder` 传 **getter**：分析会话（`analysis`）在这个文件里晚于控制器创建，
 * getter 让接缝不必去调 App 的初始化顺序。
 */
const lotusLegacyAnalysisSink = createLotusLegacyDecisionSink({ recorder: () => analysis.port })
const lotusLlm = shallowRef(createLotusLlmControllers({ ...llmHook, ...lotusLegacyAnalysisSink.hooks }, {
  getThemeName: () => tableThemeName.value,
}))

const themeLoadingText = ref('')
let themeRequestToken = 0

async function activateTableTheme(
  theme: TableThemeName,
  options: { remoteRoomId?: string } = {},
) {
  const token = ++themeRequestToken
  if (theme === tableThemeName.value) {
    themeLoadingText.value = ''
    return
  }
  try {
    const demand = theme === 'llmAnime'
      ? { kind: 'theme' as const, name: theme, characters: [...new Set([animeCharacterId.value, 'deepseek'])] }
      : { kind: 'theme' as const, name: theme }
    await ensureGameAssetDemands([demand], (progress) => {
      if (token !== themeRequestToken) return
      if (progress.totalBytes > 0 && !progress.complete) {
        const pct = Math.min(99, Math.floor((progress.readyBytes / progress.totalBytes) * 100))
        themeLoadingText.value = `正在加载主题资源 ${pct}%…`
      }
    })
  } catch (error) {
    console.warn('主题资源按需预热未完成，将按需回退加载:', theme, error)
  }
  if (token !== themeRequestToken) return
  if (options.remoteRoomId && (gameMode.value !== 'remote' || roomId.value !== options.remoteRoomId)) {
    themeLoadingText.value = ''
    return
  }
  themeLoadingText.value = ''
  tableThemeName.value = theme
}

function preferLlmTableTheme(llmEnabled: boolean) {
  if (shouldAutoUseLlmTheme(llmEnabled, explicitTableThemeSelected.value)) {
    void activateTableTheme('llm')
  }
}

// 本地配置在 setup 阶段同步读取；无 URL 明确主题时，首屏直接采用大模型专属主题。
preferLlmTableTheme(lotusLlm.value.enabled)
if (lotusLlm.value.enabled && tableThemeName.value !== 'llm' && tableThemeName.value !== 'llmAnime') {
  void ensureGameAssetDemands([{ kind: 'llmAI' }]).catch(() => {})
}
// 联机房间的主题仅用于该房间；返回单机时恢复进入联机前的本地主题。
const localTableThemeName = ref<TableThemeName>(tableThemeName.value)
// 引擎在 setup 阶段创建，保存配置时通过原地更新种子数组让下一次开局使用新的人设。
const lotusLlmSeeds = lotusLlm.value.seeds
const animeCharacterId = ref<CharacterId>(readAnimeCharacterPreference())
// 本家头像始终是本地默认头像；二次元主题的角色头像只由 `llmAnime` 的表现层覆盖
// （GameTableHud / SettlementOverlay 按主题选择），
// 这样非 llmAnime 主题不会显示二次元角色头像，主题热切换也不需要重开一局。
const localHumanSeed: PlayerSeed = {
  name: '巅峰雀神',
  avatar: defaultAvatarForSeat(0),
  characterId: animeCharacterId.value,
  playerKind: 'human',
}
watch(animeCharacterId, (value) => {
  // 角色形象只改 characterId（动作/语音/llmAnime 头像的来源），不改权威 avatar。
  localHumanSeed.characterId = saveAnimeCharacterPreference(value)
})
const llmStats = computed<LlmControllerStats>(() => ({
  requests: lotusLlm.value.stats.requests,
  successes: lotusLlm.value.stats.successes,
  fallbacks: lotusLlm.value.stats.fallbacks,
  messages: lotusLlm.value.stats.messages,
  invalidActions: lotusLlm.value.stats.invalidActions,
  reasoningRequests: lotusLlm.value.stats.reasoningRequests ?? 0,
  thinkingRequests: lotusLlm.value.stats.thinkingRequests ?? 0,
  enhancedReasoningRequests: lotusLlm.value.stats.enhancedReasoningRequests ?? 0,
}))
// ── 对局回放（只存本机 IndexedDB，不上服务器）──
// 录制器在三个单机引擎之间共享：同一时刻只有所选玩法的引擎在跑，局序不会交错。
// ── AI 分析记录（方案见 docs/replay-implementation-plan.md）──
// 独立分析区（自己的数据库与失败域，§9.2/§9.5）；**默认关闭**，玩家在「对局回放」里用开关打开。
// 开关只影响分析录制，不改变任何策略动作或对局结果（§10.1、§10.7）。
const analysisStorage = createAnalysisStorage()
const analysisEnabled = ref(import.meta.env.DEV
  ? localStorage.getItem('lgm_analysis_enabled') !== '0'
  : localStorage.getItem('lgm_analysis_enabled') === '1')
/** 开关落盘：持久化失败（隐私模式）也只在本次会话生效，不影响任何对局行为。 */
function setAnalysisEnabled(next: boolean) {
  analysisEnabled.value = next
  try { localStorage.setItem('lgm_analysis_enabled', next ? '1' : '0') } catch { /* 隐私模式：本次会话内生效 */ }
}
const analysis = createAnalysisSession({
  // 传取值函数：开关随时可切，**下一场生效**（不需要刷新页面）
  enabled: () => analysisEnabled.value,
  storage: analysisStorage,
  onError: (detail) => console.warn('[analysis]', detail),
})

const replay = useReplayRecorder({
  meta: () => ({
    rulesetId: selectedRule.value,
    rulesetName: getRuleVariant(selectedRule.value).name,
    themeName: tableThemeName.value,
    humanSeat: 0,
    // Capture the user's recording setting at replay creation; analysis.start runs on opening.
    // The analysis area's final status and exported completeness are checked separately.
    analysisRecorded: gameMode.value === 'local'
      && ANALYSIS_CAPABLE_RULESETS.includes(selectedRule.value)
      && analysisEnabled.value,
  }),
})

const lotusGame = useLotusGame({
  playSound: playEffect,
  playSoundAndWait: playEffectAndWait,
  countdownEnabled: false,
  aiControllers: lotusLlm.value.controllers ?? undefined,
  aiPlayerSeeds: lotusLlmSeeds,
  humanPlayerSeed: localHumanSeed,
  getThemeName: () => tableThemeName.value,
  animeFixedTts: lotusAnimeFixedTts,
  recorder: replay.hooks,
  // 分析与接缝必须**成对**给：只给 hooks 不给 sink ⇒ 钩子找不到"在飞窗口"，记录静默缺失。
  analysis: analysis.port,
  analysisSink: lotusLegacyAnalysisSink,
})
const vibeRemoteGame = useVibeRemoteGame({
  onTableInteraction: receiveTableInteraction,
  playSound: playEffect,
  playSoundAndWait: playEffectAndWait,
  waitForTableReady,
  // 联机牌谱：房主生成全知牌谱广播给全员，各自存进同一个本地库（与单机回放共用一个列表）
  replayStorage: replay.storage,
  // §6 联机分析记录：本机座位/AI 座位的决策 + 房主局后下发的赛后私有复现数据
  analysis: analysis.port,
  onLlmMessage: llmHook.onLlmMessage,
  getTableThemeName: () => tableThemeName.value,
  getCharacterId: () => animeCharacterId.value,
  animeFixedTts: remoteAnimeFixedTts,
})

const onlineSession = vibeRemoteGame

watch(() => onlineSession.rulesetId.value, (value) => {
  if (value === 'congyang') selectedRule.value = value
})

// 类型安全的模式桥：共享状态与动作由 GamePort 显式约束，调试/房间扩展能力不混入 UI 契约。
// local 槽按所选玩法解析到「池州有钻麻将」本地引擎。
const game = createActiveGamePort(
  gameMode,
  () => lotusGame,
  () => vibeRemoteGame,
)

const {
  phase, players, wall, wallHeadDrawn, wallCount, currentPlayer, selectedIndex, turnSeconds, lastDiscard,
  actionPrompt, announcement, tableActionEvent, scoreFlowEvent, result, winEffect, winPresentation, revealHands, winningPlayerIndex,
  round, dealer, user, isUserTurn, userCanHu,
  matchName, matchFinished, honba, roundLabel, standings,
  userKongs, capabilities, userCurrentWaits, userTingOptions, userDiscardWaits, dealAnimation, openingStage, diceValues, diceThrowerIndex, startGame, selectTile, clearUserSelection, userDiscard, userPass, userPeng, userGangFromDiscard,
  userGang, userHu, nextRound, finishMatch, returnToLobby,
} = game

// 翻钻专属：指示牌 / 钻牌（癞子）集合 / 3D 牌山断点（仅本地对局有意义）。
const lotusTable = computed(() => capabilities.value.lotusTable)
const userHasWindKong = computed(() => capabilities.value.windKong?.available ?? false)
const userCanGreenDraw = computed(() => capabilities.value.greenDraw?.available ?? false)
const userCanPaofeng = computed(() => capabilities.value.paofeng?.available ?? false)
const userCanRollDice = computed(() => capabilities.value.rollDice?.available ?? false)
const userCanStraightKong = computed(() => capabilities.value.straightKong?.available ?? false)
const userChi = (optionIndex: number) => capabilities.value.chi?.choose(optionIndex)
const userWindKong = () => capabilities.value.windKong?.execute()
const userGreenDraw = () => capabilities.value.greenDraw?.execute()
const userPaofeng = () => capabilities.value.paofeng?.execute()
const userRollDice = () => capabilities.value.rollDice?.execute()
const userStraightKong = () => capabilities.value.straightKong?.execute()
const flipTile = computed(() => lotusTable.value?.flipTile ?? null)
const jokerTiles = computed<TileType[]>(() => lotusTable.value?.jokerTiles ?? [])
const wildcardTiles = computed<TileType[]>(() => lotusTable.value?.wildcardTiles ?? [])
const wallBreakIndex = computed(() => lotusTable.value?.wallBreakIndex)
const flipStack = computed(() => lotusTable.value?.flipStack ?? undefined)
const flipBottomTaken = computed(() => lotusTable.value?.flipBottomTaken ?? false)
const wallSlots = computed(() => lotusTable.value?.wallSlots)
const remoteSecondDice = computed(() => vibeRemoteGame.secondDice.value)
// 单机池州麻将第二次掷骰（二骰）；掷出前为 null，不显示角标。
const lotusSecondDice = computed<[number, number] | undefined>(() => lotusGame.secondDice.value ?? undefined)

const debugKong = (_mode: 'concealed' | 'added' | 'both') => {}
const debugFourRed = () => {}
const debugPreviewWin = (winnerIndex = 0, options: { robbedKong?: boolean } = {}) => {
  lotusGame.debugPreviewWin(winnerIndex, options)
}
const debugPreviewDraw = () => {
  lotusGame.debugPreviewDraw()
}

// ── 局域网联机状态 ──────────────────
const {
  sessionStatus, wsStatus, sessionError, roomId, mySeat, nickname, playerId, isHost, roomSeats, remoteActions, waitingNextRound, signalQuality, rttMs, reconnectedNotice,
  rejoining,
  roomTableThemeName,
  autoPlay: remoteAutoPlay, toggleAutoPlay,
} = onlineSession

watch(roomTableThemeName, (themeName) => {
  if (gameMode.value === 'remote' && roomId.value) {
    void activateTableTheme(themeName, { remoteRoomId: roomId.value })
  }
})
watch([gameMode, roomId], ([mode, currentRoomId]) => {
  if (mode === 'remote' && currentRoomId) {
    void activateTableTheme(roomTableThemeName.value, { remoteRoomId: currentRoomId })
  } else if (themeLoadingText.value) {
    // 离开房间时取消未完成的远端主题加载，避免晚到的资源覆盖本机主题。
    themeRequestToken += 1
    themeLoadingText.value = ''
  }
})
// 联机房间内本家角色变化 → 同步到大厅座位（房主广播 / 客户端发送 lobby_character），并按需预热该角色立绘。
watch(animeCharacterId, (value) => {
  if (tableThemeName.value === 'llmAnime') {
    void ensureGameAssetDemands([{ kind: 'animeCharacters', characters: [value] }]).catch(() => {})
  }
  if (gameMode.value !== 'remote' || !roomId.value) return
  void Promise.resolve(remoteActions.updateCharacter(value)).catch(() => {})
})

// 离开联机模式时恢复单机主题偏好。
watch(gameMode, (mode, previousMode) => {
  if (mode === 'remote' && previousMode === 'local') {
    localTableThemeName.value = tableThemeName.value
  } else if (mode === 'local' && previousMode === 'remote') {
    themeRequestToken += 1
    themeLoadingText.value = ''
    tableThemeName.value = localTableThemeName.value
  }
}, { flush: 'sync' })

function startGameWithAudio() {
  llmOpen.value = false
  resetTableReady()
  startBgm()
  // 音效在后台缓存，不能阻塞玩家创建和 3D 牌桌首次渲染。
  startGame(selectedMatch.value, { waitForTableReady })
}

const lobbyController = createRemoteLobbyController({
  gameMode,
  selectedMatch,
  selectedRule,
  phase,
  roomId,
  nickname,
  playerId,
  roomSeats: vibeRemoteGame.roomSeats,
  actions: vibeRemoteGame.remoteActions,
  guardEntry: (action) => action(),
  startBgm,
})
// 刷新页面自动重进上次的局域网房间。
onMounted(async () => {
  await initVibeHub()
  if (vibeRemoteGame.savedSessionExists.value && sessionStatus.value === 'idle') lobbyController.resumeSession()
})
const {
  nicknameInput, joinCode, allOccupiedReady, copied, matchStarting, leaving, closing,
  createRoom: createRemoteRoom,
  joinRoom: joinRemoteRoom,
  copyRoomCode,
  startMatch: startRemoteMatch,
  quitMatch,
  leaveRoom,
  closeRoom,
  toggleReady,
} = lobbyController

// ── 对局回放：列表与查看（只读本机 IndexedDB）──
const replayOpen = ref(false)
const replayView = ref<{ match: ReplayMatch; rounds: ReplayRound[] } | null>(null)
const interactionHand = computed(() => {
  if (!gameTableReady.value || !user.value || !tableInteractionsActive(phase.value)
    || matchFinished.value
    || replayOpen.value || replayView.value) return
  if (gameMode.value === 'remote' && !onlineSession.tableInteractionReady.value) return
  const session = gameMode.value === 'remote' ? roomId.value : selectedRule.value
  return `${gameMode.value}:${session}:${tableHandScope('', round.value, honba.value)}`
})
watch(interactionHand, tableInteractions.clear, { flush: 'sync' })

function sendTableInteraction(action: TableInteraction) {
  if (!interactionHand.value || !user.value) return false
  return tableInteractions.send(user.value.seat, action, gameMode.value === 'remote'
    ? onlineSession.sendTableInteraction : undefined)
}

function receiveTableInteraction(event: TableInteractionEvent) {
  if (gameMode.value === 'remote' && interactionHand.value) tableInteractions.receive(event)
}

async function openReplay(matchId: string) {
  const match = await replay.storage.loadMatch(matchId)
  if (!match) return
  const rounds = await replay.storage.loadRounds(matchId)
  replayOpen.value = false
  replayView.value = { match, rounds }
}
/** 退出本场（房间面板入口）：座位保留、本场由 AI 代打，回主大厅可再「继续对局」回来。
 *  单机下没有座位/重进码概念，若被触发则按「返回大厅」处理，避免按钮点了没反应。 */
function quitLocalMatch() {
  if (!window.confirm('退出对局返回大厅？当前对局进度将不会保留。')) return
  returnToLobby()
}
function leaveMatchFromPanel() {
  returnToLobby()
}
const showLobby = computed(() => (
  phase.value === 'lobby'
  || (gameMode.value === 'remote' && Boolean(roomId.value) && players.value.length === 0)
))
watch(showLobby, (value) => {
  if (value) resetTableReady()
  else llmOpen.value = false
}, { immediate: true })

// 回放落库时机：场末按引擎最终 standings 记录名次；退出大厅按已打完的局收尾。
watch(matchFinished, (finished) => {
  if (!finished) return
  resultVisible.value = true
  replay.finishAuto(standings.value.map((entry) => ({
    seat: entry.playerIndex,
    name: entry.name,
    score: entry.score,
    rank: entry.rank,
  })))
  // 分析记录收尾：刷队列 → 返回分析区状态 → 按展示回放清单回收悬空分析区（§9.2、§9.5）。
  void analysis.finish().then(async (result) => {
    if (result.matchId && result.status !== 'complete') {
      console.warn('[analysis] 本场分析不完整（可在分析区查看缺失原因）', result)
    }
    await reconcileAnalysisWithReplay(analysisStorage, (await replay.storage.list()).map((match) => match.id))
  })
})
// 分析录制开局：本地对局进入开局阶段时开一场（每场一个新录制器，引擎持稳定代理）。
// **哪些玩法接分析记录**集中在这张表里（两个新玩法的分支都不需要再改这段）：
// 表里有、但引擎还没接线的玩法，这一场只会写下配置、没有决策记录 —— 列表会如实显示
// 「分析：未记录到任何数据」（见 status.ts），不会谎称"数据丢了"。
const ANALYSIS_CAPABLE_RULESETS: readonly RuleVariant[] = ['congyang']
/**
 * 某一玩法的分析快照口径（§3.1）。
 * Each local variant records its own serializable rules and active AI settings.
 * Never put API credentials or private URLs into an exported analysis package.
 */
function analysisSnapshotFor(_ruleset: RuleVariant) {
  return lotusLegacyAnalysisConfig(readLlmSettings(), lotusLlm.value.enabled)
}
watch(() => (gameMode.value === 'local' && ANALYSIS_CAPABLE_RULESETS.includes(selectedRule.value) ? phase.value : null), (value) => {
  if (value !== 'opening' || analysis.active()) return
  const snapshot = analysisSnapshotFor(selectedRule.value)
  analysis.start({
    // 与展示回放**共用同一个场次 id**（§9.2）：否则分析数据在"按展示回放清单回收"时会被当成
    // 悬空数据整场删掉，列表也无从显示这场是「完整」还是「已删除」。
    matchId: replay.ensureMatchId(),
    rulesetId: selectedRule.value,
    rules: snapshot.rules,
    rulesVersion: snapshot.rulesVersion,
    // 本地 AI 与 LLM 两套配置都记下来：分析时要能分辨某一手是谁在什么配置下决定的（§3.1）。
    aiConfig: snapshot.aiConfig,
    aiStrategy: snapshot.aiStrategy,
    ...('models' in snapshot ? { models: snapshot.models } : {}),
    // 本地单机的本家固定是 0 号座（与展示回放的 humanSeat 口径一致）。
    seatControl: players.value.map((player, seat): AnalysisSeatControl => (
      seat === 0 ? 'human' : (player?.playerKind === 'llm' || player?.isLlm) ? 'llm' : 'local-ai'
    )),
  })
}, { immediate: true })
watch(showLobby, (lobby) => {
  if (lobby) replay.finishAuto()
})

function applyLlmSettings() {
  // 保存事件只会在大厅触发；运行中的对局不会被切换模型打断。
  if (!showLobby.value || gameMode.value !== 'local') return

  const nextLotusLlm = createLotusLlmControllers({ ...llmHook, ...lotusLegacyAnalysisSink.hooks }, {
    getThemeName: () => tableThemeName.value,
  })
  lotusGame.replaceAiControllers(nextLotusLlm.controllers)
  lotusLlmSeeds.splice(0, lotusLlmSeeds.length, ...nextLotusLlm.seeds)
  nextLotusLlm.seeds = lotusLlmSeeds
  lotusLlm.value = nextLotusLlm

  preferLlmTableTheme(nextLotusLlm.enabled)
  if (nextLotusLlm.enabled) {
    void ensureGameAssetDemands([{ kind: 'llmAI' }]).catch(() => {})
  }
}
// 真人座位集合（用于结算页举报按钮）：本地模式仅本家（seat 0）为真人；
// 远程模式以 P2P 房间的真人座位为准（AI 补位不在 roomSeats 中）。
const humanSeats = computed(() => (
  gameMode.value === 'remote'
    ? roomSeats.value.filter(Boolean).map((seat) => seat.seat)
    : [0]
))

watch(result, (value) => {
  // 联机场末消息可以清除 result，末局结算仍由界面保留。
  if (value || !matchFinished.value) resultVisible.value = Boolean(value)
})

const continueCountdown = useRemoteContinueCountdown({
  gameMode,
  phase,
  result,
  matchFinished,
  waitingNextRound,
  continueRound: nextRound,
  enabled: computed(() => true),
})

// 联机房间内主题切换锁定：非房主始终锁定；房主开局后也锁定（大厅阶段可改）。
const themeLocked = computed(() => (
  gameMode.value === 'remote' && Boolean(roomId.value)
    && (!isHost.value || phase.value !== 'lobby')
))
const themeLockReason = computed(() => (
  isHost.value ? '对局开始后锁定主题' : '主题由房主控制'
))

const tingHintEnabled = ref(localStorage.getItem('lgm_ting_hint') === '1')
function toggleTingHint() {
  tingHintEnabled.value = !tingHintEnabled.value
  try { localStorage.setItem('lgm_ting_hint', tingHintEnabled.value ? '1' : '0') } catch {}
}

function changeTableTheme(theme: TableThemeName) {
  if (gameMode.value === 'remote' && roomId.value) {
    // 联机房间内主题由房主权威控制：非房主（或开局后）禁用切换。
    if (!isHost.value) return
    void activateTableTheme(theme, { remoteRoomId: roomId.value })
    remoteActions.configureTableTheme(theme)
    return
  }
  explicitTableThemeSelected.value = true
  const url = new URL(window.location.href)
  // 手动选择（包括墨玉）始终写入 URL，确保 LLM 开启时刷新后仍尊重用户覆盖。
  url.searchParams.set('theme', theme)
  window.history.replaceState(window.history.state, '', url)
  void activateTableTheme(theme)
}

</script>

<template>
  <OrientationGate v-if="!replayOpen && !replayView" :theme-name="tableThemeName" />
  <main
    class="game-app"
    :class="[{ 'is-lobby': showLobby }, themePresentation.typography.headingClass]"
    :data-table-theme="tableThemeName"
    :data-theme-player-frame="themePresentation.hud.playerFrame"
    :data-theme-particle="themePresentation.shell.particle"
    :data-theme-loading="themePresentation.presentation.loading"
    :style="themePresentationStyle"
  >
    <div v-if="gameMode === 'remote' && wsStatus === 'reconnecting' && !matchFinished" class="remote-banner" role="status">{{ phase === 'lobby' ? '网络波动，正在静默重连…' : (isHost ? '中继连接中断，正在重连…' : '房主连接中断，等待恢复…') }}</div>
    <div v-else-if="gameMode === 'remote' && wsStatus === 'closed' && roomId && !matchFinished" class="remote-banner error" role="status">连接已断开，正在尝试恢复…</div>
    <div v-else-if="gameMode === 'remote' && reconnectedNotice && wsStatus === 'connected' && roomId && !matchFinished" class="remote-banner recovered" role="status">网络已恢复</div>
    <div v-if="themeLoadingText" class="remote-banner" role="status">{{ themeLoadingText }}</div>
    <div v-if="gameMode === 'remote' && rejoining" class="remote-banner" role="status">尝试重新加入房间…</div>
    <div v-if="gameMode === 'remote' && waitingNextRound" class="remote-banner" role="status">已确认，等待其他玩家…</div>
    <div class="" :class="{ 'has-three-scene': players.length }">
      <GameShellHeader
        :game-mode="gameMode"
        :phase="showLobby ? 'lobby' : phase"
        :has-players="Boolean(players.length)"
        :match-name="matchName"
        :round-label="roundLabel"
        :honba="honba"
        :base-score="undefined"
        :room-id="roomId"
        :signal-quality="signalQuality"
        :rtt-ms="rttMs"
        :signal-warning-threshold="1"
        :theme-name="tableThemeName"
        :theme-locked="themeLocked"
        :theme-lock-reason="themeLockReason"
        :ting-hint-enabled="tingHintEnabled"
        @quit="gameMode === 'local' ? quitLocalMatch() : quitMatch()"
        @open-rules="rulesOpen = true"
        @change-theme="changeTableTheme"
        @toggle-ting-hint="toggleTingHint"
      />

      <GameTableHud
        v-if="players.length && user"
        :players="players"
        :user="user"
        :phase="phase"
        :wall="wall"
        :wall-head-drawn="wallHeadDrawn"
        :wall-count="wallCount"
        :current-player="currentPlayer"
        :selected-index="selectedIndex"
        :turn-seconds="turnSeconds"
        :last-discard="lastDiscard"
        :action-prompt="actionPrompt"
        :announcement="announcement"
        :table-action-event="tableActionEvent"
        :score-flow-event="scoreFlowEvent"
        :result="result"
        :win-effect="winEffect"
        :win-presentation="winPresentation"
        :reveal-hands="revealHands"
        :match-finished="matchFinished"
        :winning-player-index="winningPlayerIndex"
        :dealer="dealer"
        :is-user-turn="isUserTurn"
        :user-can-hu="userCanHu"
        :match-name="matchName"
        :round-label="roundLabel"
        :deal-animation="dealAnimation"
        :opening-stage="openingStage"
        :dice-values="diceValues"
        :dice-thrower-index="diceThrowerIndex"
        :user-current-waits="userCurrentWaits"
        :user-ting-options="userTingOptions"
        :user-discard-waits="userDiscardWaits"
        :user-kongs="userKongs"
        :user-has-wind-kong="userHasWindKong"
        :user-can-green-draw="userCanGreenDraw"
        :user-can-paofeng="userCanPaofeng"
        :user-can-roll-dice="userCanRollDice"
        :user-can-straight-kong="userCanStraightKong"
        :auto-play-enabled="gameMode === 'remote'"
        :auto-play="remoteAutoPlay"
        :llm-bubbles="llmBubbles"
        :chat-bubbles="chatBubbles"
        :emote-cues="emoteCues"
        :send-interaction="interactionHand ? sendTableInteraction : undefined"
        :joker-tiles="jokerTiles"
        :wildcard-tiles="wildcardTiles"
        :ting-hint-enabled="tingHintEnabled"
        :theme-name="tableThemeName"
        :online="false"
        :second-dice="gameMode === 'remote' ? remoteSecondDice : lotusSecondDice"
        :flip-tile="flipTile"
        :wall-break-index="wallBreakIndex"
        :flip-stack="flipStack"
        :flip-bottom-taken="flipBottomTaken"
        :wall-slots="wallSlots"
        @select-tile="selectTile"
        @clear-selection="clearUserSelection"
        @discard="userDiscard"
        @pass="userPass"
        @peng="userPeng"
        @chi="userChi"
        @gang-from-discard="userGangFromDiscard"
        @gang="userGang"
        @hu="userHu"
        @wind-kong="userWindKong"
        @green-draw="userGreenDraw"
        @paofeng="userPaofeng"
        @roll-dice="userRollDice"
        @straight-kong="userStraightKong"
        @toggle-auto-play="toggleAutoPlay"
        @ready="handleTableReady"
        @next-round="nextRound"
        @return-to-lobby="returnToLobby"
        @leave-match="leaveMatchFromPanel"
      />

      <LobbyView
        v-if="showLobby"
        v-model:game-mode="gameMode"
        v-model:selected-match="selectedMatch"
        v-model:selected-rule="selectedRule"
        v-model:nickname-input="nicknameInput"
        v-model:join-code="joinCode"
        v-model:anime-character-id="animeCharacterId"
        :table-theme-name="tableThemeName"
        :room-id="roomId"
        :session-status="sessionStatus"
        :session-error="sessionError"
        :room-seats="vibeRemoteGame.roomSeats.value"
        :my-seat="mySeat"
        :is-host="isHost"
        :all-occupied-ready="allOccupiedReady"
        :match-starting="matchStarting"
        :copied="copied"
        :leaving="leaving"
        :closing="closing"
        :signal-quality="signalQuality"
        :rtt-ms="rttMs"
        @start-local="startGameWithAudio"
        @create-room="createRemoteRoom"
        @join-room="joinRemoteRoom"
        @copy-room="copyRoomCode"
        @toggle-ready="toggleReady"
        @start-remote="startRemoteMatch"
        @leave-room="leaveRoom"
        @close-room="closeRoom"
        @open-replay="replayOpen = true"
        @open-rules="rulesOpen = true"
      />

      <SettlementOverlay
        v-model:result-visible="resultVisible"
        :result="result"
        :match-finished="matchFinished"
        :can-finish-match="gameMode === 'local' || isHost"
        :dealer="dealer"
        :waiting-next-round="waitingNextRound"
        :game-mode="gameMode"
        :continue-countdown="continueCountdown"
        :match-name="matchName"
        :standings="standings"
        :player-id="playerId"
        :human-seats="humanSeats"
        :joker-tiles="jokerTiles"
        :wildcard-tiles="wildcardTiles"
        :ting-hint-enabled="tingHintEnabled"
        :theme-name="tableThemeName"
        @next-round="nextRound"
        @finish-match="finishMatch"
        @return-to-lobby="returnToLobby"
      />
      <ReplayListView
        v-model:open="replayOpen"
        :storage="replay.storage"
        :available="replay.available.value"
        :analysis="analysisStorage"
        :analysis-enabled="analysisEnabled"
        @update:analysis-enabled="setAnalysisEnabled"
        @view="openReplay"
      />
      <WinEffectLab
        :open="winEffectLab"
        :theme-name="tableThemeName"
        @preview-win="debugPreviewWin"
        @preview-draw="debugPreviewDraw"
        @preview-kong="debugKong"
        @preview-four-red="debugFourRed"
        @change-theme="changeTableTheme"
      />
    </div>
    <RulesPanel :open="rulesOpen" :variant="selectedRule" @close="rulesOpen = false" />
    <button
      v-if="gameMode === 'local' && showLobby"
      class="llm-fab"
      data-action-role="secondary"
      aria-label="AI 设置"
      title="AI 大模型设置"
      data-testid="llm-fab"
      @click="llmOpen = true"
    ><img :src="robotIconUrl" alt="" aria-hidden="true"></button>
    <LlmSettingsPanel
      :open="llmOpen && showLobby"
      :messages="llmMessages"
      :stats="llmStats"
      :theme-name="tableThemeName"
      @close="llmOpen = false"
      @saved="applyLlmSettings"
    />
    <ReplayViewer
      v-if="replayView"
      :match="replayView.match"
      :rounds="replayView.rounds"
      @close="replayView = null"
    />
  </main>
</template>
