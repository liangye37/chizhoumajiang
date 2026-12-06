import { describe, expect, it } from 'vitest'
import { generateRoomCode } from './vibeRoom'

describe('generateRoomCode', () => {
  it('generates 4-digit numeric codes in 1000..9999 without leading zero', () => {
    expect(generateRoomCode(() => 0)).toBe('1000')
    expect(generateRoomCode(() => 0.5)).toBe('5500')
    expect(generateRoomCode(() => 0.999999)).toBe('9999')
    expect(generateRoomCode(() => 1)).toBe('9999')
    expect(generateRoomCode(() => -0.2)).toBe('1000')

    for (let i = 0; i < 200; i += 1) {
      const code = generateRoomCode()
      expect(code).toMatch(/^[1-9]\d{3}$/)
    }
  })
})
