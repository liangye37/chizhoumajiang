export type RuleVariant = 'congyang' | 'lotus-legacy'

export interface RuleVariantOption {
  id: RuleVariant
  name: string
  description: string
  highlights: string[]
  badge?: string
  /** Stable ruleset key used by local/remote engines and future modes. */
  rulesetId?: string
}

export const DEFAULT_RULE_VARIANT: RuleVariant = 'congyang'

export const RULE_VARIANTS: readonly RuleVariantOption[] = [
  {
    id: 'congyang',
    name: '池州麻将',
    description: '池州本地玩法，翻钻癞子，不能吃牌，红中替代钻牌',
    highlights: ['翻钻癞子', '不能吃牌', '红中替代钻牌'],
    badge: '默认',
    rulesetId: 'congyang',
  },
]

export function getRuleVariant(id: RuleVariant) {
  const normalized = id === 'lotus-legacy' ? 'congyang' : id
  const variant = RULE_VARIANTS.find((item) => item.id === normalized)
  return variant ?? RULE_VARIANTS[0]
}
