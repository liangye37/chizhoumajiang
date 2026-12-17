import { isTableThemeName, type TableThemeName } from '../../../theme/themeIdentity'

export type WinEffectParticleShape = 'diamond' | 'confetti' | 'square' | 'star-shard'

export interface WinEffectVisualPreset {
  id: TableThemeName
  /** 信标内芯主色（同时兼容旧版 options.visual.color）。 */
  color: number
  /** 信标外层光晕色。 */
  glowColor: number
  /** 牌面聚焦光晕中心/过渡/外沿色。 */
  flareCoreColor: string
  flareMidColor: string
  flareOuterColor: string
  /** 12 道星芒中心色与射线循环色板。 */
  starburstCoreColor: string
  starburstRayColors: readonly [string, string, ...string[]]
  /** 桌面内外双层冲击波着色与纹理色标。 */
  shockwaveInnerColor: number
  shockwaveOuterColor: number
  shockwaveStops: {
    inner: string
    peak: string
    outer: string
  }
  /** 科技主题雷达刻度环开关。 */
  shockwaveRadar?: boolean
  /** 3D 爆发粒子色板、几何形态、数量、速度与重力。 */
  sparks: readonly number[]
  shape: WinEffectParticleShape
  particleCount: number
  particleSpeed: number
  particleGravity: number
  /** 光束几何与亮度曲线参数。 */
  beamHeight: number
  beamRadius: number
  beamCoreOpacity: number
  beamGlowOpacity: number
  intensity: number
  starburstScale: number
  /** 爆发期曝光微提与镜头微震权重（克制平滑，无高频闪烁）。 */
  exposureBoost: number
  shakeScale: number
  /** 二次元使用 toneMapped: false 保持纯正清亮赛璐璐发色。 */
  toneMapped: boolean
}

