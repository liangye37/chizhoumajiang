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
})
