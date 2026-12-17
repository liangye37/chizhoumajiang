// Cloudflare Workers + Durable Objects 房间 WebSocket 转发服务
// 免费额度即可承载好友日常联机：每个 4 位数字房间码独占一个 Durable Object，
// 协议与 scripts/lan-server.mjs 完全一致（welcome 带 relay: true，直接转发业务消息，
// 无需 WebRTC 打洞或 TURN，安卓/iOS/PC 浏览器及微信内均可直连）。

import {
  buildCorsHeaders,
  isOriginAllowed,
  resolveRelayLimits,
  sanitizePeerId,
  sanitizeRoomId,
  utf8ByteLength,
  type RelayEnvConfig,
  type RelayLimits,
} from './guards'

export interface Env extends RelayEnvConfig {
  ROOMS: DurableObjectNamespace
}

interface Attachment {
  peerId: string
  roomId: string
  joinedAt: number
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get('Origin')
    const corsHeaders = buildCorsHeaders(origin, env.ALLOWED_ORIGINS)

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders })
    }
    const url = new URL(request.url)

    if (url.pathname === '/health' || url.pathname === '/') {
      return new Response(JSON.stringify({ ok: true, service: 'chizhou-mahjong-relay', relay: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders },
      })
    }

    if (url.pathname !== '/signal') {
      return new Response('Not Found', { status: 404, headers: corsHeaders })
    }

    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket', { status: 426, headers: corsHeaders })
    }

    if (!isOriginAllowed(origin, env.ALLOWED_ORIGINS)) {
      return new Response(JSON.stringify({ ok: false, error: 'origin_not_allowed' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders },
      })
    }

    const roomId = sanitizeRoomId(url.searchParams.get('room'))
    const id = env.ROOMS.idFromName(roomId)
    return env.ROOMS.get(id).fetch(request)
  },
}

export class RoomRelay implements DurableObject {
  private meta: Record<string, unknown> | null = null
  private metaLoaded = false
  private state: DurableObjectState
  private limits: RelayLimits

