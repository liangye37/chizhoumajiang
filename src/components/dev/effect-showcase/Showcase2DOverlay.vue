<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import MahjongTile from '../../MahjongTile.vue'
import { isHorseForSeat, type HorseSeat } from '../../../game/core/rules/tiles'
import { animeActionArtUrl } from '../../../game/core/presentation/llmAnimeAssets'
import { animeCharacterAvatarUrl } from '../../../game/llm/animeCharacterPreference'
import type { RoundResult } from '../../../game/core/contracts/gamePort'
import type { GamePlayer } from '../../../game/core/contracts/types'
import type { TableThemeName } from '../../../theme/themeIdentity'
import {
  SHOWCASE_SEAT_POSITIONS,
  SHOWCASE_THEME_VISUALS,
  getShowcaseEvent,
  type ShowcaseEventId,
  type ShowcaseSchemeId,
} from './showcaseTypes'

const props = defineProps<{
  scheme: ShowcaseSchemeId
  themeName: TableThemeName
  eventId: ShowcaseEventId | null
  runKey: number
  seat: number
  players: GamePlayer[]
  settlementResult: RoundResult | null
  timeScale: number
  paused: boolean
  reducedMotion: boolean
  mobileBudget: boolean
  /** 2D/3D 同步进度（0..1）；用于二次元立绘先行段与同步爆发段 */
  progress: number
  /** 二次元立绘先行段是否激活 */
  animeLeadActive: boolean
  animeLeadProgress: number
}>()

const emit = defineEmits<{
  closeSettlement: []
  replayCurrent: []
}>()

const fxCanvas = ref<HTMLCanvasElement | null>(null)

const visual = computed(() => SHOWCASE_THEME_VISUALS[props.themeName])
const eventMeta = computed(() => (props.eventId ? getShowcaseEvent(props.eventId) : null))
const seatPos = computed(() => SHOWCASE_SEAT_POSITIONS[props.seat] ?? 'bottom')
const actorPlayer = computed(() => props.players[props.seat] ?? props.players[0])
const settlementHorseSeat = computed<HorseSeat>(() => {
  const raw = props.settlementResult?.winnerIndex ?? 0
  return (((raw % 4) + 4) % 4) as HorseSeat
})

const animeArtSrc = computed(() => {
  if (props.themeName !== 'llmAnime' || !eventMeta.value) return ''
  const charId = actorPlayer.value?.characterId ?? 'deepseek'
  const key = eventMeta.value.tier === 'climax' ? 'hu' : 'peng'
  return animeActionArtUrl(charId, key) ?? animeCharacterAvatarUrl(charId)
})

const cssVars = computed(() => {
  const v = visual.value
  const slowFactor = props.timeScale > 0 ? 1 / props.timeScale : 1
  return {
    '--sc-primary': v.primary,
    '--sc-secondary': v.secondary,
    '--sc-accent': v.accent,
    '--sc-deep': v.deepBg,
    '--sc-banner-start': v.bannerStart,
    '--sc-banner-end': v.bannerEnd,
    '--sc-text-grad': v.textGradient,
    '--sc-stroke': v.strokeColor,
    '--sc-seal-bg': v.sealBg,
    '--sc-seal-text': v.sealText,
    '--sc-vignette': v.vignetteRgba,
    '--sc-glow': v.glowRgba,
    '--sc-slash': v.slashBeamColor,
    '--sc-font': v.fontFamily,
    '--sc-speed': String(slowFactor),
    '--sc-play-state': props.paused ? 'paused' : 'running',
  } as Record<string, string>
})

const isClimax = computed(() => eventMeta.value?.tier === 'climax')
const isMedium = computed(() => eventMeta.value?.tier === 'medium')
const isLight = computed(() => eventMeta.value?.tier === 'light')
const isDraw = computed(() => eventMeta.value?.tier === 'draw')
const isSettlement = computed(() => eventMeta.value?.tier === 'settlement')

const titleLen = computed(() => eventMeta.value?.displayTitle.length ?? 0)
const isLongTitle = computed(() => titleLen.value >= 3)
const isXlTitle = computed(() => titleLen.value >= 4)

const WIN_TYPE_LABELS: Record<NonNullable<RoundResult['winType']>, string> = {
  'self-draw': '自摸',
  discard: '点炮胡',
  'robbed-kong': '抢杠胡',
  paofeng: '跑风成功',
  'caught-paofeng': '捉跑风',
  'straight-kong': '直杠',
  'dice-kong': '掷色子',
  tianhu: '天胡',
  dihu: '地胡',
}

const settlementWinTypeLabel = computed(() => {
  const res = props.settlementResult
  if (!res) return ''
  if (res.draw) return '流局'
  return res.winType ? (WIN_TYPE_LABELS[res.winType] ?? '自摸') : '自摸'
})

const showMainCue = computed(() => {
  if (!eventMeta.value || isSettlement.value) return false
  if (props.animeLeadActive) return false
  return props.progress > 0 && props.progress < 1
})

// Animated settlement score roll-up driven by props.progress
const displayedScore = computed(() => {
  const total = props.settlementResult?.totalWon ?? 360
  if (props.reducedMotion) return total
  const t = Math.min(1, Math.max(0, (props.progress - 0.16) / 0.38))
  const eased = 1 - (1 - t) ** 3
  return Math.round(total * eased)
})

const displayedMultiplier = computed(() => {
  const mult = props.settlementResult?.totalMultiplier ?? 12
  if (props.reducedMotion) return mult
  const t = Math.min(1, Math.max(0, (props.progress - 0.1) / 0.25))
  const eased = 1 - (1 - t) ** 3
  return Math.max(1, Math.round(mult * eased))
})

// High-DPI 2D canvas for dynamic speedlines / ink splatters / floating embers / glint darts
interface Spark2D {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  len: number
  angle: number
  alpha: number
  color: string
  kind: 'line' | 'ink' | 'ember' | 'dart'
  star?: boolean
}

let sparks: Spark2D[] = []

function seedCanvasSparks() {
  const canvas = fxCanvas.value
  if (!canvas || !eventMeta.value) {
    sparks = []
    return
  }
  const w = canvas.clientWidth || window.innerWidth
  const h = canvas.clientHeight || window.innerHeight
  const v = visual.value
  const colors = [v.primary, v.secondary, v.accent, '#ffffff']
  const dartPalette = [v.primary, v.accent, '#ffffff', v.slashBeamColor, v.secondary]
  const scale = props.reducedMotion ? 0.2 : props.mobileBudget ? 0.55 : 1
  const isGangMing = eventMeta.value.id === 'gang-ming'
  const anchorX =
    seatPos.value === 'left'
      ? w * 0.24
      : seatPos.value === 'right'
        ? w * 0.76
        : w * 0.5
  const anchorY =
    seatPos.value === 'top'
      ? h * 0.23
      : seatPos.value === 'bottom'
        ? h * 0.7
        : h * 0.48
  const next: Spark2D[] = []

  if (isClimax.value || isMedium.value) {
    const baseCount = isClimax.value ? 64 : isGangMing ? 44 : 34
    const count = Math.max(8, Math.round(baseCount * scale))
    for (let i = 0; i < count; i += 1) {
      const seed = (i * 0.6180339887) % 1
      const seed2 = ((i * 1.32471795) % 1)
      const spawnGangDart =
        isGangMing && (props.scheme === 'slash' ? i % 5 >= 3 : i % 3 === 0)
      if (spawnGangDart) {
        const axisIdx = i % 4
        let a: number
        if (axisIdx === 0) {
          a = -0.28 + (seed - 0.5) * 0.24
        } else if (axisIdx === 1) {
          a = Math.PI - 0.28 + (seed - 0.5) * 0.24
        } else if (axisIdx === 2) {
          a = 0.24 + (seed - 0.5) * 0.24
        } else {
          a = Math.PI + 0.24 + (seed - 0.5) * 0.24
        }
        if (i % 6 === 4) {
          a = seed2 * Math.PI * 2
        }
        const spd = 9.5 + seed2 * 16.5
        const offsetR = 24 + seed * 96
        next.push({
          x: anchorX + Math.cos(a) * offsetR,
          y: anchorY + Math.sin(a) * offsetR * 0.62,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          size: 2.2 + (i % 3) * 1.15,
          len: 32 + seed * 58,
          angle: a,
          alpha: 0.8 + seed * 0.2,
          color: dartPalette[i % dartPalette.length],
          kind: 'dart',
          star: i % 2 === 0,
        })
      } else if (props.scheme === 'slash') {
        // Cross-diagonal tension: speedlines slant down-right (+0.22 rad) crossing the -8deg banner
        const slant = 0.22
        const speed = (18 + seed * 26) * (isClimax.value ? 1.25 : isGangMing ? 1.08 : 0.9)
        next.push({
          x: -w * 0.2 + seed2 * w * 1.25,
          y: h * (-0.16 + seed * 1.32),
          vx: Math.cos(slant) * speed,
          vy: Math.sin(slant) * speed,
          size: (isGangMing ? 1.7 : 1.5) + (i % 4) * 1.1,
          len: (isGangMing ? 120 : 105) + seed * 245,
          angle: slant,
          alpha: (isGangMing ? 0.54 : 0.48) + seed * 0.44,
          color: colors[i % colors.length],
          kind: 'line',
        })
      } else if (props.scheme === 'calligraphy') {
        const a = (i / count) * Math.PI * 2 + seed * 0.35
        const spd = 4.2 + seed2 * 13.5
        next.push({
          x: w * 0.5,
          y: h * 0.48,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          size: 3 + (i % 6) * 2.4,
          len: 0,
          angle: a,
          alpha: 0.72 + seed * 0.26,
          color: i % 3 === 0 ? v.deepBg : colors[i % colors.length],
          kind: 'ink',
        })
      } else {
        // Vortex rising light streaks & glowing embers around edges
        const edgeX = w * (0.12 + seed * 0.76)
        next.push({
          x: edgeX,
          y: h * (0.55 + seed2 * 0.45),
          vx: (seed - 0.5) * 2.2,
          vy: -(4.5 + seed2 * 9.5),
          size: 2.2 + (i % 4) * 1.4,
          len: 28 + seed * 56,
          angle: -Math.PI / 2,
          alpha: 0.55 + seed * 0.4,
          color: colors[i % colors.length],
          kind: 'ember',
        })
      }
    }
  }
  sparks = next
}

