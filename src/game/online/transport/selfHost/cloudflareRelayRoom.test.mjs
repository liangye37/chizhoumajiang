import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RoomRelay } from '../../../../../signaling/cloudflare-worker/src/index'

function createFakeSocket() {
  return {
    sent: [],
    closed: [],
    attachment: null,
    send(data) {
      this.sent.push(JSON.parse(data))
    },
    close(code, reason) {
      this.closed.push({ code, reason })
    },
    serializeAttachment(value) {
      this.attachment = value
    },
    deserializeAttachment() {
      return this.attachment
    },
  }
}

function createFakeDoState() {
  const sockets = new Set()
  const storageMap = new Map()
  return {
    sockets,
    storageMap,
    autoResponse: null,
    setWebSocketAutoResponse(pair) {
      this.autoResponse = pair
    },
    acceptWebSocket(ws) {
      sockets.add(ws)
    },
    getWebSockets() {
      return [...sockets]
    },
    storage: {
      async get(key) {
        return storageMap.get(key)
      },
      async put(key, value) {
        storageMap.set(key, value)
      },
      async delete(key) {
        return storageMap.delete(key)
      },
    },
  }
}

const baseEnv = {
  ROOMS: {},
  MAX_PEERS_PER_ROOM: '4',
  MAX_MESSAGE_BYTES: '4096',
  MAX_META_BYTES: '512',
}

