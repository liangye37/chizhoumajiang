<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { GamePlayer, TableActionEvent } from '../../game/core/contracts/types'
import { resolveTableActionPresentation } from '../../theme/themeEventPresentation'
import type { TableThemeName } from './three/tableTheme'
import { resolveTableActionFxSpec, tableActionFxDuration, tableFxVisualFor } from './fx/tableFxTokens'
import AnimeActionCue from './AnimeActionCue.vue'

// Display only: callers own event deduplication, timing and audio.
const props = defineProps<{
  event: TableActionEvent
  player?: GamePlayer
  themeName: TableThemeName
  position: string
  progress?: number
  /** 强制使用方案 A 斜切演出（用于二次元主题立绘先行后的同步爆发，以及流局收束） */
  forceSchemeA?: boolean
}>()

const fxCanvas = ref<HTMLCanvasElement | null>(null)

const presentation = computed(() => resolveTableActionPresentation(props.event.type))
const spec = computed(() => resolveTableActionFxSpec(props.event.type))
const durationMs = computed(() => tableActionFxDuration(spec.value, props.themeName))
const visual = computed(() => tableFxVisualFor(props.themeName))

const useAnimeCue = computed(() => props.themeName === 'llmAnime' && !props.forceSchemeA)
const isLight = computed(() => spec.value.tier === 'light')
const isMedium = computed(() => spec.value.tier === 'medium')
const isClimax = computed(() => spec.value.tier === 'climax')
const isDraw = computed(() => spec.value.tier === 'draw')

const titleLen = computed(() => spec.value.title.length)
const isMultiChar = computed(() => titleLen.value >= 2)
const isLongLabel = computed(() => titleLen.value >= 3)
const isXlLabel = computed(() => titleLen.value >= 4)

const fxCssVars = computed<Record<string, string>>(() => {
  const v = visual.value
  return {
    '--sc-primary': v.primary,
    '--sc-secondary': v.secondary,
    '--sc-accent': v.accent,
    '--sc-deep': v.deepBg,
    '--sc-banner-start': v.bannerStart,
    '--sc-banner-end': v.bannerEnd,
    '--sc-text-grad': v.textGradient,
    '--sc-stroke': v.strokeColor,
    '--sc-vignette': v.vignetteRgba,
    '--sc-glow': v.glowRgba,
    '--sc-slash': v.slashBeamColor,
    '--sc-font': v.fontFamily,
    '--sc-duration': durationMs.value + 'ms',
  }
})

// High-DPI 2D canvas speedlines & high-contrast theme glint darts (Scheme A)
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
  kind: 'line' | 'dart'
  star?: boolean
}

let sparks: Spark2D[] = []
let rafId = 0
let animStartedAt = 0

