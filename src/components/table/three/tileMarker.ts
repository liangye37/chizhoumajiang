import type { TileType } from '../../../game/core/contracts/types'

export type TileMarker = 'joker' | 'wildcard' | false
export type TileFaceMarker = 'joker' | 'wildcard' | 'zhong'

export interface TileMarkerVisual {
  label: '钻' | '替' | '中'
  badgeStops: readonly [string, string, string]
  badgeShadow: string
  badgeEdge: string
  haloOuter: string
  haloCore: string
  rimStroke: string
}

const TILE_MARKER_VISUALS: Readonly<Record<TileFaceMarker, TileMarkerVisual>> = {
  // 真钻：高显色鎏金柔雾光晕 + 鎏金角标
  joker: {
    label: '钻',
    badgeStops: ['#e8bc4a', '#c8901e', '#94620d'],
    badgeShadow: 'rgba(62, 34, 4, .36)',
    badgeEdge: 'rgba(255, 244, 204, .88)',
    haloOuter: 'rgba(248, 190, 42, .22)',
    haloCore: 'rgba(255, 212, 74, .34)',
    rimStroke: 'rgba(245, 184, 38, .42)',
  },
  // 替身牌（如未替面的红中）：高显色翠玉青柔雾光晕 + 玉青角标
  wildcard: {
    label: '替',
    badgeStops: ['#38c2ae', '#199686', '#0f6b60'],
    badgeShadow: 'rgba(8, 52, 46, .36)',
    badgeEdge: 'rgba(212, 255, 248, .88)',
    haloOuter: 'rgba(26, 206, 182, .20)',
    haloCore: 'rgba(64, 236, 212, .32)',
    rimStroke: 'rgba(28, 196, 174, .40)',
  },
  // 听牌替面后的红中：高显色鲜朱砂柔雾光晕 + 朱砂角标
  zhong: {
    label: '中',
    badgeStops: ['#e86658', '#c23e34', '#8f221b'],
    badgeShadow: 'rgba(68, 16, 12, .36)',
    badgeEdge: 'rgba(255, 228, 224, .88)',
    haloOuter: 'rgba(238, 76, 62, .20)',
    haloCore: 'rgba(255, 110, 96, .32)',
    rimStroke: 'rgba(232, 74, 62, .40)',
  },
}

export function tileMarkerVisualFor(marker: TileFaceMarker): TileMarkerVisual {
  return TILE_MARKER_VISUALS[marker]
}

/**
 * Resolve the displayed marker for a face-up tile.
 * - jokerTiles（钻牌，含白板被翻为钻牌时）→ 'joker'（钻）
 * - wildcardTiles（替身牌，如红中）→ 'wildcard'（替）
 */
export function tileMarkerFor(
  tile: TileType,
  jokerTiles: readonly TileType[] = [],
  wildcardTiles: readonly TileType[] = [],
): TileMarker {
  if (jokerTiles.includes(tile)) return 'joker'
  if (wildcardTiles.includes(tile)) return 'wildcard'
  return false
}
