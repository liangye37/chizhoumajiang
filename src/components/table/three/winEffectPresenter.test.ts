import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { TABLE_THEME_NAMES } from '../../../theme/themeIdentity'
import { WIN_EFFECT_DURATION, WIN_EFFECT_SOUND_DELAY, winDisplayLayout } from '../../../game/core/presentation/winEffect'
import { WIN_EFFECT_VISUAL_PRESETS, winEffectVisualPreset } from './winEffectPresets'
import { createWinEffectPresenter } from './winEffectPresenter'
import type { ResolvedTableProps } from './tableRenderTypes'

function stubCanvas2D() {
  const gradient = { addColorStop: vi.fn() }
  const ctx = {
    createRadialGradient: vi.fn(() => gradient),
    createLinearGradient: vi.fn(() => gradient),
    fillRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    setLineDash: vi.fn(),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
  }
  vi.stubGlobal('document', {
    createElement: vi.fn(() => ({
      width: 0,
      height: 0,
      getContext: vi.fn(() => ctx),
    })),
  })
  return {
    restore: () => vi.unstubAllGlobals(),
    ctx,
  }
}

function makeTableProps(themeName: string, reducedMotion = false): ResolvedTableProps {
  return {
    themeName,
    players: Array.from({ length: 4 }, (_, seat) => ({
      seat,
      name: `P${seat}`,
      score: 1000,
      hand: ['m1', 'm2', 'm3'],
      melds: [],
      discards: [],
      greenDiscards: [],
      paofengPair: [],
      concealedTileCount: 3,
      drawnTileIndex: -1,
    })),
    localSeat: 0,
    currentPlayer: 0,
    lastDiscard: null,
    wall: [],
    wallHeadDrawn: 0,
    wallCount: 40,
    horses: [],
    revealHands: false,
    winnerIndex: 0,
    winEffect: {
      id: 1,
      winnerIndex: 0,
      tile: 'east',
      robbedKong: false,
      robbedKongPlayerIndex: -1,
      robbedKongMeldIndex: -1,
      duration: WIN_EFFECT_DURATION,
      reducedMotion,
    },
    winPresentation: null,
    jokerTiles: [],
    wildcardTiles: [],
    dealAnimation: { playerIndex: -1, count: 0, serial: 0 },
    openingStage: null,
    diceValues: [1, 1],
    dealerIndex: 0,
    diceThrowerIndex: 0,
    tableActionEvent: null,
    flipBottomTaken: false,
    wallSlots: [],
    tingHintEnabled: false,
  } as unknown as ResolvedTableProps
}

