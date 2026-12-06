import { TABLE_THEME_PREFERENCE_STORAGE_KEY } from '../components/table/three/tableThemePreference'
import { isTableThemeName, type TableThemeName } from '../theme/themeIdentity'

export type GameAssetGroup =
  | 'core'
  | 'lobbyHero'
  | 'llmAvatar'
  | 'llmTable'
  | 'llmAnimeBase'
  | 'llmAnimeChar'
  // 兼容旧清单分组名
  | 'llmShared'
  | 'llmAnime'

export interface GameAsset {
  path: string
  size: number
  revision: string
  group?: GameAssetGroup
  theme?: string
  character?: string
}

export interface AssetProgress {
  readyBytes: number
  totalBytes: number
  complete: boolean
}

export type AssetDemand =
  | { kind: 'core' }
  | { kind: 'theme'; name: TableThemeName; characters?: readonly string[] }
  | { kind: 'animeCharacters'; characters: readonly string[] }
  | { kind: 'llmAI' }

export interface GameAssetLoader {
  ensureAssets(demands: readonly AssetDemand[], report?: (progress: AssetProgress) => void): Promise<void>
  pruneObsolete(): Promise<void>
}

interface StorageReader {
  getItem(key: string): string | null
}

const LLM_SETTINGS_STORAGE_KEY = 'llm.providers'
const ANIME_CHARACTER_STORAGE_KEY = 'llm-anime.character.v1'
const DEFAULT_ANIME_CHARACTER = 'deepseek'
const revisionHeader = 'x-game-asset-revision'

function assetBase(): URL {
  if (typeof document !== 'undefined') {
    return new URL(import.meta.env.BASE_URL, document.baseURI)
  }
  return new URL('http://localhost/')
}

function isLlmEnabledInStorage(storage?: StorageReader | null): boolean {
  if (!storage) return false
  try {
    const raw = storage.getItem(LLM_SETTINGS_STORAGE_KEY)
    if (!raw) return false
    const parsed = JSON.parse(raw) as { enabled?: unknown }
    return parsed?.enabled === true
  } catch {
    return false
  }
}

function readStartupAnimeCharacters(storage?: StorageReader | null): string[] {
  const chars = new Set<string>([DEFAULT_ANIME_CHARACTER])
  if (storage) {
    try {
      const saved = storage.getItem(ANIME_CHARACTER_STORAGE_KEY)?.trim()
      if (saved && /^[a-z0-9_-]+$/i.test(saved)) chars.add(saved)
    } catch { /* 存储不可用时仅拉取默认角色 */ }
  }
  return [...chars]
}

/** 仅按 URL / 本地主题偏好 / LLM 开关推导首屏必选资源需求，不引入完整业务模块。 */
export function resolveInitialStartupDemands(
  search: string = typeof window === 'undefined' ? '' : window.location.search,
  storage?: StorageReader | null,
): AssetDemand[] {
  const urlTheme = new URLSearchParams(search).get('theme')
  let initialTheme: TableThemeName = 'jade'
  let explicit = false

  if (urlTheme != null) {
    initialTheme = isTableThemeName(urlTheme) ? urlTheme : 'jade'
    explicit = true
  } else if (storage) {
    try {
      const stored = storage.getItem(TABLE_THEME_PREFERENCE_STORAGE_KEY)
      if (stored != null) {
        initialTheme = isTableThemeName(stored) ? stored : 'jade'
        explicit = true
      }
    } catch { /* 存储不可用时回退默认主题 */ }
  }

  if (!explicit && isLlmEnabledInStorage(storage)) {
    initialTheme = 'llm'
  }

  if (initialTheme === 'llmAnime') {
    return [
      { kind: 'core' },
      { kind: 'theme', name: 'llmAnime', characters: readStartupAnimeCharacters(storage) },
    ]
  }
  return [{ kind: 'core' }, { kind: 'theme', name: initialTheme }]
}

