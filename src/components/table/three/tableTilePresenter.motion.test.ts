import { afterEach, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { createTableTilePresenter } from './tableTilePresenter'
import { wallStackSlot } from '../../../game/core/rules/wallLayout'
import type { TileInstanceRenderer } from './tileInstanceRenderer'
import type { ResolvedTableProps } from './tableRenderTypes'
import type { GamePlayer, Meld, TableActionType, TileType } from '../../../game/core/contracts/types'

function setup(meld?: Meld, action?: TableActionType) {
  let now = 0
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  const scene = new THREE.Scene()
  scene.userData.tileImages = {}
  scene.userData.highlightMaterial = new THREE.MeshBasicMaterial()
  const rendered: { face: TileType | null; position: THREE.Vector3; scale: number }[] = []
  const instances = {
    begin: () => { rendered.length = 0 }, finish: () => {}, canReuse: () => false,
    add: (position: THREE.Vector3, _q: THREE.Quaternion, face: TileType | null, _opacity = 1, origin = position, scale = 1) => {
      const index = rendered.length
      rendered.push({ face, position: origin.clone(), scale })
      return { baseIndex: index, capIndex: index, capMesh: {} }
    },
    set: (index: number, _mesh: unknown, _cap: number, position: THREE.Vector3, _q: THREE.Quaternion, scale: number) => {
      rendered[index].position.copy(position); rendered[index].scale = scale
    },
  } as unknown as TileInstanceRenderer
  const players: GamePlayer[] = [0, 1, 2, 3].map(seat => ({ seat, name: `${seat}`, avatar: '', score: 2000,
    hand: [], discards: [], melds: seat === 0 && meld ? [meld] : [], redCount: 0, drawnTileIndex: -1 }))
  const props = { players, localSeat: 0, currentPlayer: 0, wall: [], wallHeadDrawn: 0, wallCount: 0,
    horses: [], jokerTiles: [], wildcardTiles: [], revealHands: false, winnerIndex: -1,
    winEffect: null, winPresentation: null, dealAnimation: { playerIndex: -1, count: 0, serial: 0 },
    openingStage: null, diceValues: [1, 2], dealerIndex: 0, diceThrowerIndex: 0, flipStack: null,
    flipTile: null, wallBreakIndex: 0, lastDiscard: null,
    tableActionEvent: action ? { id: 1, type: action, actorIndex: 0, sourceIndex: 1, tile: 'm5', meldIndex: 0 } : null,
  } as unknown as ResolvedTableProps
  const dynamicGroups: THREE.Object3D[] = []
  const presenter = createTableTilePresenter({ props, scene, dynamicGroups, ownDynamic: value => value,
    clearDynamicScene: () => { dynamicGroups.splice(0).forEach(g => g.removeFromParent()) },
    makeFaceTile: () => new THREE.Group(), tableScene: { makeDimmedHorseTile: () => new THREE.Group(),
      makeGoldGlow: () => new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial()), makeGoldVerticalGlow: () => new THREE.Sprite() },
    tileInstances: instances, tileLayerZ: -1, playAreaOffsetZ: -1.65, tileGapOffset: .685,
    pointGapOffset: .965, wallDealOriginY: 1,
    addWinEffect: () => {}, addWinningDisplayTile: () => {},
  })
  return { props, rendered, presenter, setNow: (t: number) => { now = t } }
}

afterEach(() => vi.restoreAllMocks())

