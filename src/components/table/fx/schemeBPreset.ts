import type { TableThemeName } from '../../../theme/themeIdentity'

/**
 * 线上默认生效的牌桌动效方案标识。
 *
 * 当前生产牌桌固定运行方案 A（`slash` · 斜切横幅斩镜）；
 * 本文件仅作为方案 B（`calligraphy` · 居中巨幅书法爆裂）的休眠预设模块留存，
 * 未经明确启用决策不得被 `TableActionCue.vue` 或 `MahjongTable3D.vue` 直接接入。
 */
export const ACTIVE_LIVE_FX_SCHEME = 'slash' as const

export type DormantFxSchemeId = 'calligraphy'

export interface SchemeBThemeTokens {
  id: TableThemeName
  /** 书法大字渐变色 */
  titleGradient: string
  /** 笔锋描边色 */
  strokeColor: string
  /** 落款朱印底色与字色 */
  sealBg: string
  sealText: string
  /** 墨浪/金箔刷底主色 */
  brushColor: string
  /** 居中光晕色 */
  auraRgba: string
  /** 双涟漪主/次色 */
  ringPrimary: string
  ringSecondary: string
  /** 2D 墨点/金箔飞溅色板 */
  inkPalette: readonly string[]
  fontFamily: string
}

export interface SchemeBPresetConfig {
  readonly id: DormantFxSchemeId
  readonly code: 'B'
  readonly name: string
  readonly subtitle: string
  readonly summary: string
  readonly dormant: true
  readonly activeInLiveGame: false
  readonly brushStrokePath: string
  readonly brushViewBox: string
  readonly timing: {
    readonly climaxDurationMs: number
    readonly slamDurationMs: number
    readonly brushWipeDurationMs: number
    readonly sealDelayMs: number
    readonly sealDurationMs: number
    readonly ribbonDelayMs: number
    readonly ringPrimaryDelayMs: number
    readonly ringSecondaryDelayMs: number
    readonly reducedDurationMs: number
  }
  readonly canvasInk: {
    readonly climaxBaseCount: number
    readonly mediumBaseCount: number
    readonly mobileScale: number
    readonly reducedScale: number
  }
  readonly themes: Readonly<Record<TableThemeName, SchemeBThemeTokens>>
}

/**
 * 方案 B · 居中巨幅书法爆裂（Calligraphy Impact）休眠预设。
 * 保留完整的五主题视觉令牌、笔锋矢量路径与节拍配置，供后续按需启用。
 */
export const SCHEME_B_CALLIGRAPHY_PRESET: SchemeBPresetConfig = {
  id: 'calligraphy',
  code: 'B',
  name: '居中巨幅书法爆裂',
  subtitle: 'Calligraphy Impact',
  summary: '居中巨幅笔锋大字重砸回弹 + 落款印章 + 墨浪/金箔多层涟漪爆发（当前休眠保留）',
  dormant: true,
  activeInLiveGame: false,
  brushStrokePath:
    'M28,96 C115,34 275,26 420,58 C515,78 585,62 618,46 C586,98 486,128 356,126 C215,124 98,136 28,96 Z',
  brushViewBox: '0 0 640 160',
  timing: {
    climaxDurationMs: 2650,
    slamDurationMs: 680,
    brushWipeDurationMs: 540,
    sealDelayMs: 260,
    sealDurationMs: 420,
    ribbonDelayMs: 240,
    ringPrimaryDelayMs: 120,
    ringSecondaryDelayMs: 220,
    reducedDurationMs: 520,
  },
  canvasInk: {
    climaxBaseCount: 64,
    mediumBaseCount: 34,
    mobileScale: 0.55,
    reducedScale: 0.2,
  },
  themes: {
    jade: {
      id: 'jade',
      titleGradient: 'linear-gradient(180deg, #fffef4 0%, #ffe694 46%, #cc942e 100%)',
      strokeColor: '#05160e',
      sealBg: '#a62c22',
      sealText: '#fff3d6',
      brushColor: '#061a12',
      auraRgba: 'rgba(247, 216, 124, 0.72)',
      ringPrimary: '#f7d87c',
      ringSecondary: '#52d694',
      inkPalette: ['#061a12', '#f7d87c', '#52d694', '#fff5d1'],
      fontFamily: '"Noto Serif SC", "Songti SC", "STSong", Georgia, serif',
    },
    happyMahjong: {
      id: 'happyMahjong',
      titleGradient: 'linear-gradient(180deg, #ffffff 0%, #fff0a8 48%, #ffbe3b 100%)',
      strokeColor: '#661d12',
      sealBg: '#e24a2b',
      sealText: '#fff9e6',
      brushColor: '#0d3642',
      auraRgba: 'rgba(255, 206, 86, 0.78)',
      ringPrimary: '#ffe159',
      ringSecondary: '#ff7847',
      inkPalette: ['#0d3642', '#ffe159', '#ff7847', '#5ce4f2'],
      fontFamily: '"PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei", sans-serif',
    },
    rosewood: {
      id: 'rosewood',
      titleGradient: 'linear-gradient(180deg, #fff9e8 0%, #ffd984 50%, #cc7424 100%)',
      strokeColor: '#2a0905',
      sealBg: '#b82519',
      sealText: '#ffecc2',
      brushColor: '#240b06',
      auraRgba: 'rgba(255, 190, 92, 0.74)',
      ringPrimary: '#ffd278',
      ringSecondary: '#e55436',
      inkPalette: ['#240b06', '#ffd278', '#e55436', '#fff0cc'],
      fontFamily: '"Noto Serif SC", "Kaiti SC", "STKaiti", Georgia, serif',
    },
    llm: {
      id: 'llm',
      titleGradient: 'linear-gradient(180deg, #f5feff 0%, #98f0ff 52%, #5c8dff 100%)',
      strokeColor: '#050b1f',
      sealBg: '#2b49d8',
      sealText: '#d9f8ff',
      brushColor: '#060d24',
      auraRgba: 'rgba(116, 234, 255, 0.76)',
      ringPrimary: '#7ef0ff',
      ringSecondary: '#8f7cff',
      inkPalette: ['#060d24', '#7ef0ff', '#8f7cff', '#e6fbff'],
      fontFamily: '"HarmonyOS Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif',
    },
    llmAnime: {
      id: 'llmAnime',
      titleGradient: 'linear-gradient(180deg, #ffffff 0%, #fff1a6 46%, #ff8cb8 100%)',
      strokeColor: '#261722',
      sealBg: '#f04f8a',
      sealText: '#ffffff',
      brushColor: '#1c122e',
      auraRgba: 'rgba(255, 134, 184, 0.76)',
      ringPrimary: '#ffe57f',
      ringSecondary: '#ff7eb3',
      inkPalette: ['#1c122e', '#ffe57f', '#ff7eb3', '#63e8ff'],
      fontFamily: '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif',
    },
  },
} as const

export function resolveSchemeBThemeTokens(themeName: TableThemeName): SchemeBThemeTokens {
  return SCHEME_B_CALLIGRAPHY_PRESET.themes[themeName] ?? SCHEME_B_CALLIGRAPHY_PRESET.themes.jade
}