  constructor(state: DurableObjectState, env: Env) {
    this.state = state
    this.limits = resolveRelayLimits(env)
    this.state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"type":"ping"}', '{"type":"pong"}'))
  }

  private async getMeta(): Promise<Record<string, unknown> | null> {
    if (!this.metaLoaded) {
      this.meta = (await this.state.storage.get<Record<string, unknown>>('meta')) ?? null
      this.metaLoaded = true
    }
    return this.meta
  }

  private async setMeta(nextMeta: Record<string, unknown> | null): Promise<void> {
    this.meta = nextMeta
    this.metaLoaded = true
    if (nextMeta === null) {
      await this.state.storage.delete('meta')
    } else {
      await this.state.storage.put('meta', nextMeta)
    }
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket', { status: 426 })
    }

    // 防止未发送 join 的裸连接占满 Durable Object（预留少量余量给断线重连握手）
    if (this.state.getWebSockets().length >= this.limits.maxPendingSockets) {
      return new Response(JSON.stringify({ ok: false, error: 'room_full' }), {
        status: 429,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      })
    }

    const pair = new WebSocketPair()
    const [client, server] = Object.values(pair)
    this.state.acceptWebSocket(server)
    return new Response(null, { status: 101, webSocket: client })
  }

  private orderedSockets(roomId?: string): Array<{ ws: WebSocket; att: Attachment }> {
    const list: Array<{ ws: WebSocket; att: Attachment }> = []
    for (const ws of this.state.getWebSockets()) {
      const att = ws.deserializeAttachment() as Attachment | null
      if (att && att.peerId && (!roomId || att.roomId === roomId)) list.push({ ws, att })
    }
    list.sort((a, b) => a.att.joinedAt - b.att.joinedAt)
    return list
  }

  private sendJson(ws: WebSocket, obj: unknown): void {
    try {
      ws.send(JSON.stringify(obj))
    } catch {
      // 对端已断开时忽略
    }
  }

  private broadcast(obj: unknown, excludePeerId?: string, roomId?: string): void {
    for (const { ws, att } of this.orderedSockets(roomId)) {
      if (excludePeerId && att.peerId === excludePeerId) continue
      this.sendJson(ws, obj)
    }
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    if (utf8ByteLength(raw) > this.limits.maxMessageBytes) {
      this.sendJson(ws, { type: 'error', code: 'message_too_large', message: '消息体积超出限制' })
      try { ws.close(1009, 'message_too_large') } catch { /* noop */ }
      this.handleDisconnect(ws)
      return
    }

    const text = typeof raw === 'string' ? raw : new TextDecoder().decode(raw)
    let msg: Record<string, unknown>
    try {
      msg = JSON.parse(text) as Record<string, unknown>
    } catch {
      return
    }
    if (!msg || typeof msg !== 'object') return

    const type = msg.type

    if (type === 'ping') {
      this.sendJson(ws, { type: 'pong' })
      return
    }

    if (type === 'join') {
      const roomId = sanitizeRoomId(typeof msg.roomId === 'string' ? msg.roomId : '')
      if (!msg.roomId || !String(msg.roomId).trim()) {
        this.sendJson(ws, { type: 'error', message: '缺少 roomId' })
        return
      }
      const peerId = sanitizePeerId(msg.peerId) || `p-${crypto.randomUUID().slice(0, 12)}`

      // 若同一 peerId 正在静默重连，接管其旧连接并保留原 joinedAt（房主重连不丢房主位）
      const existingList = this.orderedSockets(roomId)
      let inheritedJoinedAt: number | null = null
      for (const item of existingList) {
        if (item.ws !== ws && item.att.peerId === peerId) {
          inheritedJoinedAt = inheritedJoinedAt === null
            ? item.att.joinedAt
            : Math.min(inheritedJoinedAt, item.att.joinedAt)
          item.ws.serializeAttachment(null)
          try { item.ws.close(1000, 'replaced') } catch { /* noop */ }
        }
      }

      const remainingBeforeJoin = this.orderedSockets(roomId).filter((item) => item.ws !== ws)
      const activeDistinctPeers = new Set(remainingBeforeJoin.map((item) => item.att.peerId))
      if (!activeDistinctPeers.has(peerId) && activeDistinctPeers.size >= this.limits.maxPeersPerRoom) {
        this.sendJson(ws, { type: 'error', code: 'room_full', message: '房间人数已达上限' })
        try { ws.close(4008, 'room_full') } catch { /* noop */ }
        return
      }

      // 若原房主短时断连（旧 socket 已被 handleDisconnect 清理，但房间内仍有其他成员、meta 尚未清空）
      // 随后使用同一 peerId 静默重连：恢复其最早加入序号，避免房主位被误移交给客机导致后续重进端全部拒收房主消息。
      let effectiveJoinedAt = inheritedJoinedAt
      if (effectiveJoinedAt === null) {
        const meta = await this.getMeta()
        if (meta && typeof meta.hostPeerId === 'string' && meta.hostPeerId === peerId) {
          const earliest = remainingBeforeJoin[0]?.att.joinedAt
          effectiveJoinedAt = earliest != null ? Math.min(earliest - 1, Date.now()) : Date.now()
        }
      }

      const att: Attachment = { peerId, roomId, joinedAt: effectiveJoinedAt ?? Date.now() }
      ws.serializeAttachment(att)

      const members = this.orderedSockets(roomId)
      const hostId = members[0]?.att.peerId ?? peerId
      this.sendJson(ws, {
        type: 'welcome',
        peerId,
        roomId,
        hostId,
        members: members.map((item) => item.att.peerId),
        relay: true,
      })
      if (inheritedJoinedAt === null) {
        this.broadcast({ type: 'peer_join', peerId }, peerId, roomId)
      }
      return
    }

    const att = ws.deserializeAttachment() as Attachment | null
    if (!att?.peerId) return

    if (type === 'relay') {
      const to = typeof msg.to === 'string' ? msg.to.trim() : ''
      if (to) {
        const target = this.orderedSockets(att.roomId).find((item) => item.att.peerId === to)
        if (target) this.sendJson(target.ws, { type: 'relay', from: att.peerId, data: msg.data })
      } else {
        this.broadcast({ type: 'relay', from: att.peerId, data: msg.data }, att.peerId, att.roomId)
      }
      return
    }

    if (type === 'signal') {
      const to = typeof msg.to === 'string' ? msg.to.trim() : ''
      if (!to) return
      const target = this.orderedSockets(att.roomId).find((item) => item.att.peerId === to)
      if (target) this.sendJson(target.ws, { type: 'signal', from: att.peerId, data: msg.data })
      return
    }

    if (type === 'announce') {
      const hostId = this.orderedSockets(att.roomId)[0]?.att.peerId
      if (hostId === att.peerId) {
        const nextMeta = (msg.meta && typeof msg.meta === 'object') ? (msg.meta as Record<string, unknown>) : null
        if (nextMeta && utf8ByteLength(JSON.stringify(nextMeta)) > this.limits.maxMetaBytes) {
          this.sendJson(ws, { type: 'error', code: 'meta_too_large', message: '房间元数据超出限制' })
          return
        }
        await this.setMeta(nextMeta)
      }
      this.sendJson(ws, { type: 'announce_ok' })
      return
    }

    if (type === 'meta_req') {
      this.sendJson(ws, { type: 'meta', meta: await this.getMeta() })
      return
    }

    if (type === 'leave') {
      try { ws.close(1000, 'leave') } catch { /* noop */ }
      await this.handleDisconnect(ws)
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    await this.handleDisconnect(ws)
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.handleDisconnect(ws)
  }

  private async handleDisconnect(ws: WebSocket): Promise<void> {
    const att = ws.deserializeAttachment() as Attachment | null
    if (!att?.peerId) return
    ws.serializeAttachment(null)
    const remaining = this.orderedSockets(att.roomId).filter((item) => item.ws !== ws)
    if (remaining.length === 0) {
      await this.setMeta(null)
      return
    }
    const nextHostId = remaining[0]?.att.peerId ?? null
    for (const item of remaining) {
      this.sendJson(item.ws, { type: 'peer_leave', peerId: att.peerId, hostId: nextHostId })
    }
  }
}
