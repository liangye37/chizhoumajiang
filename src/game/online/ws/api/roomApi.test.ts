import { expect, it, vi } from 'vitest'
import { createRoom, getRoomMeta, reserveLlmSeat } from './roomApi'
import { request } from './httpClient'

vi.mock('./httpClient', () => ({ request: vi.fn() }))

it.each(['congyang', 'lotus-legacy', 'congyang'] as const)('queries room capacity for %s', async (rulesetId) => {
  vi.mocked(request).mockResolvedValue({ active: 1, max: 4 })
  await getRoomMeta(rulesetId)
  expect(request).toHaveBeenLastCalledWith(`/api/rooms/meta?rulesetId=${rulesetId}`)
})

it('forwards room creation to the backend registry (ws path released)', async () => {
  vi.mocked(request).mockResolvedValue({ roomId: 'R', rulesetId: 'congyang' })
  await createRoom('east', 4, 'p1', 'congyang')
  expect(request).toHaveBeenCalledWith('/api/rooms', expect.objectContaining({
    method: 'POST',
    body: JSON.stringify({ mode: 'east', capacity: 4, playerId: 'p1', rulesetId: 'congyang' }),
  }))
})

it('keeps default ruleset for legacy callers', async () => {
  vi.mocked(request).mockResolvedValue({ roomId: 'R2' })
  await createRoom('east', 4, 'p1')
  expect(request).toHaveBeenCalledWith('/api/rooms', expect.objectContaining({
    body: JSON.stringify({ mode: 'east', capacity: 4, playerId: 'p1', rulesetId: 'congyang' }),
  }))
})

it('reserves an empty seat for a server-side model (creator identity + target seat)', async () => {
  vi.mocked(request).mockResolvedValue({ roomId: 'R3', reservedSeats: [] })
  await reserveLlmSeat('R3', 0, 'CODE', 1, 'kimi', '高冷')
  expect(request).toHaveBeenCalledWith('/api/rooms/R3/llm-seats', expect.objectContaining({
    method: 'POST',
    body: JSON.stringify({ seat: 0, rejoinCode: 'CODE', reserveSeat: 1, providerId: 'kimi', style: '高冷' }),
  }))
})

it('clears a reservation by omitting the provider id (seat back to 自动选择)', async () => {
  vi.mocked(request).mockResolvedValue({ roomId: 'R3', reservedSeats: [] })
  await reserveLlmSeat('R3', 0, 'CODE', 1, null, null)
  expect(request).toHaveBeenLastCalledWith('/api/rooms/R3/llm-seats', expect.objectContaining({
    body: JSON.stringify({ seat: 0, rejoinCode: 'CODE', reserveSeat: 1 }),
  }))
})
