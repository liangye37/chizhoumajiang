import type { RoundResult } from '../../../game/core/contracts/gamePort'
import type { GamePlayer, TileType } from '../../../game/core/contracts/types'
import type { TableThemeName } from '../../../theme/themeIdentity'
import type { CharacterId } from '../../../game/llm/animeCharacters'
import { defaultAvatarForSeat } from '../../../game/core/presentation/avatar'

export type ShowcaseSchemeId = 'slash' | 'calligraphy' | 'vortex'

export type ShowcaseEventId =
  | 'peng'
  | 'facai'
  | 'paofeng'
  | 'gang-ming'
  | 'gang-rain'
  | 'dice-roll'
  | 'zimo'
  | 'paofeng-win'
  | 'caught-paofeng'
  | 'straight-kong'
  | 'dice-win'
  | 'tianhu'
  | 'dihu'
  | 'draw'
  | 'settlement'

export type ShowcaseTier = 'light' | 'medium' | 'climax' | 'draw' | 'settlement'

export interface ShowcaseSchemeMeta {
  id: ShowcaseSchemeId
  code: 'A' | 'B' | 'C'
  name: string
  subtitle: string
  summary: string
  tags: readonly string[]
  roleTag?: string
}

export const SHOWCASE_SCHEMES: readonly ShowcaseSchemeMeta[] = [
  {
    id: 'slash',
    code: 'A',
    name: '斜切横幅斩镜',
    subtitle: 'Slash Cut-In',
    summary: '斜切速度线横幅穿屏 + 电弧斩光顿帧 + 3D 飞牌尾迹与高速双环切割冲击',
    tags: ['街机切镜', '速度线', '顿帧斩击'],
    roleTag: '主选方案',
  },
  {
    id: 'calligraphy',
    code: 'B',
    name: '居中巨幅书法爆裂',
    subtitle: 'Calligraphy Impact',
    summary: '雀魂式巨幅笔锋大字重砸回弹 + 落款印章 + 墨浪/金箔多层涟漪爆发',
    tags: ['巨幅大字', '书法落印', '爆发余晖'],
    roleTag: '备用保留',
  },
  {
    id: 'vortex',
    code: 'C',
    name: '3D 强光柱粒子风暴',
    subtitle: 'Vortex Beacon Storm',
    summary: '三层螺旋冲天光柱 + 3D 倾斜星环与龙卷粒子风暴 + 紧凑浮动主标让位牌桌',
    tags: ['立体光柱', '星环风暴', '强空间纵深'],
    roleTag: '参考对照',
  },
] as const

export interface ShowcaseEventMeta {
  id: ShowcaseEventId
  label: string
  displayTitle: string
  subLabel: string
  sealChar: string
  tier: ShowcaseTier
  durationMs: number
  reducedDurationMs: number
  animeLeadMs: number
  winTile?: TileType
  sounds: readonly { file: string; delayMs: number; volume: number }[]
}