function drawCanvas() {
  const canvas = fxCanvas.value
  if (!canvas) return
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const w = Math.max(1, canvas.clientWidth)
  const h = Math.max(1, canvas.clientHeight)
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
  }
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)

  if (!showMainCue.value || !sparks.length) return

  const p = props.progress
  const fadeIn = eventMeta.value?.id === 'gang-ming' ? 0.06 : 0.14
  const fade = p < fadeIn ? p / fadeIn : p > 0.72 ? Math.max(0, (1 - p) / 0.28) : 1
  const frameStep = isClimax.value ? 32 * (1 - (1 - p) ** 2) : p * 52

  ctx.save()
  for (const s of sparks) {
    if (s.kind === 'line') {
      const cycle = w + 420
      const travel = s.vx * frameStep * 1.85
      const px = ((((s.x + travel) % cycle) + cycle) % cycle) - 220
      const py = s.y + (px - w * 0.5) * Math.tan(s.angle)
      if (isClimax.value) {
        ctx.save()
        ctx.translate(px, py)
        ctx.rotate(s.angle)
        ctx.globalAlpha = s.alpha * fade * (props.reducedMotion ? .15 : .8 - .58 * p)
        ctx.fillStyle = s.color
        ctx.beginPath()
        ctx.moveTo(0, 0)
        ctx.lineTo(s.len * .72, -s.size * .25)
        ctx.lineTo(s.len, 0)
        ctx.lineTo(s.len * .72, s.size * .25)
        ctx.fill()
        ctx.restore()
        continue
      }
      ctx.save()
      ctx.globalAlpha = s.alpha * fade * (props.reducedMotion ? 0.35 : 0.9)
      ctx.strokeStyle = s.color
      ctx.lineWidth = s.size
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(px, py)
      ctx.lineTo(px + Math.cos(s.angle) * s.len, py + Math.sin(s.angle) * s.len)
      ctx.stroke()
      ctx.restore()
    } else if (s.kind === 'dart') {
      const burstT = Math.min(1, p / 0.78)
      const ease = 1 - (1 - burstT) ** 2.6
      const travel = props.reducedMotion ? ease * 10 : ease * 34
      const px = s.x + s.vx * travel
      const py = s.y + s.vy * travel
      const stretch = props.reducedMotion ? 0.75 : 0.72 + 0.58 * (1 - burstT)
      const halfL = s.len * 0.5 * stretch
      const halfW = s.size
      const dartAlpha = s.alpha * fade * (1 - burstT * 0.32) * (props.reducedMotion ? 0.35 : 0.95)
      if (dartAlpha <= 0.01) continue

      ctx.save()
      ctx.translate(px, py)
      ctx.rotate(s.angle)
      ctx.globalAlpha = dartAlpha
      if (!props.reducedMotion && !props.mobileBudget) {
        ctx.shadowColor = s.color
        ctx.shadowBlur = 10
      }

      ctx.fillStyle = s.color
      ctx.beginPath()
      ctx.moveTo(halfL, 0)
      ctx.lineTo(0, -halfW)
      ctx.lineTo(-halfL * 1.45, 0)
      ctx.lineTo(0, halfW)
      ctx.closePath()
      ctx.fill()

      ctx.shadowBlur = 0
      ctx.globalAlpha = Math.min(1, dartAlpha * 1.05)
      ctx.fillStyle = '#ffffff'
      ctx.beginPath()
      ctx.moveTo(halfL * 0.72, 0)
      ctx.lineTo(0, -halfW * 0.36)
      ctx.lineTo(-halfL * 0.9, 0)
      ctx.lineTo(0, halfW * 0.36)
      ctx.closePath()
      ctx.fill()

      if (s.star && !props.reducedMotion) {
        const sr = halfW * 2.4
        ctx.strokeStyle = '#ffffff'
        ctx.lineWidth = 1.1
        ctx.beginPath()
        ctx.moveTo(0, -sr)
        ctx.lineTo(0, sr)
        ctx.stroke()
      }
      ctx.restore()
    } else if (s.kind === 'ink') {
      const burstT = Math.min(1, p / 0.58)
      const ease = 1 - (1 - burstT) ** 3
      const dist = ease * 46
      const px = s.x + s.vx * dist
      const py = s.y + s.vy * dist
      ctx.save()
      ctx.globalAlpha = s.alpha * fade * (1 - burstT * 0.45)
      ctx.fillStyle = s.color
      ctx.beginPath()
      ctx.ellipse(px, py, s.size * (1.2 - ease * 0.4), s.size * 0.65, s.angle, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    } else {
      const px = s.x + Math.sin(p * 12 + s.size) * 22 + s.vx * frameStep
      const py = s.y + s.vy * frameStep * 1.4
      ctx.save()
      ctx.globalAlpha = s.alpha * fade * 0.85
      ctx.strokeStyle = s.color
      ctx.lineWidth = s.size
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(px, py)
      ctx.lineTo(px, py + s.len)
      ctx.stroke()
      ctx.restore()
    }
  }
  ctx.restore()
}

watch(() => [props.runKey, props.eventId, props.scheme, props.themeName, props.seat, props.mobileBudget, props.reducedMotion], () => {
  seedCanvasSparks()
  drawCanvas()
})

watch(() => [props.progress, props.animeLeadActive], () => {
  drawCanvas()
})

onMounted(() => {
  seedCanvasSparks()
  drawCanvas()
})

onBeforeUnmount(() => {
  sparks = []
})
</script>

