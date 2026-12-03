import { describe, expect, it } from 'vitest'
import type { TileType } from '../../core/contracts/types'
import { computeJokers } from './lotusRules'
import {
  buildDrawOrderWall,
  buildDrawOrderWallSlots,
  buildLotusWall,
  buildRingWall,
  countRemainingPhysicalStacks,
  DEAD_WALL_STACKS,
  isLotusWallExhausted,
  removeFlipStack,
  resolveFlip,
  resolveOpeningFromDice,
  resolveOpeningStack,
  seatSegmentStart,
  takeLotusSlotTailTile,
  takeLotusTailTile,
  wallBreakIndexForOpeningStack,
} from './lotusWall'

describe('莲花麻将开局分步构造（立牌山 → 翻精 → 开门）', () => {
  it('立起的牌山为 136 张环序', () => {
    const ring = buildRingWall(() => 0)
    expect(ring).toHaveLength(136)
  })
  it('移出翻精指示牌后剩 135 张（底张保留在牌墙中可摸）', () => {
    const ring = buildRingWall(() => 0)
    const { flipSeat, flipStack, flipTile, flipBottomTile } = resolveFlip(ring, 0, [1, 1])
    expect(flipSeat).toBe(1)
    expect(flipStack).toBe(66)
    const wall = removeFlipStack(ring, flipStack)
    expect(wall).toHaveLength(135)
    expect(wall[flipStack * 2]).toBe(flipBottomTile)
    expect(flipTile).toBe(ring[flipStack * 2])
  })
  it('分步结果与一次性 buildLotusWall 一致', () => {
    const ring = buildRingWall(() => 0)
    const { flipStack, flipTile, jokers } = resolveFlip(ring, 1, [4, 4])
    const openingStack = resolveOpeningFromDice(1, [4, 4])
    const wall = buildDrawOrderWall(ring, openingStack, flipStack)
    const combined = buildLotusWall({ dealer: 1, dice: [2, 3], secondDice: [4, 4], random: () => 0 })
    expect(wall).toEqual(combined.wall)
    expect(flipTile).toBe(combined.flipTile)
    expect(jokers).toEqual(combined.jokers)
    expect(openingStack).toBe(combined.openingStack)
    expect(wallBreakIndexForOpeningStack(openingStack, flipStack)).toBe(combined.wallBreakIndex)
  })

  it('第二次骰子从翻精墩向后数 T+1 墩，而不是 T 墩', () => {
    expect(resolveOpeningStack(10, [1, 1])).toBe(13)
    expect(resolveOpeningStack(66, [6, 6])).toBe(11)
  })
  it('杠后从当前尾墙先补摸顶层，再摸同墩底层', () => {
    const ring = Array.from({ length: 136 }, (_, index) => `m${index}` as TileType)
    const wall = buildDrawOrderWall(ring, 0, 10)
    expect(takeLotusTailTile(wall, 0)).toBe(ring[67 * 2])
    expect(takeLotusTailTile(wall, 0)).toBe(ring[67 * 2 + 1])
    expect(takeLotusTailTile(wall, 0)).toBe(ring[66 * 2])
    expect(takeLotusTailTile(wall, 0)).toBe(ring[66 * 2 + 1])
  })
  it('不保留王牌，牌头与杠尾合计可摸完全部 135 张（含钻牌底张）', () => {
    const ring = Array.from({ length: 136 }, (_, index) => `m${index}` as TileType)
    const wall = buildDrawOrderWall(ring, 0, 10)
    let headDrawn = 0
    expect(takeLotusTailTile(wall, headDrawn)).not.toBeNull()
    while (wall.length) {
      wall.shift()
      headDrawn += 1
    }
    expect(headDrawn + 1).toBe(135)
    expect(takeLotusTailTile(wall, headDrawn)).toBeNull()
  })
})

