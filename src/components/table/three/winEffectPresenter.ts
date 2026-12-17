import * as THREE from 'three'
import { addedKongTileOffset, TABLE_LAYOUT, meldTileSpan, meldTileCenter } from '../../../game/core/presentation/tableLayout'
import { meldDisplayTiles, meldSourceTileIndex } from '../../../game/core/rules/rules'
import { WIN_EFFECT_DURATION, WIN_EFFECT_SOUND_DELAY, winDisplayLayout } from '../../../game/core/presentation/winEffect'
import type { WinEffect } from '../../../game/core/contracts/gamePort'
import type { TileType } from '../../../game/core/contracts/types'
import type { ResolvedTableProps, TableTransform } from './tableRenderTypes'
import { sampleWinningTileFlight, type FlightPose, type WinningTileFlightTiming } from './winningTileFlight'
import {
  winEffectVisualPreset,
  type WinEffectParticleShape,
  type WinEffectVisualPreset,
} from './winEffectPresets'
import { tableFxVisualFor } from '../fx/tableFxTokens'
import { createTableFxTrails, type TableFxTrails } from './tableFxTrails'

interface WinEffectAnimation {
  startedAt: number
  anchor: THREE.Vector3
  outward: THREE.Vector3
  preset: WinEffectVisualPreset
  beam: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>
  beamGlow: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>
  shockwaveInner: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>
  shockwaveOuter: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>
  starburst: THREE.Sprite
  glow: THREE.Sprite
  trails: TableFxTrails | null
  winningTile: THREE.Group | null
  startPosition: THREE.Vector3
  startRotation: number
  seatRotation: number
  duration: number
  reducedMotion: boolean
}

export type WinEffectVisualOverride = Partial<WinEffectVisualPreset> & {
  color: number
  sparks: readonly number[]
  shape: string
  particleCount: number
  particleSpeed: number
  beamHeight: number
  beamRadius: number
  intensity: number
  starburstScale: number
}

export interface WinEffectPresenterOptions {
  tileFlight?: { source: FlightPose; target: FlightPose; timing: WinningTileFlightTiming }
  visual?: WinEffectVisualPreset | WinEffectVisualOverride
  mobileLike?: boolean
  winLayout?: (playerIndex: number) => { x: number; y: number; z: number; rotation: number }
  showWinningTile?: boolean
  startedAt?: number
  scene: THREE.Scene
  camera: THREE.Camera
  props: Readonly<ResolvedTableProps>
  tileLayerZ: number
  dynamicGroups: THREE.Object3D[]
  own<T>(resource: T): T
  ownDynamic<T>(resource: T): T
  makeFaceTile(tile: TileType): THREE.Group
  meldTransform(playerIndex: number, trackOffset: number): TableTransform
  alignMeldBottom(transform: TableTransform, playerIndex: number, rotated: boolean): TableTransform
  sourceTileRotationOffset(relativeSource: number): number
}

function rgbComponents(hex: number) {
  return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255] as const
}

function rgbaOf(hex: number, alpha: number) {
  const [r, g, b] = rgbComponents(hex)
  return `rgba(${r},${g},${b},${alpha})`
}

function normalizeParticleShape(shape: string | undefined): WinEffectParticleShape {
  if (shape === 'confetti' || shape === 'square' || shape === 'star-shard') return shape
  return 'diamond'
}

