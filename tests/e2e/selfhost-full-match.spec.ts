// 四端经局域网中继继续下一手，随后由房主在结算页结束本场。
import { expect, test, type Page } from '@playwright/test'

const SELF_HOST = process.env.E2E_SIGNALING_URL || 'ws://127.0.0.1:8787/signal'
const APP = `http://127.0.0.1:${process.env.E2E_PORT || 4173}/?selfHost=${encodeURIComponent(SELF_HOST)}&manualContinue=1`
const APP_AUTO = `${APP}&auto=1`

test.describe.configure({ mode: 'serial' })
test.setTimeout(900_000)

async function enterRemoteLobby(page: Page, nickname: string, app: string) {
  await page.goto(app)
  await page.getByRole('radio', { name: /联机对战/ }).click()
  await page.getByPlaceholder('输入昵称').fill(nickname)
}

/** 首次建房/加房会弹「同意并继续」免责声明，点掉即真正执行动作。 */
async function acceptDisclaimerIfShown(page: Page) {
  const accept = page.getByRole('button', { name: '同意并继续' })
  try {
    await accept.waitFor({ state: 'visible', timeout: 3000 })
    await accept.click()
  } catch {
    // 已同意过（localStorage 有记录）则无弹窗
  }
}

/** 房主页面注入自动打牌器：回合点第一张手牌出牌；claim/抢杠可胡点胡、否则点过。 */
async function installHostAutoPlayer(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __hostAuto?: number; __hostBeat?: number; __hostClicks?: number }
    if (w.__hostAuto) return
    w.__hostBeat = 0
    w.__hostClicks = 0
    // 心跳：每 1s 自增，检测页面定时器是否被后台冻结。
    setInterval(() => { w.__hostBeat = (w.__hostBeat ?? 0) + 1 }, 1000)
    w.__hostAuto = window.setInterval(() => {
      // claim/抢杠提示：action-bar 有胡/过按钮 → 优先处理。
      const bar = document.querySelector('.action-bar')
      if (bar) {
        const hu = bar.querySelector<HTMLButtonElement>('.action.hu')
        if (hu) { hu.click(); return }
        const pass = bar.querySelector<HTMLButtonElement>('.action.pass')
        if (pass) { pass.click(); return }
      }
      // 本家回合：.hand-rack.playable 表示 isUserTurn（比 .turn-timer 精确，
      // 后者在 claim 提示时也显示）→ 点第一张手牌出牌（桌面端一次点击即出牌）。
      // 注意：click 必须派发在 MahjongTile 自身（或其内部）上——.hand-tile-slot 是
      // MahjongTile 的父元素，事件冒泡向上不会触发子组件的 @click。
      const rack = document.querySelector('.hand-rack.playable')
      if (rack) {
        const tiles = rack.querySelectorAll<HTMLElement>('.hand-tile-slot')
        if (tiles.length) {
          const tileEl = tiles[0].querySelector<HTMLElement>('.mahjong-tile') ?? tiles[0]
          tileEl.click()
          w.__hostClicks = (w.__hostClicks ?? 0) + 1
          return
        }
      }
    }, 150)
  })
}

test('四端继续下一手并由房主结束无限局', async ({ browser }) => {
  const contexts = await Promise.all([0, 1, 2, 3].map(() => browser.newContext({ viewport: { width: 1280, height: 720 } })))
  const pages = await Promise.all(contexts.map((context) => context.newPage()))
  const pageErrors = pages.map(() => [] as string[])
  pages.forEach((page, index) => {
    page.on('pageerror', (error) => pageErrors[index].push(error.message))
  })

  try {
    const host = pages[0]
    await enterRemoteLobby(host, '房主', APP)
    await host.getByRole('button', { name: '创建房间' }).click()
    await acceptDisclaimerIfShown(host)
    await host.locator('.room-code strong').waitFor({ timeout: 30000 })
    const roomCode = (await host.locator('.room-code strong').innerText()).trim()
    expect(roomCode).toMatch(/^[A-Z0-9]{6}$/)

    // ── 3 个 auto 客户端加入 ──
    for (let i = 1; i <= 3; i += 1) {
      const client = pages[i]
      await enterRemoteLobby(client, `玩家${i}`, APP_AUTO)
      await client.getByRole('button', { name: '加入房间' }).click()
      await client.getByPlaceholder('输入 4 位数字房间码').fill(roomCode)
      await client.getByRole('button', { name: '确认加入' }).click()
      await acceptDisclaimerIfShown(client)
    }

    // ── 全员准备 → 房主开始对局 ──
    for (const page of pages) {
      await page.getByRole('button', { name: '准备 / 取消准备' }).waitFor({ timeout: 40000 })
    }
    for (const page of pages) {
      await page.getByRole('button', { name: '准备 / 取消准备' }).click()
    }
    const start = host.getByRole('button', { name: /开始对局/ })
    await expect(start).toBeEnabled({ timeout: 40000 })
    await start.click()

    // ── 四端发牌完成──
    for (const page of pages) {
      await expect
        .poll(() => page.locator('.hand-tile-slot').count(), { timeout: 120000 })
        .toBeGreaterThanOrEqual(4)
    }
    // 开局动画结束后给房主装自动打牌器。
    await installHostAutoPlayer(host)

    const hands = pages.map((page) => page.locator('.round-info'))
    for (const hand of hands) await expect(hand).toHaveText(/第\s*1\s*局/)
    const firstHand = await hands[0].innerText()
    const settlements = pages.map((page) => page.locator('.round-settlement'))
    await Promise.all(settlements.map((settlement) => expect(settlement).toBeVisible({ timeout: 360_000 })))
    await Promise.all(settlements.map((settlement) => settlement.getByRole('button', { name: '继续', exact: true }).click()))
    await Promise.all(settlements.map((settlement) => expect(settlement).toBeHidden({ timeout: 90_000 })))
    await Promise.all(hands.map((hand) => expect(hand).not.toHaveText(firstHand, { timeout: 90_000 })))
    await Promise.all(settlements.map((settlement) => expect(settlement).toBeVisible({ timeout: 360_000 })))
    for (const settlement of settlements.slice(1)) {
      await expect(settlement.getByRole('button', { name: '结束本场' })).toHaveCount(0)
    }

    await host.getByRole('button', { name: '结束本场', exact: true }).click()
    await Promise.all(pages.map(async (page, index) => {
      await expect(page.locator('.game-table-hud'), `座位 ${index} 应收到终局状态`).toHaveAttribute('data-match-finished', '1', { timeout: 30_000 })
      await expect(page.getByRole('dialog', { name: '最终排名' }), `座位 ${index} 应显示最终排名`).toBeVisible()
    }))

    // ── 全程无未捕获异常、无断线误报 ──
    for (let i = 0; i < pages.length; i += 1) {
      expect(pageErrors[i], `页面 ${i} 出现未捕获异常`).toEqual([])
      const banner = await pages[i].locator('.remote-banner').allInnerTexts().catch(() => [] as string[])
      for (const text of banner) {
        expect(text).not.toMatch(/网络断开|连接中断|尝试重新加入/)
      }
    }
  } finally {
    await Promise.all(contexts.map((context) => context.close()))
  }
})
