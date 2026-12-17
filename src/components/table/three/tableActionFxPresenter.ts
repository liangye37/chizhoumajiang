import * as THREE from 'three'
import type { TableActionType } from '../../../game/core/contracts/types'
import type { KongWeatherCue } from '../../../game/core/presentation/kongWeather'
import { pointFromSeat } from '../../../game/core/presentation/tableLayout'
import { winDisplayLayout } from '../../../game/core/presentation/winEffect'
import {
  resolveTableActionFxSpec,
  tableActionFxDuration,
  tableFxVisualFor,
  type TableFxKind,
  type TableFxTier,
  type TableFxVisualTokens,
} from '../fx/tableFxTokens'
import { createKongWeather } from './kongWeather'
import { preloadWeatherAssets, setWeatherFrame, type WeatherAssets } from './kongWeatherAssets'
import { createTableFxTrails, type TableFxTrails } from './tableFxTrails'

export interface TableActionFxFrame {
  active: boolean
  shakeX: number
  shakeZ: number
}

export interface TableActionFxTriggerParams {
  type: TableActionType
  seat: number
  localSeat?: number
  themeName?: string | null
  reducedMotion?: boolean
  /** 跳过火花与游丝层（用于二次元高潮与 winEffectPresenter 并发时避免重复叠加）。 */
  skipTrails?: boolean
}

export interface TableActionFxPresenterOptions {
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  mobileLike?: boolean
  tileLayerZ?: number
  preloadWeather?: boolean
}

interface DicePipMote {
  sprite: THREE.Sprite
  radius: number
  height: number
  angle: number
  speed: number
  baseScale: number
  phase: number
}

interface RainScreenOverlay {
  root: THREE.Group
  clouds: { sprite: THREE.Sprite; baseOpacity: number; index: number }[]
  drops: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>
  dropsBaseOpacity: number
}

