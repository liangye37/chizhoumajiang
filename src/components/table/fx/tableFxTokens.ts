import type { TableActionType } from '../../../game/core/contracts/types'
import {
  WIN_CUE_EXIT_DURATION, WIN_CUE_LEAD_DURATION, WIN_EFFECT_DURATION,
  REDUCED_WIN_CUE_EXIT_DURATION, REDUCED_WIN_CUE_LEAD_DURATION, REDUCED_WIN_EFFECT_DURATION,
} from '../../../game/core/presentation/winEffect'
import { isTableThemeName, type TableThemeName } from '../../../theme/themeIdentity'

export type TableFxTier = 'light' | 'medium' | 'climax' | 'draw'

export type TableFxKind =
  | 'peng'
  | 'chi'
  | 'facai'
  | 'gang-ming'
  | 'gang-rain'
  | 'paofeng'
  | 'dice-roll'
  | 'climax'
  | 'draw'

export interface TableFxVisualTokens {
  id: TableThemeName
  label: string
  motifTag: string
  primary: string
  secondary: string
  accent: string
  deepBg: string
  bannerStart: string
  bannerEnd: string
  textGradient: string
  strokeColor: string
  vignetteRgba: string
  glowRgba: string
  slashBeamColor: string
  fontFamily: string
  beamCoreHex: number
  beamGlowHex: number
  ringInnerHex: number
  ringOuterHex: number
  sparkHexes: readonly number[]
  particleShape: 'diamond' | 'confetti' | 'square' | 'star-shard'
  weatherWindTint: number
  weatherRainTint: number
  radarRings?: boolean
  toneMapped: boolean
}

export const TABLE_FX_VISUALS: Record<TableThemeName, TableFxVisualTokens> = {
  jade: {
    id: 'jade',
    label: '默认墨玉',
    motifTag: '墨玉鎏金',
    primary: '#f7d87c',
    secondary: '#52d694',
    accent: '#fff5d1',
    deepBg: '#061a12',
    bannerStart: 'rgba(6, 26, 18, 0.94)',
    bannerEnd: 'rgba(18, 66, 46, 0.9)',
    textGradient: 'linear-gradient(180deg, #fffef4 0%, #ffe694 46%, #cc942e 100%)',
    strokeColor: '#05160e',
    vignetteRgba: 'rgba(3, 14, 10, 0.72)',
    glowRgba: 'rgba(247, 216, 124, 0.72)',
    slashBeamColor: '#ffe79c',
    fontFamily: '"Noto Serif SC", "Songti SC", "STSong", Georgia, serif',
    beamCoreHex: 0xfff0b8,
    beamGlowHex: 0x45c884,
    ringInnerHex: 0xffe48f,
    ringOuterHex: 0x3ec27d,
    sparkHexes: [0xfff2c2, 0xe8c15d, 0x62df9c, 0xd49c36],
    particleShape: 'diamond',
    weatherWindTint: 0xffe5a8,
    weatherRainTint: 0x8de0cb,
    toneMapped: true,
  },
  happyMahjong: {
    id: 'happyMahjong',
    label: '欢乐麻将',
    motifTag: '明快彩金',
    primary: '#ffe159',
    secondary: '#ff7847',
    accent: '#5ce4f2',
    deepBg: '#0d3642',
    bannerStart: 'rgba(16, 62, 76, 0.94)',
    bannerEnd: 'rgba(209, 69, 44, 0.9)',
    textGradient: 'linear-gradient(180deg, #ffffff 0%, #fff0a8 48%, #ffbe3b 100%)',
    strokeColor: '#661d12',
    vignetteRgba: 'rgba(10, 32, 42, 0.66)',
    glowRgba: 'rgba(255, 206, 86, 0.78)',
    slashBeamColor: '#ffe97a',
    fontFamily: '"PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei", sans-serif',
    beamCoreHex: 0xffe566,
    beamGlowHex: 0xff7b47,
    ringInnerHex: 0xffe066,
    ringOuterHex: 0x52dce8,
    sparkHexes: [0xffe159, 0xff7847, 0x56dff0, 0xfff8e1],
    particleShape: 'confetti',
    weatherWindTint: 0xffda75,
    weatherRainTint: 0x8ce8ff,
    toneMapped: true,
  },
  rosewood: {
    id: 'rosewood',
    label: '红木金丝',
    motifTag: '朱漆金箔',
    primary: '#ffd278',
    secondary: '#e55436',
    accent: '#fff0cc',
    deepBg: '#240b06',
    bannerStart: 'rgba(38, 11, 6, 0.95)',
    bannerEnd: 'rgba(118, 30, 18, 0.9)',
    textGradient: 'linear-gradient(180deg, #fff9e8 0%, #ffd984 50%, #cc7424 100%)',
    strokeColor: '#2a0905',
    vignetteRgba: 'rgba(20, 6, 4, 0.74)',
    glowRgba: 'rgba(255, 190, 92, 0.74)',
    slashBeamColor: '#ffcb74',
    fontFamily: '"Noto Serif SC", "Kaiti SC", "STKaiti", Georgia, serif',
    beamCoreHex: 0xffd782,
    beamGlowHex: 0xd94b2e,
    ringInnerHex: 0xffd47a,
    ringOuterHex: 0xe65c3a,
    sparkHexes: [0xffd87c, 0xeb5a38, 0xfff1d0, 0xd49238],
    particleShape: 'diamond',
    weatherWindTint: 0xffcb7a,
    weatherRainTint: 0xb8c8d8,
    toneMapped: true,
  },
  llm: {
    id: 'llm',
    label: '大模型专属',
    motifTag: '星轨全息',
    primary: '#7ef0ff',
    secondary: '#8f7cff',
    accent: '#e6fbff',
    deepBg: '#060d24',
    bannerStart: 'rgba(7, 16, 42, 0.95)',
    bannerEnd: 'rgba(34, 46, 112, 0.9)',
    textGradient: 'linear-gradient(180deg, #f5feff 0%, #98f0ff 52%, #5c8dff 100%)',
    strokeColor: '#050b1f',
    vignetteRgba: 'rgba(3, 8, 26, 0.74)',
    glowRgba: 'rgba(116, 234, 255, 0.76)',
    slashBeamColor: '#8ef2ff',
    fontFamily: '"HarmonyOS Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif',
    beamCoreHex: 0xbef5ff,
    beamGlowHex: 0x5c7eff,
    ringInnerHex: 0x8ef2ff,
    ringOuterHex: 0x8d7aff,
    sparkHexes: [0xbef5ff, 0x529dff, 0xa188ff, 0xf2fcff],
    particleShape: 'square',
    weatherWindTint: 0x8ef2ff,
    weatherRainTint: 0x7acbff,
    radarRings: true,
    toneMapped: true,
  },
  llmAnime: {
    id: 'llmAnime',
    label: '大模型二次元',
    motifTag: '赛璐璐漫切',
    primary: '#ffe57f',
    secondary: '#ff7eb3',
    accent: '#63e8ff',
    deepBg: '#1c122e',
    bannerStart: 'rgba(32, 19, 54, 0.92)',
    bannerEnd: 'rgba(222, 68, 126, 0.88)',
    textGradient: 'linear-gradient(180deg, #ffffff 0%, #fff1a6 46%, #ff8cb8 100%)',
    strokeColor: '#261722',
    vignetteRgba: 'rgba(18, 10, 32, 0.66)',
    glowRgba: 'rgba(255, 134, 184, 0.76)',
    slashBeamColor: '#76eeff',
    fontFamily: '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif',
    beamCoreHex: 0x66eaff,
    beamGlowHex: 0xff7eb3,
    ringInnerHex: 0x76eeff,
    ringOuterHex: 0xff84b8,
    sparkHexes: [0xff94c2, 0x6ee8ff, 0xffe58c, 0xffffff],
    particleShape: 'star-shard',
    weatherWindTint: 0xffe49e,
    weatherRainTint: 0x7ceaff,
    toneMapped: false,
  },
}

