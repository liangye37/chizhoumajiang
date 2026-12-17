import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import type { TableActionType } from '../../../game/core/contracts/types'
import {
  WIN_CUE_EXIT_DURATION, WIN_CUE_LEAD_DURATION, WIN_EFFECT_DURATION,
  REDUCED_WIN_CUE_EXIT_DURATION, REDUCED_WIN_CUE_LEAD_DURATION, REDUCED_WIN_EFFECT_DURATION,
} from '../../../game/core/presentation/winEffect'
import { TABLE_THEME_NAMES } from '../../../theme/themeIdentity'
import {
  isWinActionType,
  resolveTableActionFxSpec,
  TABLE_FX_VISUALS,
  tableFxVisualFor,
} from '../fx/tableFxTokens'
import { createTableActionFxPresenter } from './tableActionFxPresenter'

const ALL_TABLE_ACTION_TYPES: readonly TableActionType[] = [
  'peng',
  'chi',
  'facai',
  'discard-gang',
  'concealed-gang',
  'added-gang',
  'flower-gang',
  'wind-kong',
  'paofeng',
  'dice-roll',
  'self-draw',
  'paofeng-win',
  'caught-paofeng',
  'straight-kong',
  'dice-win',
  'tianhu',
  'dihu',
  'discard-win',
  'robbed-kong-win',
  'draw',
]

const FORBIDDEN_COPY_TERMS = [
  '莲花广麻',
  '莲花麻将',
  '翻精',
  '东风场',
  '八局场',
  '荷花',
  '荷叶',
  '明杠',
]

function makeSceneHarness(mobileLike = false) {
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 60)
  camera.position.set(0, 12, 14)
  camera.lookAt(0, 0, -1)
  const presenter = createTableActionFxPresenter({
    scene,
    camera,
    mobileLike,
    tileLayerZ: -1,
    preloadWeather: false,
  })
  return { scene, camera, presenter }
}

function collectMaterials(root: THREE.Object3D): THREE.Material[] {
  const materials: THREE.Material[] = []
  root.traverse((obj) => {
    if ('material' in obj && obj.material) {
      const mat = (obj as { material: THREE.Material | THREE.Material[] }).material
      if (Array.isArray(mat)) materials.push(...mat)
      else materials.push(mat)
    }
  })
  return materials
}

describe('tableFxTokens contracts', () => {
  it('covers all 5 table themes with distinct motif tags and valid spark palettes', () => {
    const motifTags = new Set<string>()
    for (const themeName of TABLE_THEME_NAMES) {
      const visual = TABLE_FX_VISUALS[themeName]
      expect(visual).toBeDefined()
      expect(visual.id).toBe(themeName)
      expect(visual.sparkHexes.length).toBeGreaterThanOrEqual(3)
      motifTags.add(visual.motifTag)
      expect(tableFxVisualFor(themeName)).toBe(visual)
    }
    expect(motifTags.size).toBe(TABLE_THEME_NAMES.length)
    expect(tableFxVisualFor('unknown-theme')).toBe(TABLE_FX_VISUALS.jade)
  })

  it('resolves all 20 TableActionType specs with valid timings and Chizhou copy hygiene', () => {
    for (const actionType of ALL_TABLE_ACTION_TYPES) {
      const spec = resolveTableActionFxSpec(actionType)
      expect(spec.type).toBe(actionType)
      expect(spec.title.trim().length).toBeGreaterThan(0)
      expect(spec.subLabel.trim().length).toBeGreaterThan(0)
      expect(spec.durationMs).toBeGreaterThan(spec.reducedDurationMs)
      expect(spec.reducedDurationMs).toBeGreaterThan(0)
      expect(spec.isWin).toBe(isWinActionType(actionType))

      const joined = `${spec.title} ${spec.subLabel}`
      for (const forbidden of FORBIDDEN_COPY_TERMS) {
        expect(joined).not.toContain(forbidden)
      }
    }

    expect(resolveTableActionFxSpec('discard-gang').title).toBe('杠')
    expect(resolveTableActionFxSpec('added-gang').title).toBe('杠')
    expect(resolveTableActionFxSpec('concealed-gang').title).toBe('暗杠')
    expect(resolveTableActionFxSpec('paofeng').title).toBe('跑风')
    expect(resolveTableActionFxSpec('dice-roll').title).toBe('掷色子')
    expect(resolveTableActionFxSpec('draw').title).toBe('流 局')
  })
})