interface ActiveFxState {
  fxKind: TableFxKind
  tier: TableFxTier
  visual: TableFxVisualTokens
  seat: number
  durationMs: number
  startedAtMs: number | null
  reducedMotion: boolean
  anchor: THREE.Vector3
  group: THREE.Group
  slashPlane?: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>
  slashPlane2?: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>
  beamCore?: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>
  beamOuter?: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>
  orbitRings?: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>[]
  diceMotes?: DicePipMote[]
  rainOverlay?: RainScreenOverlay
  sealMesh?: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>
  shockwaves: {
    mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>
    delay: number
    span: number
    maxScale: number
    rotSpeed: number
  }[]
  starburst?: THREE.Sprite
  glow?: THREE.Sprite
  trails?: TableFxTrails
  disposables: { dispose(): void }[]
  weatherCue?: KongWeatherCue
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function disableOutline<T extends THREE.Material>(material: T): T {
  material.userData.outlineParameters = { visible: false }
  return material
}

function makeFallbackTexture(): THREE.DataTexture {
  const data = new Uint8Array([255, 255, 255, 255])
  const tex = new THREE.DataTexture(data, 1, 1)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

function createCanvas2D(width: number, height: number): {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
} | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  let ctx: CanvasRenderingContext2D | null = null
  try {
    ctx = canvas.getContext('2d')
  } catch {
    ctx = null
  }
  if (!ctx) return null
  return { canvas, ctx }
}

function makeRadialTexture(stops: readonly [number, string][], size = 256): THREE.Texture {
  const surface = createCanvas2D(size, size)
  if (!surface) return makeFallbackTexture()
  const { canvas, ctx } = surface
  const c = size / 2
  const grad = ctx.createRadialGradient(c, c, 0, c, c, c)
  for (const [offset, color] of stops) grad.addColorStop(offset, color)
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function makeShockwaveRingTexture(
  primary: string,
  secondary: string,
  radar = false,
  sharp = false,
): THREE.Texture {
  const size = 256
  const surface = createCanvas2D(size, size)
  if (!surface) return makeFallbackTexture()
  const { canvas, ctx } = surface
  const c = size / 2
  const grad = ctx.createRadialGradient(c, c, c * (sharp ? 0.64 : 0.44), c, c, c)
  grad.addColorStop(0, 'rgba(255,255,255,0)')
  grad.addColorStop(sharp ? 0.68 : 0.56, primary)
  grad.addColorStop(0.82, 'rgba(255,255,255,0.96)')
  grad.addColorStop(0.93, secondary)
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)

  if (radar) {
    ctx.save()
    ctx.translate(c, c)
    ctx.strokeStyle = 'rgba(186, 246, 255, 0.85)'
    ctx.lineWidth = 2.4
    ctx.setLineDash([14, 8])
    ctx.beginPath()
    ctx.arc(0, 0, c * 0.7, 0, Math.PI * 2)
    ctx.stroke()
    ctx.setLineDash([])
    for (let i = 0; i < 24; i += 1) {
      const a = (i / 24) * Math.PI * 2
      const r0 = i % 3 === 0 ? c * 0.56 : c * 0.65
      const r1 = c * 0.86
      ctx.beginPath()
      ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0)
      ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1)
      ctx.stroke()
    }
    ctx.restore()
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function makeCrescentSlashTexture(primary: string, secondary: string, accent: string): THREE.Texture {
  const w = 512
  const h = 256
  const surface = createCanvas2D(w, h)
  if (!surface) return makeFallbackTexture()
  const { canvas, ctx } = surface

  ctx.save()
  const wakeGrad = ctx.createLinearGradient(0, 0, w, 0)
  wakeGrad.addColorStop(0, 'rgba(255,255,255,0)')
  wakeGrad.addColorStop(0.18, secondary)
  wakeGrad.addColorStop(0.5, primary)
  wakeGrad.addColorStop(0.82, secondary)
  wakeGrad.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.globalAlpha = 0.62
  ctx.shadowColor = secondary
  ctx.shadowBlur = 24
  ctx.fillStyle = wakeGrad
  ctx.beginPath()
  ctx.moveTo(10, 198)
  ctx.quadraticCurveTo(w * 0.5, 10, w - 10, 198)
  ctx.quadraticCurveTo(w * 0.5, 146, 10, 198)
  ctx.closePath()
  ctx.fill()
  ctx.restore()

  ctx.save()
  const bladeGrad = ctx.createLinearGradient(0, 0, w, 0)
  bladeGrad.addColorStop(0, 'rgba(255,255,255,0)')
  bladeGrad.addColorStop(0.14, secondary)
  bladeGrad.addColorStop(0.38, primary)
  bladeGrad.addColorStop(0.54, accent)
  bladeGrad.addColorStop(0.76, primary)
  bladeGrad.addColorStop(0.9, secondary)
  bladeGrad.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = bladeGrad
  ctx.beginPath()
  ctx.moveTo(16, 186)
  ctx.quadraticCurveTo(w * 0.5, 22, w - 16, 186)
  ctx.quadraticCurveTo(w * 0.5, 114, 16, 186)
  ctx.closePath()
  ctx.fill()
  ctx.restore()

  const streakOffsets = [
    { ctrlY: 130, endY: 192, width: 3.2, alpha: 0.72, color: accent },
    { ctrlY: 148, endY: 204, width: 2.2, alpha: 0.55, color: primary },
    { ctrlY: 166, endY: 214, width: 1.6, alpha: 0.42, color: secondary },
    { ctrlY: 112, endY: 184, width: 2.6, alpha: 0.8, color: '#ffffff' },
  ]
  for (const s of streakOffsets) {
    ctx.save()
    const sg = ctx.createLinearGradient(28, 0, w - 28, 0)
    sg.addColorStop(0, 'rgba(255,255,255,0)')
    sg.addColorStop(0.24, s.color)
    sg.addColorStop(0.76, s.color)
    sg.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.globalAlpha = s.alpha
    ctx.strokeStyle = sg
    ctx.lineWidth = s.width
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(32, s.endY)
    ctx.quadraticCurveTo(w * 0.5, s.ctrlY, w - 32, s.endY)
    ctx.stroke()
    ctx.restore()
  }

  ctx.save()
  const edgeGrad = ctx.createLinearGradient(18, 0, w - 18, 0)
  edgeGrad.addColorStop(0, 'rgba(255,255,255,0)')
  edgeGrad.addColorStop(0.18, '#ffffff')
  edgeGrad.addColorStop(0.82, '#ffffff')
  edgeGrad.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.strokeStyle = edgeGrad
  ctx.shadowColor = accent
  ctx.shadowBlur = 12
  ctx.lineWidth = 6.5
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(20, 182)
  ctx.quadraticCurveTo(w * 0.5, 28, w - 20, 182)
  ctx.stroke()

  ctx.shadowBlur = 0
  ctx.lineWidth = 2.8
  ctx.beginPath()
  ctx.moveTo(26, 178)
  ctx.quadraticCurveTo(w * 0.5, 30, w - 26, 178)
  ctx.stroke()
  ctx.restore()

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function makeSlashFloorCrestTexture(primary: string, secondary: string): THREE.Texture {
  const size = 512
  const surface = createCanvas2D(size, size)
  if (!surface) return makeFallbackTexture()
  const { canvas, ctx } = surface
  const c = size / 2

  ctx.save()
  ctx.translate(c, c)

  ctx.strokeStyle = primary
  ctx.shadowColor = secondary
  ctx.shadowBlur = 10
  ctx.globalAlpha = 0.72
  ctx.lineWidth = 2.6
  ctx.beginPath()
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8
    const r = c * 0.46
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r)
    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r)
  }
  ctx.closePath()
  ctx.stroke()

  ctx.shadowBlur = 0
  ctx.strokeStyle = secondary
  ctx.globalAlpha = 0.54
  ctx.lineWidth = 1.8
  ctx.setLineDash([18, 12])
  ctx.beginPath()
  ctx.arc(0, 0, c * 0.62, 0, Math.PI * 2)
  ctx.stroke()
  ctx.setLineDash([])

  const drawBladeCut = (angle: number, innerR: number, outerR: number, halfWidth: number, alpha: number) => {
    ctx.save()
    ctx.rotate(angle)
    const midR = innerR + (outerR - innerR) * 0.28

    const auraGrad = ctx.createLinearGradient(innerR, 0, outerR, 0)
    auraGrad.addColorStop(0, 'rgba(255,255,255,0)')
    auraGrad.addColorStop(0.24, primary)
    auraGrad.addColorStop(0.68, secondary)
    auraGrad.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.globalAlpha = alpha * 0.86
    ctx.shadowColor = primary
    ctx.shadowBlur = 14
    ctx.fillStyle = auraGrad
    ctx.beginPath()
    ctx.moveTo(innerR, 0)
    ctx.lineTo(midR, -halfWidth)
    ctx.lineTo(outerR, 0)
    ctx.lineTo(midR, halfWidth)
    ctx.closePath()
    ctx.fill()

    const coreGrad = ctx.createLinearGradient(innerR, 0, outerR, 0)
    coreGrad.addColorStop(0, 'rgba(255,255,255,0)')
    coreGrad.addColorStop(0.22, '#ffffff')
    coreGrad.addColorStop(0.75, '#ffffff')
    coreGrad.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.shadowBlur = 0
    ctx.globalAlpha = alpha
    ctx.fillStyle = coreGrad
    ctx.beginPath()
    ctx.moveTo(innerR + 6, 0)
    ctx.lineTo(midR, -halfWidth * 0.34)
    ctx.lineTo(outerR - 6, 0)
    ctx.lineTo(midR, halfWidth * 0.34)
    ctx.closePath()
    ctx.fill()
    ctx.restore()
  }

  const xAngles = [-0.66, 0.66, Math.PI - 0.66, Math.PI + 0.66]
  for (const a of xAngles) drawBladeCut(a, c * 0.08, c * 0.96, 15, 0.98)
  for (let i = 0; i < 4; i += 1) drawBladeCut(i * (Math.PI / 2), c * 0.22, c * 0.60, 6.5, 0.72)

  ctx.restore()

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function makeSlashArcTexture(color: string, secondary: string): THREE.Texture {
  const w = 512
  const h = 128
  const surface = createCanvas2D(w, h)
  if (!surface) return makeFallbackTexture()
  const { canvas, ctx } = surface

  const grad = ctx.createLinearGradient(0, 0, w, 0)
  grad.addColorStop(0, 'rgba(255,255,255,0)')
  grad.addColorStop(0.25, secondary)
  grad.addColorStop(0.55, 'rgba(255,255,255,1)')
  grad.addColorStop(0.82, color)
  grad.addColorStop(1, 'rgba(255,255,255,0)')

  ctx.save()
  ctx.fillStyle = grad
  ctx.beginPath()
  ctx.moveTo(0, h * 0.52)
  ctx.quadraticCurveTo(w * 0.5, h * 0.08, w, h * 0.48)
  ctx.quadraticCurveTo(w * 0.5, h * 0.92, 0, h * 0.52)
  ctx.closePath()
  ctx.fill()

  ctx.fillStyle = 'rgba(255,255,255,0.92)'
  ctx.beginPath()
  ctx.moveTo(w * 0.08, h * 0.5)
  ctx.quadraticCurveTo(w * 0.52, h * 0.34, w * 0.94, h * 0.5)
  ctx.quadraticCurveTo(w * 0.52, h * 0.64, w * 0.08, h * 0.5)
  ctx.closePath()
  ctx.fill()
  ctx.restore()

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function makeSpiralBeamTexture(): THREE.Texture {
  const w = 128
  const h = 256
  const surface = createCanvas2D(w, h)
  if (!surface) return makeFallbackTexture()
  const { canvas, ctx } = surface

  const baseGrad = ctx.createLinearGradient(0, h, 0, 0)
  baseGrad.addColorStop(0, 'rgba(255,255,255,0.95)')
  baseGrad.addColorStop(0.22, 'rgba(255,255,255,0.72)')
  baseGrad.addColorStop(0.58, 'rgba(255,255,255,0.34)')
  baseGrad.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = baseGrad
  ctx.fillRect(0, 0, w, h)

  ctx.strokeStyle = 'rgba(255,255,255,0.9)'
  ctx.lineWidth = 10
  for (let i = -2; i < 6; i += 1) {
    ctx.beginPath()
    ctx.moveTo(0, h - i * 48)
    ctx.lineTo(w, h - (i + 1.4) * 48)
    ctx.stroke()
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function makeStarburstTexture(primary: string, secondary: string): THREE.Texture {
  const size = 256
  const surface = createCanvas2D(size, size)
  if (!surface) return makeFallbackTexture()
  const { canvas, ctx } = surface
  const c = size / 2

  const core = ctx.createRadialGradient(c, c, 0, c, c, c)
  core.addColorStop(0, 'rgba(255,255,255,1)')
  core.addColorStop(0.18, primary)
  core.addColorStop(0.5, secondary)
  core.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = core
  ctx.fillRect(0, 0, size, size)

  const rays = 16
  for (let i = 0; i < rays; i += 1) {
    const a = (i / rays) * Math.PI * 2
    const primaryRay = i % 2 === 0
    const len = primaryRay ? c * 0.96 : c * 0.72
    const halfW = primaryRay ? size * 0.036 : size * 0.022
    const grad = ctx.createLinearGradient(0, 0, len, 0)
    grad.addColorStop(0, 'rgba(255,255,255,0.96)')
    grad.addColorStop(0.25, primaryRay ? primary : secondary)
    grad.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.save()
    ctx.translate(c, c)
    ctx.rotate(a)
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.moveTo(0, -halfW * 0.35)
    ctx.lineTo(len, 0)
    ctx.lineTo(0, halfW * 0.35)
    ctx.closePath()
    ctx.fill()
    ctx.restore()
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function makeFateHaloTexture(): THREE.Texture {
  const size = 512
  const surface = createCanvas2D(size, size)
  if (!surface) return makeFallbackTexture()
  const { canvas, ctx } = surface
  const c = size / 2

  const bg = ctx.createRadialGradient(c, c, 0, c, c, c)
  bg.addColorStop(0, 'rgba(255, 244, 198, 0.58)')
  bg.addColorStop(0.38, 'rgba(255, 206, 86, 0.36)')
  bg.addColorStop(0.76, 'rgba(230, 142, 36, 0.16)')
  bg.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, size, size)

  ctx.save()
  ctx.translate(c, c)

  ctx.strokeStyle = 'rgba(255, 240, 178, 0.94)'
  ctx.lineWidth = 5
  ctx.beginPath()
  ctx.arc(0, 0, c * 0.84, 0, Math.PI * 2)
  ctx.stroke()

  ctx.strokeStyle = 'rgba(255, 206, 88, 0.78)'
  ctx.lineWidth = 2.5
  ctx.setLineDash([18, 10])
  ctx.beginPath()
  ctx.arc(0, 0, c * 0.72, 0, Math.PI * 2)
  ctx.stroke()
  ctx.setLineDash([])

  ctx.strokeStyle = 'rgba(255, 245, 205, 0.84)'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.arc(0, 0, c * 0.52, 0, Math.PI * 2)
  ctx.stroke()

  ctx.strokeStyle = 'rgba(255, 232, 150, 0.85)'
  ctx.lineWidth = 2.5
  for (let i = 0; i < 12; i += 1) {
    const a = (i / 12) * Math.PI * 2
    const r0 = i % 2 === 0 ? c * 0.56 : c * 0.64
    const r1 = c * 0.82
    ctx.beginPath()
    ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0)
    ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1)
    ctx.stroke()
  }

  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2 - Math.PI / 2
    const px = Math.cos(a) * c * 0.67
    const py = Math.sin(a) * c * 0.67
    const pipGrad = ctx.createRadialGradient(px, py, 0, px, py, 16)
    pipGrad.addColorStop(0, 'rgba(255, 255, 242, 1)')
    pipGrad.addColorStop(0.45, 'rgba(255, 224, 118, 0.92)')
    pipGrad.addColorStop(1, 'rgba(255, 180, 48, 0)')
    ctx.fillStyle = pipGrad
    ctx.beginPath()
    ctx.arc(px, py, 16, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function makeDicePipTexture(): THREE.Texture {
  const size = 128
  const surface = createCanvas2D(size, size)
  if (!surface) return makeFallbackTexture()
  const { canvas, ctx } = surface
  const c = size / 2

  const grad = ctx.createRadialGradient(c, c, 0, c, c, c)
  grad.addColorStop(0, 'rgba(255, 255, 245, 1)')
  grad.addColorStop(0.34, 'rgba(255, 232, 134, 0.96)')
  grad.addColorStop(0.68, 'rgba(255, 174, 46, 0.45)')
  grad.addColorStop(1, 'rgba(255, 160, 32, 0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)

  ctx.strokeStyle = 'rgba(255, 246, 206, 0.85)'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.arc(c, c, c * 0.42, 0, Math.PI * 2)
  ctx.stroke()

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function makeFallbackRainStreakTexture(): THREE.Texture {
  const w = 128
  const h = 16
  const surface = createCanvas2D(w, h)
  if (!surface) return makeFallbackTexture()
  const { canvas, ctx } = surface

  const grad = ctx.createLinearGradient(0, 0, w, 0)
  grad.addColorStop(0, 'rgba(182, 224, 248, 0)')
  grad.addColorStop(0.35, 'rgba(206, 238, 255, 0.72)')
  grad.addColorStop(0.75, 'rgba(255, 255, 255, 0.95)')
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, h * 0.25, w, h * 0.5)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function makeFallbackRainCloudTexture(): THREE.Texture {
  return makeRadialTexture([
    [0, 'rgba(116, 174, 206, 0.75)'],
    [0.45, 'rgba(72, 128, 160, 0.42)'],
    [1, 'rgba(32, 64, 86, 0)'],
  ], 256)
}

export function createTableActionFxPresenter(options: TableActionFxPresenterOptions) {
  const { scene, camera } = options
  const mobileLike = Boolean(options.mobileLike)
  const tileLayerZ = options.tileLayerZ ?? -1.0

  const weatherScene = new THREE.Scene()
  const rainScreenScene = new THREE.Scene()
  const rainScreenCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10)
  rainScreenCamera.position.z = 5
  const rainDummy = new THREE.Object3D()

  const geoCache = {
    plane: new THREE.PlaneGeometry(1, 1),
  }

  let weatherAssets: WeatherAssets | null = null
  let activeWeatherCue: KongWeatherCue[] = []
  let weatherClockMs = 0
  let weatherController: ReturnType<typeof createKongWeather> | null = null
  let currentLocalSeat = 0
  let overlayAspect = Math.max(1, camera.aspect || 1)
  let activeFx: ActiveFxState | null = null
  let destroyed = false
  let weatherCueId = 0

  if (options.preloadWeather !== false) {
    void preloadWeatherAssets().then((assets) => {
      if (destroyed) return
      weatherAssets = assets
      weatherController = createKongWeather({
        scene: weatherScene,
        assets,
        cues: () => activeWeatherCue,
        localSeat: () => currentLocalSeat,
      })
      weatherController.setAspect(overlayAspect)
      if (activeWeatherCue.length) {
        weatherController.animate(weatherClockMs)
      }
    }).catch(() => { /* graceful fallback without weather OBJ assets */ })
  }

  function setAspect(aspect: number) {
    if (!Number.isFinite(aspect) || aspect <= 0) return
    overlayAspect = Math.max(1, aspect)
    rainScreenCamera.left = -overlayAspect
    rainScreenCamera.right = overlayAspect
    rainScreenCamera.updateProjectionMatrix()
    weatherController?.setAspect(overlayAspect)
  }

  setAspect(camera.aspect || 1)

  function clear() {
    if (activeFx) {
      scene.remove(activeFx.group)
      if (activeFx.rainOverlay) {
        rainScreenScene.remove(activeFx.rainOverlay.root)
      }
      activeFx.disposables.forEach((resource) => resource.dispose())
      activeFx = null
    }
    activeWeatherCue = []
    weatherController?.animate(weatherClockMs)
  }

  function triggerAction(params: TableActionFxTriggerParams) {
    if (destroyed) return
    clear()

    const spec = resolveTableActionFxSpec(params.type)
    const visual = tableFxVisualFor(params.themeName)
    const reducedMotion = params.reducedMotion ?? prefersReducedMotion()
    const durationMs = tableActionFxDuration(spec, params.themeName, reducedMotion)
    const seat = ((params.seat % 4) + 4) % 4
    currentLocalSeat = params.localSeat ?? 0

    const layout = winDisplayLayout(seat)
    const anchor = new THREE.Vector3(layout.x, layout.y, layout.z + tileLayerZ)
    if (spec.fxKind === 'draw') {
      anchor.set(0, 0.28, -1.65)
    } else if (spec.tier === 'light') {
      const pt = pointFromSeat(seat, 0, 4.1)
      anchor.set(pt.x, 0.28, pt.z - 1.35)
    } else if (spec.tier === 'medium') {
      const pt = pointFromSeat(seat, 0, spec.fxKind === 'dice-roll' ? 3.2 : 3.6)
      anchor.set(pt.x, 0.28, pt.z - 1.45)
    }

    const group = new THREE.Group()
    group.name = `table-action-fx-${spec.fxKind}`
    const disposables: { dispose(): void }[] = []
    const own = <T extends { dispose(): void }>(resource: T): T => {
      disposables.push(resource)
      return resource
    }

    const state: ActiveFxState = {
      fxKind: spec.fxKind,
      tier: spec.tier,
      visual,
      seat,
      durationMs,
      startedAtMs: null,
      reducedMotion,
      anchor,
      group,
      shockwaves: [],
      disposables,
    }

    const countScale = reducedMotion ? 0.32 : mobileLike ? 0.56 : 1.0

    const addShockwave = (
      tintHex: number,
      delay: number,
      span: number,
      maxScale: number,
      yOffset: number,
      rotSpeed = 0,
      sharp = false,
      primaryOverride?: string,
      secondaryOverride?: string,
    ) => {
      const tex = own(
        makeShockwaveRingTexture(
          primaryOverride ?? visual.primary,
          secondaryOverride ?? visual.secondary,
          Boolean(visual.radarRings),
          sharp,
        ),
      )
      const mat = own(disableOutline(new THREE.MeshBasicMaterial({
        map: tex,
        color: tintHex,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: visual.toneMapped,
        side: THREE.DoubleSide,
      })))
      const mesh = new THREE.Mesh(geoCache.plane, mat)
      mesh.rotation.x = -Math.PI / 2
      mesh.position.set(anchor.x, anchor.y + yOffset, anchor.z)
      mesh.scale.setScalar(0.35)
      group.add(mesh)
      state.shockwaves.push({ mesh, delay, span, maxScale, rotSpeed })
    }

    if (!reducedMotion && !params.skipTrails && spec.tier !== 'draw') {
      const trails = own(createTableFxTrails(spec.tier, visual, { mobile: mobileLike }))
      trails.mesh.position.copy(anchor)
      group.add(trails.mesh)
      state.trails = trails
    }

    if (spec.fxKind === 'facai') {
      addShockwave(0x36e690, 0.02, 0.62, 2.45, 0.04, 0.35, true, '#4ef2a1', '#ffe074')
      addShockwave(0xffe074, 0.1, 0.54, 1.85, 0.05, -0.25, false, '#ffe78c', '#36e690')
    } else if (spec.tier === 'light') {
      addShockwave(visual.ringInnerHex, 0.02, 0.65, 2.2, 0.04, 0.25, true)
    } else if (spec.fxKind === 'draw') {
      addShockwave(0x88b4cc, 0.04, 0.72, 6.2, 0.04, -0.18, false)
      addShockwave(0x5d8299, 0.16, 0.72, 7.6, 0.05, 0.14, false)
    } else if (spec.fxKind === 'paofeng') {
      weatherClockMs = 0
      weatherCueId += 1
      const weatherCue: KongWeatherCue = {
        id: weatherCueId,
        seat,
        kind: 'tornado',
        startedAt: 0,
        duration: durationMs,
        reducedMotion,
      }
      state.weatherCue = weatherCue
      activeWeatherCue = [weatherCue]

      addShockwave(visual.weatherWindTint, 0.04, 0.46, 4.5, 0.04, 1.25, true)
      addShockwave(visual.ringOuterHex, 0.14, 0.56, 5.9, 0.05, -0.85, false)

      const slashTex = own(makeSlashArcTexture(visual.slashBeamColor, visual.secondary))
      const slashMat = own(disableOutline(new THREE.MeshBasicMaterial({
        map: slashTex,
        color: visual.weatherWindTint,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: visual.toneMapped,
        side: THREE.DoubleSide,
      })))
      const slashPlane = new THREE.Mesh(own(new THREE.PlaneGeometry(6.8, 1.65)), slashMat)
      slashPlane.position.set(anchor.x, anchor.y + 0.72, anchor.z)
      slashPlane.rotation.set(-Math.PI * 0.34, 0, -0.26)
      group.add(slashPlane)
      state.slashPlane = slashPlane
    } else if (spec.fxKind === 'gang-ming') {
      // Twin dramatic 3D curved crescent X-slashes
      const crescentTex = own(makeCrescentSlashTexture(visual.primary, visual.secondary, visual.accent))
      const slashMat1 = own(disableOutline(new THREE.MeshBasicMaterial({
        map: crescentTex,
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: visual.toneMapped,
        side: THREE.DoubleSide,
      })))
      const slashPlane = new THREE.Mesh(own(new THREE.PlaneGeometry(11.2, 3.2)), slashMat1)
      slashPlane.position.set(anchor.x, anchor.y + 0.9, anchor.z)
      slashPlane.rotation.set(-Math.PI * 0.30, 0.14, -0.34)
      group.add(slashPlane)
      state.slashPlane = slashPlane

      const slashMat2 = own(disableOutline(slashMat1.clone()))
      slashMat2.color.set(visual.beamCoreHex)
      const slashPlane2 = new THREE.Mesh(own(new THREE.PlaneGeometry(9.8, 2.5)), slashMat2)
      slashPlane2.position.set(anchor.x, anchor.y + 1.08, anchor.z)
      slashPlane2.rotation.set(-Math.PI * 0.26, -0.22, 0.36)
      group.add(slashPlane2)
      state.slashPlane2 = slashPlane2

      // Table-surface X-blade impact crest
      const crestTex = own(makeSlashFloorCrestTexture(visual.primary, visual.secondary))
      const crestMat = own(disableOutline(new THREE.MeshBasicMaterial({
        map: crestTex,
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: visual.toneMapped,
        side: THREE.DoubleSide,
      })))
      const sealMesh = new THREE.Mesh(geoCache.plane, crestMat)
      sealMesh.rotation.x = -Math.PI / 2
      sealMesh.position.set(anchor.x, anchor.y + 0.045, anchor.z)
      sealMesh.scale.setScalar(1.2)
      group.add(sealMesh)
      state.sealMesh = sealMesh

      // Tapered vertical spiral energy pillar
      const pillarTexCore = own(makeSpiralBeamTexture())
      const pillarTexOuter = own(makeSpiralBeamTexture())
      pillarTexOuter.repeat.set(2, 1)

      const coreGeo = own(new THREE.CylinderGeometry(0.09, 0.24, 7.8, 16, 1, true))
      const coreMat = own(disableOutline(new THREE.MeshBasicMaterial({
        map: pillarTexCore,
        color: visual.beamCoreHex,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: visual.toneMapped,
        side: THREE.DoubleSide,
      })))
      const beamCore = new THREE.Mesh(coreGeo, coreMat)
      beamCore.position.set(anchor.x, anchor.y + 3.95, anchor.z)
      group.add(beamCore)
      state.beamCore = beamCore

      const outerGeo = own(new THREE.CylinderGeometry(0.38, 1.15, 6.8, 20, 1, true))
      const outerMat = own(disableOutline(new THREE.MeshBasicMaterial({
        map: pillarTexOuter,
        color: visual.beamGlowHex,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: visual.toneMapped,
        side: THREE.DoubleSide,
      })))
      const beamOuter = new THREE.Mesh(outerGeo, outerMat)
      beamOuter.position.set(anchor.x, anchor.y + 3.45, anchor.z)
      group.add(beamOuter)
      state.beamOuter = beamOuter

      // 16-ray starburst flare + calibrated focal glow
      const sbTex = own(makeStarburstTexture(visual.primary, visual.secondary))
      const sbMat = own(disableOutline(new THREE.SpriteMaterial({
        map: sbTex,
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: visual.toneMapped,
      })))
      const starburst = new THREE.Sprite(sbMat)
      starburst.position.set(anchor.x, anchor.y + 0.56, anchor.z)
      group.add(starburst)
      state.starburst = starburst

      const glowTex = own(makeRadialTexture([
        [0, 'rgba(255,255,255,0.92)'],
        [0.26, visual.primary],
        [0.62, visual.glowRgba],
        [1, 'rgba(0,0,0,0)'],
      ], 128))
      const glowMat = own(disableOutline(new THREE.SpriteMaterial({
        map: glowTex,
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: visual.toneMapped,
      })))
      const glow = new THREE.Sprite(glowMat)
      glow.position.set(anchor.x, anchor.y + 0.36, anchor.z)
      group.add(glow)
      state.glow = glow

      // Triple staggered sharp shockwave rings (Q4C+Q5C firework sparks & converging strands attached above)
      addShockwave(visual.ringInnerHex, 0.04, 0.34, 3.8, 0.042, -0.95, true)
      addShockwave(visual.ringOuterHex, 0.11, 0.40, 5.4, 0.048, 0.78, true)
      addShockwave(visual.beamCoreHex, 0.19, 0.46, 6.8, 0.054, -0.62, true)
    } else if (spec.fxKind === 'gang-rain') {
      // Splash-free screen-space rain overlay (ZERO ground splash / ripple / puddle sprites)
      const rainRoot = new THREE.Group()
      rainRoot.name = 'table-action-rain-no-splash'
      const clouds: { sprite: THREE.Sprite; baseOpacity: number; index: number }[] = []

      const fallbackCloudTex = weatherAssets ? null : own(makeFallbackRainCloudTexture())
      for (let i = 0; i < 5; i += 1) {
        let map: THREE.Texture
        if (weatherAssets) {
          map = own(weatherAssets.textures.smoke.clone())
          map.needsUpdate = true
          setWeatherFrame(map, i % 4, 2, 2)
        } else {
          map = fallbackCloudTex!
        }
        const mat = own(disableOutline(new THREE.SpriteMaterial({
          map,
          color: 0x4d95b5,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          depthTest: false,
          toneMapped: false,
        })))
        const cloud = new THREE.Sprite(mat)
        cloud.renderOrder = 1
        cloud.position.set(((i % 3) - 1) * overlayAspect * 0.54, 0.38 - Math.floor(i / 3) * 0.48, 0)
        cloud.scale.set(overlayAspect * 1.5, 1.18, 1)
        rainRoot.add(cloud)
        clouds.push({ sprite: cloud, baseOpacity: 0.25, index: i })
      }

      let rainMap: THREE.Texture
      if (weatherAssets) {
        rainMap = own(weatherAssets.textures.rain.clone())
        rainMap.needsUpdate = true
      } else {
        rainMap = own(makeFallbackRainStreakTexture())
      }
      const dropsCount = Math.max(44, Math.round(160 * countScale))
      const dropGeo = own(new THREE.PlaneGeometry(1, 1))
      const dropMat = own(disableOutline(new THREE.MeshBasicMaterial({
        map: rainMap,
        color: 0xc2e6fc,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
        depthTest: false,
        toneMapped: false,
      })))
      const drops = new THREE.InstancedMesh(dropGeo, dropMat, dropsCount)
      own(drops)
      drops.frustumCulled = false
      drops.renderOrder = 2
      rainRoot.add(drops)
      rainScreenScene.add(rainRoot)

      state.rainOverlay = {
        root: rainRoot,
        clouds,
        drops,
        dropsBaseOpacity: 0.58,
      }

      // Cool subtle mist ring on table (zero ground splashes)
      addShockwave(visual.weatherRainTint, 0.06, 0.66, 4.4, 0.04, -0.22, false, '#9ce2ff', '#4c8fb8')
    } else if (spec.fxKind === 'dice-roll') {
      const haloTex = own(makeFateHaloTexture())
      const haloMat = own(disableOutline(new THREE.MeshBasicMaterial({
        map: haloTex,
        color: 0xffe48a,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        side: THREE.DoubleSide,
      })))
      const sealMesh = new THREE.Mesh(geoCache.plane, haloMat)
      sealMesh.rotation.x = -Math.PI / 2
      sealMesh.position.set(anchor.x, anchor.y + 0.04, anchor.z)
      sealMesh.scale.setScalar(0.6)
      group.add(sealMesh)
      state.sealMesh = sealMesh

      const ribbonSpecs = [
        { r: 1.45, tube: 0.044, tiltX: 1.12, tiltZ: 0.42, y: 0.85, color: 0xfff0a6 },
        { r: 1.88, tube: 0.04, tiltX: 1.45, tiltZ: -0.54, y: 1.18, color: 0xffd154 },
        { r: 2.32, tube: 0.036, tiltX: 0.92, tiltZ: 0.68, y: 1.48, color: 0xffad33 },
      ]
      state.orbitRings = ribbonSpecs.map((rs) => {
        const torusGeo = own(new THREE.TorusGeometry(rs.r, rs.tube, 12, 56))
        const torusMat = own(disableOutline(new THREE.MeshBasicMaterial({
          color: rs.color,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        })))
        const torus = new THREE.Mesh(torusGeo, torusMat)
        torus.position.set(anchor.x, anchor.y + rs.y, anchor.z)
        torus.rotation.set(rs.tiltX, 0, rs.tiltZ)
        group.add(torus)
        return torus
      })

      const pipTex = own(makeDicePipTexture())
      const moteCount = Math.max(8, Math.round(24 * countScale))
      const diceMotes: DicePipMote[] = []
      for (let i = 0; i < moteCount; i += 1) {
        const pipMat = own(disableOutline(new THREE.SpriteMaterial({
          map: pipTex,
          color: i % 3 === 0 ? 0xffffff : i % 3 === 1 ? 0xffe484 : 0xffbe42,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        })))
        const sprite = new THREE.Sprite(pipMat)
        sprite.position.set(anchor.x, anchor.y + 0.5, anchor.z)
        group.add(sprite)
        diceMotes.push({
          sprite,
          radius: 0.72 + ((i + 0.5) / moteCount) * 1.95,
          height: 2.2 + (i % 5) * 0.45,
          angle: i * 2.399963229728653,
          speed: (i % 2 === 0 ? 1 : -0.82) * (2.6 + (i % 4) * 0.55),
          baseScale: 0.24 + (i % 3) * 0.09,
          phase: i * 0.93,
        })
      }
      state.diceMotes = diceMotes

      const glowTex = own(makeRadialTexture([
        [0, 'rgba(255,255,235,0.98)'],
        [0.32, 'rgba(255,222,110,0.82)'],
        [0.68, 'rgba(255,168,42,0.34)'],
        [1, 'rgba(0,0,0,0)'],
      ], 128))
      const glowMat = own(disableOutline(new THREE.SpriteMaterial({
        map: glowTex,
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      })))
      const glow = new THREE.Sprite(glowMat)
      glow.position.set(anchor.x, anchor.y + 0.65, anchor.z)
      group.add(glow)
      state.glow = glow

      addShockwave(0xffe173, 0.05, 0.48, 4.4, 0.045, 0.55, false, '#fff0a6', '#ffb43b')
      addShockwave(0xffb43b, 0.18, 0.56, 5.8, 0.05, -0.45, false, '#ffd666', '#e88a1e')
    } else if (spec.fxKind === 'climax') {
      // Scheme A 3D Slash Cut-In climax burst (twin razor diagonal slash planes + vertical impact core pillar + 16-ray starburst + focal glow + dual sharp shockwaves + Q4C/Q5C trails)
      const slashTex = own(makeSlashArcTexture(visual.slashBeamColor, visual.secondary))
      const slashMat1 = own(disableOutline(new THREE.MeshBasicMaterial({
        map: slashTex,
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: visual.toneMapped,
        side: THREE.DoubleSide,
      })))
      const slashPlane = new THREE.Mesh(own(new THREE.PlaneGeometry(9.6, 2.15)), slashMat1)
      slashPlane.position.set(anchor.x, anchor.y + 0.72, anchor.z)
      slashPlane.rotation.set(-Math.PI * 0.36, 0, -0.3)
      group.add(slashPlane)
      state.slashPlane = slashPlane

      const slashMat2 = own(disableOutline(slashMat1.clone()))
      slashMat2.color.set(visual.ringOuterHex)
      const slashPlane2 = new THREE.Mesh(own(new THREE.PlaneGeometry(8.2, 1.35)), slashMat2)
      slashPlane2.position.set(anchor.x, anchor.y + 0.85, anchor.z)
      slashPlane2.rotation.set(-Math.PI * 0.32, 0, 0.24)
      group.add(slashPlane2)
      state.slashPlane2 = slashPlane2

      const beamTex = own(makeSpiralBeamTexture())
      const coreGeo = own(new THREE.CylinderGeometry(0.06, 0.16, 9.2, 14, 1, true))
      const coreMat = own(disableOutline(new THREE.MeshBasicMaterial({
        map: beamTex,
        color: visual.beamCoreHex,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: visual.toneMapped,
        side: THREE.DoubleSide,
      })))
      const beamCore = new THREE.Mesh(coreGeo, coreMat)
      beamCore.position.set(anchor.x, anchor.y + 5.68, anchor.z)
      group.add(beamCore)
      state.beamCore = beamCore

      const sbTex = own(makeStarburstTexture(visual.primary, visual.secondary))
      const sbMat = own(disableOutline(new THREE.SpriteMaterial({
        map: sbTex,
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: visual.toneMapped,
      })))
      const starburst = new THREE.Sprite(sbMat)
      starburst.position.set(anchor.x, anchor.y + 0.56, anchor.z)
      group.add(starburst)
      state.starburst = starburst

      const glowTex = own(makeRadialTexture([
        [0, 'rgba(255,255,255,1)'],
        [0.26, visual.primary],
        [0.64, visual.glowRgba],
        [1, 'rgba(0,0,0,0)'],
      ], 128))
      const glowMat = own(disableOutline(new THREE.SpriteMaterial({
        map: glowTex,
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: visual.toneMapped,
      })))
      const glow = new THREE.Sprite(glowMat)
      glow.position.set(anchor.x, anchor.y + 0.38, anchor.z)
      group.add(glow)
      state.glow = glow

      addShockwave(visual.ringInnerHex, 0.08, 0.28, 4.6, 0.04, -0.7, true)
      addShockwave(visual.ringOuterHex, 0.15, 0.38, 6.4, 0.05, 0.55, true)
    }

    scene.add(group)
    activeFx = state
  }

  function triggerDraw(params?: { themeName?: string | null; reducedMotion?: boolean }) {
    triggerAction({
      type: 'draw',
      seat: 0,
      themeName: params?.themeName,
      reducedMotion: params?.reducedMotion,
    })
  }

  function animate(nowMs: number): TableActionFxFrame | null {
    if (!activeFx) return null
    const eff = activeFx
    if (eff.startedAtMs === null) eff.startedAtMs = nowMs
    const elapsedMs = Math.max(0, nowMs - eff.startedAtMs)
    const p = Math.max(0, Math.min(1, elapsedMs / Math.max(1, eff.durationMs)))

    if (p >= 1) {
      clear()
      return null
    }

    const sec = elapsedMs * 0.001

    // 1. Paofeng tornado weather update
    if (eff.weatherCue && weatherController) {
      weatherClockMs = elapsedMs
      weatherController.animate(weatherClockMs)
    }

    // 2. Slash planes (gang-ming curved crescent X-slashes, climax razor slashes, paofeng wind arc)
    if (eff.slashPlane) {
      const isGangMing = eff.fxKind === 'gang-ming'
      const start1 = isGangMing ? 0.0 : 0.06
      const span1 = isGangMing ? 0.30 : 0.26
      const st = THREE.MathUtils.clamp((p - start1) / span1, 0, 1)
      const fade = Math.sin(st * Math.PI)
      eff.slashPlane.material.opacity = fade * (eff.fxKind === 'climax' ? .53 : .98)
      const sweep = eff.reducedMotion ? 0 : THREE.MathUtils.lerp(-2.5, 2.5, 1 - (1 - st) ** 3)
      eff.slashPlane.position.set(
        eff.anchor.x + sweep,
        eff.anchor.y + (isGangMing ? 0.9 : 0.78),
        eff.anchor.z - sweep * (isGangMing ? 0.28 : 0.22),
      )
      eff.slashPlane.scale.set(
        eff.reducedMotion ? 1 : THREE.MathUtils.lerp(0.58, 1.38, st),
        eff.reducedMotion ? 0.85 : THREE.MathUtils.lerp(1.28, 0.42, st),
        1,
      )
    }
    if (eff.slashPlane2) {
      const isGangMing = eff.fxKind === 'gang-ming'
      const start2 = isGangMing ? 0.05 : 0.12
      const span2 = isGangMing ? 0.32 : 0.28
      const st2 = THREE.MathUtils.clamp((p - start2) / span2, 0, 1)
      eff.slashPlane2.material.opacity = Math.sin(st2 * Math.PI) * (isGangMing ? 0.92 : 0.46)
      const sweep2 = eff.reducedMotion ? 0 : THREE.MathUtils.lerp(2.3, -2.3, 1 - (1 - st2) ** 3)
      eff.slashPlane2.position.set(
        eff.anchor.x + sweep2,
        eff.anchor.y + (isGangMing ? 1.08 : 0.92),
        eff.anchor.z + sweep2 * (isGangMing ? 0.24 : 0.18),
      )
      eff.slashPlane2.scale.set(
        eff.reducedMotion ? 0.95 : THREE.MathUtils.lerp(0.54, 1.32, st2),
        eff.reducedMotion ? 0.8 : THREE.MathUtils.lerp(1.2, 0.36, st2),
        1,
      )
    }

    // 3. Splash-free screen-space rain overlay (gang-rain)
    if (eff.rainOverlay) {
      const fade = Math.min(1, p / 0.12, (1 - p) / 0.24)
      const rainSec = eff.reducedMotion ? 0.45 : sec
      for (const cloud of eff.rainOverlay.clouds) {
        cloud.sprite.material.opacity = cloud.baseOpacity * Math.max(0, fade)
        cloud.sprite.position.set(
          ((cloud.index % 3) - 1) * overlayAspect * 0.54,
          0.38 - Math.floor(cloud.index / 3) * 0.48,
          0,
        )
        cloud.sprite.scale.set(overlayAspect * 1.5, 1.18, 1)
        cloud.sprite.material.rotation = Math.sin(rainSec * 0.5 + cloud.index) * 0.08
      }
      eff.rainOverlay.drops.material.opacity = eff.rainOverlay.dropsBaseOpacity * Math.max(0, fade)
      for (let i = 0; i < eff.rainOverlay.drops.count; i += 1) {
        const fall = (i * 0.173 + rainSec / 0.62) % 1
        const across = (i * 0.61803398875) % 1
        rainDummy.position.set(
          (across * 2 - 1) * (overlayAspect + 0.16) - fall * 0.22,
          1.15 - fall * 2.3,
          0,
        )
        rainDummy.rotation.set(0, 0, Math.PI / 2 - 0.12)
        rainDummy.scale.set(0.15 + (i % 5) * 0.028, 0.0042 + (i % 3) * 0.0012, 1)
        rainDummy.updateMatrix()
        eff.rainOverlay.drops.setMatrixAt(i, rainDummy.matrix)
      }
      eff.rainOverlay.drops.instanceMatrix.needsUpdate = true
    }

    // 4. Floor crest (gang-ming X-blade crest / dice-roll golden fate halo)
    if (eff.sealMesh) {
      if (eff.fxKind === 'gang-ming') {
        const crestIn = THREE.MathUtils.smoothstep(p, 0.04, 0.10)
        const crestOut = 1 - THREE.MathUtils.smoothstep(p, 0.36, 0.58)
        eff.sealMesh.material.opacity = crestIn * crestOut * 0.94
        const crestEase = 1 - (1 - THREE.MathUtils.clamp((p - 0.04) / 0.22, 0, 1)) ** 2.6
        eff.sealMesh.scale.setScalar(eff.reducedMotion ? 3.8 : THREE.MathUtils.lerp(1.8, 5.4, crestEase))
      } else {
        const sealIn = THREE.MathUtils.smoothstep(p, 0.06, 0.18)
        const sealOut = 1 - THREE.MathUtils.smoothstep(p, 0.72, 0.98)
        eff.sealMesh.material.opacity = sealIn * sealOut * 0.92
        eff.sealMesh.scale.setScalar(
          eff.reducedMotion ? 3.8 : THREE.MathUtils.lerp(1.4, 4.35, 1 - (1 - sealIn) ** 2.4),
        )
        if (!eff.reducedMotion) eff.sealMesh.rotation.z = sec * 0.55
      }
    }

    // 5. Vertical impact energy pillars (gang-ming tapered pillar & climax core pillar)
    const isGangMingPillar = eff.fxKind === 'gang-ming'
    const beamRise = THREE.MathUtils.smoothstep(p, isGangMingPillar ? 0.04 : 0.08, isGangMingPillar ? 0.10 : 0.15)
    const beamDecay = 1 - THREE.MathUtils.smoothstep(p, isGangMingPillar ? 0.26 : 0.52, isGangMingPillar ? 0.58 : 0.98)
    const beamVis = beamRise * beamDecay
    if (eff.beamCore) {
      eff.beamCore.material.opacity = beamVis * (isGangMingPillar ? 0.92 : 0.41)
      const s = eff.reducedMotion ? 1 : 0.65 + 0.55 * Math.sin(Math.min(1, beamRise) * Math.PI * 0.5) * (0.85 + 0.15 * Math.sin(sec * 18))
      eff.beamCore.scale.set(s, 1, s)
      if (!eff.reducedMotion) {
        eff.beamCore.rotation.y = sec * 2.8
        if (eff.beamCore.material.map) eff.beamCore.material.map.offset.x = sec * 0.9
      }
    }
    if (eff.beamOuter) {
      eff.beamOuter.material.opacity = beamVis * 0.52
      const s = eff.reducedMotion ? 1 : 0.8 + 0.38 * beamRise
      eff.beamOuter.scale.set(s, 1, s)
      if (!eff.reducedMotion) {
        eff.beamOuter.rotation.y = -sec * 2.2
        if (eff.beamOuter.material.map) eff.beamOuter.material.map.offset.x = -sec * 1.1
      }
    }

    // 6. Dice-roll intersecting golden ribbons & sparkling dice-pip motes
    if (eff.orbitRings) {
      eff.orbitRings.forEach((torus, idx) => {
        const t = THREE.MathUtils.clamp((p - 0.06 - idx * 0.04) / 0.80, 0, 1)
        const env = Math.sin(t * Math.PI)
        torus.material.opacity = env * 0.92
        const radiusScale = eff.reducedMotion
          ? 1
          : THREE.MathUtils.lerp(1.36, 0.84, 1 - (1 - Math.min(1, t * 1.45)) ** 2.4) + Math.sin(sec * 3.2 + idx) * 0.06
        torus.scale.setScalar(radiusScale)
        if (!eff.reducedMotion) {
          torus.rotation.y = sec * (idx % 2 === 0 ? 2.6 : -2.2) + idx * 1.4
          torus.rotation.z = sec * (idx % 2 === 0 ? 0.9 : -0.75) + (idx === 1 ? -0.54 : idx === 2 ? 0.68 : 0.42)
        }
      })
    }
    if (eff.diceMotes) {
      eff.diceMotes.forEach((mote, idx) => {
        const t = THREE.MathUtils.clamp((p - 0.05 - idx * 0.008) / 0.78, 0, 1)
        if (t <= 0 || t >= 1) {
          mote.sprite.material.opacity = 0
          return
        }
        const env = Math.sin(t * Math.PI)
        const angle = mote.angle + (eff.reducedMotion ? 0 : t * mote.speed * 2.1)
        const r = mote.radius * (eff.reducedMotion ? 0.9 : 1.15 - 0.35 * Math.sin(t * Math.PI))
        const y = eff.anchor.y + 0.24 + t * mote.height
        mote.sprite.position.set(eff.anchor.x + Math.cos(angle) * r, y, eff.anchor.z + Math.sin(angle) * r)
        mote.sprite.material.opacity = env * 0.95
        const twinkle = eff.reducedMotion ? 1 : 0.82 + 0.24 * Math.sin(sec * 7 + mote.phase)
        mote.sprite.scale.setScalar(mote.baseScale * twinkle)
      })
    }

    // 7. Starburst & focal glow
    if (eff.starburst) {
      const isGangMing = eff.fxKind === 'gang-ming'
      const bIn = THREE.MathUtils.smoothstep(p, isGangMing ? 0.04 : 0.08, isGangMing ? 0.10 : 0.15)
      const bOut = 1 - THREE.MathUtils.smoothstep(p, isGangMing ? 0.24 : 0.34, isGangMing ? 0.52 : 0.62)
      eff.starburst.material.opacity = bIn * bOut * (isGangMing ? 0.92 : 0.53)
      eff.starburst.material.rotation = eff.reducedMotion ? 0 : sec * 0.95
      eff.starburst.scale.setScalar(THREE.MathUtils.lerp(0.5, isGangMing ? 3.8 : 3.9, bIn))
    }
    if (eff.glow) {
      const isGangMing = eff.fxKind === 'gang-ming'
      const gIn = THREE.MathUtils.smoothstep(p, isGangMing ? 0.05 : 0.12, isGangMing ? 0.14 : 0.28)
      const gOut = 1 - THREE.MathUtils.smoothstep(p, isGangMing ? 0.36 : 0.75, isGangMing ? 0.76 : 1)
      eff.glow.material.opacity = gIn * gOut * (eff.fxKind === 'climax' ? .42 : isGangMing ? .70 : .85)
      eff.glow.scale.setScalar(THREE.MathUtils.lerp(isGangMing ? 0.6 : 0.8, isGangMing ? 1.85 : 2.25, gIn))
    }

    // 8. Shockwaves
    for (const sw of eff.shockwaves) {
      const t = THREE.MathUtils.clamp((p - sw.delay) / sw.span, 0, 1)
      if (t <= 0 || t >= 1) {
        sw.mesh.material.opacity = 0
        continue
      }
      const ease = 1 - (1 - t) ** 3.2
      sw.mesh.material.opacity = (1 - t) ** 1.25 * 0.92
      sw.mesh.scale.setScalar(THREE.MathUtils.lerp(0.45, eff.reducedMotion ? sw.maxScale * 0.55 : sw.maxScale, ease))
      if (!eff.reducedMotion) sw.mesh.rotation.z = t * sw.rotSpeed * 2.2
    }

    // 9. Q4C + Q5C firework sparks & converging light strands
    eff.trails?.update(p, camera.position)

    // 10. Bounded comfort-safe camera tremor (zero high-frequency strobe)
    let shakeX = 0
    let shakeZ = 0
    if (!eff.reducedMotion) {
      if (eff.fxKind === 'climax') {
        const impactT = THREE.MathUtils.clamp((p - 0.10) / 0.18, 0, 1)
        const amp = Math.sin(impactT * Math.PI) * 0.11
        shakeX = Math.sin(sec * 52) * amp
        shakeZ = Math.cos(sec * 43) * amp * 0.75
      } else if (eff.fxKind === 'gang-ming') {
        const impactT = THREE.MathUtils.clamp((p - 0.04) / 0.20, 0, 1)
        const amp = Math.sin(impactT * Math.PI) * 0.072
        shakeX = Math.sin(sec * 46) * amp
        shakeZ = Math.cos(sec * 39) * amp * 0.72
      } else if (eff.fxKind === 'paofeng') {
        const impactT = THREE.MathUtils.clamp((p - 0.06) / 0.24, 0, 1)
        const amp = Math.sin(impactT * Math.PI) * 0.055
        shakeX = Math.sin(sec * 44) * amp
        shakeZ = Math.cos(sec * 37) * amp * 0.7
      }
    }

    return { active: true, shakeX, shakeZ }
  }

  function renderOverlay(
    renderer: Pick<THREE.WebGLRenderer, 'autoClear' | 'clearDepth' | 'render'> & {
      info?: { autoReset: boolean }
    },
  ) {
    const hasTornado = activeWeatherCue.length > 0 && weatherScene.children.length > 0
    const hasRain = rainScreenScene.children.length > 0
    if (!hasTornado && !hasRain) return

    const autoClear = renderer.autoClear
    const autoReset = renderer.info?.autoReset
    try {
      renderer.autoClear = false
      if (renderer.info) renderer.info.autoReset = false
      if (hasTornado) {
        renderer.render(weatherScene, camera)
      }
      if (hasRain) {
        renderer.clearDepth()
        renderer.render(rainScreenScene, rainScreenCamera)
      }
    } finally {
      renderer.autoClear = autoClear
      if (renderer.info && autoReset !== undefined) renderer.info.autoReset = autoReset
    }
  }

  function dispose() {
    destroyed = true
    clear()
    weatherController?.dispose()
    weatherController = null
    Object.values(geoCache).forEach((g) => g.dispose())
  }

  return {
    triggerAction,
    triggerDraw,
    animate,
    renderOverlay,
    setAspect,
    clear,
    dispose,
    get activeKind(): TableFxKind | null {
      return activeFx?.fxKind ?? null
    },
    get activeGroup(): THREE.Group | null {
      return activeFx?.group ?? null
    },
    get rainOverlayActive(): boolean {
      return Boolean(activeFx?.rainOverlay) && rainScreenScene.children.length > 0
    },
    get rainOverlayScene(): THREE.Scene {
      return rainScreenScene
    },
  }
}