describe('莲花麻将牌墙构造', () => {
  it('座位段起始墩', () => {
    expect(seatSegmentStart(0)).toBe(0)
    expect(seatSegmentStart(1)).toBe(51)
    expect(seatSegmentStart(2)).toBe(34)
    expect(seatSegmentStart(3)).toBe(17)
  })

  it('二次骰子小点数从下家左起跳过 M 墩翻下一墩，点数和从投骰者右起保留 T 墩开门', () => {
    // dealer=0, secondDice=[4,5]: M=4 → 下家(seat 1, 51..67)左起跳过4墩翻下一墩 = 51+(16-4) = 63
    // T=9 → seat 0(0..16)右起保留9墩，从 stack 9 开门，wallBreakIndex = 18
    const result = buildLotusWall({ dealer: 0, dice: [2, 3], secondDice: [4, 5], random: () => 0 })
    expect(result.flipStack).toBe(63)
    expect(result.openingStack).toBe(9)
    expect(result.wallBreakIndex).toBe(18)
  })

  it('翻钻按投骰者下家定位（dealer=2 时下家为 seat 3）', () => {
    // dealer=2, secondDice=[1,6]: M=1 → 下家(seat 3, 17..33)左起跳过1墩翻下一墩 = 17+(16-1) = 32
    // T=7 → seat 2(34..50)右起保留7墩，从 stack 34+7 = 41 开门
    const result = buildLotusWall({ dealer: 2, dice: [5, 5], secondDice: [1, 6], random: () => 0 })
    expect(result.flipStack).toBe(32)
    expect(result.openingStack).toBe(41)
  })

  it('同序下一张 = 钻牌（枞阳单钻规则）', () => {
    const result = buildLotusWall({ dealer: 0, dice: [1, 1], secondDice: [1, 1], random: () => 0 })
    expect(result.jokers).toEqual(computeJokers(result.flipTile))
    // 白板翻钻：钻牌 = 红中。
    expect(computeJokers('white')).toEqual(['red'])
  })

  it('翻精墩仅移出顶层指示牌，牌墙 135 张且每种不超过 4 张', () => {
    const result = buildLotusWall({ dealer: 0, dice: [1, 1], secondDice: [1, 1], random: () => 0 })
    expect(result.wall).toHaveLength(135)
    const counts = new Map<string, number>()
    result.wall.forEach((tile) => counts.set(tile, (counts.get(tile) || 0) + 1))
    counts.forEach((count) => expect(count).toBeLessThanOrEqual(4))
  })

  it('开门墩为牌墙头：wall[0] 为该墩顶层', () => {
    const result = buildLotusWall({ dealer: 0, dice: [1, 1], secondDice: [1, 1], random: () => 0 })
    expect(result.flipStack).toBe(66)
    expect(result.openingStack).toBe(2)
    // wall[0]/wall[1] 是开门墩（2）的顶层/底层
    expect(result.wallBreakIndex).toBe(4)
    expect(result.wall).toHaveLength(135)
  })

  it('发牌顺序从开门墩顺时针展开，翻精墩仅跳过顶层指示牌、底张留在原位可摸', () => {
    const ring = Array.from({ length: 136 }, (_, index) => `m${index}` as TileType)
    const wall = buildDrawOrderWall(ring, 66, 1)

    expect(wall.slice(0, 8)).toEqual([
      ring[66 * 2], ring[66 * 2 + 1],
      ring[67 * 2], ring[67 * 2 + 1],
      ring[0], ring[1],
      ring[3], ring[2 * 2],
    ])
    expect(wall).not.toContain(ring[2])
    expect(wall).toContain(ring[3])
    expect(wall).toHaveLength(135)
  })

  it('3D 断点指向开门墩首张可摸物理张位，并按 136 张环回', () => {
    expect(wallBreakIndexForOpeningStack(0)).toBe(0)
    expect(wallBreakIndexForOpeningStack(55)).toBe(110)
    expect(wallBreakIndexForOpeningStack(68)).toBe(0)
    expect(wallBreakIndexForOpeningStack(-1)).toBe(134)
    // 开门墩恰好为翻精墩时，顶层 104 为指示牌，首张可摸牌为底张 105
    expect(wallBreakIndexForOpeningStack(52, 52)).toBe(105)
  })

  it('翻钻底张在牌尾补摸（杠/发财）和牌头顺摸时均可摸走并回调槽位', () => {
    const ring = Array.from({ length: 136 }, (_, index) => `m${index}` as TileType)
    // openingStack=0, flipStack=67 => 翻钻墩恰好在牌尾最后一墩，仅剩底张 ring[135]
    const wall = buildDrawOrderWall(ring, 0, 67)
    const slots = buildDrawOrderWallSlots(ring, 0, 67)
    const takenSlots: Array<{ stackIndex: number; layer: 0 | 1 }> = []
    const tailTile = takeLotusSlotTailTile(wall, slots, 0, (slot) => {
      takenSlots.push({ stackIndex: slot.stackIndex, layer: slot.layer })
    })
    expect(tailTile).toBe(ring[67 * 2 + 1])
    expect(takenSlots).toEqual([{ stackIndex: 67, layer: 0 }])
    expect(wall).toHaveLength(134)
    expect(slots).toHaveLength(134)
  })

  it('流局按剩余物理墩数（4 墩 = 7–8 张）判定，而非固定 8 张', () => {
    expect(DEAD_WALL_STACKS).toBe(4)

    // 4 个满墩 = 8 张 → 流局
    const fourFullSlots = [
      { tile: 'm1' as TileType, stackIndex: 64, layer: 1 as const },
      { tile: 'm2' as TileType, stackIndex: 64, layer: 0 as const },
      { tile: 'm3' as TileType, stackIndex: 65, layer: 1 as const },
      { tile: 'm4' as TileType, stackIndex: 65, layer: 0 as const },
      { tile: 'm5' as TileType, stackIndex: 66, layer: 1 as const },
      { tile: 'm6' as TileType, stackIndex: 66, layer: 0 as const },
      { tile: 'm7' as TileType, stackIndex: 67, layer: 1 as const },
      { tile: 'm8' as TileType, stackIndex: 67, layer: 0 as const },
    ]
    const fourFullWall = fourFullSlots.map((slot) => slot.tile)
    expect(countRemainingPhysicalStacks(fourFullWall, fourFullSlots)).toBe(4)
    expect(isLotusWallExhausted(fourFullWall, fourFullSlots)).toBe(true)

    // 5 个物理墩共 8 张（牌头 1 张残墩 + 3 个满墩 + 牌尾/翻钻 1 张残墩）→ 尚未流局，可再摸走牌头最后 1 张
    const fiveStacksEightTiles = [
      { tile: 'p1' as TileType, stackIndex: 63, layer: 0 as const },
      { tile: 'm1' as TileType, stackIndex: 64, layer: 1 as const },
      { tile: 'm2' as TileType, stackIndex: 64, layer: 0 as const },
      { tile: 'm3' as TileType, stackIndex: 65, layer: 1 as const },
      { tile: 'm4' as TileType, stackIndex: 65, layer: 0 as const },
      { tile: 'm5' as TileType, stackIndex: 66, layer: 1 as const },
      { tile: 'm6' as TileType, stackIndex: 66, layer: 0 as const },
      { tile: 'm7' as TileType, stackIndex: 67, layer: 0 as const },
    ]
    const fiveStacksWall = fiveStacksEightTiles.map((slot) => slot.tile)
    expect(countRemainingPhysicalStacks(fiveStacksWall, fiveStacksEightTiles)).toBe(5)
    expect(isLotusWallExhausted(fiveStacksWall, fiveStacksEightTiles)).toBe(false)

    // 摸走牌头 1 张后，剩 4 个物理墩（3 满墩 + 1 残墩 = 7 张）→ 流局
    const fourStacksSevenTiles = fiveStacksEightTiles.slice(1)
    const fourStacksSevenWall = fiveStacksWall.slice(1)
    expect(countRemainingPhysicalStacks(fourStacksSevenWall, fourStacksSevenTiles)).toBe(4)
    expect(isLotusWallExhausted(fourStacksSevenWall, fourStacksSevenTiles)).toBe(true)

    // 无 wallSlots 时按每 2 张一墩向上取整兜底
    expect(countRemainingPhysicalStacks(Array(8).fill('m1') as TileType[])).toBe(4)
    expect(isLotusWallExhausted(Array(8).fill('m1') as TileType[])).toBe(true)
    expect(countRemainingPhysicalStacks(Array(9).fill('m1') as TileType[])).toBe(5)
    expect(isLotusWallExhausted(Array(9).fill('m1') as TileType[])).toBe(false)
  })
})