function prefersReducedMotion() {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function isMobileBudget() {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(hover: none) and (pointer: coarse)').matches
}

function stopCanvasLoop() {
  if (rafId) {
    cancelAnimationFrame(rafId)
    rafId = 0
  }
}

function seedCanvasSparks() {
  const canvas = fxCanvas.value
  if (!canvas || useAnimeCue.value || (!isClimax.value && !isMedium.value)) {
    sparks = []
    return
  }
  const w = canvas.clientWidth || window.innerWidth || 1280
  const h = canvas.clientHeight || window.innerHeight || 720
  const v = visual.value
  const colors = [v.primary, v.secondary, v.accent, '#ffffff']
  const dartPalette = [v.primary, v.accent, '#ffffff', v.slashBeamColor, v.secondary]
  const reduced = prefersReducedMotion()
  const mobile = isMobileBudget()
  const scale = reduced ? 0.2 : mobile ? 0.55 : 1
  const isGangMing = spec.value.fxKind === 'gang-ming'

  const anchorX =
    props.position === 'left'
      ? w * 0.24
      : props.position === 'right'
        ? w * 0.76
        : w * 0.5
  const anchorY =
    props.position === 'top'
      ? h * 0.23
      : props.position === 'bottom'
        ? h * 0.7
        : h * 0.48

  const baseCount = isClimax.value ? 64 : isGangMing ? 44 : 34
  const count = Math.max(8, Math.round(baseCount * scale))
  const next: Spark2D[] = []

  for (let i = 0; i < count; i += 1) {
    const seed = (i * 0.6180339887) % 1
    const seed2 = (i * 1.32471795) % 1
    const spawnGangDart = isGangMing && i % 5 >= 3

    if (spawnGangDart) {
      const axisIdx = i % 4
      let a: number
      if (axisIdx === 0) a = -0.28 + (seed - 0.5) * 0.24
      else if (axisIdx === 1) a = Math.PI - 0.28 + (seed - 0.5) * 0.24
      else if (axisIdx === 2) a = 0.24 + (seed - 0.5) * 0.24
      else a = Math.PI + 0.24 + (seed - 0.5) * 0.24
      if (i % 6 === 4) a = seed2 * Math.PI * 2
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
    } else {
      // Scheme A cross-diagonal tension: down-right speedlines (+0.22 rad) crossing the -8deg banner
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
    }
  }
  sparks = next
}

function drawCanvasAt(progress: number) {
  const canvas = fxCanvas.value
  if (!canvas) return
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const w = Math.max(1, canvas.clientWidth)
  const h = Math.max(1, canvas.clientHeight)
  const targetW = Math.round(w * dpr)
  const targetH = Math.round(h * dpr)
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW
    canvas.height = targetH
  }
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)

  if (!sparks.length || progress <= 0 || progress >= 1) return

  const reduced = prefersReducedMotion()
  const mobile = isMobileBudget()
  const isGangMing = spec.value.fxKind === 'gang-ming'
  const fadeIn = isGangMing ? 0.06 : 0.14
  const fade = progress < fadeIn ? progress / fadeIn : progress > 0.72 ? Math.max(0, (1 - progress) / 0.28) : 1
  const frameStep = isClimax.value ? 32 * (1 - (1 - progress) ** 2) : progress * 52

  ctx.save()
  for (const s of sparks) {
    if (s.kind === 'line') {
      const cycle = w + 420
      const travel = s.vx * frameStep * 1.85
      const px = ((((s.x + travel) % cycle) + cycle) % cycle) - 220
      const py = s.y + (px - w * 0.5) * Math.tan(s.angle)
      if (isClimax.value) {
        // 保留交叉方向，把粗线收成尖尾，避免在停留段持续扫过手牌。
        ctx.save()
        ctx.translate(px, py)
        ctx.rotate(s.angle)
        ctx.globalAlpha = s.alpha * fade * (reduced ? .15 : .8 - .58 * progress)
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
      ctx.globalAlpha = s.alpha * fade * (reduced ? 0.32 : 0.9)
      ctx.strokeStyle = s.color
      ctx.lineWidth = s.size
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(px, py)
      ctx.lineTo(px + Math.cos(s.angle) * s.len, py + Math.sin(s.angle) * s.len)
      ctx.stroke()
      ctx.restore()
    } else {
      const burstT = Math.min(1, progress / 0.78)
      const ease = 1 - (1 - burstT) ** 2.6
      const travel = reduced ? ease * 10 : ease * 34
      const px = s.x + s.vx * travel
      const py = s.y + s.vy * travel
      const stretch = reduced ? 0.75 : 0.72 + 0.58 * (1 - burstT)
      const halfL = s.len * 0.5 * stretch
      const halfW = s.size
      const dartAlpha = s.alpha * fade * (1 - burstT * 0.32) * (reduced ? 0.32 : 0.95)
      if (dartAlpha <= 0.01) continue

      ctx.save()
      ctx.translate(px, py)
      ctx.rotate(s.angle)
      ctx.globalAlpha = dartAlpha
      if (!reduced && !mobile) {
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

      if (s.star && !reduced) {
        const sr = halfW * 2.4
        ctx.strokeStyle = '#ffffff'
        ctx.lineWidth = 1.1
        ctx.beginPath()
        ctx.moveTo(0, -sr)
        ctx.lineTo(0, sr)
        ctx.stroke()
      }
      ctx.restore()
    }
  }
  ctx.restore()
}

function startCanvasAnimation() {
  stopCanvasLoop()
  seedCanvasSparks()
  if (useAnimeCue.value || (!isClimax.value && !isMedium.value)) return

  if (props.progress != null) {
    drawCanvasAt(Math.max(0, Math.min(0.999, props.progress)))
    return
  }
  if (prefersReducedMotion()) {
    drawCanvasAt(0.32)
    return
  }

  const duration = Math.max(400, durationMs.value)
  animStartedAt = performance.now()
  const tick = (now: number) => {
    const p = (now - animStartedAt) / duration
    if (p >= 1) {
      drawCanvasAt(1)
      rafId = 0
      return
    }
    drawCanvasAt(Math.max(0.01, p))
    rafId = requestAnimationFrame(tick)
  }
  rafId = requestAnimationFrame(tick)
}

watch(
  () => [props.event.id, props.event.type, props.themeName, props.position, props.forceSchemeA],
  () => {
    startCanvasAnimation()
  },
)

watch(
  () => props.progress,
  (p) => {
    if (p != null) {
      stopCanvasLoop()
      if (!sparks.length) seedCanvasSparks()
      drawCanvasAt(Math.max(0, Math.min(0.999, p)))
    }
  },
)

onMounted(() => {
  startCanvasAnimation()
})

onBeforeUnmount(() => {
  stopCanvasLoop()
  sparks = []
})
</script>

<template>
  <AnimeActionCue
    v-if="useAnimeCue"
    :class="[`action-${presentation.kind}`, `strength-${presentation.strength}`]"
    :data-action-type="event.type"
    :data-action-kind="presentation.kind"
    :data-action-strength="presentation.strength"
    :event="event"
    :player="player"
    :position="position"
    :progress="progress"
  />
  <div
    v-else
    class="table-action-cue fx-scheme-a"
    :class="[
      `action-from-${position}`,
      `action-${presentation.kind}`,
      `strength-${presentation.strength}`,
      `tier-${spec.tier}`,
      `kind-${spec.fxKind}`,
      `theme-${themeName}`,
      {
        gang: presentation.kind === 'gang',
        win: presentation.kind === 'win',
        'is-multi-char': isMultiChar,
        'is-long-label': isLongLabel,
        'is-xl-label': isXlLabel,
      },
    ]"
    :data-action-type="event.type"
    :data-action-kind="presentation.kind"
    :data-action-strength="presentation.strength"
    :style="fxCssVars"
    aria-live="polite"
  >
    <!-- 2D Canvas 方案 A 速度线与主题星芒飞镖层 -->
    <canvas
      v-if="isClimax || isMedium"
      ref="fxCanvas"
      class="fx-2d-canvas"
      aria-hidden="true"
    ></canvas>

    <!-- 压暗聚光罩（护眼克制，无纯白爆闪） -->
    <div
      v-if="isClimax || isMedium || isDraw"
      class="cinematic-vignette"
      :class="`tier-${spec.tier}`"
      aria-hidden="true"
    ></div>

    <!-- 1. 轻级动作（碰 / 发财 / 吃） -->
    <div
      v-if="isLight"
      class="cue-light-wrap"
      :class="[`from-${position}`, `kind-${spec.fxKind}`]"
    >
      <div class="light-ring" aria-hidden="true"></div>
      <div class="light-slash-beam" aria-hidden="true"></div>
      <div class="light-badge">
        <strong class="cue-label light-char" :data-text="spec.title">{{ spec.title }}</strong>
        <span class="light-sub">{{ spec.subLabel }}</span>
      </div>
    </div>

    <!-- 2. 中级动作（跑风刮风 / 杠光刃 / 暗杠下雨 / 掷色子；统一斜切横幅 + 上下完全对称光轨，无方印字） -->
    <div
      v-else-if="isMedium"
      class="cue-medium-wrap"
      :class="[`from-${position}`, `kind-${spec.fxKind}`, { 'is-long-title': isLongLabel }]"
    >
      <template v-if="spec.fxKind === 'gang-ming'">
        <div class="med-core-halo" aria-hidden="true"></div>
        <div class="med-slash-hairline med-slash-hairline-1" aria-hidden="true"></div>
        <div class="med-slash-hairline med-slash-hairline-2" aria-hidden="true"></div>
      </template>

      <div class="med-band" aria-hidden="true">
        <div class="med-rail med-rail-top"></div>
        <div class="med-rail med-rail-bottom"></div>
        <template v-if="spec.fxKind === 'gang-ming'">
          <div class="med-band-core-glow"></div>
          <div class="med-blade-glint"></div>
          <div class="med-blade-glint-counter"></div>
        </template>
      </div>
      <div class="med-ring med-ring-1" aria-hidden="true"></div>
      <div class="med-ring med-ring-2" aria-hidden="true"></div>

      <template v-if="spec.fxKind === 'dice-roll'">
        <div class="med-dice-halo" aria-hidden="true"></div>
        <div class="med-dice-pips med-dice-pips-l" aria-hidden="true">
          <span></span><span></span><span></span>
        </div>
        <div class="med-dice-pips med-dice-pips-r" aria-hidden="true">
          <span></span><span></span><span></span>
        </div>
      </template>

      <svg
        v-else-if="spec.fxKind === 'paofeng'"
        class="med-wind-svg"
        viewBox="0 0 460 120"
        aria-hidden="true"
      >
        <path class="wind-arc wind-arc-1" d="M20,42 C125,18 250,20 398,38 C428,42 440,26 422,18" />
        <path class="wind-arc wind-arc-2" d="M44,82 C160,64 295,68 432,84 C448,86 452,102 430,104" />
      </svg>

      <div v-else-if="spec.fxKind === 'gang-rain'" class="med-rain-mist" aria-hidden="true"></div>

      <div class="med-content">
        <div class="med-text-group">
          <strong class="cue-label med-title" :data-text="spec.title">{{ spec.title }}</strong>
          <span class="med-sub">{{ spec.subLabel }}</span>
        </div>
      </div>
    </div>

    <!-- 3. 最高级动作：方案 A 斜切横幅斩镜（右下速度线 × -8deg 左下→右上斜切横幅） -->
    <div
      v-else-if="isClimax"
      class="climax-slash"
      :class="{ 'is-long-title': isLongLabel, 'is-xl-title': isXlLabel }"
    >
      <div class="slash-strip-back" aria-hidden="true"></div>
      <div class="slash-strip-main">
        <div class="slash-rail slash-rail-top" aria-hidden="true"></div>
        <div class="slash-rail slash-rail-bottom" aria-hidden="true"></div>
        <div class="slash-blade-glint" aria-hidden="true"></div>
        <div class="slash-inner">
          <span class="slash-kicker">
            {{ visual.motifTag }}<template v-if="player?.name"> · {{ player.name }}</template>
          </span>
          <strong class="cue-label slash-title" :data-text="spec.title">{{ spec.title }}</strong>
          <span class="slash-sub">{{ spec.subLabel }}</span>
        </div>
      </div>
      <div class="slash-cross-cut" aria-hidden="true"></div>
    </div>

    <!-- 4. 流局冷色收束演出（无荒字方印，居中收束卡片） -->
    <div v-else class="cue-draw-wrap">
      <div class="draw-mist" aria-hidden="true"></div>
      <div class="draw-card">
        <strong class="cue-label draw-title" :data-text="spec.title">{{ spec.title }}</strong>
        <span class="draw-sub">{{ spec.subLabel }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.fx-scheme-a {
  position: absolute;
  inset: 0;
  z-index: 44;
  pointer-events: none;
  overflow: hidden;
  font-family: var(--sc-font);
  isolation: isolate;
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
  animation: fx-vignette-pulse 2550ms cubic-bezier(.16, .84, .24, 1) forwards;
}
.cinematic-vignette.tier-medium {
  animation-duration: 1950ms;
  background: radial-gradient(ellipse at 50% 48%, transparent 32%, var(--sc-vignette) 95%);
}
.cinematic-vignette.tier-climax {
  animation-duration: var(--sc-duration);
}
.cinematic-vignette.tier-draw {
  animation-duration: 1950ms;
  background: radial-gradient(ellipse at 50% 50%, rgba(12, 24, 34, .24) 0%, rgba(6, 12, 20, .74) 84%);
}

/* ── 座位定位基准（轻级 & 中级） ── */
.from-bottom { left: 50%; bottom: 24%; translate: -50% 0; }
.from-right { right: 17%; top: 47%; translate: 0 -50%; }
.from-top { left: 50%; top: 19%; translate: -50% 0; }
.from-left { left: 17%; top: 47%; translate: 0 -50%; }

/* ── 1. 轻级动作（碰 / 发财 / 吃） ── */
.cue-light-wrap {
  position: absolute;
  display: grid;
  place-items: center;
  animation: fx-light-pop 680ms cubic-bezier(.16, .92, .24, 1.08) forwards;
}
.light-ring {
  position: absolute;
  width: 132px;
  height: 132px;
  border-radius: 50%;
  border: 3px solid var(--sc-primary);
  box-shadow: 0 0 22px var(--sc-glow);
  animation: fx-ring-expand 520ms cubic-bezier(.14, .88, .22, 1) forwards;
}
.light-slash-beam {
  position: absolute;
  width: 220px;
  height: 10px;
  border-radius: 999px;
  background: linear-gradient(90deg, transparent, var(--sc-slash), #fff, transparent);
  transform: rotate(-14deg);
  animation: fx-slash-zip 440ms ease-out forwards;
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
  transform: skewX(-12deg);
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
  display: inline-block;
  font-size: clamp(38px, 4.4vw, 56px);
  font-weight: 900;
  line-height: 1;
  white-space: nowrap;
  background: var(--sc-text-grad);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  -webkit-text-stroke: 0 transparent;
  text-shadow: none;
  filter: drop-shadow(0 3px 0 var(--sc-stroke)) drop-shadow(0 0 14px var(--sc-glow));
}
.light-sub {
  margin-top: 2px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: .16em;
  color: var(--sc-accent);
  opacity: .92;
}

/* ── 2. 中级动作（跑风刮风 / 杠光刃 / 暗杠下雨 / 掷色子） ── */
.cue-medium-wrap {
  position: absolute;
  display: grid;
  place-items: center;
  animation: fx-medium-life 1950ms cubic-bezier(.14, .88, .22, 1) forwards;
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
  animation: fx-glint-sweep 740ms 70ms cubic-bezier(.16, .88, .24, 1) forwards;
}
.med-blade-glint-counter {
  position: absolute;
  inset: 0;
  z-index: 1;
  background: linear-gradient(-72deg, transparent 36%, color-mix(in srgb, var(--sc-primary) 72%, transparent) 46%, rgba(255, 255, 255, .86) 51%, var(--sc-accent) 56%, transparent 66%);
  opacity: 0;
  pointer-events: none;
  animation: fx-glint-sweep-reverse 780ms 210ms cubic-bezier(.16, .88, .24, 1) forwards;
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
  animation: fx-med-halo-pulse 1850ms cubic-bezier(.14, .88, .22, 1) forwards;
}
.med-slash-hairline {
  position: absolute;
  z-index: 0;
  border-radius: 999px;
  opacity: 0;
  pointer-events: none;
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
  animation: fx-med-hairline-cut-1 780ms 0ms cubic-bezier(.12, .9, .2, 1) forwards;
}
.med-slash-hairline-2 {
  width: clamp(420px, 52vw, 700px);
  height: 4px;
  background: linear-gradient(90deg, transparent 0%, var(--sc-accent) 20%, #ffffff 50%, var(--sc-primary) 78%, transparent 100%);
  box-shadow: 0 0 20px var(--sc-glow), 0 0 7px var(--sc-primary);
  transform: rotate(14deg);
  animation: fx-med-hairline-cut-2 800ms 80ms cubic-bezier(.12, .9, .2, 1) forwards;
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
.med-dice-halo {
  position: absolute;
  width: 224px;
  height: 224px;
  border-radius: 50%;
  border: 2.5px dashed rgba(255, 224, 128, .86);
  box-shadow: 0 0 32px rgba(255, 206, 92, .48), inset 0 0 26px rgba(255, 224, 132, .22);
  pointer-events: none;
  z-index: 1;
  animation: fx-dice-halo-spin 1950ms cubic-bezier(.16, .84, .24, 1) forwards;
}
.med-dice-pips {
  position: absolute;
  display: flex;
  flex-direction: column;
  gap: 7px;
  z-index: 3;
  pointer-events: none;
  animation: fx-dice-pips-pop 900ms ease-out forwards;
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
  animation: fx-wind-sweep 1350ms ease-out forwards;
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
  animation: fx-ring-expand 680ms cubic-bezier(.12, .88, .22, 1) forwards;
}
.med-ring-2 {
  border-color: var(--sc-secondary);
  animation: fx-ring-expand-outer 880ms 110ms cubic-bezier(.12, .88, .22, 1) forwards;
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
  display: inline-block;
  font-size: clamp(42px, 5vw, 66px);
  font-weight: 900;
  line-height: .96;
  white-space: nowrap;
  background: var(--sc-text-grad);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  -webkit-text-stroke: 0 transparent;
  text-shadow: none;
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

/* ── 3. 最高级动作：方案 A 斜切横幅斩镜 (Slash Cut-In) ── */
.climax-slash {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  /* 超宽斜切带不能撑开网格轨道，否则标题向右偏移 12vw。 */
  grid-template-columns: minmax(0, 1fr);
  animation: fx-climax-life var(--sc-duration) ease-out forwards;
}
.slash-strip-back {
  position: absolute;
  width: 130vw;
  height: clamp(200px, 29vh, 252px);
  background: linear-gradient(90deg, transparent 5%, var(--sc-secondary) 35%, var(--sc-primary) 65%, transparent 95%);
  opacity: .26;
  transform: rotate(-8deg) scaleX(1);
  animation: fx-slash-band-in 640ms cubic-bezier(.12, .92, .2, 1) forwards;
}
.slash-strip-main {
  position: relative;
  width: 124vw;
  height: clamp(152px, max(26vh, 15vw), 224px);
  display: grid;
  place-items: center;
  transform: rotate(-8deg);
  background: linear-gradient(100deg, transparent 6%, var(--sc-banner-start) 22%, var(--sc-banner-end) 52%, var(--sc-banner-start) 82%, transparent 96%);
  box-shadow: 0 26px 70px rgba(0, 0, 0, .62);
  overflow: hidden;
  animation: fx-slash-main-in 720ms cubic-bezier(.12, .96, .18, 1) forwards;
}
.slash-rail {
  position: absolute;
  left: 0;
  right: 0;
  height: 3px;
  background: linear-gradient(90deg, transparent 4%, var(--sc-primary) 26%, #ffffff 50%, var(--sc-primary) 74%, transparent 96%);
  box-shadow: 0 0 18px var(--sc-glow);
}
.slash-rail-top { top: 0; }
.slash-rail-bottom { bottom: 0; }
.slash-blade-glint {
  position: absolute;
  inset: 0;
  background: linear-gradient(105deg, transparent 41%, rgba(255, 255, 255, .38) 49%, var(--sc-slash) 50%, transparent 57%);
  animation: fx-glint-sweep 680ms 160ms ease-in-out forwards;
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
  animation: fx-hitstop-punch 900ms cubic-bezier(.12, .94, .22, 1) forwards;
}
.slash-kicker {
  max-width: 80vw;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: clamp(12px, 1.3vw, 15px);
  font-weight: 700;
  letter-spacing: .28em;
  color: var(--sc-accent);
  text-transform: uppercase;
  text-shadow: 0 2px 10px rgba(0, 0, 0, .85);
}
.slash-title {
  display: inline-block;
  font-size: clamp(64px, 9.2vw, 122px);
  font-weight: 1000;
  line-height: .94;
  letter-spacing: .06em;
  white-space: nowrap;
  background: var(--sc-text-grad);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  -webkit-text-fill-color: transparent;
  -webkit-text-stroke: 0 transparent;
  text-shadow: none;
  filter: drop-shadow(0 6px 0 var(--sc-stroke)) drop-shadow(0 0 28px var(--sc-glow));
}
.climax-slash.is-long-title .slash-title {
  font-size: clamp(54px, 7.6vw, 102px);
  letter-spacing: .04em;
}
.climax-slash.is-xl-title .slash-title {
  font-size: clamp(54px, 7.6vw, 102px);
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
  animation: fx-cross-cut 520ms 60ms cubic-bezier(.12, .9, .2, 1) forwards;
}

/* ── 4. 流局冷色收束 ── */
.cue-draw-wrap {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  animation: fx-draw-life 1950ms ease-out forwards;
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
  display: inline-block;
  font-size: clamp(44px, 5.4vw, 68px);
  font-weight: 900;
  letter-spacing: .16em;
  color: #e4f3ff;
  -webkit-text-stroke: 0 transparent;
  text-shadow: 0 4px 16px rgba(0, 0, 0, .6);
}
.draw-sub {
  font-size: 13px;
  font-weight: 600;
  letter-spacing: .18em;
  color: #9ec0d6;
}

/* ── Reduced-Motion：禁用动画，保持主横幅清晰静止可见 ── */
@media (prefers-reduced-motion: reduce) {
  .fx-scheme-a,
  .fx-scheme-a * {
    animation: none !important;
    transition: none !important;
  }
  .cinematic-vignette { opacity: .72 !important; }
  .cue-light-wrap,
  .cue-medium-wrap,
  .climax-slash,
  .slash-strip-main,
  .slash-inner,
  .cue-draw-wrap { opacity: 1 !important; }
  .med-core-halo { opacity: .45 !important; }
  .light-ring,
  .light-slash-beam,
  .med-ring,
  .med-blade-glint,
  .med-blade-glint-counter,
  .med-slash-hairline,
  .med-dice-halo,
  .med-dice-pips,
  .med-wind-svg,
  .slash-blade-glint,
  .slash-cross-cut { opacity: 0 !important; }
}

/* ── Keyframes（仅驱动 transform / opacity / clip-path） ── */
@keyframes fx-vignette-pulse {
  0% { opacity: 0; }
  12% { opacity: 1; }
  74% { opacity: .92; }
  100% { opacity: 0; }
}
@keyframes fx-light-pop {
  0% { opacity: 0; transform: scale(.62); }
  18% { opacity: 1; transform: scale(1.1); }
  36%, 76% { opacity: 1; transform: scale(1); }
  100% { opacity: 0; transform: scale(.92) translateY(-10px); }
}
@keyframes fx-medium-life {
  0% { opacity: 0; transform: scale(.66); }
  12% { opacity: 1; transform: scale(1.08); }
  22%, 78% { opacity: 1; transform: scale(1); }
  100% { opacity: 0; transform: scale(.96); }
}
@keyframes fx-climax-life {
  0% { opacity: 0; }
  8% { opacity: 1; }
  80% { opacity: 1; transform: translateX(0); }
  100% { opacity: 0; transform: translateX(5vw); }
}
@keyframes fx-ring-expand {
  0% { opacity: .95; transform: scale(.45); }
  100% { opacity: 0; transform: scale(2.15); }
}
@keyframes fx-ring-expand-outer {
  0% { opacity: .82; transform: scale(.55); }
  100% { opacity: 0; transform: scale(2.75); }
}
@keyframes fx-slash-zip {
  0% { opacity: 0; transform: rotate(-14deg) translateX(-90px) scaleX(.35); }
  35% { opacity: 1; transform: rotate(-14deg) translateX(0) scaleX(1.15); }
  100% { opacity: 0; transform: rotate(-14deg) translateX(110px) scaleX(.6); }
}
@keyframes fx-slash-band-in {
  0% { opacity: 0; transform: rotate(-8deg) scaleY(.12) translateX(-20vw); }
  28% { opacity: .34; transform: rotate(-8deg) scaleY(1.12) translateX(0); }
  100% { opacity: .24; transform: rotate(-8deg) scaleY(1) translateX(0); }
}
@keyframes fx-slash-main-in {
  0% { opacity: 0; clip-path: inset(50% 0 50% 0); transform: rotate(-8deg) translateX(-12vw); }
  22% { opacity: 1; clip-path: inset(0 0 0 0); transform: rotate(-8deg) translateX(0); }
  100% { opacity: 1; clip-path: inset(0 0 0 0); transform: rotate(-8deg) translateX(0); }
}
@keyframes fx-hitstop-punch {
  0% { opacity: 0; transform: rotate(2deg) scale(1.75) translateX(-48px); }
  18% { opacity: 1; transform: rotate(2deg) scale(.94) translateX(6px); }
  32% { opacity: 1; transform: rotate(2deg) scale(1.04) translateX(0); }
  46%, 100% { opacity: 1; transform: rotate(2deg) scale(1) translateX(0); }
}
@keyframes fx-glint-sweep {
  0% { opacity: 0; transform: translateX(-65%); }
  30% { opacity: .9; }
  100% { opacity: 0; transform: translateX(70%); }
}
@keyframes fx-glint-sweep-reverse {
  0% { opacity: 0; transform: translateX(68%); }
  28% { opacity: .88; }
  100% { opacity: 0; transform: translateX(-70%); }
}
@keyframes fx-cross-cut {
  0% { opacity: 0; transform: rotate(-8deg) scaleX(.05) translateX(-45vw); }
  30% { opacity: 1; transform: rotate(-8deg) scaleX(1.05) translateX(0); }
  100% { opacity: 0; transform: rotate(-8deg) scaleX(1.1) translateX(28vw); }
}
@keyframes fx-draw-life {
  0% { opacity: 0; transform: scale(1.08); }
  16%, 78% { opacity: 1; transform: scale(1); }
  100% { opacity: 0; transform: scale(.96); }
}
@keyframes fx-med-halo-pulse {
  0% { opacity: 0; transform: scale(.55); }
  12% { opacity: .94; transform: scale(1.08); }
  30%, 76% { opacity: .72; transform: scale(1); }
  100% { opacity: 0; transform: scale(1.12); }
}
@keyframes fx-med-hairline-cut-1 {
  0% { opacity: 0; transform: rotate(-16deg) scaleX(.12) translateX(-220px); }
  18% { opacity: 1; transform: rotate(-16deg) scaleX(1.08) translateX(0); }
  42% { opacity: .92; transform: rotate(-16deg) scaleX(1.04) translateX(42px); }
  100% { opacity: 0; transform: rotate(-16deg) scaleX(1.16) translateX(175px); }
}
@keyframes fx-med-hairline-cut-2 {
  0% { opacity: 0; transform: rotate(14deg) scaleX(.12) translateX(-200px); }
  16% { opacity: 1; transform: rotate(14deg) scaleX(1.06) translateX(0); }
  44% { opacity: .88; transform: rotate(14deg) scaleX(1.04) translateX(38px); }
  100% { opacity: 0; transform: rotate(14deg) scaleX(1.15) translateX(165px); }
}
@keyframes fx-dice-halo-spin {
  0% { opacity: 0; transform: scale(.55) rotate(0deg); }
  18% { opacity: .9; transform: scale(1.02) rotate(32deg); }
  76% { opacity: .78; transform: scale(1.08) rotate(136deg); }
  100% { opacity: 0; transform: scale(1.16) rotate(180deg); }
}
@keyframes fx-dice-pips-pop {
  0% { opacity: 0; transform: scale(.4); }
  26% { opacity: 1; transform: scale(1.12); }
  74% { opacity: .92; transform: scale(1); }
  100% { opacity: 0; transform: scale(.86); }
}
@keyframes fx-wind-sweep {
  0% { opacity: 0; transform: translateX(-46px) scaleX(.76); }
  22% { opacity: .94; transform: translateX(0) scaleX(1.04); }
  74% { opacity: .72; transform: translateX(22px) scaleX(1); }
  100% { opacity: 0; transform: translateX(48px) scaleX(.92); }
}
</style>