export const SHOWCASE_EVENTS: readonly ShowcaseEventMeta[] = [
  // 轻档
  {
    id: 'peng',
    label: '碰',
    displayTitle: '碰',
    subLabel: '刻子落成',
    sealChar: '碰',
    tier: 'light',
    durationMs: 680,
    reducedDurationMs: 320,
    animeLeadMs: 0,
    sounds: [{ file: 'peng.mp3', delayMs: 0, volume: 0.9 }],
  },
  {
    id: 'facai',
    label: '发财',
    displayTitle: '发财',
    subLabel: '亮财摸尾',
    sealChar: '财',
    tier: 'light',
    durationMs: 640,
    reducedDurationMs: 300,
    animeLeadMs: 0,
    sounds: [{ file: 'give.mp3', delayMs: 0, volume: 0.88 }],
  },
  // 中档
  {
    id: 'paofeng',
    label: '跑风（刮风）',
    displayTitle: '跑风',
    subLabel: '亮牌宣言 · 刮风',
    sealChar: '风',
    tier: 'medium',
    durationMs: 2150,
    reducedDurationMs: 540,
    animeLeadMs: 0,
    sounds: [{ file: 'sounds/mingang_windy.wav', delayMs: 0, volume: 0.8 }],
  },
  {
    id: 'gang-ming',
    label: '杠',
    displayTitle: '杠',
    subLabel: '光刃斩击 · 开杠',
    sealChar: '杠',
    tier: 'medium',
    durationMs: 1900,
    reducedDurationMs: 520,
    animeLeadMs: 0,
    sounds: [{ file: 'gang.mp3', delayMs: 0, volume: 0.94 }],
  },
  {
    id: 'gang-rain',
    label: '暗杠（下雨）',
    displayTitle: '暗杠',
    subLabel: '云雾急雨 · 下雨',
    sealChar: '雨',
    tier: 'medium',
    durationMs: 2150,
    reducedDurationMs: 560,
    animeLeadMs: 0,
    sounds: [
      { file: 'gang.mp3', delayMs: 0, volume: 0.92 },
      { file: 'sounds/angang_rainy.wav', delayMs: 110, volume: 0.76 },
    ],
  },
  {
    id: 'dice-roll',
    label: '掷色子',
    displayTitle: '掷色子',
    subLabel: '金光聚拢 · 开墩翻牌',
    sealChar: '骰',
    tier: 'medium',
    durationMs: 1900,
    reducedDurationMs: 500,
    animeLeadMs: 0,
    sounds: [{ file: 'dice.mp3', delayMs: 0, volume: 0.9 }],
  },
  // 最高档
  {
    id: 'zimo',
    label: '自摸',
    displayTitle: '自摸',
    subLabel: '池州麻将 · 翻钻自摸',
    sealChar: '摸',
    tier: 'climax',
    durationMs: 2750,
    reducedDurationMs: 520,
    animeLeadMs: 1050,
    winTile: 'm5',
    sounds: [
      { file: 'zimo.mp3', delayMs: 0, volume: 0.95 },
      { file: 'hu_effect_sound.mp3', delayMs: 160, volume: 0.78 },
    ],
  },
  {
    id: 'paofeng-win',
    label: '跑风成功',
    displayTitle: '跑风成功',
    subLabel: '顺风成胡 · 势不可挡',
    sealChar: '风',
    tier: 'climax',
    durationMs: 2800,
    reducedDurationMs: 540,
    animeLeadMs: 1050,
    winTile: 'east',
    sounds: [
      { file: 'zimo.mp3', delayMs: 0, volume: 0.95 },
      { file: 'hu_effect_sound.mp3', delayMs: 160, volume: 0.78 },
    ],
  },
  {
    id: 'caught-paofeng',
    label: '捉跑风',
    displayTitle: '捉跑风',
    subLabel: '精准截杀 · 捉风包赔',
    sealChar: '捉',
    tier: 'climax',
    durationMs: 2850,
    reducedDurationMs: 540,
    animeLeadMs: 1050,
    winTile: 'south',
    sounds: [
      { file: 'hu.mp3', delayMs: 0, volume: 0.95 },
      { file: 'chihushandian.ogg', delayMs: 90, volume: 0.74 },
      { file: 'hu_effect_sound.mp3', delayMs: 200, volume: 0.76 },
    ],
  },
  {
    id: 'straight-kong',
    label: '直杠',
    displayTitle: '直杠',
    subLabel: '直杠必胜 · 八倍高光',
    sealChar: '直',
    tier: 'climax',
    durationMs: 2850,
    reducedDurationMs: 540,
    animeLeadMs: 1050,
    winTile: 'm5',
    sounds: [
      { file: 'gang.mp3', delayMs: 0, volume: 0.94 },
      { file: 'hu_effect_sound.mp3', delayMs: 150, volume: 0.8 },
    ],
  },
  {
    id: 'dice-win',
    label: '掷色子（成胡）',
    displayTitle: '掷色子',
    subLabel: '带杠翻墩 · 四倍成胡',
    sealChar: '骰',
    tier: 'climax',
    durationMs: 2800,
    reducedDurationMs: 540,
    animeLeadMs: 1050,
    winTile: 'p9',
    sounds: [
      { file: 'dice.mp3', delayMs: 0, volume: 0.92 },
      { file: 'hu_effect_sound.mp3', delayMs: 160, volume: 0.8 },
    ],
  },
  {
    id: 'tianhu',
    label: '天胡',
    displayTitle: '天胡',
    subLabel: '起手成牌 · 气运登顶',
    sealChar: '天',
    tier: 'climax',
    durationMs: 2850,
    reducedDurationMs: 540,
    animeLeadMs: 1050,
    winTile: 'red',
    sounds: [
      { file: 'zimo.mp3', delayMs: 0, volume: 0.95 },
      { file: 'hu_effect_sound.mp3', delayMs: 160, volume: 0.82 },
    ],
  },
  {
    id: 'dihu',
    label: '地胡',
    displayTitle: '地胡',
    subLabel: '首巡破局 · 一发定音',
    sealChar: '地',
    tier: 'climax',
    durationMs: 2800,
    reducedDurationMs: 540,
    animeLeadMs: 1050,
    winTile: 'green',
    sounds: [
      { file: 'hu.mp3', delayMs: 0, volume: 0.95 },
      { file: 'hu_effect_sound.mp3', delayMs: 160, volume: 0.8 },
    ],
  },
  // 收尾
  {
    id: 'draw',
    label: '流局',
    displayTitle: '流 局',
    subLabel: '荒牌收局 · 听牌查叫',
    sealChar: '荒',
    tier: 'draw',
    durationMs: 2050,
    reducedDurationMs: 480,
    animeLeadMs: 0,
    sounds: [{ file: 'didu.ogg', delayMs: 40, volume: 0.65 }],
  },
  {
    id: 'settlement',
    label: '结算入场',
    displayTitle: '本局结算',
    subLabel: '分层入场 · 倍数跳动',
    sealChar: '结',
    tier: 'settlement',
    durationMs: 2200,
    reducedDurationMs: 420,
    animeLeadMs: 0,
    sounds: [{ file: 'hufangmj.ogg', delayMs: 80, volume: 0.65 }],
  },
] as const

