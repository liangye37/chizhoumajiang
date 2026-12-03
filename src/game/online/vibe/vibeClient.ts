import { ref } from 'vue'
import { getSelfHostConfig } from '../transport/selfHost/selfHostConfig'

export type VibeStatus = 'idle' | 'initializing' | 'ready' | 'unavailable' | 'error'

export const vibeStatus = ref<VibeStatus>('idle')

let client: VibeHubSDK.Client | null = null
let initPromise: Promise<VibeHubSDK.Client | null> | null = null

/** 取当前已初始化的联机传输客户端（selfHost / 本地 dev mock）。 */
export function getVibeClient(): VibeHubSDK.Client | null {
  return client
}

export async function reinitVibeHub(): Promise<VibeHubSDK.Client | null> {
  client = null
  initPromise = null
  vibeStatus.value = 'idle'
  return initVibeHub()
}

export async function initVibeHub(): Promise<VibeHubSDK.Client | null> {
  if (initPromise) return initPromise
  if (typeof window === 'undefined') {
    vibeStatus.value = 'unavailable'
    return Promise.resolve(null)
  }
  vibeStatus.value = 'initializing'
  initPromise = (async () => {
    const selfHost = getSelfHostConfig()
    if (selfHost) {
      const { createSelfHostClient } = await import('../transport/selfHost/selfHostClient')
      const selfClient = createSelfHostClient(selfHost)
      client = selfClient
      vibeStatus.value = 'ready'
      return selfClient
    }
    // 本地开发回退到 mock（BroadcastChannel 模拟房间/对端），方便同浏览器双窗口联调与单元测试。
    if (import.meta.env.DEV) {
      const { createMockVibeClient } = await import('./mockVibeHub')
      const mock = createMockVibeClient()
      client = mock
      vibeStatus.value = 'ready'
      return mock
    }
    // 未配置自托管中继/局域网信令时，仅支持单机对局。
    vibeStatus.value = 'unavailable'
    return null
  })()
  return initPromise
}
