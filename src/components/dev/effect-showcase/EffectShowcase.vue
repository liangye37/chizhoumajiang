<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import MahjongTable3D from '../../MahjongTable3D.vue'
import Showcase2DOverlay from './Showcase2DOverlay.vue'
import {
  TABLE_THEME_OPTIONS,
  isTableThemeName,
  type TableThemeName,
} from '../../../theme/themeIdentity'
import { preloadAnimeCharacterAssets } from '../../../game/core/presentation/llmAnimeAssets'
import type { RoundResult } from '../../../game/core/contracts/gamePort'
import type { TileType } from '../../../game/core/contracts/types'
import { createShowcase3DEngine, type Showcase3DShake } from './showcaseThreeFx'
import { SPARK_OPTIONS, TRAIL_OPTIONS, type SparkStrength, type TrailPath } from './showcaseTrails'
import {
  SHOWCASE_EVENTS,
  SHOWCASE_SCHEMES,
  SHOWCASE_SEAT_LABELS,
  SHOWCASE_THEME_VISUALS,
  createShowcasePlayers,
  createShowcaseSettlementResult,
  createShowcaseWall,
  getShowcaseEvent,
  type ShowcaseEventId,
  type ShowcaseEventMeta,
  type ShowcaseSchemeId,
} from './showcaseTypes'

const showcasePlayers = createShowcasePlayers()
const showcaseWall = createShowcaseWall()
const showcaseJokerTiles: TileType[] = ['m5']
const showcaseSeatShortLabels = ['本家', '下家', '对家', '上家'] as const

const lightEvents = SHOWCASE_EVENTS.filter((e) => e.tier === 'light')
const mediumEvents = SHOWCASE_EVENTS.filter((e) => e.tier === 'medium')
const climaxEvents = SHOWCASE_EVENTS.filter((e) => e.tier === 'climax')
const endingEvents = SHOWCASE_EVENTS.filter((e) => e.tier === 'draw' || e.tier === 'settlement')

const SCHEME_ROLE_FALLBACK: Record<ShowcaseSchemeId, string> = {
  slash: '主选方案',
  calligraphy: '备用保留',
  vortex: '参考对照',
}

const COMPACT_EVENT_LABELS: Partial<Record<ShowcaseEventId, string>> = {
  paofeng: '跑风',
  'gang-ming': '杠',
  'gang-rain': '暗杠',
  'dice-win': '掷色子(胡)',
  settlement: '单局结算',
}

function eventButtonLabel(ev: ShowcaseEventMeta): string {
  return COMPACT_EVENT_LABELS[ev.id] ?? ev.label
}

function parseInitialScheme(): ShowcaseSchemeId {
  const param = new URLSearchParams(window.location.search).get('scheme')
  if (param === 'slash' || param === 'calligraphy' || param === 'vortex') return param
  return 'slash'
}

function parseInitialTheme(): TableThemeName {
  const param = new URLSearchParams(window.location.search).get('theme')
  if (isTableThemeName(param)) return param
  return 'jade'
}