export function getShowcaseEvent(id: ShowcaseEventId): ShowcaseEventMeta {
  return (
    SHOWCASE_EVENTS.find((item) => item.id === id)
    ?? SHOWCASE_EVENTS.find((item) => item.id === 'zimo')!
  )
}

export interface ShowcaseThemeVisual {
  id: TableThemeName
  label: string
  motifTag: string
  /** 2D CSS 色板 */
  primary: string
  secondary: string
  accent: string
  deepBg: string
  bannerStart: string
  bannerEnd: string
  textGradient: string
  strokeColor: string
  sealBg: string
  sealText: string
  vignetteRgba: string
  glowRgba: string
  slashBeamColor: string
  fontFamily: string
  /** 3D 粒子与光效色板 */
  beamCoreHex: number
  beamGlowHex: number
  ringInnerHex: number
  ringOuterHex: number
  sparkHexes: readonly number[]
  weatherWindTint: number
  weatherRainTint: number
  radarRings?: boolean
  toneMapped: boolean
}

export const SHOWCASE_THEME_VISUALS: Record<TableThemeName, ShowcaseThemeVisual> = {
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
    sealBg: '#a62c22',
    sealText: '#fff3d6',
    vignetteRgba: 'rgba(3, 14, 10, 0.72)',
    glowRgba: 'rgba(247, 216, 124, 0.72)',
    slashBeamColor: '#ffe79c',
    fontFamily: '"Noto Serif SC", "Songti SC", "STSong", Georgia, serif',
    beamCoreHex: 0xfff0b8,
    beamGlowHex: 0x45c884,
    ringInnerHex: 0xffe48f,
    ringOuterHex: 0x3ec27d,
    sparkHexes: [0xfff2c2, 0xe8c15d, 0x62df9c, 0xd49c36],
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
    sealBg: '#e24a2b',
    sealText: '#fff9e6',
    vignetteRgba: 'rgba(10, 32, 42, 0.66)',
    glowRgba: 'rgba(255, 206, 86, 0.78)',
    slashBeamColor: '#ffe97a',
    fontFamily: '"PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei", sans-serif',
    beamCoreHex: 0xffe566,
    beamGlowHex: 0xff7b47,
    ringInnerHex: 0xffe066,
    ringOuterHex: 0x52dce8,
    sparkHexes: [0xffe159, 0xff7847, 0x56dff0, 0xfff8e1],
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
    sealBg: '#b82519',
    sealText: '#ffecc2',
    vignetteRgba: 'rgba(20, 6, 4, 0.74)',
    glowRgba: 'rgba(255, 190, 92, 0.74)',
    slashBeamColor: '#ffcb74',
    fontFamily: '"Noto Serif SC", "Kaiti SC", "STKaiti", Georgia, serif',
    beamCoreHex: 0xffd782,
    beamGlowHex: 0xd94b2e,
    ringInnerHex: 0xffd47a,
    ringOuterHex: 0xe65c3a,
    sparkHexes: [0xffd87c, 0xeb5a38, 0xfff1d0, 0xd49238],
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
    sealBg: '#2b49d8',
    sealText: '#d9f8ff',
    vignetteRgba: 'rgba(3, 8, 26, 0.74)',
    glowRgba: 'rgba(116, 234, 255, 0.76)',
    slashBeamColor: '#8ef2ff',
    fontFamily: '"HarmonyOS Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif',
    beamCoreHex: 0xbef5ff,
    beamGlowHex: 0x5c7eff,
    ringInnerHex: 0x8ef2ff,
    ringOuterHex: 0x8d7aff,
    sparkHexes: [0xbef5ff, 0x529dff, 0xa188ff, 0xf2fcff],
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
    sealBg: '#f04f8a',
    sealText: '#ffffff',
    vignetteRgba: 'rgba(18, 10, 32, 0.66)',
    glowRgba: 'rgba(255, 134, 184, 0.76)',
    slashBeamColor: '#76eeff',
    fontFamily: '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif',
    beamCoreHex: 0x66eaff,
    beamGlowHex: 0xff7eb3,
    ringInnerHex: 0x76eeff,
    ringOuterHex: 0xff84b8,
    sparkHexes: [0xff94c2, 0x6ee8ff, 0xffe58c, 0xffffff],
    weatherWindTint: 0xffe49e,
    weatherRainTint: 0x7ceaff,
    toneMapped: false,
  },
}