<template>
  <div
    class="showcase-2d-layer"
    :class="[
      `scheme-${scheme}`,
      `theme-${themeName}`,
      `seat-${seatPos}`,
      { 'is-reduced': reducedMotion, 'is-paused': paused },
    ]"
    :style="cssVars"
    aria-live="polite"
  >
    <!-- 2D Canvas 速度线 / 墨点 / 上升流光层 -->
    <canvas ref="fxCanvas" class="fx-2d-canvas" aria-hidden="true"></canvas>

    <!-- 1. 二次元主题：胡牌角色立绘先行特写（不遮挡随后爆发） -->
    <div
      v-if="animeLeadActive && eventMeta && themeName === 'llmAnime'"
      :key="`anime-lead-${runKey}`"
      class="anime-lead-stage"
      :class="[`lead-${scheme}`, { 'is-long-title': isLongTitle, 'is-xl-title': isXlTitle }]"
    >
      <div class="anime-lead-vignette"></div>
      <div class="anime-lead-card">
        <div class="anime-lead-speedlines" aria-hidden="true"></div>
        <img :src="animeArtSrc" alt="" class="anime-lead-art" />
        <div class="anime-lead-caption">
          <span class="anime-lead-tag">{{ actorPlayer?.name }} · 决胜时刻</span>
          <strong :data-text="eventMeta.displayTitle">{{ eventMeta.displayTitle }}</strong>
        </div>
      </div>
    </div>

    <!-- 2. 全屏压暗聚光罩（高燃胡牌 / 杠 / 流局） -->
    <div
      v-if="showMainCue && (isClimax || isMedium || isDraw)"
      :key="`vig-${runKey}`"
      class="cinematic-vignette"
      :class="[`tier-${eventMeta?.tier}`, `vig-${scheme}`]"
    ></div>

    <!-- 3. 轻级动作（碰 / 发财 / 吃）：干脆利落，贴合当前方案语言 -->
    <div
      v-if="showMainCue && isLight && eventMeta"
      :key="`light-${runKey}`"
      class="cue-light-wrap"
      :class="[`from-${seatPos}`, `light-scheme-${scheme}`, `kind-${eventMeta.id}`]"
    >
      <div class="light-ring" aria-hidden="true"></div>
      <div class="light-slash-beam" aria-hidden="true"></div>
      <div class="light-badge">
        <strong class="light-char" :data-text="eventMeta.displayTitle">{{ eventMeta.displayTitle }}</strong>
        <span class="light-sub">{{ eventMeta.subLabel }}</span>
      </div>
    </div>

    <!-- 4. 中级动作（跑风刮风 / 明杠光刃 / 暗杠下雨 / 掷色子） -->
    <div
      v-if="showMainCue && isMedium && eventMeta"
      :key="`med-${runKey}`"
      class="cue-medium-wrap"
      :class="[`from-${seatPos}`, `med-${scheme}`, `kind-${eventMeta.id}`, { 'is-long-title': isLongTitle }]"
    >
      <!-- 明杠：底层主题聚能光晕 + 双交叉剑光斜切细刃（z-index: 0，严格位于横幅与文字背后） -->
      <template v-if="eventMeta.id === 'gang-ming'">
        <div class="med-core-halo" aria-hidden="true"></div>
        <div class="med-slash-hairline med-slash-hairline-1" aria-hidden="true"></div>
        <div class="med-slash-hairline med-slash-hairline-2" aria-hidden="true"></div>
      </template>

      <div class="med-band" aria-hidden="true">
        <div class="med-rail med-rail-top"></div>
        <div class="med-rail med-rail-bottom"></div>
        <template v-if="eventMeta.id === 'gang-ming'">
          <div class="med-band-core-glow"></div>
          <div class="med-blade-glint"></div>
          <div class="med-blade-glint-counter"></div>
        </template>
      </div>
      <div class="med-ring med-ring-1" aria-hidden="true"></div>
      <div class="med-ring med-ring-2" aria-hidden="true"></div>

      <!-- 掷色子：金色命环 + 两侧几何骰点星芒 -->
      <template v-if="eventMeta.id === 'dice-roll'">
        <div class="med-dice-halo" aria-hidden="true"></div>
        <div class="med-dice-pips med-dice-pips-l" aria-hidden="true">
          <span></span><span></span><span></span>
        </div>
        <div class="med-dice-pips med-dice-pips-r" aria-hidden="true">
          <span></span><span></span><span></span>
        </div>
      </template>

      <!-- 跑风·刮风：疾风流线弧光 -->
      <svg
        v-else-if="eventMeta.id === 'paofeng'"
        class="med-wind-svg"
        viewBox="0 0 460 120"
        aria-hidden="true"
      >
        <path class="wind-arc wind-arc-1" d="M20,42 C125,18 250,20 398,38 C428,42 440,26 422,18" />
        <path class="wind-arc wind-arc-2" d="M44,82 C160,64 295,68 432,84 C448,86 452,102 430,104" />
      </svg>

      <!-- 暗杠·下雨：冷色雨幕微光（无落地水花） -->
      <div v-else-if="eventMeta.id === 'gang-rain'" class="med-rain-mist" aria-hidden="true"></div>

      <div class="med-content">
        <div class="med-text-group">
          <strong class="med-title" :data-text="eventMeta.displayTitle">{{ eventMeta.displayTitle }}</strong>
          <span class="med-sub">{{ eventMeta.subLabel }}</span>
        </div>
      </div>
    </div>

    <!-- 5. 最高级动作（自摸 / 跑风成功 / 捉跑风 / 直杠 / 掷色子 / 天胡 / 地胡） -->
    <template v-if="showMainCue && isClimax && eventMeta">
      <!-- 方案 A · 斜切横幅斩镜 -->
      <div
        v-if="scheme === 'slash'"
        :key="`climax-a-${runKey}`"
        class="climax-slash"
        :class="{ 'is-long-title': isLongTitle, 'is-xl-title': isXlTitle }"
      >
        <div class="slash-strip-back" aria-hidden="true"></div>
        <div class="slash-strip-main">
          <div class="slash-rail slash-rail-top" aria-hidden="true"></div>
          <div class="slash-rail slash-rail-bottom" aria-hidden="true"></div>
          <div class="slash-blade-glint" aria-hidden="true"></div>
          <div class="slash-inner">
            <span class="slash-kicker">{{ visual.motifTag }} · {{ actorPlayer?.name }}</span>
            <strong class="slash-title" :data-text="eventMeta.displayTitle">{{ eventMeta.displayTitle }}</strong>
            <span class="slash-sub">{{ eventMeta.subLabel }}</span>
          </div>
        </div>
        <div class="slash-cross-cut" aria-hidden="true"></div>
      </div>

      <!-- 方案 B · 居中巨幅书法爆裂 -->
      <div
        v-else-if="scheme === 'calligraphy'"
        :key="`climax-b-${runKey}`"
        class="climax-calligraphy"
        :class="{ 'is-long-title': isLongTitle, 'is-xl-title': isXlTitle }"
      >
        <div class="calli-aura" aria-hidden="true"></div>
        <div class="calli-ring calli-ring-1" aria-hidden="true"></div>
        <div class="calli-ring calli-ring-2" aria-hidden="true"></div>
        <svg class="calli-brush-stroke" viewBox="0 0 640 160" aria-hidden="true">
          <path
            d="M28,96 C115,34 275,26 420,58 C515,78 585,62 618,46 C586,98 486,128 356,126 C215,124 98,136 28,96 Z"
            fill="currentColor"
          />
        </svg>
        <div class="calli-core">
          <div class="calli-title-row">
            <strong class="calli-title" :data-text="eventMeta.displayTitle">{{ eventMeta.displayTitle }}</strong>
            <span class="calli-seal" aria-hidden="true">{{ eventMeta.sealChar }}</span>
          </div>
          <div class="calli-ribbon">
            <span>{{ eventMeta.subLabel }}</span>
          </div>
        </div>
      </div>

      <!-- 方案 C · 3D 强光柱粒子风暴（中景留给 3D 光柱与星环，2D 做高质感浮标与边界流光） -->
      <div
        v-else
        :key="`climax-c-${runKey}`"
        class="climax-vortex"
        :class="{ 'is-long-title': isLongTitle, 'is-xl-title': isXlTitle }"
      >
        <div class="vortex-frame-glow" aria-hidden="true"></div>
        <div class="vortex-crest">
          <span class="vortex-bracket vortex-bracket-l" aria-hidden="true"></span>
          <div class="vortex-crest-body">
            <span class="vortex-kicker">{{ visual.motifTag }} · {{ actorPlayer?.name }}</span>
            <strong class="vortex-title" :data-text="eventMeta.displayTitle">{{ eventMeta.displayTitle }}</strong>
            <span class="vortex-sub">{{ eventMeta.subLabel }}</span>
          </div>
          <span class="vortex-bracket vortex-bracket-r" aria-hidden="true"></span>
        </div>
      </div>
    </template>

    <!-- 6. 流局冷色收束演出 -->
    <div v-if="showMainCue && isDraw && eventMeta" :key="`draw-${runKey}`" class="cue-draw-wrap" :class="`draw-${scheme}`">
      <div class="draw-mist" aria-hidden="true"></div>
      <div class="draw-card">
        <strong class="draw-title">{{ eventMeta.displayTitle }}</strong>
        <span class="draw-sub">{{ eventMeta.subLabel }}</span>
      </div>
    </div>

    <!-- 7. 结算面板入场演出 -->
    <div
      v-if="isSettlement && settlementResult"
      :key="`settle-${runKey}`"
      class="showcase-settlement-backdrop"
      :class="`settle-${scheme}`"
    >
      <section class="showcase-settlement-card" role="dialog" aria-label="结算入场效果示例">
        <header class="ss-header">
          <div class="ss-header-meta">
            <span class="ss-chip">{{ visual.motifTag }} · 方案 {{ scheme === 'slash' ? 'A' : scheme === 'calligraphy' ? 'B' : 'C' }}</span>
            <h2>{{ settlementResult.roundLabel }} · {{ settlementWinTypeLabel }}</h2>
          </div>
          <div class="ss-total-box">
            <span class="ss-mult">×{{ displayedMultiplier }}</span>
            <strong class="ss-won">+{{ displayedScore }} 分</strong>
          </div>
        </header>

        <div class="ss-details">
          <span
            v-for="(detail, idx) in settlementResult.details"
            :key="detail.label"
            class="ss-detail-pill"
            :style="{ '--stagger': idx }"
          >
            {{ detail.label }}
            <b v-if="detail.multiplier">×{{ detail.multiplier }}</b>
            <b v-else-if="detail.points">+{{ detail.points }}</b>
          </span>
        </div>

        <div v-if="settlementResult.horses?.length" class="ss-horses">
          <span class="ss-section-label">翻钻 / 买马高光</span>
          <div class="ss-horse-row">
            <div
              v-for="(tile, idx) in settlementResult.horses"
              :key="`${tile}-${idx}`"
              class="ss-horse-slot"
              :class="{ hit: isHorseForSeat(tile, settlementHorseSeat) }"
              :style="{ '--stagger': idx }"
            >
              <MahjongTile
                :tile="tile"
                :joker-tiles="['m5']"
                :theme-name="themeName"
                small
                disabled
              />
            </div>
          </div>
        </div>

        <div class="ss-rankings">
          <article
            v-for="(entry, idx) in settlementResult.scoreChanges"
            :key="entry.playerIndex"
            class="ss-rank-row"
            :class="{ winner: entry.playerIndex === settlementResult.winnerIndex }"
            :style="{ '--stagger': idx }"
          >
            <strong class="ss-rank-num">{{ entry.rank }}<small>位</small></strong>
            <img :src="entry.avatar" :alt="entry.name" class="ss-avatar" />
            <span class="ss-name">{{ entry.name }}</span>
            <em class="ss-delta" :class="{ pos: entry.delta > 0, neg: entry.delta < 0 }">
              {{ entry.delta > 0 ? '+' : '' }}{{ entry.delta }}
            </em>
            <b class="ss-score">{{ entry.score }}</b>
          </article>
        </div>

        <footer class="ss-footer">
          <button type="button" class="ss-btn secondary" @click="emit('replayCurrent')">↻ 重播入场</button>
          <button type="button" class="ss-btn primary" @click="emit('closeSettlement')">返回牌桌预览</button>
        </footer>
      </section>
    </div>
  </div>
</template>

<style scoped>
.showcase-2d-layer {
  position: absolute;
  inset: 0;
  z-index: 25;
  pointer-events: none;
  overflow: hidden;
  font-family: var(--sc-font);
}

.fx-2d-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

/* ── 全屏压暗聚光（护眼克制，无纯白爆闪） ── */
.cinematic-vignette {
  position: absolute;
  inset: 0;
  background: radial-gradient(ellipse at 50% 48%, transparent 18%, var(--sc-vignette) 88%);
  opacity: 0;
  animation: sc-vignette-pulse calc(2650ms * var(--sc-speed)) cubic-bezier(.16, .84, .24, 1) forwards;
  animation-play-state: var(--sc-play-state);
}
.cinematic-vignette.tier-medium {
  animation-duration: calc(2050ms * var(--sc-speed));
  background: radial-gradient(ellipse at 50% 48%, transparent 32%, var(--sc-vignette) 95%);
}
.cinematic-vignette.tier-draw {
  animation-duration: calc(1950ms * var(--sc-speed));
  background: radial-gradient(ellipse at 50% 50%, rgba(12, 24, 34, .24) 0%, rgba(6, 12, 20, .74) 84%);
}
.is-reduced .cinematic-vignette {
  animation: sc-simple-fade calc(480ms * var(--sc-speed)) ease-out forwards;
  animation-play-state: var(--sc-play-state);
}

