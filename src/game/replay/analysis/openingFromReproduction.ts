import type { TileType } from '../../core/contracts/types'
import { TILE_META, TILE_TYPES } from '../../core/rules/tiles'

/**
 * 牌名 → 牌型。两种写法都认：牌码（如 `m1`/`east`）与中文显示名（如「一万」）。
 * 未知牌名直接抛错，不静默跳过。
 */
export function tileFromName(name: string): TileType {
  const code = TILE_TYPES.find(tile => tile === name)
  if (code) return code
  const byDisplay = TILE_TYPES.find(tile => TILE_META[tile]?.name === name)
  if (byDisplay) return byDisplay
  throw new Error(`未知牌名：${name}`)
}