export function tableFxVisualFor(themeName: string | null | undefined): TableFxVisualTokens {
  return isTableThemeName(themeName) ? TABLE_FX_VISUALS[themeName] : TABLE_FX_VISUALS.jade
}

export interface TableActionFxSpec {
  type: TableActionType
  fxKind: TableFxKind
  tier: TableFxTier
  title: string
  subLabel: string
  durationMs: number
  reducedDurationMs: number
  isWin: boolean
}

// 二次元的斜切在立绘结束后随飞牌播放，其余主题在飞牌开始前收尾。
export function tableActionFxDuration(spec: TableActionFxSpec, theme: string | null | undefined, reduced = false) {
  if (!spec.isWin) return reduced ? spec.reducedDurationMs : spec.durationMs
  if (theme === 'llmAnime') return reduced ? REDUCED_WIN_EFFECT_DURATION : WIN_EFFECT_DURATION
  return reduced
    ? REDUCED_WIN_CUE_LEAD_DURATION + REDUCED_WIN_CUE_EXIT_DURATION
    : WIN_CUE_LEAD_DURATION + WIN_CUE_EXIT_DURATION
}

const WIN_ACTION_TYPE_SET = new Set<TableActionType>([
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

export function isWinActionType(type: TableActionType): boolean {
  return WIN_ACTION_TYPE_SET.has(type)
}

const TABLE_ACTION_FX_SPECS: Record<TableActionType, TableActionFxSpec> = {
  peng: {
    type: 'peng',
    fxKind: 'peng',
    tier: 'light',
    title: '碰',
    subLabel: '刻子落成',
    durationMs: 700,
    reducedDurationMs: 320,
    isWin: false,
  },
  chi: {
    type: 'chi',
    fxKind: 'chi',
    tier: 'light',
    title: '吃',
    subLabel: '顺子成型',
    durationMs: 680,
    reducedDurationMs: 320,
    isWin: false,
  },
  facai: {
    type: 'facai',
    fxKind: 'facai',
    tier: 'light',
    title: '发财',
    subLabel: '亮财摸尾',
    durationMs: 700,
    reducedDurationMs: 320,
    isWin: false,
  },
  'discard-gang': {
    type: 'discard-gang',
    fxKind: 'gang-ming',
    tier: 'medium',
    title: '杠',
    subLabel: '光刃斩击 · 开杠',
    durationMs: 1900,
    reducedDurationMs: 520,
    isWin: false,
  },
  'added-gang': {
    type: 'added-gang',
    fxKind: 'gang-ming',
    tier: 'medium',
    title: '杠',
    subLabel: '光刃斩击 · 开杠',
    durationMs: 1900,
    reducedDurationMs: 520,
    isWin: false,
  },
  'flower-gang': {
    type: 'flower-gang',
    fxKind: 'gang-ming',
    tier: 'medium',
    title: '杠',
    subLabel: '光刃斩击 · 开杠',
    durationMs: 1900,
    reducedDurationMs: 520,
    isWin: false,
  },
  'wind-kong': {
    type: 'wind-kong',
    fxKind: 'gang-ming',
    tier: 'medium',
    title: '风杠',
    subLabel: '光刃斩击 · 开杠',
    durationMs: 1900,
    reducedDurationMs: 520,
    isWin: false,
  },
  'concealed-gang': {
    type: 'concealed-gang',
    fxKind: 'gang-rain',
    tier: 'medium',
    title: '暗杠',
    subLabel: '云雾急雨 · 下雨',
    durationMs: 2150,
    reducedDurationMs: 560,
    isWin: false,
  },
  paofeng: {
    type: 'paofeng',
    fxKind: 'paofeng',
    tier: 'medium',
    title: '跑风',
    subLabel: '亮牌宣言 · 刮风',
    durationMs: 2150,
    reducedDurationMs: 540,
    isWin: false,
  },
  'dice-roll': {
    type: 'dice-roll',
    fxKind: 'dice-roll',
    tier: 'medium',
    title: '掷色子',
    subLabel: '金光聚拢 · 开墩翻牌',
    durationMs: 1950,
    reducedDurationMs: 500,
    isWin: false,
  },
  'self-draw': {
    type: 'self-draw',
    fxKind: 'climax',
    tier: 'climax',
    title: '自摸',
    subLabel: '池州麻将 · 翻钻自摸',
    durationMs: 2750,
    reducedDurationMs: 520,
    isWin: true,
  },
  'paofeng-win': {
    type: 'paofeng-win',
    fxKind: 'climax',
    tier: 'climax',
    title: '跑风成功',
    subLabel: '顺风成胡 · 势不可挡',
    durationMs: 2800,
    reducedDurationMs: 540,
    isWin: true,
  },
  'caught-paofeng': {
    type: 'caught-paofeng',
    fxKind: 'climax',
    tier: 'climax',
    title: '捉跑风',
    subLabel: '精准截杀 · 捉风包赔',
    durationMs: 2850,
    reducedDurationMs: 540,
    isWin: true,
  },
  'straight-kong': {
    type: 'straight-kong',
    fxKind: 'climax',
    tier: 'climax',
    title: '直杠',
    subLabel: '直杠必胜 · 八倍高光',
    durationMs: 2850,
    reducedDurationMs: 540,
    isWin: true,
  },
  'dice-win': {
    type: 'dice-win',
    fxKind: 'climax',
    tier: 'climax',
    title: '掷色子',
    subLabel: '带杠翻墩 · 四倍成胡',
    durationMs: 2800,
    reducedDurationMs: 540,
    isWin: true,
  },
  tianhu: {
    type: 'tianhu',
    fxKind: 'climax',
    tier: 'climax',
    title: '天胡',
    subLabel: '起手成牌 · 气运登顶',
    durationMs: 2850,
    reducedDurationMs: 540,
    isWin: true,
  },
  dihu: {
    type: 'dihu',
    fxKind: 'climax',
    tier: 'climax',
    title: '地胡',
    subLabel: '首巡破局 · 一发定音',
    durationMs: 2800,
    reducedDurationMs: 540,
    isWin: true,
  },
  'discard-win': {
    type: 'discard-win',
    fxKind: 'climax',
    tier: 'climax',
    title: '胡',
    subLabel: '一击定音',
    durationMs: 2750,
    reducedDurationMs: 520,
    isWin: true,
  },
  'robbed-kong-win': {
    type: 'robbed-kong-win',
    fxKind: 'climax',
    tier: 'climax',
    title: '抢杠胡',
    subLabel: '截杠破势 · 翻倍绝杀',
    durationMs: 2850,
    reducedDurationMs: 540,
    isWin: true,
  },
  draw: {
    type: 'draw',
    fxKind: 'draw',
    tier: 'draw',
    title: '流 局',
    subLabel: '荒牌收局 · 听牌查叫',
    durationMs: 2050,
    reducedDurationMs: 480,
    isWin: false,
  },
}

export function resolveTableActionFxSpec(type: TableActionType): TableActionFxSpec {
  return TABLE_ACTION_FX_SPECS[type] ?? TABLE_ACTION_FX_SPECS['self-draw']
}
