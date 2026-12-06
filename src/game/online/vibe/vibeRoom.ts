// VibeHub SDK 房间访问层：把 SDK 的 room/rooms 原语封装成麻将联机所需的最小操作集。
// Phase 1 的 remoteRoomLifecycle 将改用本模块，替换 roomApi.ts 的 REST 调用。
//
// SDK 没有「服务端签发房间码 / 座位 / rejoinCode」概念：房间码就是 roomId，由建房方
// 自己生成并认领（room.join 后 isHost 为 true）。码冲突时重新生成重试。
import { getVibeClient } from './vibeClient'
import type { TableThemeName } from '../../../components/table/three/tableTheme'

// 4 位纯数字房间码（1000–9999），无前导 0，方便口头报号与手机纯数字键盘输入。
const ROOM_CODE_MIN = 1000
const ROOM_CODE_RANGE = 9000
const DEFAULT_CREATE_ATTEMPTS = 10

export interface RoomConfig {
  mode: 'east' | 'hanchan'
  rulesetId: 'congyang' | 'lotus-legacy'
  capacity: number
  tableThemeName?: TableThemeName
}

function requireClient(): VibeHubSDK.Client {
  const client = getVibeClient()
  if (!client) throw new Error('联机服务未初始化')
  return client
}

export function generateRoomCode(random: () => number = Math.random): string {
  const sample = Math.min(1 - Number.EPSILON, Math.max(0, random()))
  return String(ROOM_CODE_MIN + Math.floor(sample * ROOM_CODE_RANGE))
}

/** 建房：认领一个 4 位数字房间码（1000–9999，私密仅凭码加入）；码冲突时重试。 */
export async function createRoom(config: RoomConfig, attempts = DEFAULT_CREATE_ATTEMPTS): Promise<VibeHubSDK.Room> {
  const client = requireClient()
  for (let i = 0; i < attempts; i++) {
    const room = await client.room.join(generateRoomCode(), { topology: 'host' })
    if (room.isHost) {
      await room.announce({
        listed: false,
        open: true,
        max: config.capacity,
        mode: config.mode,
        rulesetId: config.rulesetId,
        tableThemeName: config.tableThemeName ?? 'jade',
      })
      return room
    }
    room.leave()
  }
  throw new Error('创建房间失败：房间码冲突')
}

/** 加房：按房间码加入（兼容 4 位数字房间码及测试用房间 ID）。 */
export async function joinRoom(roomId: string): Promise<VibeHubSDK.Room> {
  const client = requireClient()
  return client.room.join(roomId.toUpperCase(), { topology: 'host' })
}

/** 读房间元数据（announce 字段 mode/rulesetId 等），供加入方获知场次与规则。 */
export async function getRoomMeta(roomId: string): Promise<VibeHubSDK.RoomMetadata | null> {
  return requireClient().rooms.get(roomId.toUpperCase())
}
