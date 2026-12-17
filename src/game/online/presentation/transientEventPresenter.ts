import type { RemoteGameState } from '../state/remoteGameState'
import type { ServerMessage } from '../protocol/messages'
import {
  mapScoreDeltasToLocal,
  mapTableActionToLocal,
} from '../protocol/mapper'
import { resolveAnimeAudioPolicy } from '../../core/presentation/animeAudioPolicy'
import { hasAnimeActionVoice } from '../../llm/animeFixedTtsExecutor'
import type { TableActionEvent, TableActionType } from '../../core/contracts/types'

type TransientState = Pick<RemoteGameState,
  'announcement' | 'tableActionEvent' | 'scoreFlowEvent' | 'players'
>
type TableActionMessage = Extract<ServerMessage, { kind: 'table_action' }>
type ScoreFlowMessage = Extract<ServerMessage, { kind: 'score_flow' }>
type AnnouncementMessage = Extract<ServerMessage, { kind: 'announcement' }>

export interface TransientEventPresenterOptions {
  state: TransientState
  getLocalSeat(): number
  isOpening(): boolean
  showServerAnnouncement(message: AnnouncementMessage): void
  playSound(name: string, volume?: number): unknown
  later(callback: () => void, delay: number): void
  getThemeName?: () => string
  onFixedAnimeAction?: (event: TableActionEvent) => void
}

const ACTION_SOUNDS: Partial<Record<TableActionMessage['event']['type'], string>> = {
  peng: 'peng.mp3',
  chi: 'chi.mp3',
  facai: 'give.mp3',
  'discard-gang': 'gang.mp3',
  'concealed-gang': 'sounds/angang_rainy.wav',
  'added-gang': 'gang.mp3',
  'flower-gang': 'gang.mp3',
  'wind-kong': 'gang.mp3',
  paofeng: 'sounds/mingang_windy.wav',
  'dice-roll': 'dice.mp3',
  draw: 'didu.ogg',
}

const SILENT_WIN_ACTIONS: ReadonlySet<TableActionType> = new Set([
  'self-draw',
  'paofeng-win',
  'caught-paofeng',
  'straight-kong',
  'dice-win',
  'tianhu',
  'dihu',
  'discard-win',
  'robbed-kong-win',
])

export function createTransientEventPresenter({
  state,
  getLocalSeat,
  isOpening,
  showServerAnnouncement,
  playSound,
  later,
  getThemeName = () => 'jade',
  onFixedAnimeAction,
}: TransientEventPresenterOptions) {
  function announce(text: string, tone = 'gold') {
    const current = { text, tone, id: Date.now() }
    state.announcement.value = current
    later(() => {
      if (state.announcement.value?.id === current.id && state.announcement.value.text === current.text) {
        state.announcement.value = null
      }
    }, 1500)
  }

  function handleAnnouncement(message: AnnouncementMessage) {
    showServerAnnouncement(message)
  }

  function handleTableAction(message: TableActionMessage) {
    if (isOpening()) return
    const event = mapTableActionToLocal(message.event, getLocalSeat())
    if (SILENT_WIN_ACTIONS.has(event.type)) state.announcement.value = null
    state.tableActionEvent.value = event
    later(() => {
      if (state.tableActionEvent.value?.id === event.id) state.tableActionEvent.value = null
    }, 2000)

    // 胡牌声音由结算时间线统一播放，避免 table_action 与 settled 快照双响。
    const actor = state.players[event.actorIndex]
    const policy = resolveAnimeAudioPolicy({
      themeName: getThemeName(),
      playerKind: actor?.playerKind,
      isLlm: actor?.isLlm,
    })
    if (policy.actionVoice === 'fixed-line' && hasAnimeActionVoice(event.type)) {
      try { onFixedAnimeAction?.(event) } catch { /* 表现失败不影响联机状态 */ }
      return
    }
    if (SILENT_WIN_ACTIONS.has(event.type)) return
    // 大模型座位只播放后端吐槽 TTS，不与吃碰杠原始人声叠加。
    if (state.players[event.actorIndex]?.isLlm && hasAnimeActionVoice(event.type)) return
    const sound = ACTION_SOUNDS[event.type]
    if (sound) playSound(sound)
  }

  function handleScoreFlow(message: ScoreFlowMessage) {
    if (!message.deltas.length) return
    const event = {
      id: Date.now(),
      deltas: mapScoreDeltasToLocal(message.deltas, getLocalSeat()),
    }
    state.scoreFlowEvent.value = event
    later(() => {
      if (state.scoreFlowEvent.value?.id === event.id) state.scoreFlowEvent.value = null
    }, 1050)
  }

  function clear() {
    state.announcement.value = null
    state.tableActionEvent.value = null
    state.scoreFlowEvent.value = null
  }

  return { announce, handleAnnouncement, handleTableAction, handleScoreFlow, clear }
}
