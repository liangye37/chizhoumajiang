import { spawn } from 'node:child_process'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '../../../../..')
const scriptPath = path.join(repoRoot, 'scripts', 'lan-server.mjs')

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : 0
      server.close(() => resolve(port))
    })
    server.on('error', reject)
  })
}

function waitForMessage(ws, predicate, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.removeEventListener('message', onMsg)
      reject(new Error('Timed out waiting for WebSocket message'))
    }, timeoutMs)
    const onMsg = (ev) => {
      const parsed = JSON.parse(String(ev.data))
      if (predicate(parsed)) {
        clearTimeout(timer)
        ws.removeEventListener('message', onMsg)
        resolve(parsed)
      }
    }
    ws.addEventListener('message', onMsg)
  })
}

function openWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url)
    ws.addEventListener('open', () => resolve(ws), { once: true })
    ws.addEventListener('error', () => reject(new Error(`WebSocket failed: ${url}`)), { once: true })
  })
}

describe('scripts/lan-server.mjs 局域网一体服回归验证', () => {
  let proc = null
  let port = 0

  beforeAll(async () => {
    port = await getFreePort()
    proc = spawn(process.execPath, [scriptPath], {
      cwd: repoRoot,
      env: { ...process.env, PORT: String(port) },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('lan-server startup timeout')), 5000)
      proc.stdout?.on('data', (chunk) => {
        if (String(chunk).includes(`port ${port}`)) {
          clearTimeout(timer)
          resolve()
        }
      })
      proc.once('exit', (code) => {
        clearTimeout(timer)
        reject(new Error(`lan-server exited early with code ${code}`))
      })
    })
  })

  afterAll(async () => {
    if (proc && !proc.killed) {
      proc.kill()
      await new Promise((resolve) => proc.once('exit', resolve))
    }
  })

  it('提供 /api/lan-info 并安全拦截非法百分号编码路径（返回 400 不崩溃）', async () => {
    const infoRes = await fetch(`http://127.0.0.1:${port}/api/lan-info`)
    expect(infoRes.status).toBe(200)
    const body = await infoRes.json()
    expect(Array.isArray(body.urls)).toBe(true)

    const badRes = await fetch(`http://127.0.0.1:${port}/%E0%A4%A`)
    expect(badRes.status).toBe(400)

    const healthCheck = await fetch(`http://127.0.0.1:${port}/api/lan-info`)
    expect(healthCheck.status).toBe(200)
  })

  it('支持 WebSocket join/relay/ping-pong，且同 peerId 重连关闭旧连接时不误删新会话', async () => {
    const url = `ws://127.0.0.1:${port}/signal`
    const wsA1 = await openWs(url)
    const wsB = await openWs(url)

    const welcomeA1 = waitForMessage(wsA1, (m) => m.type === 'welcome')
    wsA1.send(JSON.stringify({ type: 'join', roomId: 'LAN01', peerId: 'peer-a' }))
    expect(await welcomeA1).toMatchObject({ type: 'welcome', peerId: 'peer-a', hostId: 'peer-a', relay: true })

    const welcomeB = waitForMessage(wsB, (m) => m.type === 'welcome')
    wsB.send(JSON.stringify({ type: 'join', roomId: 'LAN01', peerId: 'peer-b' }))
    expect(await welcomeB).toMatchObject({ type: 'welcome', peerId: 'peer-b', hostId: 'peer-a', members: ['peer-a', 'peer-b'] })

    const pongPromise = waitForMessage(wsB, (m) => m.type === 'pong')
    wsB.send(JSON.stringify({ type: 'ping' }))
    expect(await pongPromise).toEqual({ type: 'pong' })

    const wsA2 = await openWs(url)
    const welcomeA2 = waitForMessage(wsA2, (m) => m.type === 'welcome')
    wsA2.send(JSON.stringify({ type: 'join', roomId: 'LAN01', peerId: 'peer-a' }))
    expect(await welcomeA2).toMatchObject({ type: 'welcome', peerId: 'peer-a', hostId: 'peer-a' })

    await new Promise((resolve) => setTimeout(resolve, 80))
    const relayed = waitForMessage(wsA2, (m) => m.type === 'relay')
    wsB.send(JSON.stringify({ type: 'relay', to: 'peer-a', data: { ok: true } }))
    expect(await relayed).toEqual({ type: 'relay', from: 'peer-b', data: { ok: true } })

    wsA2.close()
    wsB.close()
  })

  it('房主短时断连关闭后用原 peerId 重连时恢复 hostId，后续重进客机可识别原房主', async () => {
    const url = `ws://127.0.0.1:${port}/signal`
    const wsHost1 = await openWs(url)
    const wsGuest1 = await openWs(url)

    const welcomeHost1 = waitForMessage(wsHost1, (m) => m.type === 'welcome')
    wsHost1.send(JSON.stringify({ type: 'join', roomId: 'LAN02', peerId: 'host-lan' }))
    expect(await welcomeHost1).toMatchObject({ hostId: 'host-lan' })

    const announceOk = waitForMessage(wsHost1, (m) => m.type === 'announce_ok')
    wsHost1.send(JSON.stringify({ type: 'announce', meta: { hostPeerId: 'host-lan', mode: 'east' } }))
    await announceOk

    const welcomeGuest1 = waitForMessage(wsGuest1, (m) => m.type === 'welcome')
    wsGuest1.send(JSON.stringify({ type: 'join', roomId: 'LAN02', peerId: 'guest-lan-1' }))
    expect(await welcomeGuest1).toMatchObject({ hostId: 'host-lan' })

    // 房主意外断开并触发服务端 close
    const hostLeave = waitForMessage(wsGuest1, (m) => m.type === 'peer_leave' && m.peerId === 'host-lan')
    wsHost1.close()
    await hostLeave

    // 房主静默重连后应重新置顶成为 hostId
    const wsHost2 = await openWs(url)
    const welcomeHost2 = waitForMessage(wsHost2, (m) => m.type === 'welcome')
    wsHost2.send(JSON.stringify({ type: 'join', roomId: 'LAN02', peerId: 'host-lan' }))
    expect(await welcomeHost2).toMatchObject({ hostId: 'host-lan', members: ['host-lan', 'guest-lan-1'] })

    // 掉线客机随后重新加入房间，看到正确的 hostId
    const wsGuest2 = await openWs(url)
    const welcomeGuest2 = waitForMessage(wsGuest2, (m) => m.type === 'welcome')
    wsGuest2.send(JSON.stringify({ type: 'join', roomId: 'LAN02', peerId: 'guest-lan-2' }))
    expect(await welcomeGuest2).toMatchObject({ hostId: 'host-lan', members: ['host-lan', 'guest-lan-1', 'guest-lan-2'] })

    wsHost2.close()
    wsGuest1.close()
    wsGuest2.close()
  })
})
