import { afterEach, describe, expect, it, vi } from 'vitest'
import { createVibeRoomTransport, sendChunked, unwrapChunk } from './vibeRoomTransport'
import { createMockVibeRoom } from '../host/mockVibeRoom'

function peer(overrides: Partial<VibeHubSDK.PeerInfo> = {}): VibeHubSDK.PeerInfo {
  return {
    id: 'p1', open: true, latency: 5, jitter: 0, relay: false, realtime: true, reconnecting: false,
    ...overrides,
  }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('vibeRoomTransport（SDK 事件驱动）', () => {
  it('读取 SDK 网络质量，不发送应用层心跳', () => {
    const room = createMockVibeRoom(false)
    const mutablePeers: VibeHubSDK.PeerInfo[] = [peer()]
    const originalPeers = room.peers
    room.peers = () => mutablePeers
    room.networkStats = () => ({ quality: { rttP95Ms: 400 } } as VibeHubSDK.NetworkStats)
    const transport = createVibeRoomTransport({
      getRoom: () => room,
      onMessage: () => {},
    })
    transport.open()
    expect(transport.signalQuality.value).toBe(1)
    expect(room.sent).toEqual([])

    transport.close()
    expect(transport.signalQuality.value).toBe(0)
    room.peers = originalPeers
  })

  it('SDK reconnecting 事件超时后升级完整重进，收到房主消息则取消', () => {
    vi.useFakeTimers()
    const room = createMockVibeRoom(false)
    const onHostConnectionLost = vi.fn()
    const transport = createVibeRoomTransport({
      getRoom: () => room,
      onMessage: () => {},
      onHostConnectionLost,
    })
    transport.open()

    room.emitPeer({ type: 'reconnecting', id: 'host-peer' })
    vi.advanceTimersByTime(7000)
    expect(onHostConnectionLost).not.toHaveBeenCalled()
    room.emit('host-peer', { kind: 'state_snapshot' })
    expect(transport.status.value).toBe('connected')
    vi.advanceTimersByTime(2000)
    expect(onHostConnectionLost).not.toHaveBeenCalled()

    room.emitPeer({ type: 'reconnecting', id: 'host-peer' })
    vi.advanceTimersByTime(8000)
    expect(onHostConnectionLost).toHaveBeenCalledOnce()
    transport.close()
  })

  it('可靠业务发送遇到 closed-PC 异常立即升级完整房间重进', () => {
    const room = createMockVibeRoom(false)
    room.send = () => { throw new Error('RTCPeerConnection is closed') }
    const onHostConnectionLost = vi.fn()
    const transport = createVibeRoomTransport({
      getRoom: () => room,
      onMessage: () => {},
      onHostConnectionLost,
    })
    transport.open()

    expect(transport.send({ type: 'continue' })).toBe(false)
    expect(onHostConnectionLost).toHaveBeenCalledOnce()
    transport.close()
  })

  it('P2P 切换 relay 后恢复为 connected，不显示断线', () => {
    vi.useFakeTimers()
    const room = createMockVibeRoom(false)
    room.peers = () => [peer({ reconnecting: true, relay: true, open: true })]
    const transport = createVibeRoomTransport({ getRoom: () => room, onMessage: () => {} })
    transport.open()

    room.emitPeer({ type: 'reconnecting', id: 'host-peer' })
    vi.advanceTimersByTime(2100)
    expect(transport.status.value).toBe('reconnecting')

    room.emitPeer({ type: 'relay', id: 'host-peer', active: true })
    expect(transport.status.value).toBe('connected')
    transport.close()
  })

  it('刷新重进后忽略旧 Room 迟到的消息和 peer 事件', () => {
    const oldRoom = createMockVibeRoom(false)
    const newRoom = createMockVibeRoom(false)
    let currentRoom: VibeHubSDK.Room = oldRoom
    const received: unknown[] = []
    const transport = createVibeRoomTransport({
      getRoom: () => currentRoom,
      onMessage: (message) => received.push(message),
    })
    transport.open()
    transport.close()
    currentRoom = newRoom
    transport.open()

    oldRoom.emit('host-peer', { kind: 'stale_old_room' })
    oldRoom.emitPeer({ type: 'reconnecting', id: 'host-peer' })
    expect(received).toEqual([])

    newRoom.emit('host-peer', { kind: 'current_room' })
    expect(received).toEqual([{ kind: 'current_room' }])
    transport.close()
  })

  it('close 后 reopen 同一个 Room 不会激活旧监听器导致第二场重复处理', () => {
    const room = createMockVibeRoom(false)
    const received: unknown[] = []
    const transport = createVibeRoomTransport({
      getRoom: () => room,
      onMessage: (message) => received.push(message),
    })
    transport.open()
    transport.close()
    transport.open()

    room.emit('host-peer', { kind: 'second_match' })
    expect(received).toEqual([{ kind: 'second_match' }])
    transport.close()
  })

  it('WebSocket 中继模式下常规包单帧直发、超 80 KiB 自动分片并按来源 peer 重组，非法 base64 不抛错', () => {
    const room = createMockVibeRoom(false) as ReturnType<typeof createMockVibeRoom> & { __wsRelay?: boolean }
    room.__wsRelay = true

    // 10 KiB 在 WS 中继下不切分（避免多余开销）
    expect(sendChunked(room, { kind: 'state_snapshot', pad: 'a'.repeat(10_000) })).toBe(true)
    expect(room.sent).toHaveLength(1)
    expect((room.sent[0]!.message as { kind?: string }).kind).toBe('state_snapshot')

    // 95 KiB 超过 80 KiB 阈值，安全分片并在接收端重组还原
    room.sent.length = 0
    const bigPayload = { kind: 'settlement_final', payload: '池州麻将'.repeat(10_000) }
    expect(sendChunked(room, bigPayload, 'peer-2')).toBe(true)
    expect(room.sent.length).toBeGreaterThan(1)
    let assembled: unknown = null
    for (const item of room.sent) {
      expect(item.to).toBe('peer-2')
      assembled = unwrapChunk(item.message, 'host-peer')
    }
    expect(assembled).toEqual(bigPayload)

    // 非法 base64 与越界分片静默返回 null，不抛出异常
    expect(unwrapChunk({ kind: '__chunk', id: 'bad-1', index: 0, total: 1, data: '!!!not-base64!!!' }, 'peer-x')).toBeNull()
    expect(unwrapChunk({ kind: '__chunk', id: 'bad-2', index: 0, total: 999, data: 'e30=' }, 'peer-x')).toBeNull()
  })

  it('收到房主 leave 事件时进入重连恢复并超时触发 onHostConnectionLost', () => {
    vi.useFakeTimers()
    const room = createMockVibeRoom(false)
    const onHostConnectionLost = vi.fn()
    const transport = createVibeRoomTransport({
      getRoom: () => room,
      onMessage: () => {},
      onHostConnectionLost,
    })
    transport.open()

    room.emitPeer({ type: 'leave', id: 'host-peer' })
    vi.advanceTimersByTime(8000)
    expect(onHostConnectionLost).toHaveBeenCalledOnce()
    transport.close()
  })

  it('WS 中继 RTT 更新信号档位，断网重连确认后恢复时短暂提示「网络已恢复」', () => {
    vi.useFakeTimers()
    const room = createMockVibeRoom(true) as ReturnType<typeof createMockVibeRoom> & {
      getRelayHealth?: () => { connectionState: 'connected' | 'reconnecting' | 'closed'; rttMs: number | null; rttP95Ms: number | null }
      onRelayHealthChange?: (cb: (s: { connectionState: 'connected' | 'reconnecting' | 'closed'; rttMs: number | null; rttP95Ms: number | null }) => void) => () => void
    }
    let health: { connectionState: 'connected' | 'reconnecting' | 'closed'; rttMs: number | null; rttP95Ms: number | null } = {
      connectionState: 'connected',
      rttMs: 42,
      rttP95Ms: 42,
    }
    let listener: ((s: typeof health) => void) | null = null
    room.getRelayHealth = () => health
    room.onRelayHealthChange = (cb) => {
      listener = cb
      return () => { listener = null }
    }

    const transport = createVibeRoomTransport({ getRoom: () => room, onMessage: () => {} })
    transport.open({ signalOnly: true })
    expect(transport.rttMs.value).toBe(42)
    expect(transport.signalQuality.value).toBe(3)
    expect(transport.reconnectedNotice.value).toBe(false)

    // 高延迟 → 信号降档
    health = { connectionState: 'connected', rttMs: 360, rttP95Ms: 360 }
    listener?.(health)
    expect(transport.rttMs.value).toBe(360)
    expect(transport.signalQuality.value).toBe(1)

    // 进入静默重连：1.2s 内暂不展示横幅，满 1.2s 进入 reconnecting
    health = { connectionState: 'reconnecting', rttMs: null, rttP95Ms: null }
    listener?.(health)
    expect(transport.status.value).toBe('connected')
    expect(transport.rttMs.value).toBeNull()
    vi.advanceTimersByTime(1200)
    expect(transport.status.value).toBe('reconnecting')

    // 重连恢复：展示 2.5s「网络已恢复」轻提示，随后自动消失
    health = { connectionState: 'connected', rttMs: 55, rttP95Ms: 55 }
    listener?.(health)
    expect(transport.status.value).toBe('connected')
    expect(transport.reconnectedNotice.value).toBe(true)
    expect(transport.rttMs.value).toBe(55)
    vi.advanceTimersByTime(2500)
    expect(transport.reconnectedNotice.value).toBe(false)

    transport.close()
  })
})
