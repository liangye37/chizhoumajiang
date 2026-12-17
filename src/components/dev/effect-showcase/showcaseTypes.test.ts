import { describe, expect, it } from 'vitest'
import { TABLE_THEME_NAMES } from '../../../theme/themeIdentity'
import {
  SHOWCASE_EVENTS,
  SHOWCASE_SCHEMES,
  SHOWCASE_SEAT_LABELS,
  SHOWCASE_THEME_VISUALS,
  createShowcasePlayers,
  createShowcaseSettlementResult,
  createShowcaseWall,
  getShowcaseEvent,
  type ShowcaseEventId,
  type ShowcaseTier,
} from './showcaseTypes'

const FORBIDDEN_LEGACY_TERMS = [
  '莲花广麻',
  '莲花麻将',
  '翻精',
  '东风场',
  '八局场',
  '荷花',
  '荷叶',
] as const

function isValidHexColor(value: number): boolean {
  return Number.isInteger(value) && value >= 0x000000 && value <= 0xffffff
}

describe('effect-showcase/showcaseTypes', () => {
  describe('SHOWCASE_SCHEMES', () => {
    it('defines all 3 schemes with unique A/B/C codes, roleTags, unique names, and non-empty metadata', () => {
      expect(SHOWCASE_SCHEMES).toHaveLength(3)

      const ids = SHOWCASE_SCHEMES.map((scheme) => scheme.id)
      expect(ids).toEqual(['slash', 'calligraphy', 'vortex'])

      const codes = SHOWCASE_SCHEMES.map((scheme) => scheme.code)
      expect(codes).toEqual(['A', 'B', 'C'])
      expect(new Set(codes).size).toBe(3)

      const roleTags = SHOWCASE_SCHEMES.map((scheme) => scheme.roleTag)
      expect(roleTags).toEqual(['主选方案', '备用保留', '参考对照'])

      const names = SHOWCASE_SCHEMES.map((scheme) => scheme.name.trim())
      expect(new Set(names).size).toBe(3)

      for (const scheme of SHOWCASE_SCHEMES) {
        expect(scheme.name.trim().length).toBeGreaterThan(0)
        expect(scheme.subtitle.trim().length).toBeGreaterThan(0)
        expect(scheme.summary.trim().length).toBeGreaterThan(0)
        expect(scheme.tags.length).toBeGreaterThan(0)
        for (const tag of scheme.tags) {
          expect(tag.trim().length).toBeGreaterThan(0)
        }
      }
    })
  })

  describe('SHOWCASE_THEME_VISUALS', () => {
    it('covers all 5 TABLE_THEME_NAMES with valid hex palettes, and distinct motifTag', () => {
      expect(TABLE_THEME_NAMES).toHaveLength(5)
      expect(Object.keys(SHOWCASE_THEME_VISUALS).sort()).toEqual([...TABLE_THEME_NAMES].sort())

      const motifTags = new Set<string>()

      for (const themeName of TABLE_THEME_NAMES) {
        const visual = SHOWCASE_THEME_VISUALS[themeName]
        expect(visual).toBeDefined()
        expect(visual.id).toBe(themeName)
        expect(visual.label.trim().length).toBeGreaterThan(0)
        expect(visual.motifTag.trim().length).toBeGreaterThan(0)
        motifTags.add(visual.motifTag)

        expect(typeof visual.toneMapped).toBe('boolean')

        expect(visual.sparkHexes.length).toBeGreaterThan(0)
        for (const hex of visual.sparkHexes) {
          expect(isValidHexColor(hex)).toBe(true)
        }

        expect(isValidHexColor(visual.beamCoreHex)).toBe(true)
        expect(isValidHexColor(visual.beamGlowHex)).toBe(true)
        expect(isValidHexColor(visual.ringInnerHex)).toBe(true)
        expect(isValidHexColor(visual.ringOuterHex)).toBe(true)
        expect(isValidHexColor(visual.weatherWindTint)).toBe(true)
        expect(isValidHexColor(visual.weatherRainTint)).toBe(true)
      }

      expect(motifTags.size).toBe(TABLE_THEME_NAMES.length)
    })
  })

  describe('AGENTS.md copy hygiene', () => {
    it('contains no forbidden legacy terms in schemes, events, theme visuals, players, or settlements', () => {
      const players = createShowcasePlayers()
      const settlementSamples = SHOWCASE_EVENTS.map((event) =>
        createShowcaseSettlementResult(0, event.id),
      )

      const userFacingStrings: string[] = [
        ...SHOWCASE_SCHEMES.flatMap((scheme) => [
          scheme.name,
          scheme.subtitle,
          scheme.summary,
          scheme.roleTag ?? '',
          ...scheme.tags,
        ]),
        ...SHOWCASE_EVENTS.flatMap((event) => [
          event.label,
          event.displayTitle,
          event.subLabel,
          event.sealChar,
        ]),
        ...Object.values(SHOWCASE_THEME_VISUALS).flatMap((visual) => [
          visual.label,
          visual.motifTag,
        ]),
        ...SHOWCASE_SEAT_LABELS,
        ...players.map((player) => player.name),
        ...settlementSamples.flatMap((result) => [
          result.roundLabel ?? '',
          result.winner ?? '',
          ...(result.details ?? []).map((detail) => detail.label),
          ...(result.scoreChanges ?? []).map((entry) => entry.name),
        ]),
      ]

      expect(userFacingStrings.length).toBeGreaterThan(0)

      for (const text of userFacingStrings) {
        for (const forbidden of FORBIDDEN_LEGACY_TERMS) {
          expect(text).not.toContain(forbidden)
        }
      }
    })
  })

  describe('SHOWCASE_EVENTS', () => {
    it('defines all 15 confirmed Chizhou events across expected tiers with qianggang/hu removed', () => {
      expect(SHOWCASE_EVENTS).toHaveLength(15)

      const ids = SHOWCASE_EVENTS.map((event) => event.id)
      expect(new Set(ids).size).toBe(15)
      expect(ids as string[]).not.toContain('qianggang')
      expect(ids as string[]).not.toContain('hu')
      expect(ids as string[]).not.toContain('gang-lightning')

      const gangMing = getShowcaseEvent('gang-ming')
      expect(gangMing.label).toBe('杠')
      expect(gangMing.displayTitle).toBe('杠')
      expect(gangMing.subLabel).toBe('光刃斩击 · 开杠')
      for (const event of SHOWCASE_EVENTS) {
        expect(event.label).not.toContain('明杠')
        expect(event.displayTitle).not.toContain('明杠')
        expect(event.subLabel).not.toContain('明杠')
      }

      const expectedByTier: Record<ShowcaseTier, ShowcaseEventId[]> = {
        light: ['peng', 'facai'],
        medium: ['paofeng', 'gang-ming', 'gang-rain', 'dice-roll'],
        climax: [
          'zimo',
          'paofeng-win',
          'caught-paofeng',
          'straight-kong',
          'dice-win',
          'tianhu',
          'dihu',
        ],
        draw: ['draw'],
        settlement: ['settlement'],
      }

      for (const [tier, expectedIds] of Object.entries(expectedByTier) as [
        ShowcaseTier,
        ShowcaseEventId[],
      ][]) {
        const tierIds = SHOWCASE_EVENTS.filter((event) => event.tier === tier).map(
          (event) => event.id,
        )
        expect(tierIds).toEqual(expectedIds)
      }

      for (const event of SHOWCASE_EVENTS) {
        expect(event.label.trim().length).toBeGreaterThan(0)
        expect(event.displayTitle.trim().length).toBeGreaterThan(0)
        expect(event.subLabel.trim().length).toBeGreaterThan(0)
        expect(event.sealChar.trim().length).toBeGreaterThan(0)

        expect(event.durationMs).toBeGreaterThan(0)
        expect(event.reducedDurationMs).toBeGreaterThan(0)
        expect(event.durationMs).toBeGreaterThan(event.reducedDurationMs)
        expect(event.animeLeadMs).toBeGreaterThanOrEqual(0)

        if (event.tier === 'climax') {
          expect(event.animeLeadMs).toBe(1050)
          expect(event.winTile).toBeTruthy()
        } else {
          expect(event.animeLeadMs).toBe(0)
        }

        expect(event.sounds.length).toBeGreaterThan(0)
        for (const sound of event.sounds) {
          expect(sound.file.trim().length).toBeGreaterThan(0)
          expect(sound.delayMs).toBeGreaterThanOrEqual(0)
          expect(sound.volume).toBeGreaterThan(0)
          expect(sound.volume).toBeLessThanOrEqual(1)
        }
      }
    })

    it('resolves events via getShowcaseEvent and falls back to zimo for unknown ids', () => {
      for (const event of SHOWCASE_EVENTS) {
        expect(getShowcaseEvent(event.id)).toBe(event)
      }
      expect(getShowcaseEvent('unknown-event' as ShowcaseEventId).id).toBe('zimo')
    })
  })

  describe('mock data factories', () => {
    it('createShowcasePlayers returns 4 fresh players with seats 0..3 and 13 tiles each', () => {
      const players = createShowcasePlayers()
      expect(players).toHaveLength(4)
      expect(players.map((player) => player.seat)).toEqual([0, 1, 2, 3])

      for (const player of players) {
        expect(player.name.trim().length).toBeGreaterThan(0)
        expect(player.avatar).toBeTruthy()
        expect(player.hand).toHaveLength(13)
        expect(Array.isArray(player.discards)).toBe(true)
        expect(Array.isArray(player.melds)).toBe(true)
        expect(player.score).toBeGreaterThan(0)
      }

      expect(players[0].playerKind).toBe('human')
      for (const aiPlayer of players.slice(1)) {
        expect(aiPlayer.playerKind).toBe('llm')
        expect(aiPlayer.isLlm).toBe(true)
      }

      const secondBatch = createShowcasePlayers()
      expect(secondBatch).not.toBe(players)
      expect(secondBatch[0].hand).not.toBe(players[0].hand)
    })

    it('createShowcaseWall returns 64 valid tile entries as a fresh array', () => {
      const wall = createShowcaseWall()
      expect(wall).toHaveLength(64)
      for (const tile of wall) {
        expect(typeof tile).toBe('string')
        expect(tile.length).toBeGreaterThan(0)
      }

      expect(createShowcaseWall()).not.toBe(wall)
    })

    it('createShowcaseSettlementResult maps all 7 climax events to matching winTypes and zero-sum scoreChanges', () => {
      const players = createShowcasePlayers()
      const expectedMappings: Array<{
        eventId: ShowcaseEventId
        seat: number
        winType: string
        label: string
      }> = [
        { eventId: 'zimo', seat: 0, winType: 'self-draw', label: '自摸' },
        { eventId: 'paofeng-win', seat: 1, winType: 'paofeng', label: '跑风成功' },
        { eventId: 'caught-paofeng', seat: 2, winType: 'caught-paofeng', label: '捉跑风' },
        { eventId: 'straight-kong', seat: 3, winType: 'straight-kong', label: '直杠' },
        { eventId: 'dice-win', seat: 0, winType: 'dice-kong', label: '掷色子' },
        { eventId: 'tianhu', seat: 1, winType: 'tianhu', label: '天胡' },
        { eventId: 'dihu', seat: 2, winType: 'dihu', label: '地胡' },
      ]

      for (const { eventId, seat, winType, label } of expectedMappings) {
        const result = createShowcaseSettlementResult(seat, eventId)
        expect(result.draw).toBe(false)
        expect(result.winnerIndex).toBe(seat)
        expect(result.winner).toBe(players[seat].name)
        expect(result.winType).toBe(winType)
        expect(result.winTile).toBe(getShowcaseEvent(eventId).winTile)
        expect(result.roundLabel).toContain('无限局')
        expect(result.details?.some((d) => d.label === label)).toBe(true)
        expect(result.scoreChanges).toHaveLength(4)
        expect(result.scoreChanges?.reduce((sum, entry) => sum + entry.delta, 0)).toBe(0)
        expect(result.scoreChanges?.find((entry) => entry.playerIndex === seat)?.delta).toBe(
          result.totalWon,
        )
        expect(result.scoreChanges?.map((entry) => entry.rank)).toEqual([1, 2, 3, 4])
        for (let i = 1; i < (result.scoreChanges?.length ?? 0); i += 1) {
          expect(result.scoreChanges![i - 1].score).toBeGreaterThanOrEqual(
            result.scoreChanges![i].score,
          )
        }
      }

      expect(createShowcaseSettlementResult(1, 'paofeng-win').paofengSuccess).toBe(true)
      expect(createShowcaseSettlementResult(2, 'caught-paofeng').caughtPaofengSeat).toBe(3)
      expect(createShowcaseSettlementResult(3, 'straight-kong').straightKongWin).toBe(true)
      expect(createShowcaseSettlementResult(0, 'dice-win').diceKongWin).toBe(true)
    })

    it('createShowcaseSettlementResult produces a valid draw structure for draw event', () => {
      const drawResult = createShowcaseSettlementResult(0, 'draw')
      expect(drawResult.draw).toBe(true)
      expect(drawResult.winnerIndex).toBeUndefined()
      expect(drawResult.roundLabel).toContain('无限局')
      expect(drawResult.tenpai).toEqual([0, 2])
      expect(drawResult.scoreChanges).toHaveLength(4)
      expect(drawResult.scoreChanges?.every((entry) => entry.delta === 0)).toBe(true)
      expect(drawResult.scoreChanges?.map((entry) => entry.rank)).toEqual([1, 2, 3, 4])
    })
  })
})
