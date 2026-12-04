import { describe, expect, it } from 'vitest'
import {
  DEFAULT_MAX_MESSAGE_BYTES,
  DEFAULT_MAX_META_BYTES,
  DEFAULT_MAX_PEERS_PER_ROOM,
  buildCorsHeaders,
  isOriginAllowed,
  resolveRelayLimits,
  sanitizePeerId,
  sanitizeRoomId,
  utf8ByteLength,
} from '../../../../../signaling/cloudflare-worker/src/guards'

const DEFAULT_ORIGINS = [
  'https://liangye37.github.io',
  'https://liangye.asia',
  'https://*.liangye.asia',
  'http://localhost:*',
  'http://127.0.0.1:*',
].join(',')

describe('Cloudflare Workers relay guards', () => {
  it('校验 Origin 白名单（精确域名、通配子域与通配端口）', () => {
    expect(isOriginAllowed('https://liangye37.github.io', DEFAULT_ORIGINS)).toBe(true)
    expect(isOriginAllowed('https://liangye.asia', DEFAULT_ORIGINS)).toBe(true)
    expect(isOriginAllowed('https://play.liangye.asia', DEFAULT_ORIGINS)).toBe(true)
    expect(isOriginAllowed('https://a.b.liangye.asia', DEFAULT_ORIGINS)).toBe(true)
    expect(isOriginAllowed('http://localhost:5173', DEFAULT_ORIGINS)).toBe(true)
    expect(isOriginAllowed('http://localhost', DEFAULT_ORIGINS)).toBe(true)
    expect(isOriginAllowed('http://127.0.0.1:4173', DEFAULT_ORIGINS)).toBe(true)

    // 拒绝非白名单、伪造后缀、协议不匹配及缺失 Origin
    expect(isOriginAllowed(null, DEFAULT_ORIGINS)).toBe(false)
    expect(isOriginAllowed('https://evil.example.com', DEFAULT_ORIGINS)).toBe(false)
    expect(isOriginAllowed('https://evilliangye.asia', DEFAULT_ORIGINS)).toBe(false)
    expect(isOriginAllowed('http://liangye37.github.io', DEFAULT_ORIGINS)).toBe(false)
    expect(isOriginAllowed('https://liangye37.github.io:8443', DEFAULT_ORIGINS)).toBe(false)
    expect(isOriginAllowed('https://localhost:5173', DEFAULT_ORIGINS)).toBe(false)
  })

  it('未配置白名单或配置 * 时放行全部来源并返回通配 CORS', () => {
    expect(isOriginAllowed(null, undefined)).toBe(true)
    expect(isOriginAllowed('https://any.example.com', '')).toBe(true)
    expect(isOriginAllowed('https://any.example.com', '*')).toBe(true)
    expect(buildCorsHeaders('https://any.example.com', '*')['Access-Control-Allow-Origin']).toBe('*')
  })

  it('白名单模式下仅回显命中来源并附带 Vary: Origin', () => {
    const allowed = buildCorsHeaders('https://liangye37.github.io', DEFAULT_ORIGINS)
    expect(allowed['Access-Control-Allow-Origin']).toBe('https://liangye37.github.io')
    expect(allowed.Vary).toBe('Origin')

    const denied = buildCorsHeaders('https://evil.example.com', DEFAULT_ORIGINS)
    expect(denied['Access-Control-Allow-Origin']).toBeUndefined()
    expect(denied.Vary).toBe('Origin')
  })

  it('解析人数与字节限制并对异常值回退到安全默认值', () => {
    const defaults = resolveRelayLimits(undefined)
    expect(defaults.maxPeersPerRoom).toBe(DEFAULT_MAX_PEERS_PER_ROOM)
    expect(defaults.maxMessageBytes).toBe(DEFAULT_MAX_MESSAGE_BYTES)
    expect(defaults.maxMetaBytes).toBe(DEFAULT_MAX_META_BYTES)
    expect(defaults.maxPendingSockets).toBe(DEFAULT_MAX_PEERS_PER_ROOM + 4)

    const custom = resolveRelayLimits({
      MAX_PEERS_PER_ROOM: '6',
      MAX_MESSAGE_BYTES: '65536',
      MAX_META_BYTES: '4096',
    })
    expect(custom).toEqual({
      maxPeersPerRoom: 6,
      maxMessageBytes: 65536,
      maxMetaBytes: 4096,
      maxPendingSockets: 10,
    })

    // 越界或非数字值安全回退/截断
    const clamped = resolveRelayLimits({
      MAX_PEERS_PER_ROOM: '999',
      MAX_MESSAGE_BYTES: '10',
      MAX_META_BYTES: 'abc',
    })
    expect(clamped.maxPeersPerRoom).toBe(64)
    expect(clamped.maxMessageBytes).toBe(DEFAULT_MAX_MESSAGE_BYTES)
    expect(clamped.maxMetaBytes).toBe(DEFAULT_MAX_META_BYTES)
  })

  it('正确计算 UTF-8 多字节长度并清洗 roomId / peerId', () => {
    expect(utf8ByteLength('abc')).toBe(3)
    expect(utf8ByteLength('池州麻将')).toBe(12)
    expect(utf8ByteLength(new ArrayBuffer(256))).toBe(256)

    expect(sanitizeRoomId(' ab-12/34! ')).toBe('AB-1234')
    expect(sanitizeRoomId('')).toBe('GLOBAL')
    expect(sanitizePeerId('  p-123  ')).toBe('p-123')
    expect(sanitizePeerId('a'.repeat(100)).length).toBe(64)
  })
})