export const WIN_EFFECT_VISUAL_PRESETS: Record<TableThemeName, WinEffectVisualPreset> = {
  // 默认墨玉：庄重凌厉的玉光鎏金迸发
  jade: {
    id: 'jade',
    color: 0xfff0b8,
    glowColor: 0xd4af4c,
    flareCoreColor: 'rgba(255,252,232,1)',
    flareMidColor: 'rgba(242,208,112,.92)',
    flareOuterColor: 'rgba(48,158,96,0)',
    starburstCoreColor: 'rgba(255,248,214,1)',
    starburstRayColors: [
      'rgba(255,232,148,.96)',
      'rgba(126,214,158,.86)',
    ],
    shockwaveInnerColor: 0xffe99c,
    shockwaveOuterColor: 0x3db876,
    shockwaveStops: {
      inner: 'rgba(61,184,118,.34)',
      peak: 'rgba(255,244,196,.96)',
      outer: 'rgba(42,148,88,.54)',
    },
    sparks: [0xfff0b8, 0xe5c26c, 0x76d69a, 0xd4af4c],
    shape: 'diamond',
    particleCount: 28,
    particleSpeed: 1.0,
    particleGravity: 1.4,
    beamHeight: 8.6,
    beamRadius: 0.055,
    beamCoreOpacity: 0.86,
    beamGlowOpacity: 0.42,
    intensity: 1.04,
    starburstScale: 3.35,
    exposureBoost: 0.38,
    shakeScale: 0.95,
    toneMapped: true,
  },

  // 欢乐麻将：喜庆明快的商业彩带欢腾感
  happyMahjong: {
    id: 'happyMahjong',
    color: 0xffe166,
    glowColor: 0xff8c52,
    flareCoreColor: 'rgba(255,253,234,1)',
    flareMidColor: 'rgba(255,212,92,.94)',
    flareOuterColor: 'rgba(255,140,82,0)',
    starburstCoreColor: 'rgba(255,249,214,1)',
    starburstRayColors: [
      'rgba(255,225,102,.96)',
      'rgba(255,140,82,.92)',
      'rgba(92,214,228,.88)',
    ],
    shockwaveInnerColor: 0xffe166,
    shockwaveOuterColor: 0x5ad4e6,
    shockwaveStops: {
      inner: 'rgba(255,156,92,.36)',
      peak: 'rgba(255,248,205,.96)',
      outer: 'rgba(84,210,224,.56)',
    },
    sparks: [0xffe166, 0xff8552, 0x56d8e8, 0xfff8e6],
    shape: 'confetti',
    particleCount: 34,
    particleSpeed: 1.15,
    particleGravity: 1.75,
    beamHeight: 8.2,
    beamRadius: 0.058,
    beamCoreOpacity: 0.88,
    beamGlowOpacity: 0.46,
    intensity: 1.08,
    starburstScale: 3.5,
    exposureBoost: 0.36,
    shakeScale: 1.0,
    toneMapped: true,
  },

  // 红木金丝：厚重华丽的朱漆金焰仪式感
  rosewood: {
    id: 'rosewood',
    color: 0xffd47a,
    glowColor: 0xd94f34,
    flareCoreColor: 'rgba(255,246,216,1)',
    flareMidColor: 'rgba(255,196,98,.94)',
    flareOuterColor: 'rgba(217,79,52,0)',
    starburstCoreColor: 'rgba(255,242,202,1)',
    starburstRayColors: [
      'rgba(255,212,122,.96)',
      'rgba(232,92,62,.92)',
    ],
    shockwaveInnerColor: 0xffd47a,
    shockwaveOuterColor: 0xd95638,
    shockwaveStops: {
      inner: 'rgba(224,96,58,.36)',
      peak: 'rgba(255,236,184,.96)',
      outer: 'rgba(214,142,58,.58)',
    },
    sparks: [0xffd47a, 0xe85a3c, 0xfff1d2, 0xd89c42],
    shape: 'diamond',
    particleCount: 30,
    particleSpeed: 1.05,
    particleGravity: 1.35,
    beamHeight: 8.8,
    beamRadius: 0.056,
    beamCoreOpacity: 0.88,
    beamGlowOpacity: 0.48,
    intensity: 1.06,
    starburstScale: 3.45,
    exposureBoost: 0.4,
    shakeScale: 1.05,
    toneMapped: true,
  },

  // 大模型专属：锐利高速的数据超新星爆发
  llm: {
    id: 'llm',
    color: 0xb8f4ff,
    glowColor: 0x4d8cff,
    flareCoreColor: 'rgba(240,252,255,1)',
    flareMidColor: 'rgba(130,224,255,.94)',
    flareOuterColor: 'rgba(116,96,245,0)',
    starburstCoreColor: 'rgba(230,252,255,1)',
    starburstRayColors: [
      'rgba(154,240,255,.96)',
      'rgba(154,138,248,.92)',
    ],
    shockwaveInnerColor: 0x9beeff,
    shockwaveOuterColor: 0x7c78ff,
    shockwaveStops: {
      inner: 'rgba(77,140,255,.34)',
      peak: 'rgba(218,248,255,.98)',
      outer: 'rgba(146,122,255,.56)',
    },
    shockwaveRadar: true,
    sparks: [0xb8f4ff, 0x4d8cff, 0x9e8cff, 0xeef9ff],
    shape: 'square',
    particleCount: 34,
    particleSpeed: 1.2,
    particleGravity: 0.85,
    beamHeight: 9.2,
    beamRadius: 0.052,
    beamCoreOpacity: 0.9,
    beamGlowOpacity: 0.5,
    intensity: 1.1,
    starburstScale: 3.55,
    exposureBoost: 0.42,
    shakeScale: 1.05,
    toneMapped: true,
  },

  // 大模型二次元：衔接 2s 角色立绘后的清透高潮收束
  llmAnime: {
    id: 'llmAnime',
    color: 0x5ce4ff,
    glowColor: 0xff8cb8,
    flareCoreColor: 'rgba(255,255,255,1)',
    flareMidColor: 'rgba(255,148,190,.95)',
    flareOuterColor: 'rgba(92,228,255,0)',
    starburstCoreColor: 'rgba(255,255,255,1)',
    starburstRayColors: [
      'rgba(255,164,202,.96)',
      'rgba(142,236,255,.96)',
    ],
    shockwaveInnerColor: 0x7ceaff,
    shockwaveOuterColor: 0xff8cb8,
    shockwaveStops: {
      inner: 'rgba(104,228,255,.36)',
      peak: 'rgba(255,240,248,.98)',
      outer: 'rgba(255,126,182,.56)',
    },
    sparks: [0xff9cc4, 0x6ee4ff, 0xffe49e, 0xffffff],
    shape: 'star-shard',
    particleCount: 28,
    particleSpeed: 1.08,
    particleGravity: 1.15,
    beamHeight: 8.5,
    beamRadius: 0.054,
    beamCoreOpacity: 0.92,
    beamGlowOpacity: 0.6,
    intensity: 1.02,
    starburstScale: 3.35,
    exposureBoost: 0.34,
    shakeScale: 0.85,
    toneMapped: false,
  },
}

/** 按牌桌主题名解析 3D 胡牌特效预设；未知主题回退默认墨玉。 */
export function winEffectVisualPreset(name: string | null | undefined): WinEffectVisualPreset {
  return isTableThemeName(name) ? WIN_EFFECT_VISUAL_PRESETS[name] : WIN_EFFECT_VISUAL_PRESETS.jade
}