export function createWinEffectPresenter(options: WinEffectPresenterOptions) {
  const { scene, camera, props, dynamicGroups, own, ownDynamic, makeFaceTile } = options
  const { meldTransform, alignMeldBottom, sourceTileRotationOffset } = options
  const TILE_LAYER_Z = options.tileLayerZ
  const effectLayout = options.winLayout ?? (options.tileFlight ? () => options.tileFlight!.target : winDisplayLayout)
  let winEffectAnimation: WinEffectAnimation | null = null

  function resolveVisualPreset(): WinEffectVisualPreset {
    const base = winEffectVisualPreset(props.themeName)
    const custom = options.visual
    if (!custom) return base
    const shape = normalizeParticleShape(custom.shape)
    const glowColor = custom.glowColor ?? custom.color
    const hasCustomPalette = !custom.id || custom.color !== base.color || glowColor !== base.glowColor
    return {
      ...base,
      ...custom,
      id: custom.id ?? base.id,
      shape,
      glowColor,
      flareCoreColor: custom.flareCoreColor ?? (hasCustomPalette ? 'rgba(255,255,255,1)' : base.flareCoreColor),
      flareMidColor: custom.flareMidColor ?? (hasCustomPalette ? rgbaOf(custom.color, 0.94) : base.flareMidColor),
      flareOuterColor: custom.flareOuterColor ?? (hasCustomPalette ? rgbaOf(glowColor, 0) : base.flareOuterColor),
      starburstCoreColor: custom.starburstCoreColor ?? (hasCustomPalette ? 'rgba(255,255,255,1)' : base.starburstCoreColor),
      starburstRayColors: custom.starburstRayColors ?? (hasCustomPalette
        ? [rgbaOf(custom.color, 0.95), rgbaOf(glowColor, 0.88)]
        : base.starburstRayColors),
      shockwaveInnerColor: custom.shockwaveInnerColor ?? (hasCustomPalette ? custom.color : base.shockwaveInnerColor),
      shockwaveOuterColor: custom.shockwaveOuterColor ?? (hasCustomPalette ? glowColor : base.shockwaveOuterColor),
      shockwaveStops: custom.shockwaveStops ?? (hasCustomPalette
        ? {
            inner: rgbaOf(custom.color, 0.34),
            peak: 'rgba(255,255,255,.96)',
            outer: rgbaOf(glowColor, 0.54),
          }
        : base.shockwaveStops),
      sparks: custom.sparks?.length ? custom.sparks : base.sparks,
      particleCount: custom.particleCount ?? base.particleCount,
      particleSpeed: custom.particleSpeed ?? base.particleSpeed,
      particleGravity: custom.particleGravity ?? base.particleGravity,
      beamHeight: custom.beamHeight ?? base.beamHeight,
      beamRadius: custom.beamRadius ?? base.beamRadius,
      beamCoreOpacity: custom.beamCoreOpacity ?? base.beamCoreOpacity,
      beamGlowOpacity: custom.beamGlowOpacity ?? base.beamGlowOpacity,
      intensity: custom.intensity ?? base.intensity,
      starburstScale: custom.starburstScale ?? base.starburstScale,
      exposureBoost: custom.exposureBoost ?? base.exposureBoost,
      shakeScale: custom.shakeScale ?? base.shakeScale,
      toneMapped: custom.toneMapped ?? base.toneMapped,
    }
  }

  function textureCacheKey(preset: WinEffectVisualPreset) {
    return `${preset.id}:${preset.color.toString(16)}:${preset.glowColor.toString(16)}:${preset.shockwaveRadar ? 1 : 0}`
  }

  function winEffectAnchor(playerIndex: number) {
    const layout = effectLayout(playerIndex)
    return new THREE.Vector3(layout.x, layout.y, layout.z)
  }

  function cameraAlignedPoint(point: THREE.Vector3, planeY: number) {
    const direction = point.clone().sub(camera.position).normalize()
    const distance = (planeY - camera.position.y) / direction.y
    return camera.position.clone().addScaledVector(direction, distance)
  }

  // 四红中赢牌：摸到第 4 张红中直接胡牌时，该红中在手牌中，须在赢牌位置独立展示；
  // 仅发牌即 4 红中（4 张都已亮花杠、手牌无红）时跳过，避免与花杠重复多出一张。
  function isFourRedWin() {
    const tile = props.winPresentation?.tile ?? props.winEffect?.tile
    const winnerIndex = props.winPresentation?.winnerIndex ?? props.winEffect?.winnerIndex
    if (tile !== 'red' || winnerIndex == null || winnerIndex < 0) return false
    const winner = props.players[winnerIndex]
    if (!winner || (winner.redCount ?? 0) < 4) return false
    return !winner.hand.includes('red')
  }

  function addWinningDisplayTile() {
    if (!props.revealHands || !props.winPresentation?.tile) return
    if (isFourRedWin()) return
    const layout = winDisplayLayout(props.winPresentation.winnerIndex)
    const group = new THREE.Group()
    const tile = makeFaceTile(props.winPresentation.tile)
    tile.position.set(layout.x, layout.y, layout.z + TILE_LAYER_Z)
    tile.rotation.y = layout.rotation
    group.add(tile)
    scene.add(group)
    dynamicGroups.push(group)
  }

  function robbedKongSourceTransform(effect: WinEffect) {
    if (!effect.robbedKong || effect.robbedKongPlayerIndex < 0 || effect.robbedKongMeldIndex < 0) return null
    const playerIndex = effect.robbedKongPlayerIndex
    const melds = props.players[playerIndex]?.melds || []
    let trackOffset = 0
    for (let meldIndex = 0; meldIndex < melds.length; meldIndex += 1) {
      const meld = melds[meldIndex]
      const laidTiles = meldDisplayTiles(meld)
      const sourceTileIndex = meldSourceTileIndex({ ...meld, tiles: laidTiles }, playerIndex)
      const relativeSource = ['peng', 'gang', 'chi'].includes(meld.type) && Number.isInteger(meld.from)
        ? (meld.from - playerIndex + 4) % 4
        : -1
      let sourcePlacement: TableTransform | null = null
      laidTiles.forEach((_, tileIndex) => {
        const pointsToSource = tileIndex === sourceTileIndex
        const tileSpan = meldTileSpan(pointsToSource)
        const centerOffset = meldTileCenter(trackOffset, tileSpan)
        const sourceRot = pointsToSource ? sourceTileRotationOffset(relativeSource) : 0
        const transform = alignMeldBottom(
          meldTransform(playerIndex, centerOffset),
          playerIndex,
          sourceRot !== 0, // 仅横摆的来源牌需要底边对齐补偿
        )
        if (pointsToSource) {
          sourcePlacement = {
            x: transform.x,
            z: transform.z,
            rotation: transform.rotation + sourceRot,
          }
        }
        trackOffset += tileSpan
      })
      if (meldIndex === effect.robbedKongMeldIndex && sourcePlacement) {
        const offset = addedKongTileOffset(playerIndex, TABLE_LAYOUT.tilePitch)
        return {
          position: new THREE.Vector3(
            sourcePlacement.x + offset.x,
            .28,
            sourcePlacement.z + offset.z + TILE_LAYER_Z,
          ),
          rotation: sourcePlacement.rotation,
        }
      }
      trackOffset += TABLE_LAYOUT.groupGap
    }
    return null
  }

  // 胡牌特效的几何体与纹理按主题预设缓存复用，避免每次胡牌重新分配/上传。
  const cachedFlareTextures = new Map<string, THREE.CanvasTexture>()
  function getFlareTexture(preset: WinEffectVisualPreset) {
    const key = textureCacheKey(preset)
    const cached = cachedFlareTextures.get(key)
    if (cached) return cached
    const flareCanvas = document.createElement('canvas')
    flareCanvas.width = 64
    flareCanvas.height = 64
    const flareContext = flareCanvas.getContext('2d')!
    const flareGradient = flareContext.createRadialGradient(32, 32, 0, 32, 32, 31)
    flareGradient.addColorStop(0, preset.flareCoreColor)
    flareGradient.addColorStop(.22, preset.flareMidColor)
    flareGradient.addColorStop(.62, preset.flareMidColor.replace(/,[^,)]+\)$/, ',.28)'))
    flareGradient.addColorStop(1, preset.flareOuterColor)
    flareContext.fillStyle = flareGradient
    flareContext.fillRect(0, 0, 64, 64)
    const texture = own(new THREE.CanvasTexture(flareCanvas))
    texture.colorSpace = THREE.SRGBColorSpace
    cachedFlareTextures.set(key, texture)
    return texture
  }

  // 信标式竖直光束纹理：纯白亮度梯度，由内外两层材质分别着主题主色/外晕色，避免颜色相乘发灰。
  let cachedBeamTexture: THREE.CanvasTexture | null = null
  function getBeamTexture() {
    if (cachedBeamTexture) return cachedBeamTexture
    const w = 32
    const h = 256
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')!
    const grad = ctx.createLinearGradient(0, h, 0, 0)
    // 束底让开牌面，最亮的一段留在牌的上方。
    grad.addColorStop(0, 'rgba(255,255,255,0)')
    grad.addColorStop(.075, 'rgba(255,255,255,.12)')
    grad.addColorStop(.14, 'rgba(255,255,255,.88)')
    grad.addColorStop(.18, 'rgba(255,255,255,.78)')
    grad.addColorStop(.46, 'rgba(255,255,255,.42)')
    grad.addColorStop(.76, 'rgba(255,255,255,.14)')
    grad.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, w, h)
    const texture = own(new THREE.CanvasTexture(canvas))
    texture.colorSpace = THREE.SRGBColorSpace
    cachedBeamTexture = texture
    return texture
  }

  // 信标内芯光束（细、亮）与外层光晕（宽、柔），按尺寸缓存避免跨主题串联。
  const beamGeometries = new Map<string, THREE.CylinderGeometry>()
  function getBeamGeometry(preset: WinEffectVisualPreset) {
    const radius = preset.beamRadius || 0.055
    const height = Math.max(0.1, preset.beamHeight || 8.5)
    const key = `core:${radius}:${height}`
    const cached = beamGeometries.get(key)
    if (cached) return cached
    const geometry = own(new THREE.CylinderGeometry(radius, radius * 2.15, height, 14, 1, true))
    beamGeometries.set(key, geometry)
    return geometry
  }

  function getBeamGlowGeometry(preset: WinEffectVisualPreset) {
    const radius = preset.beamRadius || 0.055
    const height = Math.max(0.1, (preset.beamHeight || 8.5) * 0.84)
    const key = `glow:${radius}:${height}`
    const cached = beamGeometries.get(key)
    if (cached) return cached
    const geometry = own(new THREE.CylinderGeometry(radius * 2.1, radius * 3.6, height, 14, 1, true))
    beamGeometries.set(key, geometry)
    return geometry
  }

  // 12 道星芒纹理：主副交替长度 + 分主题多色循环射线 + 中心柔光。
  const cachedStarburstTextures = new Map<string, THREE.CanvasTexture>()
  function getStarburstTexture(preset: WinEffectVisualPreset) {
    const key = textureCacheKey(preset)
    const cached = cachedStarburstTextures.get(key)
    if (cached) return cached
    const size = 256
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')!
    const cx = size / 2
    const cy = size / 2
    const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, size / 2)
    core.addColorStop(0, preset.starburstCoreColor)
    core.addColorStop(.2, preset.starburstRayColors[0])
    core.addColorStop(.55, preset.starburstRayColors[1 % preset.starburstRayColors.length].replace(/,[^,)]+\)$/, ',.22)'))
    core.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = core
    ctx.fillRect(0, 0, size, size)

    const rays = 12
    const baseLen = size * .48
    for (let i = 0; i < rays; i += 1) {
      const angle = (i / rays) * Math.PI * 2
      const isPrimary = i % 2 === 0
      const rayLen = isPrimary ? baseLen : baseLen * .78
      const rayHalfWidth = isPrimary ? size * .044 : size * .032
      const rayColor = preset.starburstRayColors[i % preset.starburstRayColors.length]
      const midColor = rayColor.replace(/,[^,)]+\)$/, ',.42)')
      const endColor = rayColor.replace(/,[^,)]+\)$/, ',0)')
      const grad = ctx.createLinearGradient(0, 0, rayLen, 0)
      grad.addColorStop(0, preset.starburstCoreColor)
      grad.addColorStop(.18, rayColor)
      grad.addColorStop(.62, midColor)
      grad.addColorStop(1, endColor)
      ctx.save()
      ctx.translate(cx, cy)
      ctx.rotate(angle)
      ctx.fillStyle = grad
      ctx.beginPath()
      ctx.moveTo(0, -rayHalfWidth * .28)
      ctx.lineTo(rayLen, 0)
      ctx.lineTo(0, rayHalfWidth * .28)
      ctx.closePath()
      ctx.fill()
      // 柔和辉光羽边，增强商业光晕层次
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(rayLen * .92, -rayHalfWidth)
      ctx.lineTo(rayLen * .92, rayHalfWidth)
      ctx.closePath()
      ctx.globalAlpha = 0.42
      ctx.fill()
      ctx.restore()
    }
    const texture = own(new THREE.CanvasTexture(canvas))
    texture.colorSpace = THREE.SRGBColorSpace
    cachedStarburstTextures.set(key, texture)
    return texture
  }

  // 桌面双层扩散冲击波光环纹理（256×256；大模型主题叠加精密雷达刻度环）
  const cachedShockwaveTextures = new Map<string, THREE.CanvasTexture>()
  function getShockwaveTexture(preset: WinEffectVisualPreset) {
    const key = textureCacheKey(preset)
    const cached = cachedShockwaveTextures.get(key)
    if (cached) return cached
    const size = 256
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')!
    const c = size / 2
    const grad = ctx.createRadialGradient(c, c, c * .48, c, c, c)
    grad.addColorStop(0, 'rgba(255,255,255,0)')
    grad.addColorStop(.54, preset.shockwaveStops.inner)
    grad.addColorStop(.78, preset.shockwaveStops.peak)
    grad.addColorStop(.92, preset.shockwaveStops.outer)
    grad.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, size, size)

    if (preset.shockwaveRadar) {
      ctx.save()
      ctx.translate(c, c)
      // 内圈细扫描环
      ctx.strokeStyle = 'rgba(184, 244, 255, .72)'
      ctx.lineWidth = 2.2
      ctx.setLineDash([12, 8])
      ctx.beginPath()
      ctx.arc(0, 0, c * .68, 0, Math.PI * 2)
      ctx.stroke()
      // 16 向雷达刻度线
      ctx.setLineDash([])
      ctx.strokeStyle = 'rgba(210, 248, 255, .86)'
      ctx.lineWidth = 2
      for (let i = 0; i < 16; i += 1) {
        const angle = (i / 16) * Math.PI * 2
        const r0 = i % 4 === 0 ? c * .6 : c * .66
        const r1 = c * .82
        ctx.beginPath()
        ctx.moveTo(Math.cos(angle) * r0, Math.sin(angle) * r0)
        ctx.lineTo(Math.cos(angle) * r1, Math.sin(angle) * r1)
        ctx.stroke()
      }
      ctx.restore()
    }

    const texture = own(new THREE.CanvasTexture(canvas))
    texture.colorSpace = THREE.SRGBColorSpace
    cachedShockwaveTextures.set(key, texture)
    return texture
  }

  let shockwavePlaneGeometry: THREE.PlaneGeometry | null = null
  function getShockwaveGeometry() {
    if (!shockwavePlaneGeometry) shockwavePlaneGeometry = own(new THREE.PlaneGeometry(1, 1))
    return shockwavePlaneGeometry
  }

  function addWinEffect() {
    if (!props.winEffect?.tile) return
    const preset = resolveVisualPreset()
    const reducedMotion = Boolean(props.winEffect.reducedMotion)
    const anchor = winEffectAnchor(props.winEffect.winnerIndex)
    anchor.z += TILE_LAYER_Z
    const faceCenter = anchor.clone().setY(anchor.y + .25)
    // 保持光晕与牌面同一屏幕中心，利用牌体的深度遮掉中央高光。
    const backlight = cameraAlignedPoint(faceCenter, anchor.y)
    const outward = new THREE.Vector3(anchor.x, 0, anchor.z - TILE_LAYER_Z).normalize()
    const group = new THREE.Group()

    const beamHeight = preset.beamHeight
    const beamGlowHeight = Math.max(.1, beamHeight * .84)

    // 1. 信标式竖直光束内芯 + 主题外晕
    const beamMaterial = ownDynamic(new THREE.MeshBasicMaterial({
      map: getBeamTexture(),
      color: preset.color,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: preset.toneMapped,
      side: THREE.DoubleSide,
    }))
    beamMaterial.userData.outlineParameters = { visible: false }
    const beam = new THREE.Mesh(getBeamGeometry(preset), beamMaterial)
    beam.position.set(anchor.x, anchor.y + .24 + beamHeight / 2, anchor.z)
    beam.visible = beamHeight > 0
    group.add(beam)

    const beamGlowMaterial = ownDynamic(new THREE.MeshBasicMaterial({
      map: getBeamTexture(),
      color: preset.glowColor,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: preset.toneMapped,
      side: THREE.DoubleSide,
    }))
    beamGlowMaterial.userData.outlineParameters = { visible: false }
    const beamGlow = new THREE.Mesh(getBeamGlowGeometry(preset), beamGlowMaterial)
    beamGlow.position.set(anchor.x, anchor.y + .28 + beamGlowHeight / 2, anchor.z)
    beamGlow.visible = beamHeight > 0
    group.add(beamGlow)

    // 2. 12 道星芒：主副长短交错 + 分主题多色光芒
    const starburstMaterial = ownDynamic(new THREE.SpriteMaterial({
      map: getStarburstTexture(preset),
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: preset.toneMapped,
    }))
    starburstMaterial.userData.outlineParameters = { visible: false }
    const starburst = new THREE.Sprite(starburstMaterial)
    starburst.position.copy(backlight)
    starburst.scale.setScalar(.42)
    group.add(starburst)

    // 3. 牌面聚焦光晕
    const glowMaterial = ownDynamic(new THREE.SpriteMaterial({
      map: getFlareTexture(preset),
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: preset.toneMapped,
    }))
    glowMaterial.userData.outlineParameters = { visible: false }
    const glow = new THREE.Sprite(glowMaterial)
    glow.position.copy(backlight)
    glow.scale.setScalar(.5)
    group.add(glow)

    // 4. 桌面错峰双层扩散冲击波
    const makeShockwaveMesh = (tint: number, yOffset: number) => {
      const mat = ownDynamic(new THREE.MeshBasicMaterial({
        map: getShockwaveTexture(preset),
        color: tint,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: preset.toneMapped,
        side: THREE.DoubleSide,
      }))
      mat.userData.outlineParameters = { visible: false }
      const mesh = new THREE.Mesh(getShockwaveGeometry(), mat)
      mesh.rotation.x = -Math.PI / 2
      mesh.position.set(anchor.x, anchor.y + yOffset, anchor.z)
      mesh.scale.setScalar(.42)
      group.add(mesh)
      return mesh
    }
    const shockwaveInner = makeShockwaveMesh(preset.shockwaveInnerColor, .036)
    const shockwaveOuter = makeShockwaveMesh(preset.shockwaveOuterColor, .044)

    // 5. Q4C（猛烈火花）+ Q5C（交错汇聚游丝）单批次光带（减弱动态时关闭）
    let trails: TableFxTrails | null = null
    if (!reducedMotion) {
      const baseSparks = winEffectVisualPreset(props.themeName).sparks
      const hasCustomSparks = Boolean(options.visual?.sparks?.length && options.visual.sparks !== baseSparks)
      const trailVisual = {
        id: preset.id,
        sparkHexes: hasCustomSparks ? preset.sparks : tableFxVisualFor(preset.id).sparkHexes,
      }
      trails = ownDynamic(createTableFxTrails('climax', trailVisual, { mobile: Boolean(options.mobileLike) }))
      trails.mesh.position.copy(anchor)
      group.add(trails.mesh)
    }

    // 6. 胡牌牌：飞入 + 落地弹跳。四红中时 4 张红中已在花杠区，不单独飞牌。
    const isFourRed = isFourRedWin()
    const winningTile = isFourRed || options.showWinningTile === false ? null : makeFaceTile(props.winEffect.tile)
    const robbedKongSource = robbedKongSourceTransform(props.winEffect)
    const startPosition = (options.tileFlight ? new THREE.Vector3(options.tileFlight.source.x, options.tileFlight.source.y, options.tileFlight.source.z) : null) ?? robbedKongSource?.position
      ?? anchor.clone().addScaledVector(outward, 1.08).setY(anchor.y)
    const seatRotation = effectLayout(props.winEffect.winnerIndex).rotation
    const startRotation = options.tileFlight?.source.rotation ?? robbedKongSource?.rotation ?? seatRotation
    if (winningTile) {
      winningTile.position.copy(startPosition)
      winningTile.rotation.y = startRotation
      winningTile.scale.setScalar(.7)
      group.add(winningTile)
    }

    scene.add(group)
    dynamicGroups.push(group)
    winEffectAnimation = {
      startedAt: options.startedAt ?? performance.now(),
      anchor,
      outward,
      preset,
      beam,
      beamGlow,
      shockwaveInner,
      shockwaveOuter,
      starburst,
      glow,
      trails,
      winningTile,
      startPosition,
      startRotation,
      seatRotation,
      duration: props.winEffect.duration ?? WIN_EFFECT_DURATION,
      reducedMotion,
    }
  }

  function animate(time: number) {
    if (!winEffectAnimation) return null
    const effect = winEffectAnimation
    const { preset } = effect
    const progress = Math.max(0, Math.min(1, (time - effect.startedAt) / effect.duration))
    if (progress >= 1) {
      effect.trails?.update(1, camera.position)
      return null
    }

    if (effect.winningTile) {
      const external = options.tileFlight
      const pose = sampleWinningTileFlight(
        external?.source ?? { ...effect.startPosition, rotation: effect.startRotation },
        external?.target ?? { ...effect.anchor, rotation: effect.seatRotation },
        external?.timing ?? {
          takeoffAt: effect.startedAt + effect.duration * .02,
          impactAt: effect.startedAt + effect.duration * (WIN_EFFECT_SOUND_DELAY / WIN_EFFECT_DURATION),
          landedAt: effect.startedAt + effect.duration * .20,
        },
        time,
        effect.reducedMotion,
      )
      effect.winningTile.position.set(pose.x, pose.y, pose.z)
      effect.winningTile.rotation.set(pose.tilt, pose.rotation, 0)
      effect.winningTile.scale.setScalar(pose.scale)
    }

    // 光束曲线：极速起峰 + 单峰柔和余晖衰减（无频闪）
    const beamRise = THREE.MathUtils.smoothstep(progress, .09, .15)
    const beamPeak = effect.reducedMotion ? 1 : 1 + .22 * Math.exp(-(((progress - .14) / .07) ** 2))
    const beamDecay = 1 - THREE.MathUtils.smoothstep(progress, .23, .79)
    const beamVis = beamRise * beamDecay
    effect.beam.material.opacity = Math.min(1, beamVis * beamPeak * preset.beamCoreOpacity * preset.intensity)
    effect.beamGlow.material.opacity = Math.min(1, beamVis * preset.beamGlowOpacity * preset.intensity)
    const beamRadiusScale = effect.reducedMotion
      ? 1
      : 0.62 + 0.56 * beamRise * (0.72 + 0.28 * beamPeak) * (0.78 + 0.22 * beamDecay)
    effect.beam.scale.set(beamRadiusScale, 1, beamRadiusScale)
    effect.beamGlow.scale.set(beamRadiusScale * 1.06, 1, beamRadiusScale * 1.06)

    // 12 道星芒爆发：高速展翼 + 轻柔旋转消散
    const burstIn = THREE.MathUtils.smoothstep(progress, .09, .15)
    const burstOut = 1 - THREE.MathUtils.smoothstep(progress, .19, .42)
    effect.starburst.material.opacity = burstIn * burstOut * .94 * Math.min(1.12, preset.intensity)
    effect.starburst.material.rotation = effect.reducedMotion ? 0 : progress * .62
    effect.starburst.scale.setScalar(
      THREE.MathUtils.lerp(.42, preset.starburstScale, burstIn) * (1 + (1 - burstOut) * .22),
    )

    // 桌面双层冲击波：内环锐利先发、外环错峰大半径扩散
    const ring1T = Math.max(0, Math.min(1, (progress - .12) / .30))
    const ring1Ease = 1 - (1 - ring1T) ** 3
    effect.shockwaveInner.material.opacity = (ring1T > 0 && ring1T < 1 ? (1 - ring1T) ** 1.35 * .92 : 0) * preset.intensity
    effect.shockwaveInner.scale.setScalar(THREE.MathUtils.lerp(.42, effect.reducedMotion ? 1.65 : 3.25, ring1Ease))

    const ring2T = Math.max(0, Math.min(1, (progress - .20) / .44))
    const ring2Ease = 1 - (1 - ring2T) ** 4
    effect.shockwaveOuter.material.opacity = (ring2T > 0 && ring2T < 1 ? (1 - ring2T) ** 1.2 * .68 : 0) * preset.intensity
    effect.shockwaveOuter.scale.setScalar(THREE.MathUtils.lerp(.52, effect.reducedMotion ? 2.15 : 4.65, ring2Ease))
    if (preset.shockwaveRadar && !effect.reducedMotion) {
      effect.shockwaveInner.rotation.z = ring1T * -.55
      effect.shockwaveOuter.rotation.z = ring2T * .42
    }

    // 牌面暖/霓虹聚焦余晖
    const glowIn = THREE.MathUtils.smoothstep(progress, .24, .46)
    const glowOut = 1 - THREE.MathUtils.smoothstep(progress, .82, 1)
    effect.glow.material.opacity = glowIn * glowOut * .88
    effect.glow.scale.setScalar(THREE.MathUtils.lerp(.54, 1.95, glowIn))

    // Q4C + Q5C 火花与交错汇聚游丝
    effect.trails?.update(progress, camera.position)

    // 曝光与镜头微震（收尾精确回到 0.92 基线）
    const impactProgress = Math.max(0, Math.min(1, (progress - .07) / .20))
    const impact = Math.sin(impactProgress * Math.PI) * (1 - THREE.MathUtils.smoothstep(progress, .28, .42))
    const exposure = .92 + (effect.reducedMotion ? 0 : impact * preset.exposureBoost * .58)
    return {
      exposure,
      shakeX: effect.reducedMotion ? 0 : Math.sin(time * .075) * impact * .072 * preset.shakeScale,
      shakeZ: effect.reducedMotion ? 0 : Math.cos(time * .061) * impact * .052 * preset.shakeScale,
    }
  }

  return { addWinEffect, addWinningDisplayTile, animate, reset: () => { winEffectAnimation = null } }
}