export const SHOWCASE_SEAT_LABELS = ['本家（南）', '下家（东）', '对家（北）', '上家（西）'] as const
export const SHOWCASE_SEAT_POSITIONS = ['bottom', 'right', 'top', 'left'] as const

const SHOWCASE_CHARACTERS: readonly CharacterId[] = ['deepseek', 'claude', 'qwen', 'gemini']

export function createShowcasePlayers(): GamePlayer[] {
  return [
    {
      name: '你（本家）',
      avatar: defaultAvatarForSeat(0),
      characterId: SHOWCASE_CHARACTERS[0],
      playerKind: 'human',
      score: 1280,
      seat: 0,
      hand: ['m2', 'm3', 'm4', 'm5', 'm5', 'p3', 'p4', 'p5', 's6', 's7', 's8', 'red', 'red'],
      discards: ['east', 'p1', 's9', 'm9', 'north', 'p2'],
      melds: [
        { type: 'peng', tile: 'p8', tiles: ['p8', 'p8', 'p8'], from: 1 },
      ],
      redCount: 2,
      drawnTileIndex: 12,
    },
    {
      name: '清风 · Claude',
      avatar: defaultAvatarForSeat(1),
      characterId: SHOWCASE_CHARACTERS[1],
      playerKind: 'llm',
      isLlm: true,
      score: 940,
      seat: 1,
      hand: ['m1', 'm2', 'm3', 'p2', 'p3', 'p4', 's2', 's3', 's4', 's5', 's5', 'west', 'west'],
      discards: ['south', 'm8', 'p9', 's1', 'm1'],
      melds: [
        { type: 'gang', tile: 's3', tiles: ['s3', 's3', 's3', 's3'], from: 2 },
      ],
      redCount: 0,
      drawnTileIndex: -1,
    },
    {
      name: '千问 · Qwen',
      avatar: defaultAvatarForSeat(2),
      characterId: SHOWCASE_CHARACTERS[2],
      playerKind: 'llm',
      isLlm: true,
      score: 1060,
      seat: 2,
      hand: ['m6', 'm7', 'm8', 'p5', 'p6', 'p7', 's1', 's2', 's3', 's9', 's9', 'east', 'east'],
      discards: ['west', 's8', 'm2', 'p7', 'north', 'p1'],
      melds: [],
      redCount: 1,
      drawnTileIndex: -1,
    },
    {
      name: '星轨 · Gemini',
      avatar: defaultAvatarForSeat(3),
      characterId: SHOWCASE_CHARACTERS[3],
      playerKind: 'llm',
      isLlm: true,
      score: 720,
      seat: 3,
      hand: ['m3', 'm4', 'm5', 'p6', 'p7', 'p8', 's4', 's5', 's6', 'm9', 'm9', 'south', 'south'],
      discards: ['m1', 'p3', 's7', 'east', 'p8'],
      melds: [
        { type: 'chi', tile: 'm7', tiles: ['m6', 'm7', 'm8'], from: 2 },
      ],
      redCount: 0,
      drawnTileIndex: -1,
    },
  ]
}