/* ── 二次元立绘先行特写 ── */
.anime-lead-stage {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  z-index: 30;
}
.anime-lead-vignette {
  position: absolute;
  inset: 0;
  background: radial-gradient(circle at 50% 48%, rgba(255, 134, 184, .18), rgba(16, 10, 30, .74) 80%);
  animation: sc-lead-bg calc(1050ms * var(--sc-speed)) ease-out forwards;
  animation-play-state: var(--sc-play-state);
}
.anime-lead-card {
  position: relative;
  display: flex;
  align-items: center;
  gap: 24px;
  padding: 18px 42px 18px 24px;
  border-radius: 20px;
  background: linear-gradient(120deg, rgba(28, 16, 48, .92) 0%, rgba(196, 56, 118, .86) 100%);
  border: 2px solid var(--sc-accent);
  box-shadow: 0 24px 60px rgba(0, 0, 0, .55), 0 0 36px rgba(99, 232, 255, .42);
  transform: skewX(-8deg);
  animation: sc-anime-lead-in calc(1050ms * var(--sc-speed)) cubic-bezier(.16, .9, .24, 1) forwards;
  animation-play-state: var(--sc-play-state);
}
.anime-lead-art {
  width: clamp(132px, 17vw, 210px);
  height: clamp(132px, 17vw, 210px);
  object-fit: contain;
  transform: skewX(8deg);
  filter: drop-shadow(0 10px 22px rgba(0, 0, 0, .48));
}
.anime-lead-caption {
  display: flex;
  flex-direction: column;
  gap: 6px;
  transform: skewX(8deg);
}
.anime-lead-tag {
  font-size: 13px;
  font-weight: 700;
  letter-spacing: .16em;
  color: var(--sc-accent);
  text-transform: uppercase;
}
.anime-lead-caption strong {
  font-size: clamp(46px, 6.2vw, 82px);
  font-weight: 900;
  line-height: 1;
  white-space: nowrap;
  color: #fff8d6;
  -webkit-text-stroke: 3px #281424;
  paint-order: stroke fill;
  text-shadow: 0 6px 0 rgba(36, 16, 32, .6), 0 0 24px rgba(255, 134, 184, .8);
}
.anime-lead-stage.is-long-title .anime-lead-caption strong {
  font-size: clamp(38px, 5vw, 68px);
}
.anime-lead-stage.is-xl-title .anime-lead-caption strong {
  font-size: clamp(34px, 4.4vw, 58px);
}

/* ── 座位定位基准（轻级 & 中级） ── */
.from-bottom { left: 50%; bottom: 23%; translate: -50% 0; }
.from-right { right: 17%; top: 47%; translate: 0 -50%; }
.from-top { left: 50%; top: 18%; translate: -50% 0; }
.from-left { left: 17%; top: 47%; translate: 0 -50%; }

