import { expect, test } from '@playwright/test'

test('横屏顶栏和完整规则按当前玩法显示', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await page.addInitScript(() => localStorage.setItem('lgm_disclaimer_agreed', '1'))
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  const topBar = page.locator('.top-bar')
  await page.locator('.game-app').evaluate((app: HTMLElement) => {
    app.style.setProperty('--safe-left', '40px')
    app.style.setProperty('--safe-right', '26px')
  })
  await expect(topBar).toHaveCSS('left', '40px')
  await expect(topBar).toHaveCSS('padding-left', '8px')
  await expect(topBar.locator('nav').locator('.table-control-icon')).toHaveCount(3)
  await expect(topBar.getByRole('button', { name: '声音设置' })).toHaveCSS('width', '44px')

  for (const [index, title] of ['池州麻将玩法'].entries()) {
    if (index > 0) {
      await page.locator('.game-settings button').filter({ hasText: '玩法' }).click()
      await page.locator('.rule-picker-options button').nth(index).click()
      await page.getByRole('button', { name: '确定', exact: true }).click()
    }
    await topBar.getByRole('button', { name: '查看规则' }).click()
    const trigger = page.getByRole('button', { name: '查看完整规则', exact: true })
    await trigger.click()
    const dialog = page.getByRole('dialog', { name: `${title} · 完整规则` })
    await expect(dialog).toBeInViewport({ ratio: 1 })
    const table = dialog.getByRole('table', { name: ['杠牌、掷色子与直杠'][index] })
    await expect(table).toContainText(['明杠'][index])
    const region = dialog.getByRole('region', { name: '规则正文' })
    expect(await region.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true)
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(trigger).toBeFocused()
    await page.getByRole('button', { name: '关闭规则', exact: true }).click()
  }
})

for (const [width, height] of [[915, 412], [844, 390], [780, 360], [720, 320], [390, 844], [360, 780]]) {
  test(`replay fits ${width}×${height}, panels and perspective remain usable`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true })
    const page = await context.newPage()
    const base = `http://127.0.0.1:${process.env.E2E_PORT || 4173}`
    const errors: string[] = []
    page.on('pageerror', e => errors.push(e.message))
    // Seed and enter through the real list, including portrait orientation-gate handling.
    await page.goto(`${base}/tests/e2e/fixtures/mobile-replay.html`)
    await expect(page.locator('body')).toHaveAttribute('data-fixture', 'ready')
    await page.setViewportSize({ width: 915, height: 412 })
    await page.goto(`${base}/?theme=jade`)
    await page.getByRole('button', { name: '对局回放 →' }).click()
    await page.setViewportSize({ width, height })
    await expect(page.locator('.orientation-gate')).toHaveCount(0)
    await page.getByRole('button', { name: '查看', exact: true }).click()
    await expect(page.locator('.replay-viewer canvas')).toBeVisible()
    await expect(page.locator('.replay-title')).toContainText('第1局')
    await expect(page.locator('.replay-subtitle')).toContainText('无限局')
    await expect(page.getByRole('combobox', { name: '切换牌局' }).locator('option')).toHaveText(['第1局', '第2局'])
    await expect(page.locator('.table-loading')).toHaveCount(0, { timeout: 30_000 })
    await expect(page.locator('.replay-log-body')).toBeHidden()
    await page.getByTestId('replay-perspective').tap()
    await expect(page.getByTestId('replay-viewer')).toHaveAttribute('data-replay-perspective', 'self')
    await page.getByTestId('replay-perspective').tap()
    await expect(page.getByTestId('replay-viewer')).toHaveAttribute('data-replay-perspective', 'omniscient')
    await page.getByRole('button', { name: '下一步', exact: true }).tap()
    await expect(page.getByTestId('replay-turn').locator('i')).toContainText('2/')
    for (const selector of ['.replay-back', '.replay-view-mode', '.replay-user', '.replay-timeline'])
      await expect(page.locator(selector)).toBeInViewport({ ratio: 1 })
    const fits = await page.evaluate(() => {
      const footer = document.querySelector('.replay-timeline')!.getBoundingClientRect()
      return [...document.querySelectorAll('.replay-hand-rack .mahjong-tile')].every(tile => {
        const r = tile.getBoundingClientRect()
        return r.left >= 0 && r.right <= innerWidth && r.bottom <= footer.top
      }) && document.documentElement.scrollWidth === innerWidth
    })
    expect(fits).toBe(true)
    await page.screenshot({ path: `test-results/mobile-port/replay-${width}x${height}.png` })
    await page.locator('.replay-log-toggle').tap()
    await expect(page.locator('.replay-log-body')).toBeVisible()
    await page.locator('.replay-log-start').tap()
    await expect(page.locator('.replay-log-body')).toBeHidden()
    await page.getByTestId('replay-info-toggle').tap()
    await expect(page.getByTestId('replay-info-body')).toBeInViewport({ ratio: 1 })
    await page.getByRole('button', { name: '关闭分数' }).tap()
    await page.getByRole('button', { name: '← 返回大厅' }).tap()
    await expect(page.getByTestId('replay-viewer')).toHaveCount(0)
    expect(errors).toEqual([])
    await context.close()
  })
}