function detectReducedMotion(): boolean {
  return typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

const scheme = ref<ShowcaseSchemeId>(parseInitialScheme())
const params = new URLSearchParams(window.location.search)
const strength = ref<SparkStrength>(SPARK_OPTIONS.find(o => o.id === params.get('spark'))?.id ?? 'firework')
const path = ref<TrailPath>(TRAIL_OPTIONS.find(o => o.id === params.get('path'))?.id ?? 'converge')
const closeUp = ref(params.get('closeUp') === '1')
const themeName = ref<TableThemeName>(parseInitialTheme())
const seat = ref<number>(0)
const timeScale = ref<number>(1)
const paused = ref<boolean>(false)
const muted = ref<boolean>(false)
const mobileBudget = ref<boolean>(false)
const reducedMotion = ref<boolean>(detectReducedMotion())
const autoLoop = ref<boolean>(false)
const hudHidden = ref<boolean>(false)

const activeEventId = ref<ShowcaseEventId | null>(null)
const lastEventId = ref<ShowcaseEventId>('zimo')
const lastClimaxEventId = ref<ShowcaseEventId>('zimo')
const lastNonSettlementEventId = ref<ShowcaseEventId>('zimo')
const runKey = ref<number>(0)
const progress = ref<number>(0)
const animeLeadActive = ref<boolean>(false)
const animeLeadProgress = ref<number>(0)
const settlementResult = ref<RoundResult | null>(null)
const sequenceMode = ref<boolean>(false)
const tableReady = ref<boolean>(false)
const tableError = ref<string>('')
const shakeOffset = ref<Showcase3DShake>({ x: 0, y: 0 })

const fx3dCanvas = ref<HTMLCanvasElement | null>(null)
let fx3dEngine: ReturnType<typeof createShowcase3DEngine> | null = null

// Unified RAF timeline state
type TimelinePhase = 'idle' | 'anime-lead' | 'main' | 'gap'
type GapAction = 'none' | 'sequence-settlement' | 'loop-sequence' | 'loop-current'

interface PendingSound {
  file: string
  delayMs: number
  volume: number
  played: boolean
}

let phase: TimelinePhase = 'idle'
let gapAction: GapAction = 'none'
let phaseElapsedMs = 0
let phaseDurationMs = 1
let clockRafId = 0
let lastClockNow = 0
let pendingSounds: PendingSound[] = []
const activeAudioSet = new Set<HTMLAudioElement>()

let initialPreviewFired = false
let fallbackTimerId = 0
let readyPreviewTimerId = 0
let replayOnTableReady = false

const activeVisual = computed(() => SHOWCASE_THEME_VISUALS[themeName.value])
const activeEventMeta = computed(() => (activeEventId.value ? getShowcaseEvent(activeEventId.value) : null))

const dockAccentVars = computed(() => ({
  '--dock-primary': activeVisual.value.primary,
  '--dock-secondary': activeVisual.value.secondary,
  '--dock-accent': activeVisual.value.accent,
  '--dock-glow': activeVisual.value.glowRgba,
}))

const stageShakeStyle = computed(() => {
  if (reducedMotion.value) return undefined
  const { x, y } = shakeOffset.value
  if (Math.abs(x) < 0.05 && Math.abs(y) < 0.05) return undefined
  return {
    transform: `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`,
  }
})

const timelineProgressRatio = computed(() => {
  if (animeLeadActive.value) return animeLeadProgress.value
  return progress.value
})

const statusSummary = computed(() => {
  if (!activeEventMeta.value) return '待机 · 点击下方动作按钮预览效果'
  if (animeLeadActive.value) return `${activeEventMeta.value.label} · 二次元立绘先行`
  if (paused.value) return `${activeEventMeta.value.label} · 已暂停 (${Math.round(timelineProgressRatio.value * 100)}%)`
  if (phase === 'idle' && activeEventId.value === 'settlement') return '结算面板已展开'
  if (phase === 'idle') return `${activeEventMeta.value.label} · 播放完成`
  return `${activeEventMeta.value.label} · ${timeScale.value === 0.5 ? '0.5x 慢放' : '1.0x 正常'}`
})

function stopActiveSounds() {
  for (const audio of activeAudioSet) {
    try {
      audio.pause()
      audio.currentTime = 0
    } catch {
      // Ignore media reset errors on unloaded elements
    }
  }
  activeAudioSet.clear()
}

function playSoundFile(file: string, volume: number) {
  if (muted.value) return
  try {
    const audio = new Audio(`${import.meta.env.BASE_URL}audio/${file}`)
    audio.volume = Math.max(0, Math.min(1, volume))
    const cleanup = () => {
      activeAudioSet.delete(audio)
    }
    audio.addEventListener('ended', cleanup, { once: true })
    audio.addEventListener('error', cleanup, { once: true })
    activeAudioSet.add(audio)
    const result = audio.play()
    if (result && typeof result.catch === 'function') {
      result.catch(() => {
        activeAudioSet.delete(audio)
      })
    }
  } catch {
    // Gracefully ignore autoplay / unsupported audio errors
  }
}

function flushDueSounds(elapsedMs: number) {
  for (const cue of pendingSounds) {
    if (!cue.played && elapsedMs >= cue.delayMs) {
      cue.played = true
      playSoundFile(cue.file, cue.volume)
    }
  }
}

function cancelClock() {
  if (clockRafId) {
    cancelAnimationFrame(clockRafId)
    clockRafId = 0
  }
}

function ensureClockRunning() {
  if (phase === 'idle' || paused.value) return
  if (!clockRafId) {
    lastClockNow = performance.now()
    clockRafId = requestAnimationFrame(tickClock)
  }
}

function startMainBurst(event: ShowcaseEventMeta, durationMs: number) {
  animeLeadActive.value = false
  animeLeadProgress.value = 0
  progress.value = 0.001
  phase = 'main'
  gapAction = 'none'
  phaseElapsedMs = 0
  phaseDurationMs = Math.max(1, durationMs)

  fx3dEngine?.setTimeScale(timeScale.value)
  fx3dEngine?.setPaused(paused.value)
  fx3dEngine?.trigger({
    strength: strength.value,
    path: path.value,
    closeUp: closeUp.value,
    scheme: scheme.value,
    themeName: themeName.value,
    eventId: event.id,
    seat: seat.value,
    durationMs: phaseDurationMs,
    winTile: event.winTile,
    mobileBudget: mobileBudget.value,
    reducedMotion: reducedMotion.value,
  })
  flushDueSounds(0)
  ensureClockRunning()
}

function triggerEvent(eventId: ShowcaseEventId, options?: { chainToSettlement?: boolean }) {
  replayOnTableReady = false
  cancelClock()
  stopActiveSounds()

  if (paused.value) {
    paused.value = false
    fx3dEngine?.setPaused(false)
  }

  const event = getShowcaseEvent(eventId)
  activeEventId.value = eventId
  lastEventId.value = eventId
  sequenceMode.value = Boolean(options?.chainToSettlement)
  runKey.value += 1
  shakeOffset.value = { x: 0, y: 0 }
  pendingSounds = event.sounds.map((s) => ({ ...s, played: false }))

  const mainDurationMs = reducedMotion.value ? event.reducedDurationMs : event.durationMs

  if (eventId === 'settlement') {
    settlementResult.value = createShowcaseSettlementResult(seat.value, lastNonSettlementEventId.value)
    fx3dEngine?.clear()
    animeLeadActive.value = false
    animeLeadProgress.value = 0
    progress.value = 0.001
    phase = 'main'
    gapAction = 'none'
    phaseElapsedMs = 0
    phaseDurationMs = Math.max(1, mainDurationMs)
    flushDueSounds(0)
    ensureClockRunning()
    return
  }

  lastNonSettlementEventId.value = eventId
  if (event.tier === 'climax') {
    lastClimaxEventId.value = eventId
  }
  settlementResult.value = null

  const shouldRunAnimeLead = themeName.value === 'llmAnime'
    && !closeUp.value
    && event.tier === 'climax'
    && !reducedMotion.value
    && event.animeLeadMs > 0

  if (shouldRunAnimeLead) {
    fx3dEngine?.clear()
    animeLeadActive.value = true
    animeLeadProgress.value = 0.001
    progress.value = 0
    phase = 'anime-lead'
    gapAction = 'none'
    phaseElapsedMs = 0
    phaseDurationMs = event.animeLeadMs
    ensureClockRunning()
  } else {
    startMainBurst(event, mainDurationMs)
  }
}

function triggerFullSequence() {
  const climaxId = activeEventMeta.value?.tier === 'climax'
    ? activeEventMeta.value.id
    : lastClimaxEventId.value
  triggerEvent(climaxId, { chainToSettlement: true })
}

function replayCurrent() {
  if (sequenceMode.value) {
    triggerFullSequence()
  } else {
    triggerEvent(lastEventId.value)
  }
}

function closeSettlement() {
  if (activeEventId.value === 'settlement') {
    cancelClock()
    stopActiveSounds()
    phase = 'idle'
    gapAction = 'none'
    sequenceMode.value = false
    settlementResult.value = null
    activeEventId.value = null
    progress.value = 0
  }
}

function tickClock(now: number) {
  clockRafId = 0
  if (phase === 'idle') return
  if (paused.value) {
    lastClockNow = now
    return
  }

  const rawDt = lastClockNow > 0 ? Math.min(80, Math.max(0, now - lastClockNow)) : 16.6
  lastClockNow = now
  const scaledDt = rawDt * timeScale.value
  phaseElapsedMs += scaledDt

  if (phase === 'anime-lead') {
    animeLeadProgress.value = Math.min(1, Math.max(0.001, phaseElapsedMs / phaseDurationMs))
    if (phaseElapsedMs >= phaseDurationMs) {
      const ev = activeEventId.value ? getShowcaseEvent(activeEventId.value) : null
      if (ev) {
        const dur = reducedMotion.value ? ev.reducedDurationMs : ev.durationMs
        startMainBurst(ev, dur)
      } else {
        phase = 'idle'
      }
      return
    }
  } else if (phase === 'main') {
    flushDueSounds(phaseElapsedMs)
    progress.value = Math.min(1, Math.max(0.001, phaseElapsedMs / phaseDurationMs))
    if (phaseElapsedMs >= phaseDurationMs) {
      progress.value = 1
      shakeOffset.value = { x: 0, y: 0 }
      if (sequenceMode.value && activeEventMeta.value?.tier === 'climax') {
        phase = 'gap'
        gapAction = 'sequence-settlement'
        phaseElapsedMs = 0
        phaseDurationMs = reducedMotion.value ? 140 : 280
      } else if (autoLoop.value) {
        phase = 'gap'
        gapAction = sequenceMode.value ? 'loop-sequence' : 'loop-current'
        phaseElapsedMs = 0
        phaseDurationMs = activeEventId.value === 'settlement' ? 2100 : 820
      } else {
        phase = 'idle'
        gapAction = 'none'
      }
    }
  } else if (phase === 'gap') {
    if (phaseElapsedMs >= phaseDurationMs) {
      const next = gapAction
      gapAction = 'none'
      if (next === 'sequence-settlement') {
        triggerEvent('settlement', { chainToSettlement: true })
        return
      }
      if (next === 'loop-sequence') {
        triggerFullSequence()
        return
      }
      if (next === 'loop-current') {
        triggerEvent(lastEventId.value)
        return
      }
      phase = 'idle'
    }
  }

  if (phase !== 'idle' && !paused.value) {
    clockRafId = requestAnimationFrame(tickClock)
  }
}

function selectScheme(next: ShowcaseSchemeId) {
  scheme.value = next
  replayCurrent()
}

function previewTrails(needsStrands = false) {
  const tier = activeEventMeta.value?.tier
  if ((!needsStrands && tier === 'light') || tier === 'medium' || tier === 'climax') replayCurrent()
  else triggerEvent(lastClimaxEventId.value)
}

function toggleCloseUp() {
  closeUp.value = !closeUp.value
  triggerEvent(lastClimaxEventId.value)
}

function selectTheme(next: TableThemeName) {
  if (themeName.value === next) return
  themeName.value = next
  tableReady.value = false
  tableError.value = ''
  fx3dEngine?.setTheme(next)
  if (activeEventId.value === 'settlement') {
    settlementResult.value = createShowcaseSettlementResult(seat.value, lastNonSettlementEventId.value)
  } else {
    cancelClock()
    stopActiveSounds()
    fx3dEngine?.clear()
    phase = 'idle'
    progress.value = 0
    animeLeadActive.value = false
    replayOnTableReady = true
  }
}

function selectSeat(nextSeat: number) {
  seat.value = nextSeat
  if (activeEventId.value === 'settlement') {
    settlementResult.value = createShowcaseSettlementResult(nextSeat, lastNonSettlementEventId.value)
  } else if (phase !== 'idle') {
    replayCurrent()
  }
}

function setSpeed(nextScale: number) {
  timeScale.value = nextScale
  fx3dEngine?.setTimeScale(nextScale)
}

function togglePause() {
  const nextPaused = !paused.value
  paused.value = nextPaused
  fx3dEngine?.setPaused(nextPaused)
  if (nextPaused) {
    cancelClock()
    for (const audio of activeAudioSet) {
      try { audio.pause() } catch { /* ignore */ }
    }
  } else {
    for (const audio of activeAudioSet) {
      try {
        const res = audio.play()
        if (res && typeof res.catch === 'function') res.catch(() => {})
      } catch { /* ignore */ }
    }
    if (phase === 'idle') {
      replayCurrent()
    } else {
      ensureClockRunning()
    }
  }
}

function toggleMute() {
  muted.value = !muted.value
  if (muted.value) stopActiveSounds()
}

function toggleAutoLoop() {
  autoLoop.value = !autoLoop.value
  if (autoLoop.value && phase === 'idle') {
    replayCurrent()
  }
}

function fireInitialPreview() {
  if (initialPreviewFired) return
  initialPreviewFired = true
  if (fallbackTimerId) {
    window.clearTimeout(fallbackTimerId)
    fallbackTimerId = 0
  }
  triggerEvent('zimo')
}

function handleTableReady() {
  tableReady.value = true
  tableError.value = ''
  if (!initialPreviewFired) {
    if (readyPreviewTimerId) window.clearTimeout(readyPreviewTimerId)
    readyPreviewTimerId = window.setTimeout(() => {
      readyPreviewTimerId = 0
      fireInitialPreview()
    }, 180)
    return
  }
  if (replayOnTableReady) {
    replayOnTableReady = false
    if (readyPreviewTimerId) window.clearTimeout(readyPreviewTimerId)
    readyPreviewTimerId = window.setTimeout(() => {
      readyPreviewTimerId = 0
      replayCurrent()
    }, 140)
  }
}

function handleTableError(message: string) {
  tableError.value = message
  fireInitialPreview()
}

function handleKeydown(event: KeyboardEvent) {
  if (event.metaKey || event.ctrlKey || event.altKey) return
  const target = event.target as HTMLElement | null
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
    return
  }
  if (event.key === 'h' || event.key === 'H') {
    event.preventDefault()
    hudHidden.value = !hudHidden.value
  } else if (event.key === 'Escape') {
    if (activeEventId.value === 'settlement') {
      closeSettlement()
    } else if (hudHidden.value) {
      hudHidden.value = false
    }
  }
}

