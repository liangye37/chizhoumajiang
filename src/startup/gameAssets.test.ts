import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createGameAssetLoader,
  resolveDemandedAssets,
  resolveInitialStartupDemands,
  type GameAsset,
} from './gameAssets'
import { TABLE_THEME_PREFERENCE_STORAGE_KEY } from '../components/table/three/tableThemePreference'

const SAMPLE_MANIFEST: GameAsset[] = [
  { path: 'assets/mountGame.js', size: 100, revision: 'rev-js', group: 'core' },
  { path: 'audio/bg.ogg', size: 200, revision: 'rev-bg', group: 'core' },
  { path: 'themes/previews/v1/jade.svg', size: 10, revision: 'rev-svg', group: 'core' },
  { path: 'themes/lobby/v1/jade.png', size: 50, revision: 'rev-hero-jade', group: 'lobbyHero', theme: 'jade' },
  { path: 'themes/lobby/v1/rosewood.png', size: 60, revision: 'rev-hero-rose', group: 'lobbyHero', theme: 'rosewood' },
  { path: 'img/llm/deepseek/llm-avatar-wenjian.webp', size: 80, revision: 'rev-llm-avatar', group: 'llmShared' },
  { path: 'img/llm-table.webp', size: 90, revision: 'rev-llm-table', group: 'llmTable' },
  { path: 'themes/llm-anime/v1/characters/deepseek/actions/win.webp', size: 300, revision: 'rev-anime-win', group: 'llmAnime' },
]

function makeStorage(entries: Record<string, string>) {
  return { getItem: (key: string) => entries[key] ?? null }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('resolveInitialStartupDemands', () => {
  it('默认仅需求 core + jade 主题，不拉取重资源主题', () => {
    expect(resolveInitialStartupDemands('', makeStorage({}))).toEqual([
      { kind: 'core' },
      { kind: 'theme', name: 'jade' },
    ])
  })

  it('优先使用 URL 主题参数，其次读取本地偏好，最后按 LLM 开关自动启用 llm 主题', () => {
    expect(resolveInitialStartupDemands('?theme=llmAnime', makeStorage({
      [TABLE_THEME_PREFERENCE_STORAGE_KEY]: 'rosewood',
    }))).toEqual([
      { kind: 'core' },
      { kind: 'theme', name: 'llmAnime' },
    ])

    expect(resolveInitialStartupDemands('', makeStorage({
      [TABLE_THEME_PREFERENCE_STORAGE_KEY]: 'rosewood',
      'llm.providers': JSON.stringify({ enabled: true }),
    }))).toEqual([
      { kind: 'core' },
      { kind: 'theme', name: 'rosewood' },
    ])

    expect(resolveInitialStartupDemands('', makeStorage({
      'llm.providers': JSON.stringify({ enabled: true }),
    }))).toEqual([
      { kind: 'core' },
      { kind: 'theme', name: 'llm' },
    ])
  })
})

describe('resolveDemandedAssets', () => {
  it('jade 启动严格排除 llmAnime / llmShared / llmTable 与其他主题首图', () => {
    const selected = resolveDemandedAssets(SAMPLE_MANIFEST, [{ kind: 'core' }, { kind: 'theme', name: 'jade' }])
    expect(selected.map(a => a.path)).toEqual([
      'assets/mountGame.js',
      'audio/bg.ogg',
      'themes/previews/v1/jade.svg',
      'themes/lobby/v1/jade.png',
    ])
  })

  it('llmAnime 按需需求只拉取 llmShared + llmAnime，不拉取 llmTable', () => {
    const selected = resolveDemandedAssets(SAMPLE_MANIFEST, [{ kind: 'theme', name: 'llmAnime' }])
    expect(selected.map(a => a.path)).toEqual([
      'img/llm/deepseek/llm-avatar-wenjian.webp',
      'themes/llm-anime/v1/characters/deepseek/actions/win.webp',
    ])
  })

  it('llmAI 按需需求只拉取 llmShared 头像包', () => {
    const selected = resolveDemandedAssets(SAMPLE_MANIFEST, [{ kind: 'llmAI' }])
    expect(selected.map(a => a.path)).toEqual([
      'img/llm/deepseek/llm-avatar-wenjian.webp',
    ])
  })
})

describe('createGameAssetLoader', () => {
  it('按需下载、缓存命中跳过网络，且 pruneObsolete 以全量清单为准不误删未选主题缓存', async () => {
    const base = new URL('https://example.test/game/')
    const payloadA = new Uint8Array([1, 2, 3, 4])
    const payloadB = new Uint8Array([5, 6, 7])
    const sha256 = async (bytes: Uint8Array) => {
      const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource)
      return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
    }
    const revA = await sha256(payloadA)
    const revB = await sha256(payloadB)
    const manifest: GameAsset[] = [
      { path: 'audio/a.ogg', size: payloadA.byteLength, revision: revA, group: 'core' },
      { path: 'themes/llm-anime/v1/b.webp', size: payloadB.byteLength, revision: revB, group: 'llmAnime' },
    ]

    const storedEntries = new Map<string, Request>([
      [
        new URL('themes/llm-anime/v1/b.webp', base).href,
        new Request(new URL('themes/llm-anime/v1/b.webp', base).href, {
          headers: { 'x-game-asset-revision': revB },
        }),
      ],
      [
        new URL('assets/old-deleted-chunk.js', base).href,
        new Request(new URL('assets/old-deleted-chunk.js', base).href, {
          headers: { 'x-game-asset-revision': 'obsolete' },
        }),
      ],
    ])
    const fakeCache = {
      keys: vi.fn(async () => [...storedEntries.values()]),
      delete: vi.fn(async (req: Request) => storedEntries.delete(req.url)),
      put: vi.fn(async (req: Request) => { storedEntries.set(req.url, req) }),
    } as unknown as Cache

    const postMessage = vi.fn()
    const fetchedUrls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      fetchedUrls.push(url)
      return new Response(payloadA, { status: 200, headers: { 'content-type': 'audio/ogg' } })
    }))

    const loader = createGameAssetLoader(manifest, {
      base,
      openCache: async () => fakeCache,
      registerSw: async () => ({ active: { postMessage } } as unknown as ServiceWorkerRegistration),
    })

    // 仅拉取 core：只下 audio/a.ogg，不请求 llmAnime
    await loader.ensureAssets([{ kind: 'core' }])
    expect(fetchedUrls).toEqual([new URL('audio/a.ogg', base).href])

    // 再次请求 llmAnime：因缓存命中 revB，不触发网络
    await loader.ensureAssets([{ kind: 'theme', name: 'llmAnime' }])
    expect(fetchedUrls).toHaveLength(1)

    // pruneObsolete 只清理不在全量清单里的旧 chunk，不能误删已缓存的 llmAnime
    await loader.pruneObsolete()
    expect(postMessage).toHaveBeenCalledWith({
      type: 'prune-game-assets',
      obsolete: [new URL('assets/old-deleted-chunk.js', base).href],
    })
  })
})