describe('createTableActionFxPresenter', () => {
  it('按结算节奏收起斜切光效，二次元主题在立绘后独立计时', () => {
    const { presenter } = makeSceneHarness()
    for (const themeName of TABLE_THEME_NAMES) {
      for (const reducedMotion of [false, true]) {
        const lead = reducedMotion
          ? REDUCED_WIN_CUE_LEAD_DURATION + REDUCED_WIN_CUE_EXIT_DURATION
          : WIN_CUE_LEAD_DURATION + WIN_CUE_EXIT_DURATION
        const flight = reducedMotion ? REDUCED_WIN_EFFECT_DURATION : WIN_EFFECT_DURATION
        const end = 1000 + (themeName === 'llmAnime' ? flight : lead)
        presenter.triggerAction({ type: 'self-draw', seat: 0, themeName, reducedMotion })
        presenter.animate(1000)
        expect(presenter.animate(end - 1)?.active).toBe(true)
        expect(presenter.animate(end)).toBeNull()
      }
    }
    presenter.dispose()
  })

  it('runs light actions (peng/chi/facai), disables OutlineEffect on all materials, and auto-clears', () => {
    const { scene, presenter } = makeSceneHarness()

    for (const type of ['peng', 'chi', 'facai'] as const) {
      presenter.triggerAction({ type, seat: 1, localSeat: 0, themeName: 'jade' })
      expect(presenter.activeKind).toBe(type)
      expect(presenter.activeGroup).not.toBeNull()
      expect(scene.children).toContain(presenter.activeGroup)

      const mats = collectMaterials(presenter.activeGroup!)
      expect(mats.length).toBeGreaterThan(0)
      for (const mat of mats) {
        expect(mat.userData.outlineParameters).toEqual({ visible: false })
      }

      const mid = presenter.animate(1000)
      expect(mid?.active).toBe(true)
      expect(mid?.shakeX).toBe(0)
      expect(mid?.shakeZ).toBe(0)

      const spec = resolveTableActionFxSpec(type)
      const done = presenter.animate(1000 + spec.durationMs + 50)
      expect(done).toBeNull()
      expect(presenter.activeKind).toBeNull()
      expect(scene.children.length).toBe(0)
    }

    presenter.dispose()
  })

  it('builds Scheme A gang-ming crescent slash + pillar + shockwaves + Q4C/Q5C trails and scales down on mobileLike', () => {
    const desktop = makeSceneHarness(false)
    const mobile = makeSceneHarness(true)

    desktop.presenter.triggerAction({ type: 'discard-gang', seat: 0, themeName: 'rosewood' })
    mobile.presenter.triggerAction({ type: 'discard-gang', seat: 0, themeName: 'rosewood' })

    expect(desktop.presenter.activeKind).toBe('gang-ming')
    expect(mobile.presenter.activeKind).toBe('gang-ming')

    const desktopTrail = desktop.presenter.activeGroup!.getObjectByName('table-fx-trails-firework-converge') as THREE.Mesh | undefined
    const mobileTrail = mobile.presenter.activeGroup!.getObjectByName('table-fx-trails-firework-converge') as THREE.Mesh | undefined
    expect(desktopTrail).toBeInstanceOf(THREE.Mesh)
    expect(mobileTrail).toBeInstanceOf(THREE.Mesh)
    expect((desktopTrail!.material as THREE.Material).userData.outlineParameters).toEqual({ visible: false })
    expect(mobileTrail!.geometry.attributes.position.count).toBeLessThan(desktopTrail!.geometry.attributes.position.count)

    // Mid-impact camera tremor is bounded and non-zero, and trails emit finite active vertices
    desktop.presenter.animate(1000)
    const impact = desktop.presenter.animate(1000 + 480)
    expect(impact?.active).toBe(true)
    const fade = desktopTrail!.geometry.attributes.fade.array as Float32Array
    const pos = desktopTrail!.geometry.attributes.position.array as Float32Array
    expect(fade.some((v) => v > 0)).toBe(true)
    expect(pos.every(Number.isFinite)).toBe(true)

    const earlyImpact = desktop.presenter.animate(1000 + 260)
    expect(earlyImpact?.active).toBe(true)
    expect(Math.abs(earlyImpact!.shakeX)).toBeLessThanOrEqual(0.08)
    expect(Math.abs(earlyImpact!.shakeZ)).toBeLessThanOrEqual(0.08)
    expect(Math.abs(earlyImpact!.shakeX) + Math.abs(earlyImpact!.shakeZ)).toBeGreaterThan(0)

    desktop.presenter.dispose()
    mobile.presenter.dispose()
  })

  it('activates screen-space rain overlay for concealed-gang with zero ground splash sprites', () => {
    const { presenter } = makeSceneHarness()
    presenter.setAspect(16 / 9)
    presenter.triggerAction({ type: 'concealed-gang', seat: 2, themeName: 'llm' })

    expect(presenter.activeKind).toBe('gang-rain')
    expect(presenter.rainOverlayActive).toBe(true)
    expect(presenter.rainOverlayScene.children.length).toBe(1)

    const overlayRoot = presenter.rainOverlayScene.children[0]
    let spriteCount = 0
    let instancedCount = 0
    overlayRoot.traverse((obj) => {
      if (obj instanceof THREE.Sprite) spriteCount += 1
      if (obj instanceof THREE.InstancedMesh) instancedCount += 1
    })
    expect(spriteCount).toBe(5) // 5 storm cloud banks across top
    expect(instancedCount).toBe(1) // diagonal rain streaks

    // Table group has ONLY the subtle mist ring mesh (no ground splash/puddle sprites)
    const tableSprites: THREE.Object3D[] = []
    presenter.activeGroup!.traverse((obj) => {
      if (obj instanceof THREE.Sprite) tableSprites.push(obj)
    })
    expect(tableSprites.length).toBe(0)

    // Animate & verify renderOverlay clears depth, renders rainOverlayScene, and restores flags
    presenter.animate(2000)
    presenter.animate(2400)

    const clearDepth = vi.fn()
    const render = vi.fn()
    const mockRenderer = {
      autoClear: true,
      info: { autoReset: true },
      clearDepth,
      render,
    }
    presenter.renderOverlay(mockRenderer)

    expect(clearDepth).toHaveBeenCalledTimes(1)
    expect(render).toHaveBeenCalledTimes(1)
    expect(render.mock.calls[0][0]).toBe(presenter.rainOverlayScene)
    expect(mockRenderer.autoClear).toBe(true)
    expect(mockRenderer.info.autoReset).toBe(true)

    presenter.dispose()
  })

  it('builds paofeng wind rings/swirl and dice-roll golden fate halo + 3 torus ribbons', () => {
    const { presenter } = makeSceneHarness()

    presenter.triggerAction({ type: 'paofeng', seat: 3, themeName: 'happyMahjong' })
    expect(presenter.activeKind).toBe('paofeng')
    presenter.animate(500)
    const pfImpact = presenter.animate(500 + 360)
    expect(pfImpact?.active).toBe(true)
    expect(Math.abs(pfImpact!.shakeX) + Math.abs(pfImpact!.shakeZ)).toBeGreaterThan(0)

    presenter.triggerAction({ type: 'dice-roll', seat: 0, themeName: 'jade' })
    expect(presenter.activeKind).toBe('dice-roll')
    let torusCount = 0
    let spriteCount = 0
    presenter.activeGroup!.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.geometry instanceof THREE.TorusGeometry) torusCount += 1
      if (obj instanceof THREE.Sprite) spriteCount += 1
    })
    expect(torusCount).toBe(3)
    expect(spriteCount).toBe(25) // 24 golden dice-pip motes + 1 focal glow sprite

    presenter.animate(1000)
    const diceMid = presenter.animate(1600)
    expect(diceMid?.active).toBe(true)
    expect(diceMid?.shakeX).toBe(0)
    expect(diceMid?.shakeZ).toBe(0)

    presenter.dispose()
  })

  it('handles all 9 climax win types and enforces zero tremor + shorter timing in reducedMotion', () => {
    const { presenter } = makeSceneHarness()
    const winTypes: TableActionType[] = [
      'self-draw',
      'paofeng-win',
      'caught-paofeng',
      'straight-kong',
      'dice-win',
      'tianhu',
      'dihu',
      'discard-win',
      'robbed-kong-win',
    ]

    for (const type of winTypes) {
      presenter.triggerAction({ type, seat: 0, themeName: 'llmAnime', reducedMotion: false })
      expect(presenter.activeKind).toBe('climax')
      presenter.animate(1000)
      const frame = presenter.animate(1000 + 500)
      expect(frame?.active).toBe(true)
      expect(Math.abs(frame!.shakeX)).toBeLessThanOrEqual(0.12)
      expect(Math.abs(frame!.shakeZ)).toBeLessThanOrEqual(0.12)
      expect(Math.abs(frame!.shakeX) + Math.abs(frame!.shakeZ)).toBeGreaterThan(0)
    }

    const reducedSpec = resolveTableActionFxSpec('straight-kong')
    presenter.triggerAction({ type: 'straight-kong', seat: 0, themeName: 'jade', reducedMotion: true })
    expect(presenter.activeGroup!.getObjectByName('table-fx-trails-firework-converge')).toBeUndefined()
    presenter.animate(3000)
    const calmFrame = presenter.animate(3000 + 180)
    expect(calmFrame?.active).toBe(true)
    expect(calmFrame?.shakeX).toBe(0)
    expect(calmFrame?.shakeZ).toBe(0)

    const finished = presenter.animate(3000 + reducedSpec.reducedDurationMs + 20)
    expect(finished).toBeNull()
    expect(presenter.activeKind).toBeNull()

    presenter.triggerAction({ type: 'self-draw', seat: 0, themeName: 'llmAnime', skipTrails: true })
    expect(presenter.activeGroup!.getObjectByName('table-fx-trails-firework-converge')).toBeUndefined()

    presenter.dispose()
  })

  it('triggers draw mist rings without trails and becomes a clean no-op after dispose', () => {
    const { scene, presenter } = makeSceneHarness()

    presenter.triggerDraw({ themeName: 'jade' })
    expect(presenter.activeKind).toBe('draw')
    expect(presenter.activeGroup!.getObjectByName('table-fx-trails-firework-converge')).toBeUndefined()
    presenter.animate(0)
    const mid = presenter.animate(600)
    expect(mid?.active).toBe(true)
    expect(mid?.shakeX).toBe(0)
    expect(mid?.shakeZ).toBe(0)

    presenter.dispose()
    expect(presenter.activeKind).toBeNull()
    expect(scene.children.length).toBe(0)

    presenter.triggerAction({ type: 'peng', seat: 0, themeName: 'jade' })
    expect(presenter.activeKind).toBeNull()
    expect(scene.children.length).toBe(0)
  })
})