watch(
  themeName,
  (next) => {
    if (next === 'llmAnime') {
      void preloadAnimeCharacterAssets(showcasePlayers.map((p) => p.characterId))
    }
  },
  { immediate: true },
)

watch(reducedMotion, (isReduced) => {
  if (isReduced) {
    shakeOffset.value = { x: 0, y: 0 }
  }
})

onMounted(() => {
  if (fx3dCanvas.value) {
    fx3dEngine = createShowcase3DEngine(fx3dCanvas.value, (shake) => {
      if (reducedMotion.value) {
        shakeOffset.value = { x: 0, y: 0 }
      } else {
        shakeOffset.value = {
          x: Math.max(-6, Math.min(6, shake.x)),
          y: Math.max(-6, Math.min(6, shake.y)),
        }
      }
    })
    fx3dEngine.setTheme(themeName.value)
    fx3dEngine.setTimeScale(timeScale.value)
    fx3dEngine.setPaused(paused.value)
  }

  window.addEventListener('keydown', handleKeydown)

  // Fallback timer in case WebGL table initialization is slow
  fallbackTimerId = window.setTimeout(() => {
    fallbackTimerId = 0
    fireInitialPreview()
  }, 1600)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeydown)
  if (fallbackTimerId) window.clearTimeout(fallbackTimerId)
  if (readyPreviewTimerId) window.clearTimeout(readyPreviewTimerId)
  cancelClock()
  stopActiveSounds()
  fx3dEngine?.dispose()
  fx3dEngine = null
})
</script>

