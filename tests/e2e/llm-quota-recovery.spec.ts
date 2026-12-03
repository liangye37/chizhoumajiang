import { expect, test } from '@playwright/test'

test.setTimeout(180_000)

test('quota pause is visible, reconnect sends one probe and game calls resume after success', async ({ page }) => {
  let calls = 0, exhausted = true
  await page.route('https://quota-ui.test/**', async route => {
    calls++
    if (exhausted) return route.fulfill({status:403,contentType:'application/json',body:'{"error":{"message":"Free quota exhausted"}}'})
    return route.fulfill({contentType:'application/json',body:JSON.stringify({choices:[{finish_reason:'stop',message:{content:'{"choice":"A0","message":""}'}}]})})
  })
  await page.goto('/?theme=llmAnime')
  await page.evaluate(async () => {
    const { saveLlmSettings } = await import('/src/game/llm/config.ts')
    const c = { id:'quota-ui',name:'额度测试',baseUrl:'https://quota-ui.test/v1',apiKey:'mock-only',model:'quota-ui',style:'稳健',timeoutMs:40000 }
    ;(window as any).__quotaConfig=c
    saveLlmSettings({enabled:true,presets:[c],activeId:c.id,seatIds:[null,c.id,c.id,c.id],seatStyles:[null,null,null,null]})
    const { requestLlmDecision } = await import('/src/game/llm/client.ts')
    try { await requestLlmDecision({config:c,messages:{system:'',user:''},candidateIds:['A0']}) } catch { /* expected quota */ }
  })
  await page.getByTestId('llm-fab').click()
  await expect(page.getByRole('status').filter({hasText:'额度耗尽'})).toBeVisible()
  await expect(page.getByTestId('llm-test')).toHaveText('重新连接')
  await page.evaluate(async () => {
    const { requestLlmDecision } = await import('/src/game/llm/client.ts')
    for(let i=0;i<4;i++)try{await requestLlmDecision({config:(window as any).__quotaConfig,messages:{system:'',user:''},candidateIds:['A0']})}catch{/* paused */}
  })
  expect(calls).toBe(1)
  exhausted=false
  await page.getByTestId('llm-test').click()
  await expect(page.getByTestId('llm-test')).toHaveText('测试连接')
  await expect(page.getByRole('status').filter({hasText:'额度耗尽'})).toHaveCount(0)
  expect(calls).toBe(2)
  const result=await page.evaluate(async()=>{
    const { requestLlmDecision }=await import('/src/game/llm/client.ts')
    return requestLlmDecision({config:(window as any).__quotaConfig,messages:{system:'',user:''},candidateIds:['A0']})
  })
  expect(result.choice).toBe('A0');expect(calls).toBe(3)
})
