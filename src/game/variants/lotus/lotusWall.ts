// 「莲花麻将」开局牌墙构造（旧版两次掷骰规则）。
// 纯函数：把「立牌山 → 第一次掷骰翻精 → 第二次掷骰定开门 → 重排为发牌顺序」拆成独立步骤，
// 供开局时间线在合适时机分别调用（掷骰前先立起牌山）。
import type { TileType } from '../../core/contracts/types'
import { WALL_STACKS } from '../../core/rules/wallLayout'
import { createWall, shuffle } from '../../core/rules/tiles'
import { computeJokers } from './lotusRules'
import { takeStackTailTile } from '../../shared/runtime/tileFlowExecutor'

/** 仅移出翻精指示牌（顶层 1 张），底张留在牌墙中可正常摸走：牌山 136 → 可摸 135 张。 */
export const FLIP_STACK_REMOVED = 1
/** 池州规则：最后 4 墩（7–8 张）不让摸，剩余物理墩数 ≤ 4 即流局。 */
export const DEAD_WALL_STACKS = 4
/** 无物理槽位信息时的兜底张数阈值（4 满墩 = 8 张）。 */
export const DEAD_WALL_TILES = DEAD_WALL_STACKS * 2

/**
 * 座位 → 实际牌桌物理墙段起始墩。
 * wallStackSlot 的环序是：庄家前方（0）→上家左侧（17）→对家前方（34）
 * →下家右侧（51），所以不能直接用 seat * 17；下家和上家的墙段需要互换。
 */
export function seatSegmentStart(seat: number): number {
  return [0, 51, 34, 17][((seat % 4) + 4) % 4]
}

/** 洗好的 136 张环序牌墙（墙数组下标即物理张位：2s 为墩 s 顶层、2s+1 为底层）。 */
export function buildRingWall(random: () => number = Math.random): TileType[] {
  return shuffle(createWall(), random)
}

export interface FlipResolution {
  /** 第一次骰子确定的翻精目标方，也是第二次掷骰的投掷者。 */
  flipSeat: number
  /** 翻精所在物理墩（0..67） */
  flipStack: number
  flipTile: TileType
  /** 翻钻墩底层的牌（被掷色子翻到钻墩时翻出此张）。 */
  flipBottomTile: TileType
  jokers: TileType[]
}

/**
 * 翻钻定位：根据二次骰子点数里较小的数 M = min(d1, d2)，
 * 从投这次骰子的玩家（thrower）的下家面前牌堆，从左向右跳过 M 墩翻出下一墩（第 M+1 墩）上层指示牌。
 */
export function resolveFlip(ring: TileType[], thrower: number, dice: readonly [number, number]): FlipResolution {
  const d1 = dice[0] ?? 1
  const d2 = dice[1] ?? 1
  const M = Math.min(d1, d2)
  const flipSeat = (((thrower + 1) % 4) + 4) % 4
  const flipStack = seatSegmentStart(flipSeat) + (16 - M)
  const flipTile = ring[flipStack * 2]
  const flipBottomTile = ring[flipStack * 2 + 1]
  return {
    flipSeat,
    flipStack,
    flipTile,
    flipBottomTile,
    jokers: computeJokers(flipTile),
  }
}

/**
 * 开门定位：二次骰子两颗点数之和 T = d1 + d2，
 * 从投这次骰子的玩家（thrower）面前牌堆从右向左保留 T 墩，从此人开始顺时针摸牌。
 */
export function resolveOpeningFromDice(thrower: number, dice: readonly [number, number]): number {
  const T = (dice[0] ?? 1) + (dice[1] ?? 1)
  return (seatSegmentStart(thrower) + T) % WALL_STACKS
}

/** 兼容旧调用：从指定墩顺时针向后数 T+1 墩为开门位置。 */
export function resolveOpeningStack(flipStack: number, secondDice: readonly [number, number]): number {
  const T = secondDice[0] + secondDice[1]
  return (flipStack + T + 1) % WALL_STACKS
}

/**
 * 开门墩对应的 3D 物理断点：wall[0] 是开门后第一张实际可摸牌。
 * 若开门墩恰好是翻精墩，顶层已翻作指示牌，第一张可摸牌为该墩底张（2*s + 1）。
 */