<template>
  <div class="showcase-root" :style="dockAccentVars">
    <!-- 3D 牌桌 + 透明 3D 特效层 + 2D 演出层（共享微震动舞台） -->
    <div class="showcase-stage" :class="{ 'is-close-up': closeUp && activeEventMeta?.tier === 'climax' }" :style="stageShakeStyle">
      <MahjongTable3D
        :key="themeName"
        :theme-name="themeName"
        :players="showcasePlayers"
        :local-seat="0"
        :current-player="seat"
        :wall="showcaseWall"
        :wall-count="showcaseWall.length"
        :joker-tiles="showcaseJokerTiles"
        :dealer-index="0"
        :reveal-hands="false"
        @ready="handleTableReady"
        @load-error="handleTableError"
      />

      <canvas ref="fx3dCanvas" class="fx-3d-canvas" aria-hidden="true"></canvas>

      <Showcase2DOverlay
        v-show="!closeUp || activeEventMeta?.tier !== 'climax'"
        :scheme="scheme"
        :theme-name="themeName"
        :event-id="activeEventId"
        :run-key="runKey"
        :seat="seat"
        :players="showcasePlayers"
        :settlement-result="settlementResult"
        :time-scale="timeScale"
        :paused="paused"
        :reduced-motion="reducedMotion"
        :mobile-budget="mobileBudget"
        :progress="progress"
        :anime-lead-active="animeLeadActive"
        :anime-lead-progress="animeLeadProgress"
        @close-settlement="closeSettlement"
        @replay-current="replayCurrent"
      />
    </div>

    <!-- 无遮挡模式下仅保留右上角小恢复钮 -->
    <button
      v-if="hudHidden"
      type="button"
      class="hud-restore-pill"
      data-action="toggle-hud"
      @click="hudHidden = false"
    >
      显示控制栏 (H)
    </button>

    <!-- 顶部栏：标题 + 三套候选方案卡片 + 隐藏 HUD 按钮 -->
    <header v-show="!hudHidden" class="dock-top">
      <div class="top-glass">
        <div class="brand-block">
          <h1 class="brand-title">池州麻将 · 动画方案对比预览台</h1>
          <div class="brand-meta">
            <span class="meta-badge">{{ activeVisual.label }} · {{ activeVisual.motifTag }}</span>
            <span class="meta-status">{{ statusSummary }}</span>
            <span v-if="tableError" class="meta-warn" role="status">3D 牌桌降级：{{ tableError }}</span>
          </div>
        </div>

        <div class="scheme-grid" role="group" aria-label="动画方案选择">
          <button
            v-for="item in SHOWCASE_SCHEMES"
            :key="item.id"
            type="button"
            class="scheme-card"
            :class="{ active: scheme === item.id, 'is-primary-scheme': item.id === 'slash' }"
            :aria-pressed="scheme === item.id"
            :data-scheme-btn="item.id"
            :title="item.summary"
            @click="selectScheme(item.id)"
          >
            <span class="scheme-code">{{ item.code }}</span>
            <span class="scheme-text">
              <span class="scheme-title-line">
                <strong>{{ item.name }}</strong>
                <em class="scheme-role-badge" :class="`role-${item.id}`">{{ item.roleTag ?? SCHEME_ROLE_FALLBACK[item.id] }}</em>
              </span>
              <small>{{ item.tags.join(' · ') }}</small>
            </span>
          </button>
        </div>

        <button
          type="button"
          class="hud-hide-btn"
          data-action="toggle-hud"
          title="快捷键 H 切换控制面板显隐"
          @click="hudHidden = true"
        >
          隐藏面板 (H)
        </button>
      </div>
      <div class="trail-controls">
        <div class="control-group" role="group" aria-label="火花强度">
          <span class="group-label">Q4 火花</span>
          <button v-for="(option, i) in SPARK_OPTIONS" :key="option.id" type="button"
            class="pill-btn" :class="{ active: strength === option.id }"
            :data-spark-btn="option.id" :aria-pressed="strength === option.id"
            @click="strength = option.id; previewTrails()"
          >{{ 'ABC'[i] }} · {{ option.label }}</button>
        </div>
        <div class="control-group" role="group" aria-label="游丝轨迹">
          <span class="group-label">Q5 游丝</span>
          <button v-for="(option, i) in TRAIL_OPTIONS" :key="option.id" type="button"
            class="pill-btn" :class="{ active: path === option.id }"
            :data-path-btn="option.id" :aria-pressed="path === option.id"
            @click="path = option.id; previewTrails(true)"
          >{{ 'ABC'[i] }} · {{ option.label }}</button>
        </div>
        <button type="button" class="toggle-btn" :class="{ active: closeUp }"
          :aria-pressed="closeUp" data-toggle="close-up" @click="toggleCloseUp"
          title="放大胡牌并暂时隐藏横幅和立绘，单独比较火花与游丝"
        >{{ closeUp ? '返回全景' : '胡牌特写' }}</button>
        <span v-if="reducedMotion" class="group-label">减弱动态已关闭火花与游丝</span>
      </div>
    </header>

    <!-- 底部控制台：5 主题 + 动作分级触发 + 快捷播放 + 辅助开关 -->
    <footer v-show="!hudHidden" class="dock-bottom">
      <div class="bottom-glass">
        <div class="timeline-track" aria-hidden="true">
          <div
            class="timeline-fill"
            :class="{ 'is-lead': animeLeadActive }"
            :style="{ transform: `scaleX(${timelineProgressRatio})` }"
          ></div>
        </div>

        <!-- 第一行：三档池州动作 + 收尾触发 -->
        <div class="dock-row events-row">
          <div class="tier-group">
            <span class="group-label">轻档</span>
            <button
              v-for="ev in lightEvents"
              :key="ev.id"
              type="button"
              class="ev-btn tier-light"
              :class="{ active: activeEventId === ev.id }"
              :data-event-btn="ev.id"
              :title="`${ev.label} · ${ev.subLabel}`"
              @click="triggerEvent(ev.id)"
            >
              {{ eventButtonLabel(ev) }}
            </button>
          </div>

          <div class="tier-group">
            <span class="group-label">中档</span>
            <button
              v-for="ev in mediumEvents"
              :key="ev.id"
              type="button"
              class="ev-btn tier-medium"
              :class="{ active: activeEventId === ev.id }"
              :data-event-btn="ev.id"
              :title="`${ev.label} · ${ev.subLabel}`"
              @click="triggerEvent(ev.id)"
            >
              {{ eventButtonLabel(ev) }}
            </button>
          </div>

          <div class="tier-group">
            <span class="group-label">最高档</span>
            <button
              v-for="ev in climaxEvents"
              :key="ev.id"
              type="button"
              class="ev-btn tier-climax"
              :class="{ active: activeEventId === ev.id }"
              :data-event-btn="ev.id"
              :title="`${ev.label} · ${ev.subLabel}`"
              @click="triggerEvent(ev.id)"
            >
              {{ eventButtonLabel(ev) }}
            </button>
          </div>

          <div class="tier-group">
            <span class="group-label">收尾</span>
            <button
              v-for="ev in endingEvents"
              :key="ev.id"
              type="button"
              class="ev-btn tier-ending"
              :class="{ active: activeEventId === ev.id }"
              :data-event-btn="ev.id"
              :title="`${ev.label} · ${ev.subLabel}`"
              @click="triggerEvent(ev.id)"
            >
              {{ eventButtonLabel(ev) }}
            </button>
          </div>
        </div>

        <!-- 第二行：5 套牌桌主题 + 座位 + 速度 + 播放控制 + 模拟开关 -->
        <div class="dock-row controls-row">
          <div class="control-group" role="group" aria-label="牌桌主题">
            <span class="group-label">主题</span>
            <button
              v-for="opt in TABLE_THEME_OPTIONS"
              :key="opt.value"
              type="button"
              class="pill-btn"
              :class="{ active: themeName === opt.value }"
              :aria-pressed="themeName === opt.value"
              :data-theme-btn="opt.value"
              @click="selectTheme(opt.value)"
            >
              {{ opt.label }}
            </button>
          </div>

          <div class="control-group" role="group" aria-label="触发座位">
            <span class="group-label">座位</span>
            <button
              v-for="(shortLabel, idx) in showcaseSeatShortLabels"
              :key="shortLabel"
              type="button"
              class="pill-btn compact"
              :class="{ active: seat === idx }"
              :aria-pressed="seat === idx"
              :title="SHOWCASE_SEAT_LABELS[idx]"
              :data-seat-btn="idx"
              @click="selectSeat(idx)"
            >
              {{ shortLabel }}
            </button>
          </div>

          <div class="control-group" role="group" aria-label="播放速度">
            <span class="group-label">速度</span>
            <button
              type="button"
              class="pill-btn compact"
              :class="{ active: timeScale === 1 }"
              :aria-pressed="timeScale === 1"
              data-speed-btn="1"
              @click="setSpeed(1)"
            >
              1.0x
            </button>
            <button
              type="button"
              class="pill-btn compact"
              :class="{ active: timeScale === 0.5 }"
              :aria-pressed="timeScale === 0.5"
              data-speed-btn="0.5"
              @click="setSpeed(0.5)"
            >
              0.5x 慢放
            </button>
          </div>

          <div class="quick-actions">
            <button
              type="button"
              class="action-btn accent"
              data-action="sequence"
              title="连续播放当前最高档胡牌动作并衔接单局结算"
              @click="triggerFullSequence"
            >
              完整连播
            </button>
            <button
              type="button"
              class="action-btn"
              data-action="replay"
              @click="replayCurrent"
            >
              重播当前
            </button>
            <!-- WCAG 2.2.2：暂停/播放切换仅更新按钮文案，不使用 aria-pressed -->
            <button
              type="button"
              class="action-btn"
              :class="{ 'is-paused-btn': paused }"
              data-action="pause"
              @click="togglePause"
            >
              {{ paused ? '继续播放' : '暂停' }}
            </button>
          </div>

          <div class="control-group aux-toggles" role="group" aria-label="辅助模拟开关">
            <button
              type="button"
              class="toggle-btn"
              :class="{ active: !muted }"
              :aria-pressed="!muted"
              data-toggle="sound"
              @click="toggleMute"
            >
              {{ muted ? '音效关' : '音效开' }}
            </button>
            <button
              type="button"
              class="toggle-btn"
              :class="{ active: mobileBudget }"
              :aria-pressed="mobileBudget"
              data-toggle="mobile"
              @click="mobileBudget = !mobileBudget; replayCurrent()"
            >
              移动端降粒子
            </button>
            <button
              type="button"
              class="toggle-btn"
              :class="{ active: reducedMotion }"
              :aria-pressed="reducedMotion"
              data-toggle="reduced-motion"
              @click="reducedMotion = !reducedMotion; replayCurrent()"
            >
              减弱动态
            </button>
            <button
              type="button"
              class="toggle-btn"
              :class="{ active: autoLoop }"
              :aria-pressed="autoLoop"
              data-toggle="auto-loop"
              @click="toggleAutoLoop"
            >
              自动循环
            </button>
          </div>
        </div>
      </div>
    </footer>
  </div>
