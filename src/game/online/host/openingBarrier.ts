/**
 * vibehub 房主侧开局屏障。
 *
 * 房主是 P2P 对局的权威，不存在 WebSocket 后端替它等待 opening_done，
 * 因此由房主按当前在线 peer 集合判断是否可以进入首回合。
 */
export interface HostOpeningBarrier {
  wait(round: number, honba: number): Promise<void>
  markLocalReady(round: number, honba: number): void
  markPeerReady(peerId: string, round: number, honba: number): void
  removePeer(peerId: string): void
  cancel(): void
}

export function createHostOpeningBarrier(
  getLivePeerIds: () => string[],
  // 房主 viewer 未 ready 前绝不提前放行；房主 ready 后超过 timeoutMs 若仍有远端卡死则自动放行破死锁。
  timeoutMs = 15000,
): HostOpeningBarrier {
  let activeRound = -1
  let activeHonba = -1
  let localReady = false
  let peerReady = new Set<string>()
  let resolveWait: (() => void) | null = null
  let peerTimeout: ReturnType<typeof setTimeout> | null = null

  function clearTimeoutTimer() {
    if (peerTimeout != null) {
      clearTimeout(peerTimeout)
      peerTimeout = null
    }
  }

  function clearWait() {
    clearTimeoutTimer()
    resolveWait = null
  }

  function finish() {
    const resolve = resolveWait
    clearWait()
    resolve?.()
  }

  function armPeerTimeout() {
    if (peerTimeout != null || !resolveWait || timeoutMs <= 0) return
    peerTimeout = setTimeout(() => {
      peerTimeout = null
      finish()
    }, timeoutMs)
  }

  function maybeFinish() {
    if (!localReady) return
    const livePeers = getLivePeerIds()
    if (livePeers.every((peerId) => peerReady.has(peerId))) {
      finish()
    } else {
      armPeerTimeout()
    }
  }

  function wait(round: number, honba: number) {
    cancel()
    activeRound = round
    activeHonba = honba
    return new Promise<void>((resolve) => {
      resolveWait = resolve
      maybeFinish()
    })
  }

  function markLocalReady(round: number, honba: number) {
    if (round !== activeRound || honba !== activeHonba) return
    localReady = true
    maybeFinish()
  }

  function markPeerReady(peerId: string, round: number, honba: number) {
    if (round !== activeRound || honba !== activeHonba || !getLivePeerIds().includes(peerId)) return
    peerReady.add(peerId)
    maybeFinish()
  }

  function removePeer(peerId: string) {
    peerReady.delete(peerId)
    maybeFinish()
  }

  function cancel() {
    const resolve = resolveWait
    clearWait()
    resolve?.()
    activeRound = -1
    activeHonba = -1
    localReady = false
    peerReady = new Set<string>()
  }

  return { wait, markLocalReady, markPeerReady, removePeer, cancel }
}
