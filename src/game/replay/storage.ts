// 回放存储：本地 IndexedDB 之上的业务封装（保留策略、失败静默降级）。
// 任何存储异常都不允许影响对局，因此所有写操作都吞掉异常并回调 onError。
import { createIndexedDbDriver, indexedDbAvailable, type ReplayStoreDriver } from './idb'
import { firstUncloneable } from './plain'
import { REPLAY_MAX_MATCHES, type ReplayMatch, type ReplayRound } from './types'

export interface ReplayStorage {
  /** 本地存储是否可用（无 IDB / 隐私模式 / 写入失败均为 false）。 */
  readonly available: boolean
  /** 当前保留上限（场）。 */
  readonly maxMatches: number
  /** 调整保留上限并立即淘汰超出的最旧场次。 */
  setMaxMatches(maxMatches: number): Promise<void>
  saveMatch(match: ReplayMatch): Promise<void>
  saveRound(round: ReplayRound): Promise<void>
  list(): Promise<ReplayMatch[]>
  loadMatch(matchId: string): Promise<ReplayMatch | null>
  loadRounds(matchId: string): Promise<ReplayRound[]>
  remove(matchId: string): Promise<void>
  clearAll(): Promise<void>
  /** 超出上限时按开始时间淘汰最旧的场次。 */
  trim(maxMatches?: number): Promise<void>
}

export interface ReplayStorageOptions {
  driver?: ReplayStoreDriver | null
  maxMatches?: number
  onError?: (error: unknown) => void
}

export function createReplayStorage(options: ReplayStorageOptions = {}): ReplayStorage {
  let maxMatches = Math.max(1, options.maxMatches ?? REPLAY_MAX_MATCHES)
  const report = (error: unknown) => { options.onError?.(error) }
  const driver: ReplayStoreDriver | null = options.driver !== undefined
    ? options.driver
    : (indexedDbAvailable() ? createIndexedDbDriver() : null)
  let writesDisabled = false

  /** 落库前哨：把不可克隆的字段路径变成可读错误，而不是让 IndexedDB 抛一句 DataCloneError。 */
  function assertCloneable(value: unknown, label: string) {
    const bad = firstUncloneable(value)
    if (bad) throw new Error(`${label}的字段 ${bad} 不是纯数据（Vue 响应式代理无法结构化克隆）`)
  }

  async function guardWrite(work: () => Promise<void>): Promise<void> {
    if (!driver || writesDisabled) return
    try {
      await work()
    } catch (error) {
      // 写入失败（如配额满/隐私模式）暂停后续自动写入，但保留读取与删除通道以便用户清理旧回放恢复空间。
      report(error)
      writesDisabled = true
    }
  }

  async function guardReadOrDelete<T>(work: () => Promise<T>, fallback: T, restoreWrites = false): Promise<T> {
    if (!driver) return fallback
    try {
      const value = await work()
      if (restoreWrites) writesDisabled = false
      return value
    } catch (error) {
      report(error)
      return fallback
    }
  }

  const storage: ReplayStorage = {
    get available() { return driver !== null && !writesDisabled },
    get maxMatches() { return maxMatches },
    async setMaxMatches(next) {
      maxMatches = Math.max(1, Math.floor(next) || 1)
      await storage.trim()
    },
    saveMatch(match) {
      return guardWrite(async () => {
        assertCloneable(match, '场次记录')
        await driver!.putMatch(match)
        const all = await driver!.listMatches()
        if (all.length > maxMatches) {
          for (const stale of all.slice(maxMatches)) await driver!.deleteMatch(stale.id)
        }
      })
    },
    saveRound(round) {
      return guardWrite(async () => {
        assertCloneable(round, '牌谱记录')
        await driver!.putRound(round)
      })
    },
    list() {
      return guardReadOrDelete(async () => driver!.listMatches(), [])
    },
    loadMatch(matchId) {
      return guardReadOrDelete(async () => driver!.getMatch(matchId), null)
    },
    loadRounds(matchId) {
      return guardReadOrDelete(async () => driver!.listRounds(matchId), [])
    },
    remove(matchId) {
      return guardReadOrDelete(async () => { await driver!.deleteMatch(matchId) }, undefined, true)
    },
    clearAll() {
      return guardReadOrDelete(async () => { await driver!.clearAll() }, undefined, true)
    },
    trim(max = maxMatches) {
      return guardReadOrDelete(async () => {
        const all = await driver!.listMatches()
        for (const stale of all.slice(max)) await driver!.deleteMatch(stale.id)
      }, undefined, true)
    },
  }
  return storage
}