</template>

<style scoped>
.showcase-root {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: #040908;
  color: #f4f1e8;
  user-select: none;
  font-family: "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei", sans-serif;
}

.showcase-stage {
  position: absolute;
  inset: 0;
  will-change: transform;
}

.showcase-stage :deep(.mahjong-scene) {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
  z-index: 1;
}
.showcase-stage.is-close-up :deep(.mahjong-scene) {
  opacity: .33;
}

.fx-3d-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
  z-index: 15;
  pointer-events: none;
}

/* ── 顶栏 & 底栏通用玻璃容器 ── */
.dock-top,
.dock-bottom {
  position: fixed;
  left: 0;
  right: 0;
  z-index: 35;
  pointer-events: none;
  padding: 0 12px;
}

.dock-top {
  top: 10px;
}

.trail-controls {
  pointer-events: auto;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  width: fit-content;
  margin: 6px auto 0;
  gap: 6px 16px;
  padding: 6px 10px;
  border-radius: 12px;
  border: 1px solid #ffffff24;
  background: #080d12ed;
}
.trail-controls .group-label { color: var(--dock-accent); font-size: 12px; margin-right: 5px; }
.trail-controls .pill-btn { font-size: 12px; padding: 5px 9px; }

.dock-bottom {
  bottom: 10px;
}