describe('五套主题 3D 胡牌特效预设矩阵', () => {
  it('覆盖全部五个保留主题且主色/外晕/星芒/粒子配置各具特征', () => {
    expect(Object.keys(WIN_EFFECT_VISUAL_PRESETS)).toEqual([...TABLE_THEME_NAMES])
    expect(winEffectVisualPreset('unknown')).toBe(WIN_EFFECT_VISUAL_PRESETS.jade)

    const coreColors = new Set(TABLE_THEME_NAMES.map((name) => WIN_EFFECT_VISUAL_PRESETS[name].color))
    const glowColors = new Set(TABLE_THEME_NAMES.map((name) => WIN_EFFECT_VISUAL_PRESETS[name].glowColor))
    expect(coreColors.size).toBe(5)
    expect(glowColors.size).toBe(5)

    expect(WIN_EFFECT_VISUAL_PRESETS.jade).toMatchObject({ shape: 'diamond', particleCount: 28, particleSpeed: 1.0 })
    expect(WIN_EFFECT_VISUAL_PRESETS.happyMahjong).toMatchObject({ shape: 'confetti', particleCount: 34, particleSpeed: 1.15 })
    expect(WIN_EFFECT_VISUAL_PRESETS.rosewood).toMatchObject({ shape: 'diamond', particleCount: 30, particleSpeed: 1.05 })
    expect(WIN_EFFECT_VISUAL_PRESETS.llm).toMatchObject({ shape: 'square', particleCount: 34, particleSpeed: 1.2, shockwaveRadar: true })
    expect(WIN_EFFECT_VISUAL_PRESETS.llmAnime).toMatchObject({ shape: 'star-shard', particleCount: 28, particleSpeed: 1.08, toneMapped: false })
  })

  it('在 2600ms 生命周期内按主题构建对应粒子数、双环错峰与曝光基线回归', () => {
    const canvasStub = stubCanvas2D()
    try {
      for (const themeName of TABLE_THEME_NAMES) {
        const scene = new THREE.Scene()
        const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 60)
        camera.position.set(0, 19.6, 13.4)
        camera.lookAt(0, 0, 0.1)
        const dynamicGroups: THREE.Object3D[] = []
        const preset = winEffectVisualPreset(themeName)
        const presenter = createWinEffectPresenter({
          scene,
          camera,
          props: makeTableProps(themeName),
          visual: preset,
          tileLayerZ: -1,
          dynamicGroups,
          startedAt: 1000,
          own: (r) => r,
          ownDynamic: (r) => r,
          makeFaceTile: () => new THREE.Group(),
          meldTransform: () => ({ x: 0, z: 0, rotation: 0 }),
          alignMeldBottom: (t) => t,
          sourceTileRotationOffset: () => 0,
        })

        presenter.addWinEffect()
        expect(dynamicGroups).toHaveLength(1)
        const group = dynamicGroups[0]
        // 2 光束 + 2 精灵(星芒/光晕) + 2 冲击波 + 1 Q4C/Q5C 单批次光带 + 1 飞入赢牌张
        expect(group.children.length).toBe(2 + 2 + 2 + 1 + 1)
        const trailsMesh = group.getObjectByName('table-fx-trails-firework-converge') as THREE.Mesh | undefined
        expect(trailsMesh).toBeInstanceOf(THREE.Mesh)
        expect((trailsMesh!.material as THREE.Material).userData.outlineParameters).toEqual({ visible: false })

        const tile = group.children.at(-1)!
        const landing = winDisplayLayout(0)
        presenter.animate(1000 + WIN_EFFECT_SOUND_DELAY / 2)
        expect(tile.position.y).toBeGreaterThan(landing.y)
        presenter.animate(1000 + WIN_EFFECT_SOUND_DELAY)
        expect(tile.position.y).toBeCloseTo(landing.y)
        expect(tile.position.z).toBeCloseTo(landing.z - 1)
        const lights = group.children.filter(child => child instanceof THREE.Sprite)
        expect(lights).toHaveLength(2)
        for (const light of lights) expect(light.position.y).toBeLessThanOrEqual(tile.position.y + .001)

        const peakFrame = presenter.animate(1000 + WIN_EFFECT_DURATION * 0.16)
        expect(tile.position.y).toBeGreaterThan(landing.y)
        expect(peakFrame).not.toBeNull()
        expect(peakFrame!.exposure).toBeGreaterThan(0.92)

        const midFrame = presenter.animate(1000 + WIN_EFFECT_DURATION * 0.42)
        expect(midFrame).not.toBeNull()
        const fade = trailsMesh!.geometry.attributes.fade.array as Float32Array
        const pos = trailsMesh!.geometry.attributes.position.array as Float32Array
        expect(fade.some((a) => a > 0)).toBe(true)
        expect(pos.every(Number.isFinite)).toBe(true)

        const tailFrame = presenter.animate(1000 + WIN_EFFECT_DURATION * 0.94)
        expect(tile.position.y).toBeCloseTo(landing.y)
        expect(tailFrame).not.toBeNull()
        expect(tailFrame!.exposure).toBeCloseTo(0.92, 4)

        expect(presenter.animate(1000 + WIN_EFFECT_DURATION)).toBeNull()
        expect((trailsMesh!.geometry.attributes.fade.array as Float32Array).every((a) => a === 0)).toBe(true)
      }
    } finally {
      canvasStub.restore()
    }
  })

  it('reducedMotion 关闭镜头震动与火花游丝，移动端按比例降档光带顶点数', () => {
    const canvasStub = stubCanvas2D()
    try {
      const scene = new THREE.Scene()
      const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 60)
      camera.position.set(0, 19.6, 13.4)
      camera.lookAt(0, 0, 0.1)
      const dynamicGroups: THREE.Object3D[] = []
      const reducedPresenter = createWinEffectPresenter({
        scene,
        camera,
        props: makeTableProps('llm', true),
        visual: winEffectVisualPreset('llm'),
        tileLayerZ: -1,
        dynamicGroups,
        startedAt: 500,
        own: (r) => r,
        ownDynamic: (r) => r,
        makeFaceTile: () => new THREE.Group(),
        meldTransform: () => ({ x: 0, z: 0, rotation: 0 }),
        alignMeldBottom: (t) => t,
        sourceTileRotationOffset: () => 0,
      })
      reducedPresenter.addWinEffect()
      const reducedFrame = reducedPresenter.animate(500 + WIN_EFFECT_DURATION * 0.16)
      expect(reducedFrame?.exposure).toBeCloseTo(.92)
      expect(reducedFrame?.shakeX).toBe(0)
      expect(reducedFrame?.shakeZ).toBe(0)
      expect(dynamicGroups[0].getObjectByName('table-fx-trails-firework-converge')).toBeUndefined()
      expect(dynamicGroups[0].children.length).toBe(2 + 2 + 2 + 1)

      const desktopGroups: THREE.Object3D[] = []
      const desktopPresenter = createWinEffectPresenter({
        scene,
        camera,
        props: makeTableProps('happyMahjong', false),
        visual: winEffectVisualPreset('happyMahjong'),
        mobileLike: false,
        tileLayerZ: -1,
        dynamicGroups: desktopGroups,
        startedAt: 500,
        own: (r) => r,
        ownDynamic: (r) => r,
        makeFaceTile: () => new THREE.Group(),
        meldTransform: () => ({ x: 0, z: 0, rotation: 0 }),
        alignMeldBottom: (t) => t,
        sourceTileRotationOffset: () => 0,
      })
      desktopPresenter.addWinEffect()
      const mobileGroups: THREE.Object3D[] = []
      const mobilePresenter = createWinEffectPresenter({
        scene,
        camera,
        props: makeTableProps('happyMahjong', false),
        visual: winEffectVisualPreset('happyMahjong'),
        mobileLike: true,
        tileLayerZ: -1,
        dynamicGroups: mobileGroups,
        startedAt: 500,
        own: (r) => r,
        ownDynamic: (r) => r,
        makeFaceTile: () => new THREE.Group(),
        meldTransform: () => ({ x: 0, z: 0, rotation: 0 }),
        alignMeldBottom: (t) => t,
        sourceTileRotationOffset: () => 0,
      })
      mobilePresenter.addWinEffect()
      const desktopTrail = desktopGroups[0].getObjectByName('table-fx-trails-firework-converge') as THREE.Mesh
      const mobileTrail = mobileGroups[0].getObjectByName('table-fx-trails-firework-converge') as THREE.Mesh
      expect(desktopTrail).toBeInstanceOf(THREE.Mesh)
      expect(mobileTrail).toBeInstanceOf(THREE.Mesh)
      expect(mobileTrail.geometry.attributes.position.count).toBeLessThan(desktopTrail.geometry.attributes.position.count)
    } finally {
      canvasStub.restore()
    }
  })
})