beforeEach(() => {
  vi.stubGlobal('WebSocketRequestResponsePair', class {
    constructor(request, response) {
      this.request = request
      this.response = response
    }
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Cloudflare Workers RoomRelay Durable Object', () => {
  it('完成 join/welcome/peer_join 与同房间 relay 转发，且不同 roomId 彼此隔离', async () => {
    const state = createFakeDoState()
    const relay = new RoomRelay(state, baseEnv)
    const wsA = createFakeSocket()
    const wsB = createFakeSocket()
    const wsOther = createFakeSocket()
    state.acceptWebSocket(wsA)
    state.acceptWebSocket(wsB)
    state.acceptWebSocket(wsOther)

    await relay.webSocketMessage(wsA, JSON.stringify({ type: 'join', roomId: 'ROOM01', peerId: 'peer-a' }))
    await relay.webSocketMessage(wsB, JSON.stringify({ type: 'join', roomId: 'ROOM01', peerId: 'peer-b' }))
    await relay.webSocketMessage(wsOther, JSON.stringify({ type: 'join', roomId: 'ROOM99', peerId: 'peer-x' }))

    expect(wsA.sent[0]).toMatchObject({ type: 'welcome', peerId: 'peer-a', hostId: 'peer-a', relay: true, members: ['peer-a'] })
    expect(wsA.sent[1]).toEqual({ type: 'peer_join', peerId: 'peer-b' })
    expect(wsB.sent[0]).toMatchObject({ type: 'welcome', peerId: 'peer-b', hostId: 'peer-a', members: ['peer-a', 'peer-b'] })
    expect(wsA.sent).toHaveLength(2)

    await relay.webSocketMessage(wsA, JSON.stringify({ type: 'relay', data: { hello: 1 } }))
    expect(wsB.sent.at(-1)).toEqual({ type: 'relay', from: 'peer-a', data: { hello: 1 } })
    expect(wsOther.sent.some((msg) => msg.type === 'relay')).toBe(false)
  })

  it('房主 announce 的房间元数据持久化到 storage，DO 休眠重建后仍可读取，非房主不能覆盖', async () => {
    const state = createFakeDoState()
    const relay1 = new RoomRelay(state, baseEnv)
    const hostWs = createFakeSocket()
    const guestWs = createFakeSocket()
    state.acceptWebSocket(hostWs)
    state.acceptWebSocket(guestWs)

    await relay1.webSocketMessage(hostWs, JSON.stringify({ type: 'join', roomId: 'ABC123', peerId: 'host' }))
    await relay1.webSocketMessage(guestWs, JSON.stringify({ type: 'join', roomId: 'ABC123', peerId: 'guest' }))
    await relay1.webSocketMessage(hostWs, JSON.stringify({ type: 'announce', meta: { hostName: '房主甲', seats: 4 } }))
    await relay1.webSocketMessage(guestWs, JSON.stringify({ type: 'announce', meta: { hostName: '篡改' } }))

    const relay2 = new RoomRelay(state, baseEnv)
    await relay2.webSocketMessage(guestWs, JSON.stringify({ type: 'meta_req' }))
    expect(guestWs.sent.at(-1)).toEqual({ type: 'meta', meta: { hostName: '房主甲', seats: 4 } })
  })

  it('房主使用同一 peerId 静默重连时保留房主身份并替换旧连接，不广播重复 peer_join', async () => {
    const state = createFakeDoState()
    const relay = new RoomRelay(state, baseEnv)
    const now = vi.spyOn(Date, 'now')
    now.mockReturnValueOnce(1000).mockReturnValueOnce(2000).mockReturnValueOnce(3000)

    const hostOld = createFakeSocket()
    const guest = createFakeSocket()
    const hostNew = createFakeSocket()
    state.acceptWebSocket(hostOld)
    state.acceptWebSocket(guest)
    state.acceptWebSocket(hostNew)

    await relay.webSocketMessage(hostOld, JSON.stringify({ type: 'join', roomId: 'R1', peerId: 'host' }))
    await relay.webSocketMessage(guest, JSON.stringify({ type: 'join', roomId: 'R1', peerId: 'guest' }))
    const guestMsgCountBefore = guest.sent.length

    await relay.webSocketMessage(hostNew, JSON.stringify({ type: 'join', roomId: 'R1', peerId: 'host' }))
    expect(hostOld.closed).toEqual([{ code: 1000, reason: 'replaced' }])
    expect(hostOld.attachment).toBeNull()
    expect(hostNew.sent[0]).toMatchObject({ type: 'welcome', peerId: 'host', hostId: 'host', members: ['host', 'guest'] })
    expect(guest.sent.length).toBe(guestMsgCountBefore)
  })

  it('成员离开时移交房主，超限人数返回 4008，超长消息返回 1009 并断开', async () => {
    const state = createFakeDoState()
    const relay = new RoomRelay(state, { ...baseEnv, MAX_PEERS_PER_ROOM: '2', MAX_MESSAGE_BYTES: '4096' })
    const ws1 = createFakeSocket()
    const ws2 = createFakeSocket()
    const ws3 = createFakeSocket()
    state.acceptWebSocket(ws1)
    state.acceptWebSocket(ws2)
    state.acceptWebSocket(ws3)

    await relay.webSocketMessage(ws1, JSON.stringify({ type: 'join', roomId: 'R2', peerId: 'p1' }))
    await relay.webSocketMessage(ws2, JSON.stringify({ type: 'join', roomId: 'R2', peerId: 'p2' }))
    await relay.webSocketMessage(ws3, JSON.stringify({ type: 'join', roomId: 'R2', peerId: 'p3' }))
    expect(ws3.closed).toEqual([{ code: 4008, reason: 'room_full' }])

    await relay.webSocketMessage(ws1, JSON.stringify({ type: 'leave' }))
    expect(ws2.sent.at(-1)).toEqual({ type: 'peer_leave', peerId: 'p1', hostId: 'p2' })

    await relay.webSocketMessage(ws2, JSON.stringify({ type: 'relay', data: 'x'.repeat(5000) }))
    expect(ws2.sent.at(-1)).toMatchObject({ type: 'error', code: 'message_too_large' })
    expect(ws2.closed).toEqual([{ code: 1009, reason: 'message_too_large' }])
  })

  it('房主短时断连（旧连接已先关闭）后静默重连时恢复房主位，后续重进的客机仍识别原房主', async () => {
    const state = createFakeDoState()
    const relay = new RoomRelay(state, baseEnv)
    const now = vi.spyOn(Date, 'now')
    now.mockReturnValueOnce(1000).mockReturnValueOnce(2000).mockReturnValueOnce(5000).mockReturnValueOnce(6000)

    const hostOld = createFakeSocket()
    const guest1 = createFakeSocket()
    const hostNew = createFakeSocket()
    const guest2 = createFakeSocket()
    state.acceptWebSocket(hostOld)
    state.acceptWebSocket(guest1)
    state.acceptWebSocket(hostNew)
    state.acceptWebSocket(guest2)

    await relay.webSocketMessage(hostOld, JSON.stringify({ type: 'join', roomId: 'R3', peerId: 'host' }))
    await relay.webSocketMessage(hostOld, JSON.stringify({ type: 'announce', meta: { hostPeerId: 'host', mode: 'east' } }))
    await relay.webSocketMessage(guest1, JSON.stringify({ type: 'join', roomId: 'R3', peerId: 'guest-1' }))

    // 房主旧连接先触发关闭（客机仍在房内，meta 保留）
    await relay.webSocketClose(hostOld)
    expect(guest1.sent.at(-1)).toEqual({ type: 'peer_leave', peerId: 'host', hostId: 'guest-1' })

    // 房主用原 peerId 静默重连 → 应重新置顶恢复 hostId
    await relay.webSocketMessage(hostNew, JSON.stringify({ type: 'join', roomId: 'R3', peerId: 'host' }))
    expect(hostNew.sent[0]).toMatchObject({ type: 'welcome', peerId: 'host', hostId: 'host', members: ['host', 'guest-1'] })
    expect(guest1.sent.at(-1)).toEqual({ type: 'peer_join', peerId: 'host' })

    // 掉线客机随后通过「加入房间」重进 → welcome.hostId 必须是原房主，而非 guest-1
    await relay.webSocketMessage(guest2, JSON.stringify({ type: 'join', roomId: 'R3', peerId: 'guest-2' }))
    expect(guest2.sent[0]).toMatchObject({ type: 'welcome', peerId: 'guest-2', hostId: 'host', members: ['host', 'guest-1', 'guest-2'] })
  })
})
