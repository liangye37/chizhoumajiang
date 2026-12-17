import { describe, expect, it } from 'vitest'
import {
  TABLE_ACTION_PRESENTATIONS,
  resolveRoundResultPresentation,
  resolveTableActionPresentation,
  scoreDirection,
} from './themeEventPresentation'

describe('主题动作表现分类', () => {
  it('覆盖吃碰发财、全部杠型/跑风/掷色子、池州胡牌事件与流局', () => {
    expect(Object.keys(TABLE_ACTION_PRESENTATIONS)).toEqual([
      'chi', 'peng', 'facai',
      'discard-gang', 'concealed-gang', 'added-gang', 'flower-gang', 'wind-kong', 'paofeng', 'dice-roll',
      'self-draw', 'paofeng-win', 'caught-paofeng', 'straight-kong', 'dice-win', 'tianhu', 'dihu',
      'discard-win', 'robbed-kong-win', 'draw',
    ])
    expect(resolveTableActionPresentation('chi')).toEqual({ label: '吃', kind: 'chi', strength: 'medium' })
    expect(resolveTableActionPresentation('peng')).toEqual({ label: '碰', kind: 'peng', strength: 'medium' })
    expect(resolveTableActionPresentation('facai')).toEqual({ label: '发财', kind: 'peng', strength: 'medium' })
    expect(resolveTableActionPresentation('discard-gang')).toEqual({ label: '杠', kind: 'gang', strength: 'strong' })
    expect(resolveTableActionPresentation('concealed-gang')).toEqual({ label: '暗杠', kind: 'gang', strength: 'strong' })
    expect(resolveTableActionPresentation('paofeng')).toEqual({ label: '跑风', kind: 'gang', strength: 'strong' })
    expect(resolveTableActionPresentation('dice-roll')).toEqual({ label: '掷色子', kind: 'gang', strength: 'strong' })
    expect(resolveTableActionPresentation('paofeng-win')).toEqual({ label: '跑风成功', kind: 'win', strength: 'climax' })
    expect(resolveTableActionPresentation('robbed-kong-win')).toEqual({ label: '抢杠胡', kind: 'win', strength: 'climax' })
    expect(resolveTableActionPresentation('draw')).toEqual({ label: '流 局', kind: 'draw', strength: 'medium' })
  })

  it('解析流局、自摸、点炮、抢杠胡与天地胡结算', () => {
    expect(resolveRoundResultPresentation({ draw: true }).kind).toBe('draw')
    expect(resolveRoundResultPresentation({ winType: 'self-draw' }).label).toBe('自摸')
    expect(resolveRoundResultPresentation({ winType: 'discard' }).label).toBe('点炮')
    expect(resolveRoundResultPresentation({ robbedKong: true }).kind).toBe('robbed-kong')
    expect(resolveRoundResultPresentation({ winType: 'tianhu' }).label).toBe('天胡')
    expect(resolveRoundResultPresentation({ winType: 'dihu' }).label).toBe('地胡')
  })

  it('分数方向不依赖主题或最终分数', () => {
    expect(scoreDirection(1200)).toBe('positive')
    expect(scoreDirection(-400)).toBe('negative')
    expect(scoreDirection(0)).toBe('neutral')
  })
})