.top-glass,
.bottom-glass {
  pointer-events: auto;
  margin: 0 auto;
  max-width: 1360px;
  background: rgba(8, 13, 18, 0.78);
  border: 1px solid rgba(255, 255, 255, 0.14);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  box-shadow: 0 12px 36px rgba(0, 0, 0, 0.52);
}

.top-glass {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 7px 12px;
  border-radius: 14px;
}

.brand-block {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.brand-title {
  margin: 0;
  font-size: 14px;
  font-weight: 800;
  letter-spacing: 0.04em;
  color: #fffaf0;
  white-space: nowrap;
}

.brand-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  color: rgba(235, 232, 222, 0.76);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.meta-badge {
  padding: 1px 7px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--dock-primary) 18%, transparent);
  border: 1px solid color-mix(in srgb, var(--dock-primary) 48%, transparent);
  color: var(--dock-primary);
  font-weight: 700;
}

.meta-warn {
  color: #ffab91;
}

.scheme-grid {
  display: flex;
  align-items: stretch;
  gap: 8px;
  flex: 1;
  justify-content: center;
  min-width: 0;
}

.scheme-card {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 10px;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.05);
  color: #ece9df;
  cursor: pointer;
  text-align: left;
  transition: border-color 150ms ease, background-color 150ms ease, box-shadow 150ms ease, transform 120ms ease;
}

