<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { GamePlayer, TableActionEvent } from '../../game/core/contracts/types'
import { animeActionPresentation } from '../../game/core/presentation/animeActionPresentation'
import { animeActionArtUrl } from '../../game/core/presentation/llmAnimeAssets'
import { materializedImageSrc } from '../../game/core/presentation/imagePreload'
import { animeCharacterAccent } from '../../game/core/presentation/animeCharacterPalette'
import { resolveAnimeCharacter } from '../../game/llm/animeCharacters'
import { animeCharacterAvatarUrl } from '../../game/llm/animeCharacterPreference'

const props = defineProps<{
  event: TableActionEvent
  player?: GamePlayer
  position: string
  progress?: number
  hideCopy?: boolean
}>()

const dedicatedArtFailed = ref(false)
const baseAvatarFailed = ref(false)
const artRetried = ref(false)
const action = computed(() => animeActionPresentation(props.event.type))
const character = computed(() => resolveAnimeCharacter(props.player?.characterId))
const dedicatedArt = computed(() => animeActionArtUrl(character.value.id, action.value.key))
const artwork = computed(() => !dedicatedArtFailed.value && dedicatedArt.value
  ? dedicatedArt.value
  : animeCharacterAvatarUrl(character.value.id))
// 立绘优先用主题预取时物化好的 blob URL（本地字节 + 已解码，不再等网络/解码）；
// 未就绪时回退原始 URL（预取失败或首次进入主题时）。
const artworkSrc = computed(() => materializedImageSrc(artwork.value) ?? artwork.value)
const usesDedicatedArt = computed(() => Boolean(dedicatedArt.value && !dedicatedArtFailed.value))
const cueStyle = computed(() => ({ '--anime-accent': animeCharacterAccent(character.value.id), ...(props.progress==null?{}:{animation:'none',
  opacity:Math.min(1,props.progress/.13,Math.max(0,(1-props.progress)/.2)),scale:1-.08*Math.max(0,1-props.progress/.13)}) }))

watch(() => [props.event.id, character.value.id], () => {
  dedicatedArtFailed.value = false
  baseAvatarFailed.value = false
  artRetried.value = false
})

function onPortraitError(event: Event) {
  const image = event.currentTarget as HTMLImageElement
  if (usesDedicatedArt.value) {
    // 一次性重试：cue 窗口很短，一次瞬时失败（解码被打断、图片缓存被回收）不该让整条 cue 丢掉立绘。
    if (!artRetried.value) {
      artRetried.value = true
      const src = artworkSrc.value
      image.src = ''
      void nextTick(() => { image.src = src })
      return
    }
    dedicatedArtFailed.value = true
    return
  }
  if (!baseAvatarFailed.value) {
    baseAvatarFailed.value = true
    image.src = animeCharacterAvatarUrl('deepseek')
    return
  }
  image.hidden = true
}
</script>

<template>
  <div
    class="anime-action-cue"
    :class="[`action-from-${position}`, `anime-action-${action.key}`]"
    role="status"
    aria-live="polite"
    :aria-label="action.label"
    :style="cueStyle"
  >
    <div class="anime-action-burst" aria-hidden="true"></div>
    <div class="anime-action-ring anime-action-ring-primary" aria-hidden="true"></div>
    <div
      v-if="action.key === 'gang' || action.key === 'hu' || action.key === 'zimo' || action.key === 'qiangganghu'"
      class="anime-action-ring anime-action-ring-secondary"
      aria-hidden="true"
    ></div>
    <img
      :src="artworkSrc"
      :class="{ 'dedicated-action-art': usesDedicatedArt, 'base-q-avatar': !usesDedicatedArt }"
      alt=""
      aria-hidden="true"
      @error="onPortraitError"
    >
    <div v-if="!hideCopy" class="anime-action-copy" aria-hidden="true">
      <strong :data-text="action.label">{{ action.label }}</strong>
    </div>
  </div>
</template>