/** 根据需求集合从完整清单中筛选需要下载的资源（去重并保持清单顺序）。 */
export function resolveDemandedAssets(
  manifest: readonly GameAsset[],
  demands: readonly AssetDemand[],
): GameAsset[] {
  let needCore = false
  let needAllLlmAvatars = false
  let needLlmTable = false
  let needLlmAnimeBase = false
  let needAllAnimeChars = false
  const avatarCharacters = new Set<string>()
  const animeCharacters = new Set<string>()
  const heroThemes = new Set<string>()

  for (const demand of demands) {
    if (demand.kind === 'core') {
      needCore = true
    } else if (demand.kind === 'llmAI') {
      needAllLlmAvatars = true
    } else if (demand.kind === 'animeCharacters') {
      for (const id of demand.characters) {
        animeCharacters.add(id)
        avatarCharacters.add(id)
      }
      avatarCharacters.add(DEFAULT_ANIME_CHARACTER)
    } else if (demand.kind === 'theme') {
      heroThemes.add(demand.name)
      if (demand.name === 'llm') {
        needLlmTable = true
        avatarCharacters.add(DEFAULT_ANIME_CHARACTER)
      } else if (demand.name === 'llmAnime') {
        needLlmAnimeBase = true
        if (demand.characters && demand.characters.length > 0) {
          for (const id of demand.characters) {
            animeCharacters.add(id)
            avatarCharacters.add(id)
          }
          avatarCharacters.add(DEFAULT_ANIME_CHARACTER)
        } else {
          needAllAnimeChars = true
          needAllLlmAvatars = true
        }
      }
    }
  }

  const seen = new Set<string>()
  const selected: GameAsset[] = []
  for (const asset of manifest) {
    if (seen.has(asset.path)) continue
    const group = asset.group ?? 'core'
    const matched =
      (group === 'core' && needCore)
      || (group === 'lobbyHero' && Boolean(asset.theme && heroThemes.has(asset.theme)))
      || (group === 'llmTable' && needLlmTable)
      || (group === 'llmAnimeBase' && needLlmAnimeBase)
      || (group === 'llmAnimeChar' && (needAllAnimeChars || Boolean(asset.character && animeCharacters.has(asset.character))))
      || (group === 'llmAvatar' && (needAllLlmAvatars || Boolean(asset.character && avatarCharacters.has(asset.character))))
      // 兼容旧清单分组名
      || (group === 'llmShared' && (needAllLlmAvatars || avatarCharacters.size > 0))
      || (group === 'llmAnime' && (needLlmAnimeBase || needAllAnimeChars))
    if (matched) {
      seen.add(asset.path)
      selected.push(asset)
    }
  }
  return selected
}

/** 并行注册 SW（不阻塞首屏下载），并直接打开同名 CacheStorage。 */
function registerGameServiceWorker(base: URL): Promise<ServiceWorkerRegistration | undefined> {
  if (!import.meta.env.PROD || typeof navigator === 'undefined' || !('serviceWorker' in navigator) || !window.isSecureContext) {
    return Promise.resolve(undefined)
  }
  const script = new URL('game-assets-sw.js', base).href
  return (async () => {
    try {
      const workers = navigator.serviceWorker
      const previous = await workers.getRegistration(base.href)
      const existing = previous?.installing ?? previous?.waiting ?? previous?.active
      if (existing && existing.scriptURL !== script) return undefined
      return await workers.register(script, { scope: base.href })
    } catch {
      return undefined
    }
  })()
}

async function openGameCacheDirect(base: URL): Promise<Cache | undefined> {
  if (!import.meta.env.PROD || typeof caches === 'undefined' || typeof window === 'undefined' || !window.isSecureContext) {
    return undefined
  }
  try {
    return await caches.open('mahjong-game-assets:' + base.href)
  } catch {
    return undefined
  }
}

async function readAsset(asset: GameAsset, url: string, reload: boolean, report: (size: number) => void) {
  const controller = new AbortController()
  let timeout: ReturnType<typeof setTimeout>
  const resetTimeout = () => {
    clearTimeout(timeout)
    timeout = setTimeout(() => controller.abort(), 20_000)
  }
  resetTimeout()
  try {
    const response = await fetch(url, {
      headers: { 'x-game-preload': '1' },
      cache: reload ? 'reload' : globalThis.crypto?.subtle ? 'force-cache' : 'no-cache',
      signal: controller.signal,
    })
    if (!response.ok || !response.body) throw new Error('HTTP ' + response.status)
    const reader = response.body.getReader()
    const parts: BlobPart[] = []
    let received = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      resetTimeout()
      received += value.byteLength
      if (received > asset.size) throw new Error('资源大小不符')
      parts.push(value as Uint8Array<ArrayBuffer>)
      report(received)
    }
    if (received !== asset.size) throw new Error('资源不完整')
    const blob = new Blob(parts, { type: response.headers.get('content-type') ?? '' })
    if (globalThis.crypto?.subtle) {
      const digest = await globalThis.crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
      const revision = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
      if (revision !== asset.revision) throw new Error('资源版本不符')
    }
    return blob
  } finally {
    clearTimeout(timeout)
    controller.abort()
  }
}

