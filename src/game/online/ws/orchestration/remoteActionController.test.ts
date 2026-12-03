import { describe, expect, it, vi } from 'vitest'
import type { GamePlayer, TileType } from '../../../core/contracts/types'
import { waitingTiles } from '../../../core/rules/rules'
import { waitingTiles as lotusWaitingTiles } from '../../../variants/lotus/lotusRules'
import { createRemoteGameState } from '../state/remoteGameState'
import { createRemoteActionController } from './remoteActionController'

function setup() {
  const state = createRemoteGameState({ autoPlay: false })
  let userTurn = true
  let canHu = false
  const user: GamePlayer = {
    name: '本家', avatar: '', score: 1000, seat: 0,
    hand: ['m1', 'm2', 'm3', 'p1'], discards: [], melds: [],
    redCount: 0, drawnTileIndex: -1,
  }
  const send = vi.fn()
  const clearCountdown = vi.fn()
  const playSound = vi.fn()
  const controller = createRemoteActionController({
    state,
    isUserTurn: () => userTurn,
    canUserHu: () => canHu,
    getUser: () => user,
    getUserKongs: () => ['m1'],
    clearCountdown,
    playSound,
    send,
  })
  return {
    state, user, send, clearCountdown, playSound, controller,
    setUserTurn: (value: boolean) => { userTurn = value },
    setCanHu: (value: boolean) => { canHu = value },
  }
}

describe('remoteActionController', () => {
  it('只在本家回合选择和弃牌，并发送服务端手牌索引', () => {
    const { state, send, controller, setUserTurn } = setup()
    setUserTurn(false)
    controller.selectTile(2)
    controller.userDiscard(2)
    expect(state.selectedIndex.value).toBe(-1)
    expect(send).not.toHaveBeenCalled()

    setUserTurn(true)
    controller.selectTile(2)
    controller.userDiscard()
    expect(state.selectedIndex.value).toBe(-1)
    expect(send).toHaveBeenCalledWith({ type: 'discard', handIndex: 2 })
  })

  it('按提示守卫过、碰和明杠动作', () => {
    const { state, send, controller } = setup()
    controller.userPeng()
    expect(send).not.toHaveBeenCalled()

    state.actionPrompt.value = { type: 'claim', tile: 'm1', from: 1, canGang: false }
    controller.userGangFromDiscard()
    expect(send).not.toHaveBeenCalled()
    controller.userPeng()
    expect(send).toHaveBeenLastCalledWith({ type: 'claim', action: 'peng' })

    state.actionPrompt.value = { type: 'claim', tile: 'm1', from: 1, canGang: true }
    controller.userGangFromDiscard()
    expect(send).toHaveBeenLastCalledWith({ type: 'claim', action: 'gang' })

    state.actionPrompt.value = { type: 'rob', tile: 'p5', from: 2 }
    controller.userPass()
    expect(send).toHaveBeenLastCalledWith({ type: 'pass' })
  })

  it('池州/枞阳禁加杠，暗杠正常发送，且支持掷色子与直杠动作', () => {
    const { user, send, controller } = setup()
    controller.userGang('m1')
    expect(send).toHaveBeenLastCalledWith({ type: 'gang', kind: 'concealed', tile: 'm1' })

    send.mockClear()
    user.melds.push({ type: 'peng', tile: 'p1', tiles: ['p1', 'p1', 'p1'] })
    controller.userGang('p1')
    expect(send).not.toHaveBeenCalled()

    controller.userGreenDraw()
    expect(send).toHaveBeenLastCalledWith({ type: 'green_draw' })

    controller.userRollDice()
    expect(send).toHaveBeenLastCalledWith({ type: 'roll_dice' })

    controller.userStraightKong()
    expect(send).toHaveBeenLastCalledWith({ type: 'straight_kong' })
  })

  it('抢杠提示可直接胡，普通胡牌必须通过可胡守卫', () => {
    const { state, send, controller, setCanHu } = setup()
    controller.userHu()
    expect(send).not.toHaveBeenCalled()

    setCanHu(true)
    controller.userHu()
    expect(send).toHaveBeenLastCalledWith({ type: 'hu' })

    send.mockClear()
    setCanHu(false)
    state.actionPrompt.value = { type: 'rob', tile: 's9' as TileType, from: 1 }
    controller.userHu()
    expect(send).toHaveBeenCalledWith({ type: 'hu' })
    expect(state.actionPrompt.value).toBeNull()
  })

  it('切换自动操作，并始终返回有效的自动弃牌索引', () => {
    const { state, user, controller } = setup()
    controller.toggleAutoPlay()
    expect(state.autoPlay.value).toBe(true)
    expect(controller.pickDiscard()).toBeGreaterThanOrEqual(0)
    expect(controller.pickDiscard()).toBeLessThan(user.hand.length)
  })

  it('托管弃牌不拆听：能保持听牌时优先保持听牌', () => {
    const { user, controller } = setup()
    user.hand = ['m1', 'm2', 'm3', 'p4', 'p5', 'p6', 's7', 's8', 's9', 'east', 'east', 'west', 'north', 'north']
    const index = controller.pickDiscard()
    expect(user.hand[index]).toBe('west')
  })

  it('托管弃牌不打癞子（白板）：存在不拆听的非癞子弃牌时不出白板', () => {
    const { user, controller } = setup()
    user.hand = ['m1', 'm2', 'm3', 'p4', 'p5', 'p6', 's7', 's8', 's9', 'east', 'east', 'east', 'west', 'white']
    const index = controller.pickDiscard()
    const tile = user.hand[index]
    const after = user.hand.filter((_, candidate) => candidate !== index)
    expect(tile).not.toBe('white')
    expect(waitingTiles(after).length).toBeGreaterThan(0)
  })

  it('莲花麻将托管同样保护精牌', () => {
    const { state, user, controller } = setup()
    state.rulesetId.value = 'lotus-legacy'
    state.jokerTiles.value = ['m9']
    user.hand = ['m1', 'm2', 'm3', 'p4', 'p5', 'p6', 's7', 's8', 's9', 'east', 'east', 'east', 'm9', 'west']
    const index = controller.pickDiscard()
    const tile = user.hand[index]
    const after = user.hand.filter((_, candidate) => candidate !== index)
    expect(tile).not.toBe('m9')
    expect(lotusWaitingTiles(after, 0, ['m9']).length).toBeGreaterThan(0)
  })

  it('池州麻将（congyang）托管保护钻牌并按红中替代计算听口', () => {
    const { state, user, controller } = setup()
    state.rulesetId.value = 'congyang'
    state.jokerTiles.value = ['m2']
    state.wildcardTiles.value = ['red']
    // 红中替代钻面 m2 与 m1/m3 成顺，出 west 保持听牌（单吊 east 或胡对子），不能错打钻牌 m2。
    user.hand = ['m1', 'red', 'm3', 'p4', 'p5', 'p6', 's7', 's8', 's9', 'east', 'east', 'east', 'm2', 'west']
    const index = controller.pickDiscard()
    const tile = user.hand[index]
    const after = user.hand.filter((_, candidate) => candidate !== index)
    expect(tile).not.toBe('m2')
    expect(lotusWaitingTiles(after, 0, ['m2'], ['red']).length).toBeGreaterThan(0)
  })
})
