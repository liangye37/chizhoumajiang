// 局域网 WebSocket 直连房间：当信令服务器（scripts/lan-server.mjs）支持 `relay: true` 时，
// 业务消息直接走同一条局域网 WebSocket 转发，彻底绕开手机/Android 浏览器在 HTTP 非安全上下文
// 下 WebRTC mDNS `.local` 候选解析失败、随机 UDP 端口被防火墙拦截及 WebView 限制等问题。
import type { SignalingConnection, SignalingHealthSnapshot } from './selfHostSignaling'

export interface WsRelayRoomExtension {
  __wsRelay?: boolean
  getRelayHealth?: () => SignalingHealthSnapshot
  onRelayHealthChange?: (callback: (snapshot: SignalingHealthSnapshot) => void) => () => void
}

const DEFAULT_RELAY_HEALTH: SignalingHealthSnapshot = {
  connectionState: 'connected',
  rttMs: null,
  rttP95Ms: null,
}

export function createWsRelayRoom(signaling: SignalingConnection): VibeHubSDK.Room & WsRelayRoomExtension {
  const isHost = signaling.peerId === signaling.hostId
  let currentHostId = signaling.hostId
  const messageHandlers: Array<(message: unknown, fromPeerId: string) => void> = []
  const peerHandlers: Array<(event: VibeHubSDK.PeerEvent) => void> = []
  const healthHandlers = new Set<(snapshot: SignalingHealthSnapshot) => void>()
  const openPeers = new Set<string>()
  const unsubscribes: Array<() => void> = []
  let left = false
  let lastHealth: SignalingHealthSnapshot = signaling.getHealth?.() ?? DEFAULT_RELAY_HEALTH

  if (isHost) {
    for (const member of signaling.initialMembers ?? []) {
      if (member !== signaling.peerId) openPeers.add(member)
    }
  } else if (signaling.hostId && signaling.hostId !== signaling.peerId) {
    openPeers.add(signaling.hostId)
  }

  const emitPeer = (event: VibeHubSDK.PeerEvent) => {
    if (left) return
    peerHandlers.forEach((handler) => handler(event))
  }
  const emitMessage = (message: unknown, fromPeerId: string) => {
    if (left) return
    messageHandlers.forEach((handler) => handler(message, fromPeerId))
  }

  unsubscribes.push(signaling.onEvent((event) => {
    if (left) return
    if (event.type === 'relay') {
      emitMessage(event.data, event.from)
    } else if (event.type === 'welcome') {
      currentHostId = event.hostId
      const nextPeers = new Set<string>()
      if (isHost) {
        for (const member of event.members) {
          if (member !== signaling.peerId) nextPeers.add(member)
        }
      } else if (event.hostId && event.hostId !== signaling.peerId) {
        nextPeers.add(event.hostId)
      }
      for (const peerId of [...openPeers]) {
        if (!nextPeers.has(peerId)) {
          openPeers.delete(peerId)
          emitPeer({ type: 'leave', id: peerId })
        }
      }
      for (const peerId of nextPeers) {
        if (!openPeers.has(peerId)) {
          openPeers.add(peerId)
          emitPeer({ type: 'join', id: peerId })
        }
      }
    } else if (event.type === 'peer_join') {
      if (event.peerId !== signaling.peerId && !openPeers.has(event.peerId)) {
        if (isHost || event.peerId === currentHostId) {
          openPeers.add(event.peerId)
          emitPeer({ type: 'join', id: event.peerId })
        }
      }
    } else if (event.type === 'peer_leave') {
      if (openPeers.delete(event.peerId)) {
        emitPeer({ type: 'leave', id: event.peerId })
      }
    }
  }))

  unsubscribes.push(signaling.onClose(() => {
    if (left) return
    lastHealth = { connectionState: 'closed', rttMs: null, rttP95Ms: null }
    healthHandlers.forEach((handler) => handler(lastHealth))
    const dropped = [...openPeers]
    openPeers.clear()
    for (const id of dropped) {
      emitPeer({ type: 'leave', id })
    }
  }))

  if (signaling.onHealthChange) {
    unsubscribes.push(signaling.onHealthChange((snapshot) => {
      if (left) return
      lastHealth = snapshot
      healthHandlers.forEach((handler) => handler(snapshot))
    }))
  }

  function deliver(message: unknown, toPeerId?: string) {
    if (left) return
    if (toPeerId != null) {
      signaling.send({ type: 'relay', to: toPeerId, data: message })
    } else {
      signaling.send({ type: 'relay', data: message })
    }
  }

  const room: VibeHubSDK.Room & WsRelayRoomExtension = {
    __wsRelay: true,
    roomId: signaling.roomId,
    peerId: signaling.peerId,
    topology: 'host',
    isHost,
    get hostId() { return currentHostId },
    getRelayHealth() {
      return signaling.getHealth?.() ?? lastHealth
    },
    onRelayHealthChange(callback) {
      healthHandlers.add(callback)
      return () => { healthHandlers.delete(callback) }
    },
    data: {} as VibeHubSDK.DataStore,
    state: {} as VibeHubSDK.StateManager,
    sync: {} as VibeHubSDK.SnapshotInterpolator,
    onMessage(callback) {
      messageHandlers.push(callback)
      return room
    },
    onPeer(callback) {
      peerHandlers.push(callback)
      return room
    },
    send(message, toPeerId) {
      deliver(message, toPeerId)
    },
    sendRealtime(message, toPeerId) {
      deliver(message, toPeerId)
    },
    peers() {
      const health = signaling.getHealth?.() ?? lastHealth
      return [...openPeers].map((id) => ({
        id,
        open: true,
        latency: health.rttMs ?? 0,
        jitter: 0,
        relay: false,
        realtime: true,
        reconnecting: false,
      }))
    },
    networkStats() {
      const health = signaling.getHealth?.() ?? lastHealth
      if (health.rttP95Ms != null) {
        return {
          state: 'direct',
          quality: { rttP95Ms: health.rttP95Ms },
        } as VibeHubSDK.NetworkStats
      }
      return { state: 'direct' } as VibeHubSDK.NetworkStats
    },
    async diagnostics() {
      return { capturedAt: new Date().toISOString() } as VibeHubSDK.RoomDiagnostics
    },
    reconnect() { /* 局域网直连无需 WebRTC 重连 */ },
    async announce(metadata = {}) {
      const meta: VibeHubSDK.RoomMetadata = {
        roomId: signaling.roomId,
        players: openPeers.size + 1,
        hostPeerId: signaling.peerId,
        ...metadata,
      }
      signaling.send({ type: 'announce', meta })
      return { ok: true }
    },
    async close() {
      room.leave()
      return { ok: true }
    },
    leave() {
      if (left) return
      left = true
      openPeers.clear()
      healthHandlers.clear()
      unsubscribes.forEach((unsubscribe) => unsubscribe())
      unsubscribes.length = 0
      signaling.close()
    },
  }

  return room
}
