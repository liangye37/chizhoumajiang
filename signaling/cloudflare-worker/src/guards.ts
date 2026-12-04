// Cloudflare Workers 中继防护辅助函数（纯标准 Web API，便于 Wrangler 打包与 Vitest 单测复用）

export const DEFAULT_MAX_PEERS_PER_ROOM = 8
export const DEFAULT_MAX_MESSAGE_BYTES = 131_072 // 128 KiB，覆盖整局结算/重连单帧快照
export const DEFAULT_MAX_META_BYTES = 8_192 // 8 KiB
export const MAX_ROOM_ID_LENGTH = 16
export const MAX_PEER_ID_LENGTH = 64
export const EXTRA_HANDSHAKE_SOCKETS = 4

export interface RelayLimits {
  maxPeersPerRoom: number
  maxMessageBytes: number
  maxMetaBytes: number
  maxPendingSockets: number
}

export interface RelayEnvConfig {
  ALLOWED_ORIGINS?: string
  MAX_PEERS_PER_ROOM?: string
  MAX_MESSAGE_BYTES?: string
  MAX_META_BYTES?: string
}

const textEncoder = new TextEncoder()

export function parsePositiveInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (!raw) return fallback
  const parsed = Number.parseInt(raw.trim(), 10)
  if (!Number.isFinite(parsed) || parsed < min) return fallback
  return Math.min(parsed, max)
}

export function resolveRelayLimits(env: RelayEnvConfig | undefined): RelayLimits {
  const maxPeersPerRoom = parsePositiveInt(env?.MAX_PEERS_PER_ROOM, DEFAULT_MAX_PEERS_PER_ROOM, 2, 64)
  const maxMessageBytes = parsePositiveInt(env?.MAX_MESSAGE_BYTES, DEFAULT_MAX_MESSAGE_BYTES, 4_096, 1_048_576)
  const maxMetaBytes = parsePositiveInt(env?.MAX_META_BYTES, DEFAULT_MAX_META_BYTES, 512, 65_536)
  return {
    maxPeersPerRoom,
    maxMessageBytes,
    maxMetaBytes,
    maxPendingSockets: maxPeersPerRoom + EXTRA_HANDSHAKE_SOCKETS,
  }
}

export function parseAllowedOrigins(raw: string | undefined): string[] {
  if (!raw) return []
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
}

function matchOriginPattern(origin: string, pattern: string): boolean {
  if (pattern === '*') return true

  let parsedOrigin: URL
  try {
    parsedOrigin = new URL(origin)
  } catch {
    return false
  }
  if (parsedOrigin.origin !== origin) return false

  const match = /^(https?):\/\/([^/:]+)(?::(\*|\d+))?$/i.exec(pattern)
  if (!match) return false

  const patternProtocol = `${match[1].toLowerCase()}:`
  const patternHost = match[2].toLowerCase()
  const patternPort = match[3] ?? ''

  if (parsedOrigin.protocol !== patternProtocol) return false

  const originHost = parsedOrigin.hostname.toLowerCase()
  if (patternHost.startsWith('*.')) {
    const suffix = patternHost.slice(1) // ".example.com"
    if (originHost.length <= suffix.length || !originHost.endsWith(suffix)) return false
  } else if (originHost !== patternHost) {
    return false
  }

  if (patternPort === '*') return true
  return parsedOrigin.port === patternPort
}

/**
 * 校验请求 Origin 是否在允许列表中：
 * - 未配置 ALLOWED_ORIGINS 或包含 `*`：放行（保持开箱即用/显式开放模式）。
 * - 配置了白名单：必须携带 Origin 且命中白名单中的任意一条规则。
 */
export function isOriginAllowed(origin: string | null, allowedOriginsRaw: string | undefined): boolean {
  const patterns = parseAllowedOrigins(allowedOriginsRaw)
  if (patterns.length === 0 || patterns.includes('*')) return true
  if (!origin) return false
  return patterns.some((pattern) => matchOriginPattern(origin, pattern))
}

export function buildCorsHeaders(
  origin: string | null,
  allowedOriginsRaw: string | undefined,
): Record<string, string> {
  const base: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  }
  const patterns = parseAllowedOrigins(allowedOriginsRaw)
  if (patterns.length === 0 || patterns.includes('*')) {
    return { ...base, 'Access-Control-Allow-Origin': '*' }
  }
  if (origin && isOriginAllowed(origin, allowedOriginsRaw)) {
    return { ...base, 'Access-Control-Allow-Origin': origin, Vary: 'Origin' }
  }
  return { ...base, Vary: 'Origin' }
}

export function utf8ByteLength(raw: string | ArrayBuffer): number {
  if (typeof raw === 'string') {
    return textEncoder.encode(raw).byteLength
  }
  return raw.byteLength
}

export function sanitizeRoomId(raw: string | null | undefined): string {
  const cleaned = String(raw ?? '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, MAX_ROOM_ID_LENGTH)
  return cleaned || 'GLOBAL'
}

export function sanitizePeerId(raw: unknown): string {
  const cleaned = typeof raw === 'string' ? raw.trim().slice(0, MAX_PEER_ID_LENGTH) : ''
  return cleaned
}