<style scoped>
.anime-action-cue {
  position: absolute;
  z-index: 45;
  /* R6.23：PC 立绘按用户红框目标放大约 15%（手机分档在下方媒体块，不受影响）。 */
  width: clamp(110px, 9.8vw, 152px);
  height: clamp(83px, 8vw, 117px);
  overflow: visible;
  pointer-events: none;
  filter: drop-shadow(3px 5px 0 rgba(45, 36, 28, .26));
  isolation: isolate;
  animation: anime-action-enter .26s cubic-bezier(.16, .88, .25, 1.08) backwards;
}
.anime-action-cue::before {
  content: '';
  position: absolute;
  z-index: -2;
  right: -8%;
  bottom: -4%;
  width: 74%;
  height: 58%;
  border: 0;
  background: radial-gradient(ellipse at 58% 58%, rgba(10, 27, 22, .72) 0 34%, rgba(34, 75, 63, .38) 54%, transparent 78%);
  box-shadow: none;
}
.anime-action-burst {
  position: absolute;
  z-index: -1;
  inset: -20% -26%;
  opacity: .76;
  border: 0;
  background:
    radial-gradient(circle at 42% 54%, color-mix(in srgb, var(--anime-accent, #9e5148) 56%, transparent) 0 10%, transparent 40%),
    conic-gradient(from 12deg at 42% 54%, transparent 0 8%, rgba(133, 224, 241, .56) 9.5% 11.5%, transparent 13% 28%, rgba(255, 206, 126, .52) 29.5% 31.5%, transparent 33% 58%, rgba(235, 142, 167, .48) 59.5% 61.5%, transparent 63% 100%);
  -webkit-mask-image: radial-gradient(circle at 42% 54%, #000 0 22%, rgba(0,0,0,.8) 40%, transparent 74%);
  mask-image: radial-gradient(circle at 42% 54%, #000 0 22%, rgba(0,0,0,.8) 40%, transparent 74%);
}
.anime-action-hu .anime-action-burst,
.anime-action-zimo .anime-action-burst,
.anime-action-qiangganghu .anime-action-burst {
  opacity: .9;
  inset: -26% -32%;
}
.anime-action-ring {
  position: absolute;
  z-index: -1;
  left: 14%;
  top: 12%;
  width: 72%;
  aspect-ratio: 1;
  border-radius: 50%;
  border: 2px solid transparent;
  opacity: 0;
  pointer-events: none;
}
.anime-action-chi .anime-action-ring-primary,
.anime-action-peng .anime-action-ring-primary {
  border-color: color-mix(in srgb, var(--anime-accent, #78d8e8) 82%, #fff);
  box-shadow: 0 0 14px color-mix(in srgb, var(--anime-accent, #78d8e8) 44%, transparent);
  @media (prefers-reduced-motion: no-preference) {
    animation: anime-cue-shockwave-soft .46s cubic-bezier(.16, .84, .26, 1) forwards;
  }
}
.anime-action-gang .anime-action-ring-primary {
  border-color: rgba(140, 232, 255, .92);
  box-shadow: 0 0 20px rgba(56, 189, 248, .58), inset 0 0 12px rgba(140, 232, 255, .42);
  @media (prefers-reduced-motion: no-preference) {
    animation: anime-cue-shockwave .54s cubic-bezier(.16, .84, .26, 1) forwards;
  }
}
.anime-action-gang .anime-action-ring-secondary {
  border-width: 1.5px;
  border-color: color-mix(in srgb, var(--anime-accent, #78d8e8) 78%, #fff);
  box-shadow: 0 0 16px rgba(120, 216, 232, .45);
  @media (prefers-reduced-motion: no-preference) {
    animation: anime-cue-shockwave-outer .68s .1s cubic-bezier(.14, .86, .24, 1) forwards;
  }
}
.anime-action-hu .anime-action-ring-primary,
.anime-action-zimo .anime-action-ring-primary,
.anime-action-qiangganghu .anime-action-ring-primary {
  border-width: 2.5px;
  border-color: rgba(255, 224, 138, .96);
  box-shadow: 0 0 26px rgba(255, 118, 88, .66), inset 0 0 14px rgba(255, 224, 138, .48);
  @media (prefers-reduced-motion: no-preference) {
    animation: anime-cue-shockwave .68s cubic-bezier(.14, .86, .24, 1) forwards;
  }
}
.anime-action-hu .anime-action-ring-secondary,
.anime-action-zimo .anime-action-ring-secondary,
.anime-action-qiangganghu .anime-action-ring-secondary {
  border-width: 2px;
  border-color: rgba(126, 234, 255, .86);
  box-shadow: 0 0 22px rgba(255, 140, 184, .54);
  @media (prefers-reduced-motion: no-preference) {
    animation: anime-cue-shockwave-outer .82s .12s cubic-bezier(.12, .88, .22, 1) forwards;
  }
}
.anime-action-cue img.base-q-avatar {
  position: absolute;
  left: 0;
  bottom: -27%;
  width: 66%;
  height: 112%;
  object-fit: contain;
  object-position: center bottom;
  filter: drop-shadow(3px 4px 0 rgba(45, 36, 28, .28));
}
.anime-action-cue img.dedicated-action-art {
  position: absolute;
  top: calc((1 - var(--action-art-scale)) * 50%);
  left: calc((1 - var(--action-art-scale)) * 50%);
  width: calc(100% * var(--action-art-scale));
  height: calc(100% * var(--action-art-scale));
  border: 0;
  border-radius: 0;
  object-fit: contain;
  object-position: center;
  -webkit-mask-image: radial-gradient(ellipse at 44% 50%, #000 0 32%, rgba(0,0,0,.92) 46%, rgba(0,0,0,.48) 61%, transparent 79%);
  mask-image: radial-gradient(ellipse at 44% 50%, #000 0 32%, rgba(0,0,0,.92) 46%, rgba(0,0,0,.48) 61%, transparent 79%);
  filter: saturate(1.08) contrast(1.02) drop-shadow(3px 4px 0 rgba(45, 36, 28, .26));
}
.anime-action-copy {
  position: absolute;
  right: calc((1 - var(--action-art-scale)) * 50%);
  bottom: calc((1 - var(--action-art-scale)) * 50%);
  display: grid;
  justify-items: end;
  transform: rotate(-4deg);
}
.anime-action-copy strong {
  position: relative;
  color: #fffaf0;
  font-family: "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif;
  font-size: clamp(10px, 5.9vh, 76px);
  font-weight: 1000;
  line-height: .92;
  letter-spacing: -.08em;
  paint-order: stroke fill;
  -webkit-text-stroke: clamp(4px, .44vw, 6px) #2d241c;
  text-shadow:
    0 -1px 0 rgba(255, 255, 255, .72),
    3px 4px 0 rgba(45, 36, 28, .3),
    0 0 14px color-mix(in srgb, var(--anime-accent, #bd5b48) 38%, transparent);
}
.anime-action-gang .anime-action-copy strong {
  color: #eefcff;
  text-shadow:
    0 -1px 0 rgba(255, 255, 255, .86),
    3px 4px 0 rgba(18, 42, 58, .38),
    0 0 18px rgba(102, 224, 255, .55);
}
.anime-action-hu .anime-action-copy strong,
.anime-action-zimo .anime-action-copy strong,
.anime-action-qiangganghu .anime-action-copy strong {
  color: #fff4c8;
  text-shadow:
    0 -1px 0 rgba(255, 255, 245, .9),
    3px 4px 0 rgba(62, 24, 18, .4),
    0 0 22px rgba(255, 214, 118, .72);
}
.anime-action-copy strong::after {
  content: attr(data-text);
  position: absolute;
  inset: 0;
  z-index: -1;
  color: transparent;
  -webkit-text-stroke: clamp(8px, .76vw, 12px) var(--anime-accent, #bd5b48);
  filter: drop-shadow(0 2px 5px rgba(20, 16, 12, .35));
}
.anime-action-zimo .anime-action-copy strong,
.anime-action-qiangganghu .anime-action-copy strong { font-size: clamp(44px, 4.7vw, 72px); letter-spacing: -.12em; }
.anime-action-cue.anime-action-hu,
.anime-action-cue.anime-action-zimo,
.anime-action-cue.anime-action-qiangganghu {
  /* 胡牌与吃碰杠同尺寸（用户确认）；仅叠加串行演出动画。 */
  animation: anime-win-cue-serial calc(1600ms + 400ms) ease-out both;
}
/* 四个方向的座位锚点统一由共享样式表（src/style.css）维护；
   组件内只保留镜像、文字等纯视觉规则。 */
.action-from-left img.base-q-avatar { left: auto; right: 0; transform: scaleX(-1); }
.action-from-left .anime-action-copy {
  right: auto;
  left: calc((1 - var(--action-art-scale)) * 50%);
  align-items: start;
  transform: rotate(-4deg);
}
@keyframes anime-action-enter {
  from { opacity: 0; scale: .88; filter: blur(2px) drop-shadow(3px 5px 0 rgba(45,36,28,.26)); }
  to { opacity: 1; scale: 1; filter: blur(0) drop-shadow(3px 5px 0 rgba(45,36,28,.26)); }
}
@keyframes anime-win-cue-serial {
  0% { opacity: 0; scale: .78; filter: blur(2px) drop-shadow(3px 5px 0 rgba(45,36,28,.26)); }
  14% { opacity: 1; scale: 1.06; filter: blur(0) drop-shadow(0 8px 18px rgba(255, 180, 92, .38)); }
  26%, 76% { opacity: 1; scale: 1; filter: blur(0) drop-shadow(3px 5px 0 rgba(45,36,28,.26)); }
  100% { opacity: 0; scale: .96; filter: blur(1px) drop-shadow(3px 5px 0 rgba(45,36,28,.18)); }
}
@keyframes anime-cue-shockwave-soft {
  0% { opacity: .82; scale: .58; }
  100% { opacity: 0; scale: 1.36; }
}
@keyframes anime-cue-shockwave {
  0% { opacity: .95; scale: .52; }
  100% { opacity: 0; scale: 1.56; }
}
@keyframes anime-cue-shockwave-outer {
  0% { opacity: .82; scale: .56; }
  100% { opacity: 0; scale: 1.84; }
}
@media (hover: none) and (pointer: coarse) and (orientation: landscape),
       (orientation: landscape) and (max-width: 1024px) and (max-height: 460px) {
  /* 移动端只收敛视觉尺寸；座位锚点与 --action-art-scale 均由共享样式表提供（R6.19）。 */
  .anime-action-cue {
    width: clamp(84px, 13cqw, 112px);
    max-width: var(--action-art-max-width);
    height: clamp(64px, 10cqw, 86px);
    max-height: var(--action-art-max-height);
  }
}
@media (prefers-reduced-motion: reduce) {
  .anime-action-cue { animation: anime-action-fade .16s ease-out backwards; }
  .anime-action-burst { display: none; }
}
@keyframes anime-action-fade { from { opacity: 0; } to { opacity: 1; } }
</style>