describe('shared normal tile animations survive state refreshes', () => {
  it('continues a deal tween without restarting it on every refresh', () => {
    const s = setup()
    s.props.players[1].hand = ['m3']
    s.props.players[1].concealedTileCount = 1
    s.props.dealAnimation = { playerIndex: 1, count: 1, serial: 1 }
    s.presenter.rebuild()
    s.setNow(50); s.presenter.animate(50, new THREE.Vector3())
    const before = s.rendered[0].position.clone()
    s.presenter.rebuild()
    expect(s.rendered[0].position.distanceTo(before)).toBeLessThan(.00001)
    expect(s.presenter.animate(100, new THREE.Vector3())).toBe(true)
    expect(s.presenter.animate(150, new THREE.Vector3())).toBe(false)
    s.setNow(200); s.presenter.rebuild()
    expect(s.presenter.animate(200, new THREE.Vector3())).toBe(false)
  })

  it('continues the existing flip motion without replaying a finished flip', () => {
    const s = setup()
    s.props.flipStack = 0; s.props.flipTile = 'p9'; s.props.openingStage = 'flip'
    s.props.wall = ['east']; s.props.wallCount = 1
    s.presenter.rebuild()
    s.setNow(100); s.presenter.animate(100, new THREE.Vector3())
    const before = s.rendered.find(r => r.face === 'p9')!.position.y
    s.presenter.rebuild()
    expect(s.rendered.find(r => r.face === 'p9')!.position.y).toBe(before)
    expect(s.presenter.animate(300, new THREE.Vector3())).toBe(true)
    expect(s.presenter.animate(600, new THREE.Vector3())).toBe(false)
    s.setNow(700); s.presenter.rebuild()
    expect(s.presenter.animate(700, new THREE.Vector3())).toBe(false)
  })

  it('drops the flip indicator to table height (.28) and removes the bottom back tile when the bottom tile is drawn', () => {
    const s = setup()
    // 物理槽 1 = 翻钻墩(0)底张，物理槽 2 = 第 1 墩顶张
    s.props.flipStack = 0; s.props.flipTile = 'p9'; s.props.openingStage = null
    s.props.wall = ['east', 'south']; s.props.wallCount = 2
    s.props.wallSlots = [1, 2]
    s.props.flipBottomTaken = false
    s.presenter.rebuild()
    // 2 张墙牌（其中槽 1 即翻钻底层牌背，不重复渲染）+ 1 张翻钻顶层指示牌
    expect(s.rendered.filter(r => r.face === null).length).toBe(2)
    expect(s.rendered.find(r => r.face === 'p9')!.position.y).toBeCloseTo(.75, 4)

    // 钻底张被摸走（正常摸牌/补尾/掷色子）：从牌墙移出，底层牌背消失，指示牌从 .75 平滑落至 .28
    s.props.wall = ['south']; s.props.wallCount = 1
    s.props.wallSlots = [2]
    s.props.flipBottomTaken = true
    s.setNow(0); s.presenter.rebuild()
    expect(s.rendered.filter(r => r.face === null).length).toBe(1)
    expect(s.presenter.animate(130, new THREE.Vector3())).toBe(true)
    const midY = s.rendered.find(r => r.face === 'p9')!.position.y
    expect(midY).toBeLessThan(.75)
    expect(midY).toBeGreaterThan(.28)

    expect(s.presenter.animate(300, new THREE.Vector3())).toBe(false)
    expect(s.rendered.find(r => r.face === 'p9')!.position.y).toBeCloseTo(.28, 4)

    // 后续状态刷新不再重播下落动画，直接保持落地高度 .28
    s.setNow(400); s.presenter.rebuild()
    expect(s.presenter.animate(400, new THREE.Vector3())).toBe(false)
    expect(s.rendered.find(r => r.face === 'p9')!.position.y).toBeCloseTo(.28, 4)
  })

  it('continues the original discard arc after an identical snapshot rebuild', () => {
    const s = setup()
    s.props.players[0].discards = ['m5']
    s.props.lastDiscard = { id: 7, from: 0, tile: 'm5' }
    s.presenter.rebuild()
    s.setNow(100); expect(s.presenter.animate(100, new THREE.Vector3())).toBe(true)
    const before = s.rendered[0].position.clone()
    s.props.players = structuredClone(s.props.players)
    s.presenter.rebuild()
    expect(s.rendered[0].position.distanceTo(before)).toBeLessThan(.00001)
    expect(s.presenter.animate(200, new THREE.Vector3())).toBe(true)
    expect(s.presenter.animate(400, new THREE.Vector3())).toBe(false)
    s.setNow(500); s.presenter.rebuild()
    expect(s.presenter.animate(500, new THREE.Vector3())).toBe(false)
  })

  it.each([
    ['chi', { type: 'chi', tile: 'm5', from: 1, tiles: ['m4', 'm5', 'm6'] }],
    ['peng', { type: 'peng', tile: 'm5', from: 1, tiles: ['m5', 'm5', 'm5'] }],
    ['discard-gang', { type: 'gang', tile: 'm5', from: 1, tiles: ['m5', 'm5', 'm5', 'm5'] }],
    ['concealed-gang', { type: 'angang', tile: 'm5', tiles: ['m5', 'm5', 'm5', 'm5'] }],
    ['added-gang', { type: 'gang', tile: 'm5', from: 1, added: true, tiles: ['m5', 'm5', 'm5', 'm5'] }],
  ] as [TableActionType, Meld][])('keeps %s landing in progress when unrelated props rebuild the table', (action, meld) => {
    const s = setup(meld, action)
    s.presenter.rebuild()
    s.setNow(100); expect(s.presenter.animate(100, new THREE.Vector3())).toBe(true)
    const before = s.rendered.map(r => ({ y: r.position.y, scale: r.scale }))
    s.props.players = structuredClone(s.props.players)
    s.presenter.rebuild()
    expect(s.rendered.map(r => ({ y: r.position.y, scale: r.scale }))).toEqual(before)
    expect(s.presenter.animate(200, new THREE.Vector3())).toBe(true)
    expect(s.presenter.animate(500, new THREE.Vector3())).toBe(false)
    s.setNow(600); s.presenter.rebuild()
    expect(s.presenter.animate(600, new THREE.Vector3())).toBe(false)
  })

  it('animates new green discard smoothly', () => {
    const s = setup()
    s.props.currentPlayer = 1
    s.presenter.rebuild()
    expect(s.presenter.animate(0, new THREE.Vector3())).toBe(false)

    // 打出发财：亮出的发财应从手牌飞落到发财区
    s.props.players[1].greenDiscards = ['green']
    s.setNow(100)
    s.presenter.rebuild()
    expect(s.presenter.animate(150, new THREE.Vector3())).toBe(true)
    expect(s.presenter.animate(500, new THREE.Vector3())).toBe(false)
  })

  it('removes the exact mid-wall tile taken by roll-dice when wallSlots is provided', () => {
    const s = setup()
    // 模拟 3 墩连续牌墙（物理墩 10、11、12，各含上层 2*s 与下层 2*s+1）
    s.props.flipStack = 0
    s.props.flipTile = 'p9'
    s.props.wallBreakIndex = 20
    s.props.wall = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6']
    s.props.wallCount = 6
    s.props.wallSlots = [20, 21, 22, 23, 24, 25]
    s.presenter.rebuild()

    const countAtStack = (stackIndex: number) => {
      const slot = wallStackSlot(stackIndex)
      return s.rendered.filter(
        r => r.face === null && Math.abs(r.position.x - slot.x) < 1e-4 && Math.abs(r.position.z - slot.z) < 1e-4,
      )
    }

    expect(countAtStack(10)).toHaveLength(2)
    expect(countAtStack(11)).toHaveLength(2)
    expect(countAtStack(12)).toHaveLength(2)

    // 掷色子命中中间第 11 墩上层（物理张位 22）：仅第 11 墩上层消失，第 12 墩（牌尾）保持完整 2 张
    s.props.wall = ['m1', 'm2', 'm4', 'm5', 'm6']
    s.props.wallCount = 5
    s.props.wallSlots = [20, 21, 23, 24, 25]
    s.presenter.rebuild()

    expect(countAtStack(10)).toHaveLength(2)
    expect(countAtStack(11)).toHaveLength(1)
    expect(countAtStack(11)[0].position.y).toBeCloseTo(.41, 4)
    expect(countAtStack(12)).toHaveLength(2)

    // 再次掷色子命中第 11 墩底层（物理张位 23）：第 11 墩彻底空出
    s.props.wall = ['m1', 'm2', 'm5', 'm6']
    s.props.wallCount = 4
    s.props.wallSlots = [20, 21, 24, 25]
    s.presenter.rebuild()

    expect(countAtStack(10)).toHaveLength(2)
    expect(countAtStack(11)).toHaveLength(0)
    expect(countAtStack(12)).toHaveLength(2)

    // 切换本地视角到座位 1：绝对墩 11 旋转至本地墩 (11 + 17) % 68 = 28，依然为空
    s.props.localSeat = 1
    s.presenter.rebuild()
    expect(countAtStack((10 + 17) % 68)).toHaveLength(2)
    expect(countAtStack((11 + 17) % 68)).toHaveLength(0)
    expect(countAtStack((12 + 17) % 68)).toHaveLength(2)
  })
})