export function wallBreakIndexForOpeningStack(openingStack: number, flipStack?: number): number {
  const normalizedOpening = ((openingStack % WALL_STACKS) + WALL_STACKS) % WALL_STACKS
  const normalizedFlip = flipStack == null
    ? null
    : ((flipStack % WALL_STACKS) + WALL_STACKS) % WALL_STACKS
  return normalizedFlip === normalizedOpening
    ? normalizedOpening * 2 + 1
    : normalizedOpening * 2
}

/** 移出翻精指示牌（顶层 1 张）后的可摸牌墙（保持环序，底张留在牌墙中）。 */
export function removeFlipStack(ring: TileType[], flipStack: number): TileType[] {
  return ring.filter((_, index) => index !== flipStack * 2)
}

/** 重排为发牌顺序：从开门墩起顺时针取墩（翻精墩仅跳过顶层指示牌，底张留在原位可摸），每墩上层先摸。 */
export function buildDrawOrderWall(ring: TileType[], openingStack: number, flipStack: number): TileType[] {
  const wall: TileType[] = []
  for (let step = 0; step < WALL_STACKS; step += 1) {
    const stack = (openingStack + step) % WALL_STACKS
    if (stack === flipStack) {
      wall.push(ring[stack * 2 + 1])
      continue
    }
    wall.push(ring[stack * 2], ring[stack * 2 + 1])
  }
  return wall
}

/** 物理牌山单张槽位（与 draw-order wall 数组一一对应）。 */
export interface LotusWallSlot {
  tile: TileType
  stackIndex: number
  /** 1 = 上层（顶张），0 = 下层（底张）。 */
  layer: 0 | 1
}

/** 与 buildDrawOrderWall 顺序完全一致的物理槽位序列。 */
export function buildDrawOrderWallSlots(ring: TileType[], openingStack: number, flipStack: number): LotusWallSlot[] {
  const slots: LotusWallSlot[] = []
  for (let step = 0; step < WALL_STACKS; step += 1) {
    const stack = (openingStack + step) % WALL_STACKS
    if (stack === flipStack) {
      slots.push({ tile: ring[stack * 2 + 1], stackIndex: stack, layer: 0 })
      continue
    }
    slots.push(
      { tile: ring[stack * 2], stackIndex: stack, layer: 1 },
      { tile: ring[stack * 2 + 1], stackIndex: stack, layer: 0 },
    )
  }
  return slots
}

/** 牌桌上仍存在牌的物理墩（按牌头 → 牌尾顺序排列）。 */
export interface RemainingWallStack {
  stackIndex: number
  isFlipStack: boolean
  /** 翻钻墩底层牌（仅 isFlipStack 时存在）。 */
  flipBottomTile?: TileType
  /** 在 wall / wallSlots 中的上层下标（无则为 -1）。 */
  topSlotIndex: number
  /** 在 wall / wallSlots 中的下层下标（无则为 -1）。 */
  bottomSlotIndex: number
  topTile?: TileType
  bottomTile?: TileType
}

/**
 * 构造当前牌桌上所有有牌的物理墩（从牌头到牌尾排序）：
 * - wallSlots 与 wall 同步时精确按物理墩聚合；
 * - 若测试直接覆写 wall 而未建 wallSlots，按每 2 张一墩顺序兜底；
 * - 若翻钻墩底层牌尚在，则按其物理环序位置并入剩余墩列表。
 */