/* ── 轻级动作（吃 / 碰） ── */
.cue-light-wrap {
  position: absolute;
  display: grid;
  place-items: center;
  animation: sc-light-pop calc(680ms * var(--sc-speed)) cubic-bezier(.16, .92, .24, 1.08) forwards;
  animation-play-state: var(--sc-play-state);
}
.light-ring {
  position: absolute;
  width: 132px;
  height: 132px;
  border-radius: 50%;
  border: 3px solid var(--sc-primary);
  box-shadow: 0 0 22px var(--sc-glow);
  animation: sc-ring-expand calc(520ms * var(--sc-speed)) cubic-bezier(.14, .88, .22, 1) forwards;
  animation-play-state: var(--sc-play-state);
}
.light-slash-beam {
  position: absolute;
  width: 220px;
  height: 10px;
  border-radius: 999px;
  background: linear-gradient(90deg, transparent, var(--sc-slash), #fff, transparent);
  transform: rotate(-14deg);
  animation: sc-slash-zip calc(440ms * var(--sc-speed)) ease-out forwards;
  animation-play-state: var(--sc-play-state);
}
.light-badge {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 12px 26px;
  border-radius: 16px;
  background: linear-gradient(150deg, var(--sc-banner-start), var(--sc-banner-end));
  border: 2px solid var(--sc-primary);
  box-shadow: 0 12px 28px rgba(0, 0, 0, .52), 0 0 24px var(--sc-glow);
}
.light-scheme-slash .light-badge { transform: skewX(-12deg); }
.light-scheme-calligraphy .light-badge {
  border-radius: 999px;
  padding: 14px 30px;
  box-shadow: 0 14px 30px rgba(0, 0, 0, .6), inset 0 0 0 3px rgba(255, 255, 255, .14);
}
.light-scheme-vortex .light-badge {
  clip-path: polygon(14px 0, calc(100% - 14px) 0, 100% 50%, calc(100% - 14px) 100%, 14px 100%, 0 50%);
  padding: 12px 34px;
}
.kind-facai .light-badge {
  border-color: #6ee89e;
  box-shadow: 0 12px 28px rgba(0, 0, 0, .52), 0 0 26px rgba(92, 232, 152, .58);
}
.kind-facai .light-ring {
  border-color: #6ee89e;
  box-shadow: 0 0 22px rgba(92, 232, 152, .62);
}
.light-char {
  font-size: clamp(38px, 4.4vw, 56px);
  font-weight: 900;
  line-height: 1;
  white-space: nowrap;
  background: var(--sc-text-grad);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  filter: drop-shadow(0 3px 0 var(--sc-stroke)) drop-shadow(0 0 14px var(--sc-glow));
}
.light-sub {
  margin-top: 2px;
  font-size: 11px;
  letter-spacing: .16em;
  color: var(--sc-accent);
  opacity: .9;
}

/* ── 中级动作（跑风刮风 / 明杠光刃 / 暗杠下雨 / 掷色子） ── */
.cue-medium-wrap {
  position: absolute;
  display: grid;
  place-items: center;
  animation: sc-medium-life calc(1950ms * var(--sc-speed)) cubic-bezier(.14, .88, .22, 1) forwards;
  animation-play-state: var(--sc-play-state);
}
.med-band {
  position: absolute;
  z-index: 1;
  width: clamp(300px, 37vw, 490px);
  height: 80px;
  overflow: hidden;
  background: linear-gradient(90deg, transparent 2%, var(--sc-banner-start) 16%, var(--sc-banner-end) 50%, var(--sc-banner-start) 84%, transparent 98%);
  border: 0;
  transform: skewX(-16deg);
  filter: drop-shadow(0 0 18px var(--sc-glow)) drop-shadow(0 8px 20px rgba(0, 0, 0, .48));
}
.med-rail {
  position: absolute;
  left: 2%;
  right: 2%;
  height: 2.5px;
  z-index: 2;
  pointer-events: none;
  background: linear-gradient(90deg, transparent 0%, var(--sc-primary) 22%, #ffffff 50%, var(--sc-primary) 78%, transparent 100%);
  filter: drop-shadow(0 0 8px var(--sc-glow));
}
.med-rail-top { top: 0; }
.med-rail-bottom { bottom: 0; }
.med-band-core-glow {
  position: absolute;
  inset: 6px 14%;
  z-index: 0;
  border-radius: 999px;
  background: radial-gradient(ellipse 64% 80% at 50% 50%, color-mix(in srgb, var(--sc-primary) 30%, transparent) 0%, transparent 72%);
  pointer-events: none;
}
.med-blade-glint {
  position: absolute;
  inset: 0;
  z-index: 1;
  background: linear-gradient(108deg, transparent 34%, rgba(255, 255, 255, .84) 48%, var(--sc-slash) 54%, transparent 66%);
  opacity: 0;
  pointer-events: none;
  animation: sc-glint-sweep calc(740ms * var(--sc-speed)) calc(70ms * var(--sc-speed)) cubic-bezier(.16, .88, .24, 1) forwards;
  animation-play-state: var(--sc-play-state);
}
.med-blade-glint-counter {
  position: absolute;
  inset: 0;
  z-index: 1;
  background: linear-gradient(-72deg, transparent 36%, color-mix(in srgb, var(--sc-primary) 72%, transparent) 46%, rgba(255, 255, 255, .86) 51%, var(--sc-accent) 56%, transparent 66%);
  opacity: 0;
  pointer-events: none;
  animation: sc-glint-sweep-reverse calc(780ms * var(--sc-speed)) calc(210ms * var(--sc-speed)) cubic-bezier(.16, .88, .24, 1) forwards;
  animation-play-state: var(--sc-play-state);
}
.med-core-halo {
  position: absolute;
  z-index: 0;
  width: clamp(330px, 42vw, 560px);
  height: 162px;
  border-radius: 50%;
  background:
    radial-gradient(ellipse 52% 46% at 50% 50%, color-mix(in srgb, var(--sc-primary) 54%, transparent) 0%, var(--sc-glow) 34%, transparent 72%),
    radial-gradient(ellipse 26% 78% at 50% 50%, color-mix(in srgb, #ffffff 34%, var(--sc-accent)) 0%, color-mix(in srgb, var(--sc-primary) 34%, transparent) 38%, transparent 72%);
  filter: blur(8px);
  opacity: 0;
  pointer-events: none;
  animation: sc-med-halo-pulse calc(1850ms * var(--sc-speed)) cubic-bezier(.14, .88, .22, 1) forwards;
  animation-play-state: var(--sc-play-state);
}
.med-slash-hairline {
  position: absolute;
  z-index: 0;
  border-radius: 999px;
  opacity: 0;
  pointer-events: none;
  animation-play-state: var(--sc-play-state);
}
.med-slash-hairline::after {
  content: '';
  position: absolute;
  inset: -5px 8%;
  border-radius: 999px;
  background: linear-gradient(90deg, transparent 0%, var(--sc-glow) 32%, var(--sc-slash) 50%, var(--sc-glow) 68%, transparent 100%);
  filter: blur(4px);
  opacity: .72;
}
.med-slash-hairline-1 {
  width: clamp(460px, 56vw, 760px);
  height: 5px;
  background: linear-gradient(90deg, transparent 0%, var(--sc-primary) 22%, #ffffff 50%, var(--sc-primary) 78%, transparent 100%);
  box-shadow: 0 0 22px var(--sc-glow), 0 0 8px #ffffff;
  transform: rotate(-16deg);
  animation: sc-med-hairline-cut-1 calc(780ms * var(--sc-speed)) 0ms cubic-bezier(.12, .9, .2, 1) forwards;
  animation-play-state: var(--sc-play-state);
}
.med-slash-hairline-2 {
  width: clamp(420px, 52vw, 700px);
  height: 4px;
  background: linear-gradient(90deg, transparent 0%, var(--sc-accent) 20%, #ffffff 50%, var(--sc-primary) 78%, transparent 100%);
  box-shadow: 0 0 20px var(--sc-glow), 0 0 7px var(--sc-primary);
  transform: rotate(14deg);
  animation: sc-med-hairline-cut-2 calc(800ms * var(--sc-speed)) calc(80ms * var(--sc-speed)) cubic-bezier(.12, .9, .2, 1) forwards;
  animation-play-state: var(--sc-play-state);
}
.kind-gang-ming .med-title {
  filter: drop-shadow(0 4px 0 var(--sc-stroke)) drop-shadow(0 0 24px var(--sc-glow)) drop-shadow(0 0 8px color-mix(in srgb, var(--sc-primary) 55%, transparent));
}
.kind-dice-roll .med-band {
  filter: drop-shadow(0 0 22px rgba(255, 214, 102, .62)) drop-shadow(0 8px 20px rgba(0, 0, 0, .48));
}
.kind-dice-roll .med-rail {
  background: linear-gradient(90deg, transparent 0%, #ffd870 22%, #ffffff 50%, #ffd870 78%, transparent 100%);
  filter: drop-shadow(0 0 10px rgba(255, 214, 102, .75));
}
.kind-gang-rain .med-band {
  filter: drop-shadow(0 0 18px rgba(114, 198, 230, .48)) drop-shadow(0 8px 20px rgba(0, 0, 0, .48));
}
.kind-gang-rain .med-rail {
  background: linear-gradient(90deg, transparent 0%, #88d8f0 22%, #e8faff 50%, #88d8f0 78%, transparent 100%);
  filter: drop-shadow(0 0 10px rgba(114, 198, 230, .65));
}
.kind-paofeng .med-rail {
  background: linear-gradient(90deg, transparent 0%, var(--sc-primary) 22%, var(--sc-accent) 50%, var(--sc-primary) 78%, transparent 100%);
  filter: drop-shadow(0 0 10px var(--sc-glow));
}
.med-calligraphy .med-band {
  transform: none;
  border-radius: 999px;
  height: 92px;
}
.med-vortex .med-band {
  clip-path: polygon(28px 0, calc(100% - 28px) 0, 100% 50%, calc(100% - 28px) 100%, 28px 100%, 0 50%);
  transform: none;
}
.med-dice-halo {
  position: absolute;
  width: 224px;
  height: 224px;
  border-radius: 50%;
  border: 2.5px dashed rgba(255, 224, 128, .86);
  box-shadow: 0 0 32px rgba(255, 206, 92, .48), inset 0 0 26px rgba(255, 224, 132, .22);
  pointer-events: none;
  z-index: 1;
  animation: sc-dice-halo-spin calc(1950ms * var(--sc-speed)) cubic-bezier(.16, .84, .24, 1) forwards;
  animation-play-state: var(--sc-play-state);
}
.med-dice-pips {
  position: absolute;
  display: flex;
  flex-direction: column;
  gap: 7px;
  z-index: 3;
  pointer-events: none;
  animation: sc-dice-pips-pop calc(900ms * var(--sc-speed)) ease-out forwards;
  animation-play-state: var(--sc-play-state);
}
.med-dice-pips-l { left: -148px; }
.med-dice-pips-r { right: -148px; }
.med-dice-pips span {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 35%, #ffffff, #ffd970 65%, #c98618 100%);
  box-shadow: 0 0 12px rgba(255, 214, 102, .9);
}
.med-wind-svg {
  position: absolute;
  width: clamp(320px, 42vw, 540px);
  height: 120px;
  overflow: visible;
  pointer-events: none;
  z-index: 3;
  animation: sc-wind-sweep calc(1350ms * var(--sc-speed)) ease-out forwards;
  animation-play-state: var(--sc-play-state);
}
.med-wind-svg .wind-arc {
  fill: none;
  stroke-linecap: round;
  stroke: var(--sc-accent);
  stroke-width: 3;
  filter: drop-shadow(0 0 10px var(--sc-glow));
}
.med-wind-svg .wind-arc-2 {
  stroke: var(--sc-primary);
  stroke-width: 2.2;
  opacity: .84;
}
.med-rain-mist {
  position: absolute;
  width: clamp(310px, 39vw, 510px);
  height: 92px;
  border-radius: 999px;
  background: linear-gradient(112deg, transparent 8%, rgba(128, 206, 236, .18) 34%, rgba(188, 232, 248, .22) 52%, rgba(112, 184, 216, .16) 74%, transparent 94%);
  filter: blur(8px);
  pointer-events: none;
  z-index: 1;
}
.med-ring {
  position: absolute;
  z-index: 0;
  width: 168px;
  height: 168px;
  border-radius: 50%;
  border: 2.5px solid var(--sc-primary);
  box-shadow: 0 0 26px var(--sc-glow);
}
.med-ring-1 {
  animation: sc-ring-expand calc(680ms * var(--sc-speed)) cubic-bezier(.12, .88, .22, 1) forwards;
  animation-play-state: var(--sc-play-state);
}
.med-ring-2 {
  border-color: var(--sc-secondary);
  animation: sc-ring-expand-outer calc(880ms * var(--sc-speed)) calc(110ms * var(--sc-speed)) cubic-bezier(.12, .88, .22, 1) forwards;
  animation-play-state: var(--sc-play-state);
}
.med-content {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 4;
}
.med-text-group {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
}
.med-title {
  font-size: clamp(42px, 5vw, 66px);
  font-weight: 900;
  line-height: .96;
  white-space: nowrap;
  background: var(--sc-text-grad);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  filter: drop-shadow(0 4px 0 var(--sc-stroke)) drop-shadow(0 0 20px var(--sc-glow));
}
.cue-medium-wrap.is-long-title .med-title {
  font-size: clamp(36px, 4.2vw, 56px);
}
.med-sub {
  margin-top: 4px;
  font-size: 13px;
  font-weight: 700;
  letter-spacing: .2em;
  color: var(--sc-accent);
  text-shadow: 0 2px 8px rgba(0, 0, 0, .75);
}

/* ================================================================
   方案 A · 斜切横幅斩镜 (Slash Cut-In)
   ================================================================ */
.climax-slash {
  grid-template-columns: minmax(0, 1fr);
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  animation: sc-climax-life calc(2650ms * var(--sc-speed)) ease-out forwards;
  animation-play-state: var(--sc-play-state);
}
.slash-strip-back {
  position: absolute;
  width: 130vw;
  height: clamp(200px, 29vh, 252px);
  background: linear-gradient(90deg, transparent 5%, var(--sc-secondary) 35%, var(--sc-primary) 65%, transparent 95%);
  opacity: .26;
  transform: rotate(-8deg) scaleX(1);
  animation: sc-slash-band-in calc(640ms * var(--sc-speed)) cubic-bezier(.12, .92, .2, 1) forwards;
  animation-play-state: var(--sc-play-state);
}
.slash-strip-main {
  position: relative;
  width: 124vw;
  height: clamp(176px, 26vh, 224px);
  display: grid;
  place-items: center;
  transform: rotate(-8deg);
  background: linear-gradient(100deg, transparent 6%, var(--sc-banner-start) 22%, var(--sc-banner-end) 52%, var(--sc-banner-start) 82%, transparent 96%);
  box-shadow: 0 26px 70px rgba(0, 0, 0, .62);
  overflow: hidden;
  animation: sc-slash-main-in calc(720ms * var(--sc-speed)) cubic-bezier(.12, .96, .18, 1) forwards;
  animation-play-state: var(--sc-play-state);
}
.slash-rail {
  position: absolute;
  left: 0;
  right: 0;
  height: 3px;
  background: linear-gradient(90deg, transparent 4%, var(--sc-primary) 30%, #ffffff 50%, var(--sc-secondary) 72%, transparent 96%);
  box-shadow: 0 0 18px var(--sc-glow);
}
.slash-rail-top { top: 0; }
.slash-rail-bottom { bottom: 0; }
.slash-blade-glint {
  position: absolute;
  inset: 0;
  background: linear-gradient(105deg, transparent 36%, rgba(255, 255, 255, .72) 48%, var(--sc-slash) 52%, transparent 64%);
  animation: sc-glint-sweep calc(780ms * var(--sc-speed)) calc(140ms * var(--sc-speed)) cubic-bezier(.16, .88, .24, 1) forwards;
  animation-play-state: var(--sc-play-state);
  opacity: 0;
}
.slash-inner {
  position: relative;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  padding: 10px 0;
  transform: rotate(2deg);
  animation: sc-hitstop-punch calc(900ms * var(--sc-speed)) cubic-bezier(.12, .94, .22, 1) forwards;
  animation-play-state: var(--sc-play-state);
}
.slash-kicker {
  font-size: clamp(12px, 1.3vw, 15px);
  font-weight: 700;
  letter-spacing: .28em;
  color: var(--sc-accent);
  text-transform: uppercase;
  text-shadow: 0 2px 10px rgba(0, 0, 0, .85);
}
.slash-title {
  font-size: clamp(56px, 8vw, 108px);
  font-weight: 1000;
  line-height: .94;
  letter-spacing: .06em;
  white-space: nowrap;
  background: var(--sc-text-grad);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  filter: drop-shadow(0 6px 0 var(--sc-stroke)) drop-shadow(0 0 28px var(--sc-glow));
}
.climax-slash.is-long-title .slash-title {
  font-size: clamp(46px, 6.6vw, 88px);
  letter-spacing: .04em;
}
.climax-slash.is-xl-title .slash-title {
  font-size: clamp(42px, 5.8vw, 76px);
  letter-spacing: .03em;
}
.slash-sub {
  font-size: clamp(13px, 1.4vw, 17px);
  font-weight: 700;
  letter-spacing: .26em;
  color: var(--sc-primary);
  text-shadow: 0 2px 10px rgba(0, 0, 0, .85);
}
.slash-cross-cut {
  position: absolute;
  width: 135vw;
  height: 5px;
  background: linear-gradient(90deg, transparent, #ffffff 35%, var(--sc-slash) 55%, transparent);
  box-shadow: 0 0 24px var(--sc-glow);
  transform: rotate(-8deg);
  opacity: 0;
  animation: sc-cross-cut calc(520ms * var(--sc-speed)) calc(60ms * var(--sc-speed)) cubic-bezier(.12, .9, .2, 1) forwards;
  animation-play-state: var(--sc-play-state);
}

/* ================================================================
   方案 B · 居中巨幅书法爆裂 (Calligraphy Impact)
   ================================================================ */
.climax-calligraphy {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  animation: sc-climax-life calc(2650ms * var(--sc-speed)) ease-out forwards;
  animation-play-state: var(--sc-play-state);
}
.calli-aura {
  position: absolute;
  width: clamp(320px, 48vw, 620px);
  aspect-ratio: 1;
  border-radius: 50%;
  background: radial-gradient(circle, var(--sc-glow) 0%, rgba(0, 0, 0, 0) 68%);
  animation: sc-calli-aura calc(1100ms * var(--sc-speed)) ease-out forwards;
  animation-play-state: var(--sc-play-state);
}
.calli-ring {
  position: absolute;
  width: clamp(220px, 28vw, 380px);
  aspect-ratio: 1;
  border-radius: 50%;
  border: 4px solid var(--sc-primary);
  box-shadow: 0 0 36px var(--sc-glow), inset 0 0 20px var(--sc-glow);
}
.calli-ring-1 {
  animation: sc-ring-expand calc(760ms * var(--sc-speed)) calc(120ms * var(--sc-speed)) cubic-bezier(.12, .88, .22, 1) forwards;
  animation-play-state: var(--sc-play-state);
  opacity: 0;
}
.calli-ring-2 {
  border-width: 2px;
  border-color: var(--sc-secondary);
  animation: sc-ring-expand-outer calc(1050ms * var(--sc-speed)) calc(220ms * var(--sc-speed)) cubic-bezier(.12, .88, .22, 1) forwards;
  animation-play-state: var(--sc-play-state);
  opacity: 0;
}
.calli-brush-stroke {
  position: absolute;
  width: clamp(340px, 52vw, 680px);
  color: var(--sc-deep);
  opacity: .84;
  filter: drop-shadow(0 12px 26px rgba(0, 0, 0, .65)) drop-shadow(0 0 18px var(--sc-glow));
  animation: sc-brush-wipe calc(540ms * var(--sc-speed)) cubic-bezier(.14, .9, .22, 1) forwards;
  animation-play-state: var(--sc-play-state);
}
.calli-core {
  position: relative;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
}
.calli-title-row {
  position: relative;
  display: flex;
  align-items: flex-end;
  gap: 14px;
}
.calli-title {
  font-size: clamp(82px, 12.2vw, 162px);
  font-weight: 1000;
  line-height: .9;
  letter-spacing: .04em;
  white-space: nowrap;
  background: var(--sc-text-grad);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  filter: drop-shadow(0 8px 0 var(--sc-stroke)) drop-shadow(0 18px 34px rgba(0, 0, 0, .72)) drop-shadow(0 0 32px var(--sc-glow));
  animation: sc-calli-slam calc(680ms * var(--sc-speed)) cubic-bezier(.12, .94, .22, 1.06) forwards;
  animation-play-state: var(--sc-play-state);
}
.climax-calligraphy.is-long-title .calli-title {
  font-size: clamp(64px, 9.2vw, 124px);
  letter-spacing: .03em;
}
.climax-calligraphy.is-xl-title .calli-title {
  font-size: clamp(54px, 7.6vw, 104px);
  letter-spacing: .02em;
}
.calli-seal {
  display: grid;
  place-items: center;
  width: clamp(44px, 4.4vw, 64px);
  height: clamp(44px, 4.4vw, 64px);
  margin-bottom: 10px;
  border-radius: 10px;
  background: var(--sc-seal-bg);
  color: var(--sc-seal-text);
  font-size: clamp(24px, 2.5vw, 36px);
  font-weight: 900;
  border: 2.5px solid rgba(255, 242, 208, .82);
  box-shadow: 0 10px 26px rgba(0, 0, 0, .55), 0 0 22px rgba(214, 48, 34, .5);
  opacity: 0;
  animation: sc-seal-stamp calc(420ms * var(--sc-speed)) calc(260ms * var(--sc-speed)) cubic-bezier(.16, .92, .26, 1.12) forwards;
  animation-play-state: var(--sc-play-state);
}
.calli-ribbon {
  padding: 6px 26px;
  border-radius: 999px;
  background: linear-gradient(90deg, transparent, var(--sc-banner-start) 20%, var(--sc-banner-end) 80%, transparent);
  border-top: 1px solid var(--sc-primary);
  border-bottom: 1px solid var(--sc-primary);
  color: var(--sc-accent);
  font-size: clamp(13px, 1.4vw, 17px);
  font-weight: 700;
  letter-spacing: .28em;
  opacity: 0;
  animation: sc-ribbon-rise calc(480ms * var(--sc-speed)) calc(240ms * var(--sc-speed)) ease-out forwards;
  animation-play-state: var(--sc-play-state);
}

/* ================================================================
   方案 C · 3D 强光柱粒子风暴 (Vortex Beacon Storm)
   ================================================================ */
.climax-vortex {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  align-items: center;
  padding-bottom: clamp(76px, 13vh, 138px);
  animation: sc-climax-life calc(2650ms * var(--sc-speed)) ease-out forwards;
  animation-play-state: var(--sc-play-state);
}
.vortex-frame-glow {
  position: absolute;
  inset: 14px;
  border-radius: 20px;
  border: 1.5px solid color-mix(in srgb, var(--sc-primary) 55%, transparent);
  box-shadow: inset 0 0 65px color-mix(in srgb, var(--sc-secondary) 28%, transparent);
  opacity: 0;
  animation: sc-frame-breathe calc(2400ms * var(--sc-speed)) ease-out forwards;
  animation-play-state: var(--sc-play-state);
}
.vortex-crest {
  position: relative;
  display: flex;
  align-items: center;
  gap: 18px;
  padding: 14px 36px;
  border-radius: 18px;
  background: linear-gradient(135deg, var(--sc-banner-start), var(--sc-banner-end));
  border: 1.5px solid var(--sc-primary);
  box-shadow: 0 22px 54px rgba(0, 0, 0, .62), 0 0 36px var(--sc-glow);
  animation: sc-vortex-crest-in calc(620ms * var(--sc-speed)) cubic-bezier(.14, .92, .22, 1.08) forwards;
  animation-play-state: var(--sc-play-state);
}
.vortex-bracket {
  width: 14px;
  height: 58px;
  border-top: 3px solid var(--sc-accent);
  border-bottom: 3px solid var(--sc-accent);
  box-shadow: 0 0 14px var(--sc-glow);
}
.vortex-bracket-l { border-left: 3px solid var(--sc-primary); border-radius: 8px 0 0 8px; }
.vortex-bracket-r { border-right: 3px solid var(--sc-primary); border-radius: 0 8px 8px 0; }
.vortex-crest-body {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
}
.vortex-kicker {
  font-size: 12px;
  font-weight: 700;
  letter-spacing: .24em;
  color: var(--sc-accent);
}
.vortex-title {
  font-size: clamp(46px, 6.2vw, 78px);
  font-weight: 1000;
  line-height: .96;
  letter-spacing: .12em;
  white-space: nowrap;
  background: var(--sc-text-grad);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  filter: drop-shadow(0 4px 0 var(--sc-stroke)) drop-shadow(0 0 24px var(--sc-glow));
}
.climax-vortex.is-long-title .vortex-title {
  font-size: clamp(40px, 5.2vw, 66px);
  letter-spacing: .08em;
}
.climax-vortex.is-xl-title .vortex-title {
  font-size: clamp(36px, 4.5vw, 58px);
  letter-spacing: .06em;
}
.vortex-sub {
  font-size: 13px;
  font-weight: 600;
  letter-spacing: .22em;
  color: var(--sc-primary);
}

/* ── 流局冷色收束 ── */
.cue-draw-wrap {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  animation: sc-draw-life calc(1950ms * var(--sc-speed)) ease-out forwards;
  animation-play-state: var(--sc-play-state);
}
.draw-mist {
  position: absolute;
  width: 110vw;
  height: 150px;
  background: linear-gradient(90deg, transparent, rgba(114, 152, 178, .28) 30%, rgba(164, 200, 224, .34) 50%, rgba(114, 152, 178, .28) 70%, transparent);
  filter: blur(18px);
}
.draw-card {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 18px 46px;
  text-align: center;
  border-radius: 18px;
  background: linear-gradient(145deg, rgba(14, 24, 34, .92), rgba(26, 44, 58, .88));
  border: 1.5px solid rgba(168, 206, 230, .55);
  box-shadow: 0 22px 54px rgba(0, 0, 0, .58);
}
.draw-title {
  font-size: clamp(44px, 5.4vw, 68px);
  font-weight: 900;
  letter-spacing: .16em;
  color: #e4f3ff;
  text-shadow: 0 4px 16px rgba(0, 0, 0, .6);
}
.draw-sub {
  font-size: 13px;
  letter-spacing: .18em;
  color: #9ec0d6;
}

/* ── 结算面板分层入场示例 ── */
.showcase-settlement-backdrop {
  position: absolute;
  inset: 0;
  z-index: 40;
  display: grid;
  place-items: center;
  padding: 72px 16px 96px;
  background: rgba(5, 10, 14, .68);
  backdrop-filter: blur(8px);
  pointer-events: auto;
  animation: sc-backdrop-in calc(320ms * var(--sc-speed)) ease-out forwards;
  animation-play-state: var(--sc-play-state);
}
.showcase-settlement-card {
  width: min(560px, 94vw);
  max-height: 100%;
  overflow-y: auto;
  border-radius: 22px;
  padding: 16px 22px 14px;
  background: linear-gradient(160deg, var(--sc-banner-start), var(--sc-deep));
  border: 1.5px solid color-mix(in srgb, var(--sc-primary) 72%, transparent);
  box-shadow: 0 28px 80px rgba(0, 0, 0, .72), 0 0 42px color-mix(in srgb, var(--sc-glow) 45%, transparent);
  color: #f7f4eb;
}
.settle-slash .showcase-settlement-card {
  animation: sc-settle-slash-in calc(460ms * var(--sc-speed)) cubic-bezier(.14, .92, .22, 1) forwards;
  animation-play-state: var(--sc-play-state);
}
.settle-calligraphy .showcase-settlement-card {
  animation: sc-settle-calli-in calc(520ms * var(--sc-speed)) cubic-bezier(.16, .92, .24, 1.06) forwards;
  animation-play-state: var(--sc-play-state);
}
.settle-vortex .showcase-settlement-card {
  animation: sc-settle-vortex-in calc(520ms * var(--sc-speed)) cubic-bezier(.16, .9, .24, 1) forwards;
  animation-play-state: var(--sc-play-state);
}
.ss-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding-bottom: 10px;
  border-bottom: 1px solid rgba(255, 255, 255, .14);
}
.ss-chip {
  display: inline-block;
  padding: 3px 10px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: .12em;
  background: color-mix(in srgb, var(--sc-primary) 18%, transparent);
  border: 1px solid color-mix(in srgb, var(--sc-primary) 55%, transparent);
  color: var(--sc-primary);
}
.ss-header h2 {
  margin: 4px 0 0;
  font-size: 18px;
  font-weight: 800;
  color: #fffaf0;
}
.ss-total-box {
  display: flex;
  align-items: baseline;
  gap: 10px;
  padding: 6px 14px;
  border-radius: 14px;
  background: rgba(0, 0, 0, .32);
  border: 1px solid color-mix(in srgb, var(--sc-primary) 60%, transparent);
  animation: sc-mult-pop calc(540ms * var(--sc-speed)) calc(140ms * var(--sc-speed)) cubic-bezier(.16, .94, .24, 1.18) backwards;
  animation-play-state: var(--sc-play-state);
}
.ss-mult {
  font-size: 26px;
  font-weight: 1000;
  color: var(--sc-primary);
  text-shadow: 0 0 18px var(--sc-glow);
}
.ss-won {
  font-size: 17px;
  font-weight: 800;
  color: var(--sc-accent);
}
.ss-details {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 10px;
}
.ss-detail-pill {
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 12px;
  background: rgba(255, 255, 255, .08);
  border: 1px solid rgba(255, 255, 255, .14);
  animation: sc-stagger-in calc(360ms * var(--sc-speed)) calc((160ms + var(--stagger) * 55ms) * var(--sc-speed)) ease-out backwards;
  animation-play-state: var(--sc-play-state);
}
.ss-detail-pill b {
  margin-left: 4px;
  color: var(--sc-primary);
}
.ss-horses {
  margin-top: 10px;
  padding: 8px 12px;
  border-radius: 14px;
  background: rgba(0, 0, 0, .26);
}
.ss-section-label {
  display: block;
  font-size: 11px;
  letter-spacing: .16em;
  color: rgba(255, 255, 255, .7);
  margin-bottom: 6px;
}
.ss-horse-row {
  display: flex;
  gap: 10px;
  align-items: center;
}
.ss-horse-slot {
  position: relative;
  border-radius: 8px;
  animation: sc-horse-flip calc(420ms * var(--sc-speed)) calc((260ms + var(--stagger) * 75ms) * var(--sc-speed)) cubic-bezier(.16, .92, .24, 1.1) backwards;
  animation-play-state: var(--sc-play-state);
}
.ss-horse-slot.hit {
  box-shadow: 0 0 0 2px var(--sc-primary), 0 0 18px var(--sc-glow);
}
.ss-rankings {
  display: grid;
  gap: 6px;
  margin-top: 10px;
}
.ss-rank-row {
  display: grid;
  grid-template-columns: 44px 34px 1fr auto 62px;
  align-items: center;
  gap: 10px;
  padding: 6px 11px;
  border-radius: 12px;
  background: rgba(255, 255, 255, .05);
  border: 1px solid rgba(255, 255, 255, .08);
  animation: sc-row-slide calc(380ms * var(--sc-speed)) calc((320ms + var(--stagger) * 70ms) * var(--sc-speed)) cubic-bezier(.16, .9, .24, 1) backwards;
  animation-play-state: var(--sc-play-state);
}
.ss-rank-row.winner {
  background: linear-gradient(90deg, color-mix(in srgb, var(--sc-primary) 22%, transparent), rgba(255, 255, 255, .07));
  border-color: color-mix(in srgb, var(--sc-primary) 68%, transparent);
}
.ss-rank-num { font-size: 16px; color: var(--sc-primary); }
.ss-rank-num small { font-size: 11px; margin-left: 2px; opacity: .8; }
.ss-avatar { width: 30px; height: 30px; border-radius: 50%; object-fit: cover; border: 1.5px solid rgba(255, 255, 255, .3); }
.ss-name { font-size: 14px; font-weight: 600; }
.ss-delta { font-style: normal; font-weight: 800; font-size: 14px; }
.ss-delta.pos { color: #7ef2a9; }
.ss-delta.neg { color: #ff8a80; }
.ss-score { text-align: right; font-size: 14px; color: #fff8e6; }
.ss-footer {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 12px;
}
.ss-btn {
  padding: 7px 16px;
  border-radius: 10px;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  border: 1px solid rgba(255, 255, 255, .2);
  transition: transform 140ms ease, background-color 140ms ease;
}
.ss-btn:hover { transform: translateY(-1px); }
.ss-btn.secondary { background: rgba(255, 255, 255, .1); color: #fff; }
.ss-btn.primary {
  background: linear-gradient(135deg, var(--sc-primary), var(--sc-secondary));
  color: var(--sc-stroke);
  border-color: transparent;
}

/* ── Reduced-Motion 统一柔和化（保留终态、无剧烈位移缩放） ── */
.is-reduced .climax-slash,
.is-reduced .climax-calligraphy,
.is-reduced .climax-vortex,
.is-reduced .cue-light-wrap,
.is-reduced .cue-medium-wrap,
.is-reduced .cue-draw-wrap {
  animation: sc-simple-fade calc(520ms * var(--sc-speed)) ease-out forwards !important;
  animation-play-state: var(--sc-play-state) !important;
}
.is-reduced .slash-strip-main,
.is-reduced .slash-inner,
.is-reduced .calli-title,
.is-reduced .calli-seal,
.is-reduced .calli-ribbon,
.is-reduced .vortex-crest,
.is-reduced .anime-lead-card,
.is-reduced .showcase-settlement-card,
.is-reduced .ss-total-box,
.is-reduced .ss-rank-row,
.is-reduced .ss-horse-slot,
.is-reduced .ss-detail-pill {
  animation: none !important;
  opacity: 1 !important;
}
.is-reduced .slash-strip-back,
.is-reduced .calli-brush-stroke {
  animation: none !important;
}
.is-reduced .calli-aura,
.is-reduced .med-core-halo {
  animation: none !important;
  opacity: .5 !important;
}
.is-reduced .vortex-frame-glow {
  animation: none !important;
  opacity: .75 !important;
}
.is-reduced .light-ring,
.is-reduced .light-slash-beam,
.is-reduced .med-ring,
.is-reduced .med-blade-glint,
.is-reduced .med-blade-glint-counter,
.is-reduced .med-slash-hairline,
.is-reduced .med-dice-halo,
.is-reduced .med-dice-pips,
.is-reduced .med-wind-svg,
.is-reduced .slash-blade-glint,
.is-reduced .slash-cross-cut,
.is-reduced .calli-ring {
  animation: none !important;
  opacity: 0 !important;
}
.is-paused,
.is-paused * {
  animation-play-state: paused !important;
}

/* ── Keyframes（仅驱动 transform / opacity / clip-path 保持合成层流畅） ── */
@keyframes sc-vignette-pulse {
  0% { opacity: 0; }
  12% { opacity: 1; }
  74% { opacity: .92; }
  100% { opacity: 0; }
}
@keyframes sc-simple-fade {
  0% { opacity: 0; }
  20%, 78% { opacity: 1; }
  100% { opacity: 0; }
}
@keyframes sc-lead-bg {
  0% { opacity: 0; }
  18%, 78% { opacity: 1; }
  100% { opacity: 0; }
}
@keyframes sc-anime-lead-in {
  0% { opacity: 0; transform: skewX(-8deg) translateX(-18vw) scale(.86); }
  18% { opacity: 1; transform: skewX(-8deg) translateX(0) scale(1.03); }
  28%, 78% { opacity: 1; transform: skewX(-8deg) translateX(0) scale(1); }
  100% { opacity: 0; transform: skewX(-8deg) translateX(12vw) scale(.96); }
}
@keyframes sc-light-pop {
  0% { opacity: 0; transform: scale(.62); }
  18% { opacity: 1; transform: scale(1.1); }
  36%, 76% { opacity: 1; transform: scale(1); }
  100% { opacity: 0; transform: scale(.92) translateY(-10px); }
}
@keyframes sc-medium-life {
  0% { opacity: 0; transform: scale(.66); }
  12% { opacity: 1; transform: scale(1.08); }
  22%, 78% { opacity: 1; transform: scale(1); }
  100% { opacity: 0; transform: scale(.96); }
}
@keyframes sc-climax-life {
  0% { opacity: 0; }
  8% { opacity: 1; }
  80% { opacity: 1; }
  100% { opacity: 0; }
}
@keyframes sc-ring-expand {
  0% { opacity: .95; transform: scale(.45); }
  100% { opacity: 0; transform: scale(2.15); }
}
@keyframes sc-ring-expand-outer {
  0% { opacity: .82; transform: scale(.55); }
  100% { opacity: 0; transform: scale(2.75); }
}
@keyframes sc-slash-zip {
  0% { opacity: 0; transform: rotate(-14deg) translateX(-90px) scaleX(.35); }
  35% { opacity: 1; transform: rotate(-14deg) translateX(0) scaleX(1.15); }
  100% { opacity: 0; transform: rotate(-14deg) translateX(110px) scaleX(.6); }
}
@keyframes sc-slash-band-in {
  0% { opacity: 0; transform: rotate(-8deg) scaleY(.12) translateX(-20vw); }
  28% { opacity: .34; transform: rotate(-8deg) scaleY(1.12) translateX(0); }
  100% { opacity: .24; transform: rotate(-8deg) scaleY(1) translateX(0); }
}
@keyframes sc-slash-main-in {
  0% { opacity: 0; clip-path: inset(50% 0 50% 0); transform: rotate(-8deg) translateX(-12vw); }
  22% { opacity: 1; clip-path: inset(0 0 0 0); transform: rotate(-8deg) translateX(0); }
  100% { opacity: 1; clip-path: inset(0 0 0 0); transform: rotate(-8deg) translateX(0); }
}
@keyframes sc-hitstop-punch {
  0% { opacity: 0; transform: rotate(2deg) scale(1.75) translateX(-48px); }
  18% { opacity: 1; transform: rotate(2deg) scale(.94) translateX(6px); }
  32% { opacity: 1; transform: rotate(2deg) scale(1.04) translateX(0); }
  46%, 100% { opacity: 1; transform: rotate(2deg) scale(1) translateX(0); }
}
@keyframes sc-glint-sweep {
  0% { opacity: 0; transform: translateX(-65%); }
  30% { opacity: .9; }
  100% { opacity: 0; transform: translateX(70%); }
}
@keyframes sc-glint-sweep-reverse {
  0% { opacity: 0; transform: translateX(68%); }
  28% { opacity: .88; }
  100% { opacity: 0; transform: translateX(-70%); }
}
@keyframes sc-cross-cut {
  0% { opacity: 0; transform: rotate(-8deg) scaleX(.05) translateX(-45vw); }
  30% { opacity: 1; transform: rotate(-8deg) scaleX(1.05) translateX(0); }
  100% { opacity: 0; transform: rotate(-8deg) scaleX(1.1) translateX(28vw); }
}
@keyframes sc-calli-aura {
  0% { opacity: 0; transform: scale(.35); }
  26% { opacity: .88; transform: scale(1.15); }
  100% { opacity: .35; transform: scale(1.38); }
}
@keyframes sc-brush-wipe {
  0% { opacity: 0; clip-path: inset(0 100% 0 0); transform: scale(.92); }
  42% { opacity: .88; clip-path: inset(0 0 0 0); transform: scale(1.03); }
  100% { opacity: .82; clip-path: inset(0 0 0 0); transform: scale(1); }
}
@keyframes sc-calli-slam {
  0% { opacity: 0; transform: scale(2.35) translateY(-24px); }
  26% { opacity: 1; transform: scale(.9) translateY(4px); }
  46% { opacity: 1; transform: scale(1.05) translateY(-2px); }
  66%, 100% { opacity: 1; transform: scale(1) translateY(0); }
}
@keyframes sc-seal-stamp {
  0% { opacity: 0; transform: scale(2.1) rotate(-18deg); }
  55% { opacity: 1; transform: scale(.92) rotate(4deg); }
  100% { opacity: 1; transform: scale(1) rotate(-5deg); }
}
@keyframes sc-ribbon-rise {
  0% { opacity: 0; transform: translateY(18px) scaleX(.72); }
  100% { opacity: 1; transform: translateY(0) scaleX(1); }
}
@keyframes sc-frame-breathe {
  0% { opacity: 0; transform: scale(1.04); }
  14% { opacity: .95; transform: scale(1); }
  78% { opacity: .78; transform: scale(1); }
  100% { opacity: 0; transform: scale(1.02); }
}
@keyframes sc-vortex-crest-in {
  0% { opacity: 0; transform: translateY(42px) scale(.78); }
  36% { opacity: 1; transform: translateY(-4px) scale(1.04); }
  100% { opacity: 1; transform: translateY(0) scale(1); }
}
@keyframes sc-draw-life {
  0% { opacity: 0; transform: scale(1.08); }
  16%, 78% { opacity: 1; transform: scale(1); }
  100% { opacity: 0; transform: scale(.96); }
}
@keyframes sc-backdrop-in {
  from { opacity: 0; }
  to { opacity: 1; }
}
@keyframes sc-settle-slash-in {
  0% { opacity: 0; transform: translateX(-48px) skewX(-5deg) scale(.94); }
  60% { opacity: 1; transform: translateX(4px) skewX(0deg) scale(1.01); }
  100% { opacity: 1; transform: translateX(0) skewX(0deg) scale(1); }
}
@keyframes sc-settle-calli-in {
  0% { opacity: 0; transform: scale(1.16) translateY(-16px); }
  56% { opacity: 1; transform: scale(.98) translateY(3px); }
  100% { opacity: 1; transform: scale(1) translateY(0); }
}
@keyframes sc-settle-vortex-in {
  0% { opacity: 0; transform: translateY(36px) scale(.92); }
  100% { opacity: 1; transform: translateY(0) scale(1); }
}
@keyframes sc-mult-pop {
  0% { opacity: 0; transform: scale(.65); }
  62% { opacity: 1; transform: scale(1.12); }
  100% { opacity: 1; transform: scale(1); }
}
@keyframes sc-stagger-in {
  from { opacity: 0; transform: translateY(10px) scale(.92); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}
@keyframes sc-horse-flip {
  0% { opacity: 0; transform: perspective(400px) rotateY(76deg) scale(.86); }
  100% { opacity: 1; transform: perspective(400px) rotateY(0deg) scale(1); }
}
@keyframes sc-row-slide {
  from { opacity: 0; transform: translateX(22px); }
  to { opacity: 1; transform: translateX(0); }
}
@keyframes sc-med-halo-pulse {
  0% { opacity: 0; transform: scale(.55); }
  12% { opacity: .94; transform: scale(1.08); }
  30%, 76% { opacity: .72; transform: scale(1); }
  100% { opacity: 0; transform: scale(1.12); }
}
@keyframes sc-med-hairline-cut-1 {
  0% { opacity: 0; transform: rotate(-16deg) scaleX(.12) translateX(-220px); }
  18% { opacity: 1; transform: rotate(-16deg) scaleX(1.08) translateX(0); }
  42% { opacity: .92; transform: rotate(-16deg) scaleX(1.04) translateX(42px); }
  100% { opacity: 0; transform: rotate(-16deg) scaleX(1.16) translateX(175px); }
}
@keyframes sc-med-hairline-cut-2 {
  0% { opacity: 0; transform: rotate(14deg) scaleX(.12) translateX(-200px); }
  16% { opacity: 1; transform: rotate(14deg) scaleX(1.06) translateX(0); }
  44% { opacity: .88; transform: rotate(14deg) scaleX(1.04) translateX(38px); }
  100% { opacity: 0; transform: rotate(14deg) scaleX(1.15) translateX(165px); }
}
@keyframes sc-dice-halo-spin {
  0% { opacity: 0; transform: scale(.55) rotate(0deg); }
  18% { opacity: .9; transform: scale(1.02) rotate(32deg); }
  76% { opacity: .78; transform: scale(1.08) rotate(136deg); }
  100% { opacity: 0; transform: scale(1.16) rotate(180deg); }
}
@keyframes sc-dice-pips-pop {
  0% { opacity: 0; transform: scale(.4); }
  26% { opacity: 1; transform: scale(1.12); }
  74% { opacity: .92; transform: scale(1); }
  100% { opacity: 0; transform: scale(.86); }
}
@keyframes sc-wind-sweep {
  0% { opacity: 0; transform: translateX(-46px) scaleX(.76); }
  22% { opacity: .94; transform: translateX(0) scaleX(1.04); }
  74% { opacity: .72; transform: translateX(22px) scaleX(1); }
  100% { opacity: 0; transform: translateX(48px) scaleX(.92); }
}
</style>