.scheme-card:hover {
  background: rgba(255, 255, 255, 0.1);
  border-color: rgba(255, 255, 255, 0.3);
}

.scheme-card.active {
  background: linear-gradient(
    135deg,
    color-mix(in srgb, var(--dock-primary) 24%, rgba(16, 22, 28, 0.92)),
    color-mix(in srgb, var(--dock-secondary) 18%, rgba(12, 18, 24, 0.92))
  );
  border-color: var(--dock-primary);
  box-shadow: 0 0 18px color-mix(in srgb, var(--dock-glow) 36%, transparent);
}

.scheme-code {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 7px;
  font-size: 13px;
  font-weight: 900;
  background: rgba(255, 255, 255, 0.12);
  color: #fff;
  flex-shrink: 0;
}

.scheme-card.active .scheme-code {
  background: var(--dock-primary);
  color: #111618;
}

.scheme-text {
  display: flex;
  flex-direction: column;
  line-height: 1.15;
  min-width: 0;
}

.scheme-title-line {
  display: flex;
  align-items: center;
  gap: 5px;
}

.scheme-text strong {
  font-size: 12px;
  font-weight: 800;
  white-space: nowrap;
}

.scheme-role-badge {
  font-style: normal;
  font-size: 10px;
  font-weight: 700;
  padding: 1px 5px;
  border-radius: 999px;
  white-space: nowrap;
  background: rgba(255, 255, 255, 0.1);
  color: rgba(235, 232, 222, 0.8);
  border: 1px solid rgba(255, 255, 255, 0.14);
}