export function buildRemainingPhysicalStacks(
  wall: readonly TileType[],
  wallSlots: readonly LotusWallSlot[],
  openingStack: number | null,
  flipStack: number | null,
  flipBottomTile: TileType | null,
): RemainingWallStack[] {
  const origin = openingStack == null
    ? 0
    : ((openingStack % WALL_STACKS) + WALL_STACKS) % WALL_STACKS

  const byStack = new Map<number, RemainingWallStack>()
  if (wallSlots.length === wall.length && wallSlots.length > 0) {
    wallSlots.forEach((slot, index) => {
      const existing = byStack.get(slot.stackIndex) ?? {
        stackIndex: slot.stackIndex,
        isFlipStack: false,
        topSlotIndex: -1,
        bottomSlotIndex: -1,
      }
      if (slot.layer === 1) {
        existing.topSlotIndex = index
        existing.topTile = slot.tile
      } else {
        existing.bottomSlotIndex = index
        existing.bottomTile = slot.tile
      }
      byStack.set(slot.stackIndex, existing)
    })
  } else {
    // 兜底：无 wallSlots 时按顺序每 2 张归为一墩
    for (let index = 0; index < wall.length; index += 2) {
      const stackId = Math.floor(index / 2)
      const stackIndex = (origin + stackId) % WALL_STACKS
      const topTile = wall[index]
      const bottomTile = wall[index + 1]
      byStack.set(stackIndex, {
        stackIndex,
        isFlipStack: false,
        topSlotIndex: index,
        bottomSlotIndex: bottomTile !== undefined ? index + 1 : -1,
        topTile,
        bottomTile,
      })
    }
  }

  if (flipStack != null) {
    const normalizedFlip = ((flipStack % WALL_STACKS) + WALL_STACKS) % WALL_STACKS
    const existing = byStack.get(normalizedFlip)
    if (existing && existing.bottomTile != null) {
      existing.isFlipStack = true
      existing.flipBottomTile = existing.bottomTile
    } else if (wallSlots.length !== wall.length && flipBottomTile != null) {
      byStack.set(normalizedFlip, {
        stackIndex: normalizedFlip,
        isFlipStack: true,
        flipBottomTile,
        topSlotIndex: -1,
        bottomSlotIndex: -1,
        bottomTile: flipBottomTile,
      })
    }
  }

  return [...byStack.values()].sort((a, b) => {
    const stepA = ((a.stackIndex - origin) % WALL_STACKS + WALL_STACKS) % WALL_STACKS
    const stepB = ((b.stackIndex - origin) % WALL_STACKS + WALL_STACKS) % WALL_STACKS
    return stepA - stepB
  })
}

/**
 * 统计当前牌墙剩余的物理墩数：
 * - wallSlots 与 wall 同步时，按物理槽位的去重 stackIndex 精确计墩（单张残墩也算 1 墩）；
 * - 兜底（如单元测试直接覆写 wall 而未建 wallSlots）：按每 2 张一墩向上取整。
 */
export function countRemainingPhysicalStacks(
  wall: readonly TileType[],
  wallSlots: readonly LotusWallSlot[] = [],
): number {
  if (wall.length === 0) return 0
  if (wallSlots.length === wall.length) {
    const stacks = new Set<number>()
    for (const slot of wallSlots) stacks.add(slot.stackIndex)
    return stacks.size
  }
  return Math.ceil(wall.length / 2)
}

/** 池州流局判定：剩余物理牌墙 ≤ 4 墩（通常 7–8 张）时不可继续摸牌，直接流局。 */
export function isLotusWallExhausted(
  wall: readonly TileType[],
  wallSlots: readonly LotusWallSlot[] = [],
): boolean {
  return countRemainingPhysicalStacks(wall, wallSlots) <= DEAD_WALL_STACKS
}

/** 掷色子颗数：剩余物理墩数 > 12 投 2 颗；否则（> 7 墩或 ≤ 7 墩）投 1 颗。 */
export function diceCountForRemainingStacks(remainingStacks: number): 1 | 2 {
  return remainingStacks > 12 ? 2 : 1
}

export type DiceFlipSelection =
  | { hit: false }
  | {
    hit: true
    tile: TileType
    isFlipBottom: boolean
    stackIndex: number
    /** 非翻钻墩时对应 wall / wallSlots 的下标；翻钻墩为 -1。 */
    wallSlotIndex: number
  }

/**
 * 从牌尾数第 diceTotal 墩翻出一张牌：
 * - diceTotal 超出剩余墩数则投空失败（hit: false）；
 * - 命中翻钻墩时直接翻出钻牌底张；
 * - 命中普通墩时优先翻出上层牌，上层已空则翻下层牌。
 */