export function createGameAssetLoader(
  manifest: readonly GameAsset[],
  options: {
    base?: URL
    openCache?: () => Promise<Cache | undefined>
    registerSw?: () => Promise<ServiceWorkerRegistration | undefined>
  } = {},
): GameAssetLoader {
  const base = options.base ?? assetBase()
  const swRegistrationPromise = (options.registerSw ?? (() => registerGameServiceWorker(base)))()
  const ready = new Set<string>()
  const progressByPath = new Map<string, number>()
  const inFlight = new Map<string, Promise<void>>()
  const listeners = new Set<() => void>()
  let cache: Cache | undefined
  let stored = new Map<string, Request>()
  let initPromise: Promise<void> | null = null

  function emitProgress() {
    listeners.forEach((fn) => fn())
  }

  function ensureInitialized(): Promise<void> {
    if (initPromise) return initPromise
    initPromise = (async () => {
      cache = await (options.openCache ?? (() => openGameCacheDirect(base)))()
      try {
        if (cache) stored = new Map((await cache.keys()).map(key => [key.url, key]))
      } catch {
        cache = undefined
      }
      const stale: Request[] = []
      for (const asset of manifest) {
        const url = new URL(asset.path, base).href
        const key = stored.get(url)
        if (key?.headers.get(revisionHeader) === asset.revision) {
          ready.add(asset.path)
          progressByPath.set(asset.path, asset.size)
        } else if (key) {
          stale.push(key)
        }
      }
      // Drop changed bytes before downloading so even a subsequent quota failure
      // cannot leave the worker serving an older response for the same public URL.
      if (cache && stale.length) {
        await Promise.all(stale.map(key => cache!.delete(key)))
      }
    })()
    return initPromise
  }

  function loadSingleAsset(asset: GameAsset): Promise<void> {
    if (ready.has(asset.path)) return Promise.resolve()
    const key = `${asset.path}::${asset.revision}`
    const existing = inFlight.get(key)
    if (existing) return existing

    const url = new URL(asset.path, base).href
    const task = (async () => {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const blob = await readAsset(asset, url, attempt > 0 || stored.has(url), (received) => {
            progressByPath.set(asset.path, received)
            emitProgress()
          })
          if (cache) {
            const reqKey = new Request(url, { headers: { [revisionHeader]: asset.revision } })
            try { await cache.put(reqKey, new Response(blob)) }
            catch { cache = undefined } // Storage quota or private mode; bytes are already fetched.
          }
          ready.add(asset.path)
          progressByPath.set(asset.path, asset.size)
          emitProgress()
          return
        } catch (error) {
          progressByPath.set(asset.path, 0)
          emitProgress()
          if (attempt === 1) {
            console.warn('游戏资源加载失败', asset.path, error)
            throw new Error(asset.path)
          }
        }
      }
    })().finally(() => {
      inFlight.delete(key)
    })

    inFlight.set(key, task)
    return task
  }

  async function ensureAssets(
    demands: readonly AssetDemand[],
    report?: (progress: AssetProgress) => void,
  ): Promise<void> {
    await ensureInitialized()
    const subset = resolveDemandedAssets(manifest, demands)
    const totalBytes = subset.reduce((sum, asset) => sum + asset.size, 0)

    const notify = () => {
      if (!report) return
      let readyBytes = 0
      let completeCount = 0
      for (const asset of subset) {
        if (ready.has(asset.path)) {
          readyBytes += asset.size
          completeCount += 1
        } else {
          readyBytes += progressByPath.get(asset.path) ?? 0
        }
      }
      report({
        readyBytes,
        totalBytes,
        complete: completeCount === subset.length,
      })
    }

    if (subset.length === 0) {
      notify()
      return
    }

    listeners.add(notify)
    notify()

    const pending = subset.filter(asset => !ready.has(asset.path))
    let next = 0
    let failure: Error | undefined

    async function worker() {
      while (!failure && next < pending.length) {
        const asset = pending[next++]
        try {
          await loadSingleAsset(asset)
        } catch (error) {
          failure ??= error instanceof Error ? error : new Error(asset.path)
        }
      }
    }

    try {
      await Promise.all(Array.from({ length: Math.min(6, pending.length) }, worker))
      notify()
      if (failure) throw failure
    } finally {
      listeners.delete(notify)
    }
  }

  async function pruneObsolete(): Promise<void> {
    await ensureInitialized()
    if (!cache || !stored.size) return
    const current = new Set(manifest.map(asset => new URL(asset.path, base).href))
    const obsolete = [...stored.keys()].filter(url => !current.has(url))
    if (!obsolete.length) return
    const registration = await swRegistrationPromise
    const target = (typeof navigator !== 'undefined' ? navigator.serviceWorker?.controller : null)
      ?? registration?.active
    if (target) {
      target.postMessage({ type: 'prune-game-assets', obsolete })
    }
  }

  return { ensureAssets, pruneObsolete }
}

/** 兼容入口：单批次预加载传入的资源清单。 */
export function createGamePreloader(assets: GameAsset[], report: (progress: AssetProgress) => void) {
  const loader = createGameAssetLoader(assets)
  return async function preload() {
    await loader.ensureAssets([{ kind: 'core' }, { kind: 'theme', name: 'jade' }, { kind: 'theme', name: 'happyMahjong' }, { kind: 'theme', name: 'rosewood' }, { kind: 'theme', name: 'llm' }, { kind: 'theme', name: 'llmAnime' }], report)
    void loader.pruneObsolete()
  }
}

let activeLoader: GameAssetLoader | null = null

export function registerGameAssetLoader(loader: GameAssetLoader): void {
  activeLoader = loader
}

export function ensureGameAssetDemands(
  demands: readonly AssetDemand[],
  report?: (progress: AssetProgress) => void,
): Promise<void> {
  if (!activeLoader) return Promise.resolve()
  return activeLoader.ensureAssets(demands, report)
}
