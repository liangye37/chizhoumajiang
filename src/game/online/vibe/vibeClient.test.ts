import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('vibeClient（selfHost 与本地 dev mock）', () => {
  it('未配置 selfHost 时，本地 dev 回退到 mock 客户端并复用同一初始化 Promise', async () => {
    vi.stubGlobal('window', {
      location: { hostname: 'localhost', search: '' },
    })
    const module = await import('./vibeClient')
    const [first, second] = await Promise.all([module.initVibeHub(), module.initVibeHub()])

    expect(first).not.toBeNull()
    expect(second).toBe(first)
    expect(module.getVibeClient()).toBe(first)
    expect(module.vibeStatus.value).toBe('ready')
  })

  it('配置 selfHost 信令地址时优先创建自托管客户端，且 reinitVibeHub 会重建实例', async () => {
    vi.stubGlobal('window', {
      location: { hostname: 'localhost', search: '?selfHost=wss://relay.example.invalid/signal' },
    })
    const module = await import('./vibeClient')
    const first = await module.initVibeHub()
    expect(first).not.toBeNull()
    expect(module.vibeStatus.value).toBe('ready')

    const second = await module.reinitVibeHub()
    expect(second).not.toBeNull()
    expect(second).not.toBe(first)
    expect(module.getVibeClient()).toBe(second)
  })
})
