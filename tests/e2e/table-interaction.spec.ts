import { expect, test } from '@playwright/test'
import { LONG_QUICK_CHAT, sendLongQuickChat } from './fixtures/table-interaction'

test('单机横屏可发快捷语、听到预生成语音并查看对手昵称气泡', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 844, height: 390 })
  await page.addInitScript(() => localStorage.setItem('lgm_disclaimer_agreed', '1'))
  await page.route('https://gamesvibe.app/sdk/**', route => route.fulfill({ body: '' }))
  await page.route('https://www.googletagmanager.com/**', route => route.fulfill({ body: '' }))
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: /开始对局/ }).click()
  await expect(page.locator('.hand-rack .mahjong-tile').first()).toBeVisible({ timeout: 45_000 })

  const voice = page.waitForResponse(response => response.url().endsWith('/audio/sounds/chat-hundred-ways.mp3'))
  await sendLongQuickChat(page)
  await expect(page.locator('[data-quick-chat-seat="0"]')).toHaveText(LONG_QUICK_CHAT)
  expect((await voice).ok()).toBe(true)
  await page.locator('.player-seat[data-table-seat="1"] .avatar-button').click()
  await expect(page.locator('.player-seat[data-table-seat="1"] [role="status"]')).toBeVisible()
})
