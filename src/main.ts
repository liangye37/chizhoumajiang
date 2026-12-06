import {
  createGameAssetLoader,
  registerGameAssetLoader,
  resolveInitialStartupDemands,
  type AssetDemand,
  type AssetProgress,
  type GameAsset,
} from './startup/gameAssets'

const splash = document.querySelector<HTMLElement>('#game-startup')!
const bar = splash.querySelector('progress')!
const status = splash.querySelector<HTMLElement>('[role=status]')!
const percent = splash.querySelector<HTMLElement>('#startup-percent')!
const detail = splash.querySelector<HTMLElement>('#startup-detail')!
const retry = splash.querySelector('button')!
const mb = (bytes: number) => (bytes / 1_000_000).toFixed(1)

let frame = 0
let lastSample: { time: number, bytes: number } | undefined
let rate = ''
function showProgress(progress: AssetProgress) {
  cancelAnimationFrame(frame)
  frame = requestAnimationFrame(() => {
    const now = performance.now()
    if (!lastSample || progress.readyBytes < lastSample.bytes) {
      lastSample = { time: now, bytes: progress.readyBytes }
      rate = ''
    } else if (now - lastSample.time >= 600) {
      const bytesPerSecond = (progress.readyBytes - lastSample.bytes) * 1000 / (now - lastSample.time)
      rate = bytesPerSecond > 0 ? ' · ' + mb(bytesPerSecond) + ' MB/s' : ''
      lastSample = { time: now, bytes: progress.readyBytes }
    }
    const ratio = progress.totalBytes > 0 ? progress.readyBytes / progress.totalBytes : 1
    bar.value = progress.complete ? 100 : Math.min(99, Math.floor(ratio * 100))
    percent.textContent = bar.value + '%'
    detail.textContent = '已准备 ' + mb(progress.readyBytes) + ' / ' + mb(progress.totalBytes) + ' MB' + (progress.complete ? '' : rate)
  })
}

let loader: ReturnType<typeof createGameAssetLoader> | undefined
let startupDemands: AssetDemand[] = []

function safeLocalStorage(): Storage | undefined {
  try { return window.localStorage } catch { return undefined }
}

async function start() {
  retry.hidden = true
  status.textContent = '正在加载游戏资源'
  try {
    if (!loader) {
      const assets = JSON.parse(document.getElementById('game-asset-manifest')!.textContent!) as GameAsset[]
      if (!assets.length) throw new Error('资源清单为空')
      loader = createGameAssetLoader(assets)
      registerGameAssetLoader(loader)
      startupDemands = resolveInitialStartupDemands(window.location.search, safeLocalStorage())
    }
    await loader.ensureAssets(startupDemands, showProgress)
    void loader.pruneObsolete()
  } catch (error) {
    cancelAnimationFrame(frame)
    status.textContent = '资源加载未完成'
    detail.textContent = '请检查网络后重试 · ' + (error instanceof Error ? error.message : '')
    retry.hidden = false
    retry.onclick = loader ? start : () => location.reload()
    return
  }
  status.textContent = '正在进入游戏大厅'
  try {
    const { mountGame } = await import('./mountGame')
    mountGame()
    cancelAnimationFrame(frame)
    splash.remove()
  } catch (error) {
    console.error('游戏启动失败', error)
    status.textContent = '游戏启动失败'
    detail.textContent = '请刷新页面以获取最新版本'
    retry.hidden = false
    retry.onclick = () => location.reload()
  }
}
void start()