export function selectDiceFlipFromTail(
  stacks: readonly RemainingWallStack[],
  diceTotal: number,
): DiceFlipSelection {
  if (!Number.isInteger(diceTotal) || diceTotal < 1 || diceTotal > stacks.length) {
    return { hit: false }
  }
  const target = stacks[stacks.length - diceTotal]
  if (!target) return { hit: false }
  if (target.isFlipStack && target.flipBottomTile) {
    return {
      hit: true,
      tile: target.flipBottomTile,
      isFlipBottom: true,
      stackIndex: target.stackIndex,
      wallSlotIndex: target.bottomSlotIndex,
    }
  }
  if (target.topSlotIndex >= 0 && target.topTile) {
    return {
      hit: true,
      tile: target.topTile,
      isFlipBottom: false,
      stackIndex: target.stackIndex,
      wallSlotIndex: target.topSlotIndex,
    }
  }
  if (target.bottomSlotIndex >= 0 && target.bottomTile) {
    return {
      hit: true,
      tile: target.bottomTile,
      isFlipBottom: false,
      stackIndex: target.stackIndex,
      wallSlotIndex: target.bottomSlotIndex,
    }
  }
  return { hit: false }
}

/**
 * 从牌尾按物理槽位补摸：同一墩优先摸上层（layer === 1）、再摸下层（layer === 0），
 * 同步更新 wall 与 wallSlots；若 wallSlots 未启用则回退至 takeLotusTailTile。
 */
export function takeLotusSlotTailTile(
  wall: TileType[],
  wallSlots: LotusWallSlot[],
  headDrawn: number,
  onTakeSlot?: (slot: LotusWallSlot) => void,
): TileType | null {
  if (!wall.length) return null
  if (wallSlots.length !== wall.length) {
    const tile = takeLotusTailTile(wall, headDrawn)
    wallSlots.length = 0
    return tile
  }
  const lastIndex = wallSlots.length - 1
  const lastStack = wallSlots[lastIndex].stackIndex
  const pickIndex = lastIndex >= 1
    && wallSlots[lastIndex - 1].stackIndex === lastStack
    && wallSlots[lastIndex - 1].layer === 1
    ? lastIndex - 1
    : lastIndex
  const [removed] = wallSlots.splice(pickIndex, 1)
  if (removed) onTakeSlot?.(removed)
  return wall.splice(pickIndex, 1)[0] ?? null
}

/**
 * 莲花麻将不留王牌。杠后从当前牌尾补摸，同一墩先摸上层、再摸下层；
 * 普通摸牌仍可从牌头一直摸到牌墙耗尽。
 */
export function takeLotusTailTile(wall: TileType[], headDrawn: number): TileType | null {
  return takeStackTailTile(wall, headDrawn, WALL_TOTAL_WITHOUT_FLIP)
}

export const WALL_TOTAL_WITHOUT_FLIP = WALL_STACKS * 2 - FLIP_STACK_REMOVED

// ── 兼容入口：给定两次骰子直接得出最终发牌顺序牌墙（单元测试 / 旧逻辑用）──

export interface LotusWallOptions {
  dealer: number
  /** 第一次掷骰（决定翻精方位与第 S 墩） */
  dice: readonly [number, number]
  /** 第二次掷骰（决定开门位置，从翻精所在墩顺时针向后数 T+1 墩） */
  secondDice: readonly [number, number]
  random?: () => number
}

export interface LotusWallResult {
  /** 发牌/摸牌顺序的牌墙（翻精墩整体跳过，指示牌已移出） */
  wall: TileType[]
  /** 翻出的指示牌（精），桌面亮出 */
  flipTile: TileType
  jokers: TileType[]
  /** 翻精所在物理墩（0..67） */
  flipStack: number
  /** 开门（发牌起点）所在物理墩 */
  openingStack: number
  /** 3D 牌山断点：wall[0] 在环中的物理张位（0..135） */
  wallBreakIndex: number
}

export function buildLotusWall(options: LotusWallOptions): LotusWallResult {
  const ring = buildRingWall(options.random)
  const { flipStack, flipTile, jokers } = resolveFlip(ring, options.dealer, options.secondDice)
  const openingStack = resolveOpeningFromDice(options.dealer, options.secondDice)
  return {
    wall: buildDrawOrderWall(ring, openingStack, flipStack),
    flipTile,
    jokers,
    flipStack,
    openingStack,
    wallBreakIndex: wallBreakIndexForOpeningStack(openingStack, flipStack),
  }
}