.scheme-role-badge.role-slash {
  background: color-mix(in srgb, var(--dock-primary) 22%, transparent);
  color: var(--dock-primary);
  border-color: color-mix(in srgb, var(--dock-primary) 54%, transparent);
}

.scheme-text small {
  font-size: 10px;
  color: rgba(235, 232, 222, 0.68);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.hud-hide-btn,
.hud-restore-pill {
  padding: 6px 11px;
  border-radius: 9px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  background: rgba(255, 255, 255, 0.08);
  color: #f4f1e8;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 140ms ease, border-color 140ms ease;
}

.hud-hide-btn:hover,
.hud-restore-pill:hover {
  background: rgba(255, 255, 255, 0.16);
  border-color: var(--dock-primary);
}

.hud-restore-pill {
  position: fixed;
  top: 12px;
  right: 12px;
  z-index: 45;
  background: rgba(8, 13, 18, 0.8);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
}

/* ── 底部主控制坞 ── */
.bottom-glass {
  position: relative;
  overflow: hidden;
  border-radius: 14px;
  padding: 7px 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.timeline-track {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 2.5px;
  background: rgba(255, 255, 255, 0.08);
}

.timeline-fill {
  width: 100%;
  height: 100%;
  transform-origin: left center;
  background: linear-gradient(90deg, var(--dock-secondary), var(--dock-primary));
  transition: opacity 160ms ease;
}

.timeline-fill.is-lead {
  background: linear-gradient(90deg, #63e8ff, #ff7eb3);
}

.dock-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.tier-group,
.control-group,
.quick-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
}

.group-label {
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: rgba(226, 224, 214, 0.62);
  margin-right: 1px;
  white-space: nowrap;
}

.ev-btn,
.action-btn,
.pill-btn,
.toggle-btn {
  padding: 3px 7px;
  border-radius: 7px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.06);
  color: #f3f0e6;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.25;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease, box-shadow 140ms ease;
}

.ev-btn:hover,
.action-btn:hover,
.pill-btn:hover,
.toggle-btn:hover {
  background: rgba(255, 255, 255, 0.14);
  border-color: rgba(255, 255, 255, 0.34);
}

.ev-btn.tier-climax {
  border-color: color-mix(in srgb, var(--dock-primary) 42%, rgba(255, 255, 255, 0.14));
}

.ev-btn.active,
.pill-btn.active,
.toggle-btn.active {
  background: color-mix(in srgb, var(--dock-primary) 24%, rgba(16, 22, 28, 0.9));
  border-color: var(--dock-primary);
  color: #fffef5;
  box-shadow: 0 0 12px color-mix(in srgb, var(--dock-glow) 32%, transparent);
}

.pill-btn.compact {
  padding: 3px 6px;
  font-size: 11px;
}

.toggle-btn {
  font-size: 11px;
  padding: 3px 7px;
  color: rgba(235, 232, 222, 0.78);
}

.action-btn.accent {
  background: linear-gradient(135deg, var(--dock-primary), var(--dock-secondary));
  color: #101518;
  border-color: transparent;
  font-weight: 800;
}

.action-btn.accent:hover {
  filter: brightness(1.06);
}

.action-btn.is-paused-btn {
  background: rgba(255, 196, 86, 0.24);
  border-color: #ffd06b;
  color: #fff3cc;
}

.showcase-root button:focus-visible {
  outline: 2px solid var(--dock-primary);
  outline-offset: 2px;
}

@media (max-width: 1080px) {
  .top-glass {
    flex-wrap: wrap;
  }
  .scheme-grid {
    order: 3;
    flex-basis: 100%;
    justify-content: flex-start;
  }
  .scheme-text small {
    display: none;
  }
}
@media (max-width: 900px), (max-height: 540px) {
  .dock-top { top: 3px; }
  .dock-bottom { bottom: 3px; }
  .bottom-glass { max-height: 28vh; overflow-y: auto; }
  .dock-row { flex-wrap: nowrap; overflow-x: auto; padding-bottom: 2px; }
  .dock-row > div { flex-shrink: 0; }
  .trail-controls { gap: 4px 8px; padding: 4px; margin-top: 3px; }
  .trail-controls .pill-btn { font-size: 11px; padding: 3px 5px; }
  .top-glass { padding: 4px 8px; gap: 4px; }
  .brand-block { display: none; }
  .scheme-grid { order: 0; flex-basis: auto; }
  .scheme-role-badge { display: none; }
}
@media (max-width: 680px) {
  .scheme-grid { flex: 1; overflow-x: auto; }
  .scheme-card { flex: none; padding: 3px 6px; gap: 4px; }
  .scheme-card:not(.active) .scheme-text { display: none; }
  .bottom-glass { max-height: 32vh; }
  .dock-row { flex-wrap: wrap; justify-content: flex-start; }
  .dock-row > div { flex-shrink: 1; }
}
</style>
