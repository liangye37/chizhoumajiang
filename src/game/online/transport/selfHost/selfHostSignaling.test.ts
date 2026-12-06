import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openSignaling } from './selfHostSignaling'

class FakeWebSocket {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSING = 2
  static readonly CLOSED = 3
  static instances: FakeWebSocket[] = []

  readyState = FakeWebSocket.CONNECTING
  sent: string[] = []
  onopen: (() => void) | null = null
  onmessage: ((ev: { data: string }) => void) | null = null
  onerror: (() => void) | null = null
  onclose: ((ev: { code?: number; reason?: string }) => void) | null = null

  constructor(public readonly url: string) {
    FakeWebSocket.instances.push(this)
  }

  send(data: string) {
    this.sent.push(data)
  }

  close(code = 1000, reason = '') {
    if (this.readyState === FakeWebSocket.CLOSED) return
    this.readyState = FakeWebSocket.CLOSED
    this.onclose?.({ code, reason })
  }

  open() {
    this.readyState = FakeWebSocket.OPEN
    this.onopen?.()
  }

  receive(obj: Record<string, unknown>) {
    this.onmessage?.({ data: JSON.stringify(obj) })
  }
}

beforeEach(() => {
  FakeWebSocket.instances = []
  vi.useFakeTimers()
  vi.stubGlobal('WebSocket', FakeWebSocket)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('selfHostSignaling（心跳、静默重连与不可重试断开）', () => {
  it('握手成功后按 15s 发送 ping，12s 未收 pong 自动关闭并静默重连，重连期间发送排队至 welcome 后冲刷', async () => {
    const connPromise = openSignaling('wss://relay.liangye.asia/signal', 'ab1234', 'peer-1')
    const first = FakeWebSocket.instances[0]!
    expect(first.url).toContain('room=AB1234')
    first.open()
    expect(JSON.parse(first.sent[0]!)).toEqual({ type: 'join', roomId: 'ab1234', peerId: 'peer-1' })

    first.receive({ type: 'welcome', peerId: 'peer-1', roomId: 'ab1234', hostId: 'peer-1', members: ['peer-1'], relay: true })
    const conn = await connPromise
    expect(conn.hostId).toBe('peer-1')
    expect(conn.relaySupported).toBe(true)

    const onClose = vi.fn()
    conn.onClose(onClose)

    // 15s 发 ping，再过 12s 无 pong 触发主动关闭并调度 300ms 后重连
    vi.advanceTimersByTime(15_000)
    expect(first.sent).toContain('{"type":"ping"}')
    vi.advanceTimersByTime(12_000)
    expect(first.readyState).toBe(FakeWebSocket.CLOSED)
    expect(onClose).not.toHaveBeenCalled()

    // 断线期间发送的消息先排队
    conn.send({ type: 'relay', data: { step: 1 } })
    vi.advanceTimersByTime(300)
    const second = FakeWebSocket.instances[1]!
    expect(second).toBeDefined()
    second.open()
    // 未收到 welcome 前队列消息不应提前发送
    expect(second.sent).toHaveLength(1)
    expect(JSON.parse(second.sent[0]!)).toEqual({ type: 'join', roomId: 'ab1234', peerId: 'peer-1' })

    second.receive({ type: 'welcome', peerId: 'peer-1', roomId: 'ab1234', hostId: 'peer-0', members: ['peer-0', 'peer-1'], relay: true })
    expect(conn.hostId).toBe('peer-0')
    expect(second.sent).toHaveLength(2)
    expect(JSON.parse(second.sent[1]!)).toEqual({ type: 'relay', data: { step: 1 } })
    conn.close()
  })

  it('重连后 8s 内未收到 welcome（半开死链）会自动关闭并再次重连', async () => {
    const connPromise = openSignaling('wss://relay.liangye.asia/signal', 'R001', 'peer-1')
    const first = FakeWebSocket.instances[0]!
    first.open()
    first.receive({ type: 'welcome', peerId: 'peer-1', roomId: 'R001', hostId: 'peer-1', members: ['peer-1'], relay: true })
    const conn = await connPromise

    first.close(1006, 'abnormal')
    vi.advanceTimersByTime(300)
    const second = FakeWebSocket.instances[1]!
    second.open()
    // 一直不回 welcome → 8s 后超时关闭
    vi.advanceTimersByTime(8_000)
    expect(second.readyState).toBe(FakeWebSocket.CLOSED)
    // 触发下一次退避（1000ms）
    vi.advanceTimersByTime(1_000)
    expect(FakeWebSocket.instances).toHaveLength(3)
    conn.close()
  })

  it.each([
    [4008, 'room_full'],
    [1009, 'message_too_large'],
    [1000, 'replaced'],
  ] as const)('不可重试关闭码 (%s, %s) 立即触发 onClose 且不重连', async (code, reason) => {
    const connPromise = openSignaling('wss://relay.liangye.asia/signal', 'R002', 'peer-1')
    const first = FakeWebSocket.instances[0]!
    first.open()
    first.receive({ type: 'welcome', peerId: 'peer-1', roomId: 'R002', hostId: 'peer-1', members: ['peer-1'], relay: true })
    const conn = await connPromise
    const onClose = vi.fn()
    conn.onClose(onClose)

    first.close(code, reason)
    expect(onClose).toHaveBeenCalledOnce()
    vi.advanceTimersByTime(10_000)
    expect(FakeWebSocket.instances).toHaveLength(1)
  })

  it('首连 1s 后发送首轮 ping 测得 RTT，并在重连抖动期间上报 reconnecting→connected 状态变化', async () => {
    const connPromise = openSignaling('wss://relay.liangye.asia/signal', '5832', 'peer-1')
    const first = FakeWebSocket.instances[0]!
    first.open()
    first.receive({ type: 'welcome', peerId: 'peer-1', roomId: '5832', hostId: 'peer-1', members: ['peer-1'], relay: true })
    const conn = await connPromise

    const states: Array<{ connectionState: string; rttMs: number | null }> = []
    conn.onHealthChange?.((s) => states.push({ connectionState: s.connectionState, rttMs: s.rttMs }))
    expect(conn.getHealth?.()).toEqual({ connectionState: 'connected', rttMs: null, rttP95Ms: null })

    // 1s 后发出首轮 ping，45ms 后收到 pong → RTT 记录为 45ms
    vi.advanceTimersByTime(1_000)
    expect(first.sent).toContain('{"type":"ping"}')
    vi.advanceTimersByTime(45)
    first.receive({ type: 'pong' })
    expect(conn.getHealth?.()).toEqual({ connectionState: 'connected', rttMs: 45, rttP95Ms: 45 })

    // 异常断开 → 进入 reconnecting 并清空 RTT
    first.close(1006, 'network_drop')
    expect(conn.getHealth?.()).toEqual({ connectionState: 'reconnecting', rttMs: null, rttP95Ms: null })

    // 重连成功 → 恢复 connected
    vi.advanceTimersByTime(300)
    const second = FakeWebSocket.instances[1]!
    second.open()
    second.receive({ type: 'welcome', peerId: 'peer-1', roomId: '5832', hostId: 'peer-1', members: ['peer-1'], relay: true })
    expect(conn.getHealth?.().connectionState).toBe('connected')
    expect(states.map((s) => s.connectionState)).toEqual(['connected', 'reconnecting', 'connected'])
    conn.close()
  })
})
