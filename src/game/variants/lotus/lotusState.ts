// 「莲花麻将」本地对局状态：复用核心状态形状，附加本局翻精/癞子/牌山断点字段。
import { ref } from 'vue'
import type { TileType } from '../../core/contracts/types'
import { createLocalGameState } from '../../core/local/localGameState'
import type { LotusWallSlot } from './lotusWall'

/** 莲花麻将胡牌结算选项（winHand 为含胡牌张的完整 14 张手牌，供番数判定）。 */
export interface LotusEndGameOptions {
  winTile?: TileType
  winHand?: TileType[]
  selfDraw?: boolean
  kongBloom?: boolean
  robbedKong?: boolean
  robbedKongPlayerIndex?: number
  tianhu?: boolean
  dihu?: boolean
  paofengSuccess?: boolean
  caughtPaofengSeat?: number
  diceKongWin?: boolean
  straightKongWin?: boolean
  sourceFrom?: number
}

export function createLotusGameState() {
  const base = createLocalGameState()
  return {
    ...base,
    /** 翻出的指示牌（精），桌面亮出 */
    flipTile: ref<TileType | null>(null),
    /** 翻钻墩底张（掷色子数到翻钻墩时翻出此张；被翻走后置 null）。 */
    flipBottomTile: ref<TileType | null>(null),
    /** 本局癞子集合（指示牌 + 同序下一张） */
    /** 实际精牌（翻精牌与顺序下一张）；白板翻精时白板也在集合内（作精替代任意牌）。 */
    jokerTiles: ref<TileType[]>([]),
    /** 可替代钻牌的实体牌（红中）；它不是钻牌。 */
    wildcardTiles: ref<TileType[]>(['red']),
    /** 3D 牌山断点（wall[0] 的物理张位） */
    wallBreakIndex: ref(0),
    /** 开门起始物理墩（0..67），供掷色子按物理墩序从牌尾定位。 */
    openingStack: ref<number | null>(null),
    /** 与 wall 同步的物理槽位序列，保证中间翻走单张后其余物理墩位与层高准确。 */
    wallSlots: ref<LotusWallSlot[]>([]),
    /** 翻精所在物理墩（0..67），供 3D 在牌山上翻出指示牌；翻精前为 null */
    flipStack: ref<number | null>(null),
    /** 第一次掷骰定出的翻精目标方（也是第二次掷骰的投掷者）；联机 round_start 据此
     * 让客户端二骰由正确方位投出（对齐单人模式），否则两骰都显示庄家投。 */
    flipSeat: ref<number | null>(null),
    /** 第一次掷骰点数（定翻精方位），掷出后保留；diceValues 会在第二次掷骰时被覆盖，
     * 联机 round_start 的一骰必须从这里取，否则客户端一骰会显示成二骰。 */
    firstDice: ref<[number, number] | null>(null),
    /** 第二次掷骰点数（开牌依据），翻精后由目标方位玩家投出；掷出前为 null */
    secondDice: ref<[number, number] | null>(null),
    /** 本局是否尚未打出第一张牌（庄家首弃 = 地胡判定窗口） */
    roundFirstDiscard: ref(false),
    /** 当前正在“跑风”的玩家座位（无则为 null） */
    paofengSeat: ref<number | null>(null),
    /** 已发动「掷色子」且翻出牌未胡、锁定进入全自动摸打的玩家座位列表。 */
    diceLockedSeats: ref<number[]>([]),
    /** 本回合是否禁止掷色子/直杠（如第 1 杠后或掷色子失败后使用发财补牌，仍须先出牌）。 */
    turnForbidDice: ref(false),
  }
}

export type LotusGameState = ReturnType<typeof createLotusGameState>