export function createShowcaseWall(): TileType[] {
  const pool: TileType[] = [
    'm1', 'm4', 'm7', 'p2', 'p6', 'p9', 's3', 's7', 'east', 'south', 'west', 'north',
    'm2', 'm5', 'm8', 'p3', 'p7', 's1', 's4', 's8', 'red', 'green', 'white', 'm6',
  ]
  const wall: TileType[] = []
  for (let i = 0; i < 64; i += 1) {
    wall.push(pool[i % pool.length])
  }
  return wall
}

const SHOWCASE_WIN_TYPE_MAP: Partial<
  Record<ShowcaseEventId, { winType: NonNullable<RoundResult['winType']>; label: string; mult: number }>
> = {
  'paofeng-win': { winType: 'paofeng', label: '跑风成功', mult: 4 },
  'caught-paofeng': { winType: 'caught-paofeng', label: '捉跑风', mult: 4 },
  'straight-kong': { winType: 'straight-kong', label: '直杠', mult: 8 },
  'dice-win': { winType: 'dice-kong', label: '掷色子', mult: 4 },
  tianhu: { winType: 'tianhu', label: '天胡', mult: 8 },
  dihu: { winType: 'dihu', label: '地胡', mult: 8 },
  zimo: { winType: 'self-draw', label: '自摸', mult: 2 },
}

export function createShowcaseSettlementResult(winnerSeat: number, eventId: ShowcaseEventId): RoundResult {
  const players = createShowcasePlayers()
  const isDraw = eventId === 'draw'
  const mapped = SHOWCASE_WIN_TYPE_MAP[eventId] ?? { winType: 'self-draw' as const, label: '自摸', mult: 2 }
  const winType = mapped.winType
  const winTile: TileType = getShowcaseEvent(eventId).winTile ?? 'm5'

  if (isDraw) {
    return {
      presentationKey: `showcase-draw-${Date.now()}`,
      draw: true,
      roundLabel: '第 6 局 · 无限局',
      tenpai: [0, 2],
      scoreChanges: players.map((p, idx) => ({
        playerIndex: idx,
        name: p.name,
        avatar: p.avatar,
        characterId: p.characterId,
        playerKind: p.playerKind,
        isLlm: p.isLlm,
        score: p.score,
        delta: 0,
        rank: idx + 1,
      })),
    }
  }

  const totalMultiplier = mapped.mult * 4
  const points = 60 * mapped.mult
  const totalWon = points * 3

  return {
    presentationKey: `showcase-${eventId}-${winnerSeat}-${Date.now()}`,
    draw: false,
    winnerIndex: winnerSeat,
    winner: players[winnerSeat]?.name ?? '本家',
    roundLabel: '第 6 局 · 无限局',
    winType,
    winTile,
    paofengSuccess: eventId === 'paofeng-win',
    caughtPaofengSeat: eventId === 'caught-paofeng' ? (winnerSeat + 1) % 4 : undefined,
    straightKongWin: eventId === 'straight-kong',
    diceKongWin: eventId === 'dice-win',
    multiplier: mapped.mult * 2,
    totalMultiplier,
    points,
    totalWon,
    horses: ['m5', 'p9', 's1', 'red'],
    hits: 2,
    details: [
      { label: mapped.label, multiplier: mapped.mult },
      { label: '翻钻成胡', multiplier: 2 },
      { label: '牌桌加倍', multiplier: 2 },
      { label: '红中加分', points: 40 },
    ],
    scoreChanges: players.map((p, idx) => {
      const isWinner = idx === winnerSeat
      const delta = isWinner ? totalWon : -points
      return {
        playerIndex: idx,
        name: p.name,
        avatar: p.avatar,
        characterId: p.characterId,
        playerKind: p.playerKind,
        isLlm: p.isLlm,
        score: p.score + delta,
        delta,
        rank: isWinner ? 1 : idx < winnerSeat ? idx + 2 : idx + 1,
      }
    }).sort((a, b) => b.score - a.score).map((entry, rankIdx) => ({ ...entry, rank: rankIdx + 1 })),
  }
}
