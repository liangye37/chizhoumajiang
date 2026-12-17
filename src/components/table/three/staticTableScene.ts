import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { TILE_TYPES } from '../../../game/core/rules/tiles'
import { windForSeat } from '../../../game/core/presentation/tableLayout'
import type { TileType } from '../../../game/core/contracts/types'
import { defaultTableTheme } from './tableTheme'
import type { TableTheme } from './tableTheme'
import { tableLiftSlots } from './tableLiftSlots'
import { tileMarkerVisualFor, type TileFaceMarker } from './tileMarker'

/** 牌体材质：写实档用 PBR，二次元档用 Toon（cel）。 */
type TileMaterial = THREE.MeshPhysicalMaterial | THREE.MeshToonMaterial

interface TableSceneOptions {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  props: {
    wallCount: number
    currentPlayer: number
    dealerIndex: number
  }
  playAreaOffsetZ: number
  /** 主题配置；不传则用 defaultTableTheme。换肤 = 传另一份 TableTheme。 */
  theme?: TableTheme
  /** 已解码的外部桌布纹理；存在时优先于程序化桌面纹理。 */
  surfaceTexture?: THREE.Texture
  /** 主题牌背位图；缺失时回退到程序化渐变。 */
  tileBackTexture?: THREE.Texture
  own<T>(resource: T): T
  ownDynamic<T>(resource: T): T
  trackTileMaterial(material: TileMaterial): TileMaterial
  isGlossy(): boolean
  /** 二次元 cel 渲染：牌体用 MeshToonMaterial + 渐变 ramp，关闭 envMap/clearcoat。 */
  animeTable: boolean
  /** 触屏/移动端设备：3D 合批图集降档至 192×256/格节省显存。 */
  mobileLike?: boolean
}

// 二次元 cel 的 3 阶平滑化明暗 ramp（暗 → 中 → 亮，保留清晰分阶同时柔和圆角边缘防闪烁）。
let sharedToonGradientMap: THREE.DataTexture | null = null
export function toonGradientMap() {
  if (sharedToonGradientMap) return sharedToonGradientMap
  const levels = [
    158, 158, 158, 158, 158,
    182,
    208, 208, 208, 208, 208,
    232,
    255, 255, 255, 255,
  ]
  const data = new Uint8Array(levels.length * 4)
  levels.forEach((value, index) => {
    const offset = index * 4
    data[offset] = value
    data[offset + 1] = value
    data[offset + 2] = value
    data[offset + 3] = 255
  })
  const texture = new THREE.DataTexture(data, levels.length, 1, THREE.RGBAFormat)
  texture.minFilter = THREE.LinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.generateMipmaps = false
  texture.needsUpdate = true
  sharedToonGradientMap = texture
  return texture
}

export function createStaticTableScene(options: TableSceneOptions) {
  const { renderer, scene, props, own, ownDynamic, trackTileMaterial } = options
  const theme = options.theme ?? defaultTableTheme
  const PLAY_AREA_OFFSET_Z = options.playAreaOffsetZ
  const faceMaterials = new Map<string, TileMaterial>()
  // 环境反射只注入麻将牌材质，让圆角捕捉柔和室内高光；二次元档不需要（改用 cel ramp）。
  const tileEnvironment = scene.userData.tileEnvironment
  const tileEnvironmentParams = tileEnvironment && !options.animeTable ? { envMap: tileEnvironment } : {}

  // 二次元档：MeshToonMaterial + 3 档 ramp；写实档：MeshPhysicalMaterial。
  // PBR 独有字段 ToonMaterial 不认识，二次元档剔除，避免 setValues 警告与无效赋值。
  const PBR_ONLY_PROPS = new Set([
    'roughness', 'metalness', 'roughnessMap', 'metalnessMap',
    'clearcoat', 'clearcoatRoughness',
    'specularIntensity', 'specularColor', 'ior', 'envMap', 'envMapIntensity',
    'iridescence', 'iridescenceIOR', 'sheen', 'sheenRoughness', 'sheenColor',
    'transmission', 'thickness', 'attenuationDistance', 'attenuationColor',
  ])
  function tileMaterial(props: Record<string, unknown>): TileMaterial {
    if (options.animeTable) {
      const toonProps: Record<string, unknown> = {}
      for (const key of Object.keys(props)) {
        if (!PBR_ONLY_PROPS.has(key)) toonProps[key] = props[key]
      }
      return new THREE.MeshToonMaterial({ gradientMap: toonGradientMap(), ...toonProps })
    }
    return new THREE.MeshPhysicalMaterial(props)
  }
  let tileAoTexture: THREE.CanvasTexture | null = null

  function makeTileAoTexture() {
    if (tileAoTexture) return tileAoTexture
    const size = 128
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    const imageData = ctx.createImageData(size, size)
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const edge = Math.min(x, y, size - 1 - x, size - 1 - y) / (size * .18)
        const edgeShade = THREE.MathUtils.clamp(edge, 0, 1)
        const lowerShade = y / (size - 1)
        const value = Math.round(214 + edgeShade * 35 - lowerShade * 7)
        const offset = (y * size + x) * 4
        imageData.data[offset] = value
        imageData.data[offset + 1] = value
        imageData.data[offset + 2] = value
        imageData.data[offset + 3] = 255
      }
    }
    ctx.putImageData(imageData, 0, 0)
    tileAoTexture = own(new THREE.CanvasTexture(canvas))
    tileAoTexture.colorSpace = THREE.NoColorSpace
    tileAoTexture.channel = 1
    return tileAoTexture
  }

  const tileAoParams = theme.tileAoIntensity
    ? { aoMap: makeTileAoTexture(), aoMapIntensity: theme.tileAoIntensity }
    : {}

// 台面表面纹理（单张合成，避免 map 通道冲突）：
// - tableFelt：近白底 + 低对比度蓝灰颗粒（保持材质基础色、只做轻微明暗起伏），模拟绒面颗粒且不显脏；
// - tableVignette：径向渐变边缘压暗（中心亮、四周暗）。
// 无平铺（ClampToEdge），整张覆盖台面 UV。

/** 把主题的机械接缝（中央大盘 + 升牌槽）画到给定的 2D 画布上；无 tableGuide 则跳过。 */
function drawTableGuide(ctx: CanvasRenderingContext2D, size: number) {
  if (!theme.tableGuide) return
  const guideScale = size / 256
  const { dark, light, opacity, slotDark = dark, slotOpacity = opacity * .58 } = theme.tableGuide
  const roundedRectPath = (x: number, y: number, width: number, height: number, radius: number) => {
    x *= guideScale
    y *= guideScale
    width *= guideScale
    height *= guideScale
    radius *= guideScale
    const right = x + width
    const bottom = y + height
    ctx.moveTo(x + radius, y)
    ctx.lineTo(right - radius, y)
    ctx.quadraticCurveTo(right, y, right, y + radius)
    ctx.lineTo(right, bottom - radius)
    ctx.quadraticCurveTo(right, bottom, right - radius, bottom)
    ctx.lineTo(x + radius, bottom)
    ctx.quadraticCurveTo(x, bottom, x, bottom - radius)
    ctx.lineTo(x, y + radius)
    ctx.quadraticCurveTo(x, y, x + radius, y)
    ctx.closePath()
  }
  const traceCenterSeam = () => roundedRectPath(99, 99, 58, 58, 3.5)
  const traceLiftSlots = () => {
    // 从牌墙真实世界坐标反推桌布 UV；不再用截图像素猜位置。
    const guideSize = 256
    const surfaceHalf = 11.65
    const surfaceCenterZ = -1.62
    const worldToGuideX = (worldX: number) => (worldX + surfaceHalf) / (surfaceHalf * 2) * guideSize
    const worldToGuideZ = (worldZ: number) => (worldZ - surfaceCenterZ + surfaceHalf) / (surfaceHalf * 2) * guideSize
    const worldLengthToGuide = (length: number) => length / (surfaceHalf * 2) * guideSize
    tableLiftSlots().forEach((slot) => {
      const width = worldLengthToGuide(slot.orientation === 'horizontal' ? slot.length : slot.width)
      const height = worldLengthToGuide(slot.orientation === 'horizontal' ? slot.width : slot.length)
      roundedRectPath(
        worldToGuideX(slot.centerX) - width / 2,
        worldToGuideZ(slot.centerZ) - height / 2,
        width,
        height,
        Math.min(width, height) * .08,
      )
    })
  }
  const drawGuide = (
    offsetX: number,
    offsetY: number,
    strokeStyle: string,
    alpha: number,
    lineWidth: number,
    trace: () => void,
  ) => {
    ctx.save()
    ctx.translate(offsetX * guideScale, offsetY * guideScale)
    ctx.globalAlpha = alpha
    ctx.strokeStyle = strokeStyle
    ctx.lineWidth = lineWidth * guideScale
    ctx.lineJoin = 'round'
    ctx.beginPath()
    trace()
    ctx.stroke()
    ctx.restore()
  }
  // 中央大盘接缝：更克制的凹槽双线（暗槽 + 极细受光边）。
  drawGuide(0, 0, dark, opacity, .28, traceCenterSeam)
  drawGuide(0, -.26, light, opacity * .34, .14, traceCenterSeam)
  // 升牌槽保持细尺寸，凹槽暗线与极细受光提边形成微雕层次。
  drawGuide(0, 0, slotDark, slotOpacity, .24, traceLiftSlots)
  drawGuide(0, -.12, light, slotOpacity * .24, .11, traceLiftSlots)
}

/** 把外部桌布图与主题接缝合成到同一张纹理上，保留机械接缝的层次。 */
function composeSurfaceWithGuide(imageTexture: THREE.Texture): THREE.Texture {
  const size = 1024
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx || !imageTexture.image) return imageTexture
  try {
    ctx.drawImage(imageTexture.image as CanvasImageSource, 0, 0, size, size)
  } catch {
    return imageTexture
  }
  drawTableGuide(ctx, size)
  const texture = own(new THREE.CanvasTexture(canvas))
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8)
  return texture
}

// 4×4 有序抖动矩阵，叠加 ±3 级微粒抖动彻底消除 8-bit 径向暗角同心圆色带。
const BAYER_4X4 = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
]

function makeTableSurfaceTexture() {
  // 带机械接缝的主题用 1024：1 个真实纹理像素映射到画面约 1–2px，
  // 既能稳定显示，又不会像低分辨率放大线那样发粗。
  const size = theme.tableGuide ? 1024 : 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  const imageData = ctx.createImageData(size, size)
  const data = imageData.data
  const half = size * .5
  const innerRadius = size * .16
  const outerRadius = size * .68
  const radiusSpan = Math.max(1, outerRadius - innerRadius)
  const vignette = theme.tableVignette ?? 0
  const feltVariation = theme.tableFelt ? (theme.tableFeltVariation ?? 10) : 0

  for (let y = 0; y < size; y += 1) {
    const dy = y - half
    const rowOffset = y * size
    const bayerRow = (y & 3) * 4
    const weaveRow = (y & 3) === 0 ? 1.5 : 0
    for (let x = 0; x < size; x += 1) {
      const dx = x - half
      let shade = 1
      if (vignette > 0) {
        const dist = Math.hypot(dx, dy)
        const t = THREE.MathUtils.clamp((dist - innerRadius) / radiusSpan, 0, 1)
        const smooth = t * t * (3 - 2 * t)
        shade = 1 - vignette * smooth
      }
      // 有序抖动 + 轻量随机三角微粒（±3 级）消除同心圆色带；开启绒面时叠细腻织物起伏。
      const ordered = (BAYER_4X4[bayerRow + (x & 3)]! / 15 - .5) * 3.2
      const triNoise = (Math.random() - Math.random()) * 2.4
      let grain = ordered + triNoise
      if (feltVariation > 0) {
        const weave = ((x & 3) === 0 ? 1.5 : 0) - weaveRow
        grain += (Math.random() - .5) * feltVariation + weave * .45
      }
      const base = Math.round(THREE.MathUtils.clamp(250 * shade + grain, 0, 255))
      const offset = (rowOffset + x) * 4
      data[offset] = base
      data[offset + 1] = base
      data[offset + 2] = base
      data[offset + 3] = 255
    }
  }
  ctx.putImageData(imageData, 0, 0)
  drawTableGuide(ctx, size)
  const texture = own(new THREE.CanvasTexture(canvas))
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8)
  return texture
}

// 轻量 256×256 重复微织物/漆面纹理：作为桌面 bumpMap + roughnessMap，赋予真实微高光变化。
function makeSurfaceMicroGrainTexture(roughnessFloor: number) {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  const imageData = ctx.createImageData(size, size)
  const floor = Math.round(THREE.MathUtils.clamp(roughnessFloor, .75, .98) * 255)
  const span = 255 - floor
  for (let y = 0; y < size; y += 1) {
    const warp = (y & 3) < 2 ? .22 : -.18
    for (let x = 0; x < size; x += 1) {
      const weft = ((x + (y & 1)) & 3) < 2 ? .22 : -.18
      const jitter = Math.random() * .6 + .2
      const normalized = THREE.MathUtils.clamp(.5 + warp * .5 + weft * .5 + (jitter - .5) * .9, 0, 1)
      const value = Math.round(floor + normalized * span)
      const offset = (y * size + x) * 4
      imageData.data[offset] = value
      imageData.data[offset + 1] = value
      imageData.data[offset + 2] = value
      imageData.data[offset + 3] = 255
    }
  }
  ctx.putImageData(imageData, 0, 0)
  const texture = own(new THREE.CanvasTexture(canvas))
  texture.colorSpace = THREE.NoColorSpace
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.repeat.set(14, 14)
  texture.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 4)
  return texture
}

// 程序木纹：全幅单张（repeat 1 覆盖整个木框面），不规则弯曲年轮条带 + 细木丝 + 节疤，
// 避免平铺重复造成的「一块块复制塑料片」感。方向：条带沿纹理 u（世界 x），v（世界 z）分布。
function makeWoodTexture() {
  const w = 512
  const h = 512
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  const [c1, c2, c3] = theme.woodTrimColors ?? ['#7a4e2a', '#5f3a1e', '#462a14']
  const base = ctx.createLinearGradient(0, 0, 0, h)
  base.addColorStop(0, c1)
  base.addColorStop(.5, c2)
  base.addColorStop(1, c3)
  ctx.fillStyle = base
  ctx.fillRect(0, 0, w, h)
  // 不规则年轮条带：随机波浪线（每条第带独立波形）、宽度随机、深浅交替，部分分叉
  for (let i = 0; i < 46; i++) {
    const y = (i / 46) * h + (Math.random() - .5) * 24
    const dark = Math.random() > .45
    ctx.strokeStyle = dark
      ? `rgba(20,10,5,${.1 + Math.random() * .12})`
      : `rgba(255,225,185,${.05 + Math.random() * .08})`
    ctx.lineWidth = 1 + Math.random() * 5
    ctx.beginPath()
    ctx.moveTo(0, y)
    const amp = 3 + Math.random() * 12
    const cycles = 1 + Math.random() * 1.5
    for (let x = 0; x <= w; x += 16) {
      const yy = y + Math.sin((x / w) * Math.PI * 2 * cycles) * amp
      ctx.lineTo(x, yy)
    }
    ctx.stroke()
    // 分叉：约 1/4 条带末端分出短支
    if (Math.random() < .25) {
      ctx.beginPath()
      ctx.moveTo(w * .6, y + Math.sin(.6 * Math.PI * 2 * cycles) * amp)
      ctx.quadraticCurveTo(w * .72, y + 10, w * .82, y + 6)
      ctx.stroke()
    }
  }
  // 大块色差斑块：低 alpha 椭圆，模拟天然木色不均
  for (let i = 0; i < 5; i++) {
    const x = Math.random() * w
    const y = Math.random() * h
    const r = 40 + Math.random() * 90
    ctx.fillStyle = `rgba(255,235,200,${.03 + Math.random() * .05})`
    ctx.beginPath()
    ctx.ellipse(x, y, r, r * .5, Math.random() * Math.PI, 0, Math.PI * 2)
    ctx.fill()
  }
  // 细木丝：短纵向微弯细线
  for (let i = 0; i < 700; i++) {
    const x = Math.random() * w
    const y0 = Math.random() * h
    const len = 14 + Math.random() * 48
    ctx.strokeStyle = `rgba(0,0,0,${.015 + Math.random() * .04})`
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(x, y0)
    ctx.quadraticCurveTo(x + 2, y0 + len / 2, x + Math.random() * 2 - 1, y0 + len)
    ctx.stroke()
  }
  // 节疤：少量、纯随机、可聚簇（打破均匀节奏，避免「每 N 块牌一个」的平铺感）
  const knotCount = 2 + Math.floor(Math.random() * 3)
  for (let i = 0; i < knotCount; i++) {
    const x = Math.random() * w
    const y = Math.random() * h
    const r = 3 + Math.random() * 9
    ctx.strokeStyle = `rgba(25,12,4,${.18 + Math.random() * .12})`
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.ellipse(x, y, r, r * .55, Math.random() * Math.PI, 0, Math.PI * 2)
    ctx.stroke()
    if (Math.random() < .5) {
      // 聚簇：旁再画一个更小的节疤
      ctx.beginPath()
      ctx.ellipse(x + r * .8, y + r * .5, r * .45, r * .28, Math.random() * Math.PI, 0, Math.PI * 2)
      ctx.stroke()
    }
  }
  const texture = own(new THREE.CanvasTexture(canvas))
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8)
  return texture
}

// 木纹细节纹理：灰度噪点，作 bumpMap（微凹凸）+ roughnessMap（光泽不均），消除塑料均匀感。
function makeWoodDetailTexture() {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  const imageData = ctx.createImageData(size, size)
  for (let i = 0; i < imageData.data.length; i += 4) {
    const v = 128 + Math.floor(Math.random() * 100)
    imageData.data[i] = v
    imageData.data[i + 1] = v
    imageData.data[i + 2] = v
    imageData.data[i + 3] = 255
  }
  ctx.putImageData(imageData, 0, 0)
  const texture = own(new THREE.CanvasTexture(canvas))
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.repeat.set(12, 12)
  return texture
}

function makeBackTexture() {
  if (options.tileBackTexture) return options.tileBackTexture
  const surface = document.createElement('canvas')
  surface.width = 256
  surface.height = 352
  const ctx = surface.getContext('2d')
  const [c1, c2, c3] = theme.tileBackGradient ?? ['#3eb34a', '#26983a', '#176d2b']
  const gradient = ctx.createLinearGradient(22, 8, 232, 344)
  gradient.addColorStop(0, c1)
  gradient.addColorStop(.46, c2)
  gradient.addColorStop(1, c3)
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, surface.width, surface.height)
  const highlight = ctx.createRadialGradient(42, 35, 4, 54, 52, 86)
  highlight.addColorStop(0, 'rgba(255,255,244,.24)')
  highlight.addColorStop(.3, 'rgba(255,255,244,.08)')
  highlight.addColorStop(1, 'rgba(255,255,244,0)')
  ctx.fillStyle = highlight
  ctx.fillRect(0, 0, surface.width, surface.height)
  const texture = own(new THREE.CanvasTexture(surface))
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8)
  return texture
}

// 在 ctx 上以 (x,y,w,h) 画一张牌的牌面：浅色底 + 牌面图 + 投影，单张纹理与图集共用。
function drawTileFace(ctx: CanvasRenderingContext2D, tile: TileType, x: number, y: number, w: number, h: number, marker: TileFaceMarker | false = false) {
  const image = scene.userData.tileImages.get(tile) || scene.userData.tileImages.get('white')
  const [faceTop, faceMiddle, faceBottom] = theme.tileFaceGradient ?? ['#e9e8df', '#dad9d0', '#c9ccc2']
  const markerVisual = marker ? tileMarkerVisualFor(marker) : null
  if (options.animeTable) {
    // 二次元：扁平象牙底，明暗交给 ToonMaterial 的 ramp。
    ctx.fillStyle = faceTop
    ctx.fillRect(x, y, w, h)
  } else {
    const faceGradient = ctx.createLinearGradient(x, y, x + w, y + h)
    faceGradient.addColorStop(0, faceTop)
    faceGradient.addColorStop(.58, faceMiddle)
    faceGradient.addColorStop(1, faceBottom)
    ctx.fillStyle = faceGradient
    ctx.fillRect(x, y, w, h)
  }
  if (image) {
    ctx.save()
    if (!options.animeTable) {
      const scale = w / 384
      ctx.shadowColor = 'rgba(36, 26, 14, .20)'
      ctx.shadowBlur = Math.max(.8, 2.2 * scale)
      ctx.shadowOffsetX = .6 * scale
      ctx.shadowOffsetY = 1.1 * scale
    }
    const insetX = w * 20 / 384
    const insetY = h * 20 / 512
    ctx.drawImage(image, x + insetX, y + insetY, w - insetX * 2, h - insetY * 2)
    ctx.restore()
  }
  if (markerVisual) {
    // 牌周淡雅环绕光晕 + 右上角经典斜切角标（钻=淡鎏金、替=淡玉青、中=淡朱砂）。
    ctx.save()
    ctx.beginPath()
    ctx.rect(x, y, w, h)
    ctx.clip()

    // 1. 沿牌体四周柔和羽化的高显色柔雾光晕（去掉硬描边线）
    const rimRadius = Math.max(8, w * .078)
    const haloLayers: ReadonlyArray<[number, string]> = options.animeTable
      ? [[Math.max(4, w * .042), markerVisual.haloOuter], [Math.max(2.2, w * .022), markerVisual.rimStroke]]
      : [
          [Math.max(10, w * .096), markerVisual.haloOuter],
          [Math.max(6, w * .058), markerVisual.haloCore],
          [Math.max(3, w * .028), markerVisual.rimStroke],
        ]
    for (const [lineWidth, strokeStyle] of haloLayers) {
      traceRoundedRect(ctx, x, y, w, h, rimRadius)
      ctx.strokeStyle = strokeStyle
      ctx.lineWidth = lineWidth
      ctx.stroke()
    }

    // 2. 右上角经典斜切角标（与原版比例相近，柔和配色融入环绕光晕）
    const cutX = x + w * .48
    const cutY = y + h * .41
    const rightX = x + w
    ctx.beginPath()
    ctx.moveTo(cutX, y)
    ctx.lineTo(rightX, y)
    ctx.lineTo(rightX, cutY)
    ctx.closePath()
    if (!options.animeTable) {
      ctx.shadowColor = markerVisual.badgeShadow
      ctx.shadowBlur = Math.max(1.5, w * .024)
      ctx.shadowOffsetX = -Math.max(.5, w * .006)
      ctx.shadowOffsetY = Math.max(.8, h * .008)
    }
    const badgeGrad = ctx.createLinearGradient(cutX, y, rightX, cutY)
    badgeGrad.addColorStop(0, markerVisual.badgeStops[0])
    badgeGrad.addColorStop(.52, markerVisual.badgeStops[1])
    badgeGrad.addColorStop(1, markerVisual.badgeStops[2])
    ctx.fillStyle = badgeGrad
    ctx.fill()
    ctx.shadowBlur = 0
    ctx.shadowOffsetX = 0
    ctx.shadowOffsetY = 0

    ctx.save()
    ctx.clip()
    const sheenGrad = ctx.createLinearGradient(cutX, y + h * .06, rightX, y + h * .28)
    sheenGrad.addColorStop(0, 'rgba(255, 255, 255, 0)')
    sheenGrad.addColorStop(.45, 'rgba(255, 255, 255, .28)')
    sheenGrad.addColorStop(.65, 'rgba(255, 255, 255, .06)')
    sheenGrad.addColorStop(1, 'rgba(255, 255, 255, 0)')
    ctx.fillStyle = sheenGrad
    ctx.fillRect(cutX, y, rightX - cutX, cutY - y)

    ctx.strokeStyle = markerVisual.badgeEdge
    ctx.lineWidth = Math.max(1.4, w * .014)
    ctx.beginPath()
    ctx.moveTo(cutX + w * .038, y + h * .004)
    ctx.lineTo(rightX - w * .004, cutY - h * .032)
    ctx.stroke()
    ctx.restore()

    const fontSize = Math.max(16, Math.round(h * .142))
    ctx.font = `900 ${fontSize}px "Microsoft YaHei", "PingFang SC", sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#ffffff'
    ctx.fillText(markerVisual.label, x + w * .79, y + h * .142)
    ctx.restore()
  }
  if (options.animeTable) {
    // 卡通高光：画在牌面图案之上，压成顶边一条清爽硬边白色亮线。
    ctx.fillStyle = 'rgba(255,255,255,.68)'
    ctx.fillRect(x, y, w, h * .036)
  }
}

function makeFaceMaterial(tile: TileType, marker: 'joker' | 'wildcard' | 'zhong' | false = false) {
  const key = marker ? `${marker}:${tile}` : tile
  if (faceMaterials.has(key)) return faceMaterials.get(key)
  const surface = document.createElement('canvas')
  surface.width = 384
  surface.height = 512
  drawTileFace(surface.getContext('2d'), tile, 0, 0, 384, 512, marker)
  const texture = own(new THREE.CanvasTexture(surface))
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8)
  const material = trackTileMaterial(own(tileMaterial({
    map: texture,
    ...tileEnvironmentParams,
    ...tileAoParams,
    ...theme.tile.face,
  })))
  if (!options.animeTable && !options.isGlossy()) {
    const physical = material as THREE.MeshPhysicalMaterial
    physical.clearcoat = 0
    physical.clearcoatRoughness = 0
    physical.specularIntensity = 0
    physical.ior = 1.5
  }
  faceMaterials.set(key, material)
  return material
}

// 买马未中：不能用透明度弱化。透明牌会与桌布混色且触发透明排序，俯视角下牌面会近乎消失。
// 改用不透明、低饱和的哑光克隆；中马继续由正常彩色牌面与金光负责强调。
const dimmedMaterialCache = new Map<THREE.Material, THREE.Material>()
function configureDimmedHorseMaterial<T extends THREE.Material>(clone: T): T {
  clone.transparent = false
  clone.opacity = 1
  clone.depthWrite = true
  if (clone instanceof THREE.MeshPhysicalMaterial) {
    clone.color.set(0xe1e2dc)
    clone.emissive.set(0x454b47)
    clone.emissiveIntensity = .12
    clone.roughness = Math.max(clone.roughness, .68)
    clone.clearcoat = 0
    clone.envMapIntensity = .18
    clone.aoMapIntensity *= .55
  }
  return clone
}
function dimmedClone(material: THREE.Material) {
  if (!dimmedMaterialCache.has(material)) {
    const clone = own(configureDimmedHorseMaterial(material.clone()))
    dimmedMaterialCache.set(material, clone)
  }
  return dimmedMaterialCache.get(material)!
}

function makeDimmedFaceMaterial(tile: TileType) {
  const key = `dim:${tile}`
  if (faceMaterials.has(key)) return faceMaterials.get(key)
  const material = own(configureDimmedHorseMaterial(makeFaceMaterial(tile).clone()))
  faceMaterials.set(key, material)
  return material
}

// 未中马牌：不透明哑光牌体，保留完整牌面辨识度。
function makeDimmedHorseTile(tile: TileType) {
  const tileObj = new THREE.Group()
  const base = new THREE.Mesh(scene.userData.tileBaseGeometry, [
    dimmedClone(scene.userData.faceSide), dimmedClone(scene.userData.faceSide),
    dimmedClone(scene.userData.faceSide), dimmedClone(scene.userData.backMaterial),
    dimmedClone(scene.userData.faceSide), dimmedClone(scene.userData.faceSide),
  ])
  base.position.y = -.06
  base.castShadow = Boolean(theme.tileGeometry)
  base.receiveShadow = Boolean(theme.tileGeometry)
  tileObj.add(base)
  const cap = new THREE.Mesh(scene.userData.tileCapGeometry, [
    dimmedClone(scene.userData.tileSide), dimmedClone(scene.userData.tileSide),
    makeDimmedFaceMaterial(tile), dimmedClone(scene.userData.tileBottom),
    dimmedClone(scene.userData.tileSide), dimmedClone(scene.userData.tileSide),
  ])
  cap.position.y = .13
  cap.castShadow = Boolean(theme.tileGeometry)
  cap.receiveShadow = Boolean(theme.tileGeometry)
  tileObj.add(cap)
  return tileObj
}

// 买马中马：四周金光 = 金色柔光晕（径向渐变，加色混合），铺在牌下方，光从牌底溢出。
let glowTexture: THREE.Texture | null = null
function getGlowTexture() {
  if (!glowTexture) {
    const size = 256
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
    grad.addColorStop(0, 'rgba(255, 205, 90, .95)')
    grad.addColorStop(.4, 'rgba(255, 180, 60, .45)')
    grad.addColorStop(1, 'rgba(255, 160, 40, 0)')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, size, size)
    glowTexture = own(new THREE.CanvasTexture(canvas))
    glowTexture.colorSpace = THREE.SRGBColorSpace
  }
  return glowTexture
}

function makeGoldGlow() {
  // 平铺在桌面的金色光晕（比牌大一圈，径向渐变边缘渐隐），加色混合 → 从牌底溢出的金光。
  const glow = new THREE.Mesh(
    ownDynamic(new THREE.PlaneGeometry(1.5, 1.5)),
    ownDynamic(new THREE.MeshBasicMaterial({
      map: getGlowTexture(),
      transparent: true,
      opacity: .95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })),
  )
  glow.rotation.x = -Math.PI / 2
  return glow
}

// 中马竖光：从牌向上溢出的金色光柱（垂直渐变：下亮上渐隐 + 水平中心保留），Sprite 始终面向相机。
let verticalGlowTexture: THREE.Texture | null = null
function getVerticalGlowTexture() {
  if (!verticalGlowTexture) {
    const w = 96
    const h = 256
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    const vgrad = ctx.createLinearGradient(0, h, 0, 0)
    vgrad.addColorStop(0, 'rgba(255, 200, 85, .8)')
    vgrad.addColorStop(.55, 'rgba(255, 180, 60, .28)')
    vgrad.addColorStop(1, 'rgba(255, 150, 40, 0)')
    ctx.fillStyle = vgrad
    ctx.fillRect(0, 0, w, h)
    // 水平：中心保留、两侧裁掉（destination-in 只取 alpha）
    const hgrad = ctx.createLinearGradient(0, 0, w, 0)
    hgrad.addColorStop(0, 'rgba(0,0,0,0)')
    hgrad.addColorStop(.5, 'rgba(0,0,0,1)')
    hgrad.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.globalCompositeOperation = 'destination-in'
    ctx.fillStyle = hgrad
    ctx.fillRect(0, 0, w, h)
    ctx.globalCompositeOperation = 'source-over'
    verticalGlowTexture = own(new THREE.CanvasTexture(canvas))
    verticalGlowTexture.colorSpace = THREE.SRGBColorSpace
  }
  return verticalGlowTexture
}

function makeGoldVerticalGlow() {
  const sprite = new THREE.Sprite(
    ownDynamic(new THREE.SpriteMaterial({
      map: getVerticalGlowTexture(),
      transparent: true,
      opacity: .7,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })),
  )
  sprite.scale.set(.85, 1.5, 1)
  return sprite
}

// ---- 牌面纹理图集：全部牌面压进一张图，cap 合批从"每类型一个"压成 1 个 ----
// 桌面端 256×340/格（1536×2040，清晰度较旧版 96×128 提升 ~7×）；触屏移动端 192×256/格（1152×1536）控显存。
const ATLAS_COLS = 6
const ATLAS_ROWS = 6
const ATLAS_CELL_W = options.mobileLike ? 192 : 256
const ATLAS_CELL_H = options.mobileLike ? 256 : 340
const ATLAS_ANISOTROPY = Math.min(renderer.capabilities.getMaxAnisotropy(), options.mobileLike ? 4 : 8)
const ATLAS_CELL_U = 1 / ATLAS_COLS
const ATLAS_CELL_V = 1 / ATLAS_ROWS
let atlasMaterial: TileMaterial | null = null
let atlasUvData: Float32Array | null = null
// 图集 cap 用克隆几何体，aUvOffset 只挂在克隆上，绝不动共享的 tileCapGeometry（避免污染 back cap）。
let atlasCapGeometry: THREE.BufferGeometry | null = null
function getAtlasCapGeometry() {
  if (!atlasCapGeometry) atlasCapGeometry = own(scene.userData.tileCapGeometry.clone())
  return atlasCapGeometry
}

// 返回某牌在 6×6 图集中的左下角 UV（canvas 顶行为 row 0，对应 UV 高值）。
function atlasCellUvFor(tile) {
  const i = Math.max(0, TILE_TYPES.indexOf(tile))
  const col = i % ATLAS_COLS
  const row = Math.floor(i / ATLAS_COLS)
  return { u: col * ATLAS_CELL_U, v: 1 - (row + 1) * ATLAS_CELL_V }
}

function getAtlasMaterial() {
  if (atlasMaterial) return atlasMaterial
  const canvas = document.createElement('canvas')
  canvas.width = ATLAS_COLS * ATLAS_CELL_W
  canvas.height = ATLAS_ROWS * ATLAS_CELL_H
  const ctx = canvas.getContext('2d')
  TILE_TYPES.forEach((tile, i) => {
    const col = i % ATLAS_COLS
    const row = Math.floor(i / ATLAS_COLS)
    drawTileFace(ctx, tile, col * ATLAS_CELL_W, row * ATLAS_CELL_H, ATLAS_CELL_W, ATLAS_CELL_H)
  })
  const texture = own(new THREE.CanvasTexture(canvas))
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = ATLAS_ANISOTROPY
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping
  const mat = trackTileMaterial(own(tileMaterial({
    map: texture,
    ...tileEnvironmentParams,
    ...tileAoParams,
    ...theme.tile.face,
  })))
  // 每实例 UV 偏移：aUvOffset 由 InstancedMesh 逐实例提供，把顶面 UV 折进对应图集格。
  // 只改 vMapUv（r185 里 map 用 vMapUv 采样，且它在 #ifdef USE_MAP 下声明）。
  // ⚠️ 不能碰 vUv：three r185 的 USE_UV 已不存在（改成 USE_UV1/2/3），vUv 未声明，引用即编译失败→黑面。
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = 'attribute vec2 aUvOffset;\n' + shader.vertexShader
    shader.vertexShader = shader.vertexShader.replace(
      '#include <uv_vertex>',
      `#include <uv_vertex>
      #ifdef USE_MAP
        vMapUv = aUvOffset + vMapUv * vec2(${ATLAS_CELL_U.toFixed(6)}, ${ATLAS_CELL_V.toFixed(6)});
      #endif`,
    )
  }
  if (!options.animeTable && !options.isGlossy()) {
    const physical = mat as THREE.MeshPhysicalMaterial
    physical.clearcoat = 0
    physical.clearcoatRoughness = 0
    physical.specularIntensity = 0
    physical.ior = 1.5
  }
  atlasMaterial = mat
  return mat
}

function makeAtlasMaterial(marker: 'joker' | 'wildcard' | 'zhong') {
  const canvas = document.createElement('canvas')
  canvas.width = ATLAS_COLS * ATLAS_CELL_W
  canvas.height = ATLAS_ROWS * ATLAS_CELL_H
  const ctx = canvas.getContext('2d')
  TILE_TYPES.forEach((tile, i) => {
    const col = i % ATLAS_COLS
    const row = Math.floor(i / ATLAS_COLS)
    drawTileFace(ctx, tile, col * ATLAS_CELL_W, row * ATLAS_CELL_H, ATLAS_CELL_W, ATLAS_CELL_H, marker)
  })
  const texture = own(new THREE.CanvasTexture(canvas))
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = ATLAS_ANISOTROPY
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping
  const mat = trackTileMaterial(own(tileMaterial({
    map: texture,
    ...tileEnvironmentParams,
    ...tileAoParams,
    ...theme.tile.face,
  })))
  if (!options.animeTable && !options.isGlossy()) {
    const physical = mat as THREE.MeshPhysicalMaterial
    physical.clearcoat = 0
    physical.clearcoatRoughness = 0
    physical.specularIntensity = 0
    physical.ior = 1.5
  }
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = 'attribute vec2 aUvOffset;\n' + shader.vertexShader
    shader.vertexShader = shader.vertexShader.replace(
      '#include <uv_vertex>',
      `#include <uv_vertex>
      #ifdef USE_MAP
        vMapUv = aUvOffset + vMapUv * vec2(${ATLAS_CELL_U.toFixed(6)}, ${ATLAS_CELL_V.toFixed(6)});
      #endif`,
    )
  }
  mat.userData.atlasMaterial = true
  return mat
}

let jokerAtlasMaterial: TileMaterial | null = null
function getJokerAtlasMaterial() {
  if (!jokerAtlasMaterial) jokerAtlasMaterial = makeAtlasMaterial('joker')
  return jokerAtlasMaterial
}

let wildcardAtlasMaterial: TileMaterial | null = null
function getWildcardAtlasMaterial() {
  if (!wildcardAtlasMaterial) wildcardAtlasMaterial = makeAtlasMaterial('wildcard')
  return wildcardAtlasMaterial
}

let zhongAtlasMaterial: TileMaterial | null = null
function getZhongAtlasMaterial() {
  if (!zhongAtlasMaterial) zhongAtlasMaterial = makeAtlasMaterial('zhong')
  return zhongAtlasMaterial
}

function makeMachineTexture() {
  const surface = document.createElement('canvas')
  surface.width = 512
  surface.height = 512
  const texture = own(new THREE.CanvasTexture(surface))
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8)
  scene.userData.machineSurface = surface
  scene.userData.machineTexture = texture
  updateMachineTexture()
  return texture
}

function traceChamferRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, cut: number) {
  ctx.beginPath()
  ctx.moveTo(x + cut, y)
  ctx.lineTo(x + w - cut, y)
  ctx.lineTo(x + w, y + cut)
  ctx.lineTo(x + w, y + h - cut)
  ctx.lineTo(x + w - cut, y + h)
  ctx.lineTo(x + cut, y + h)
  ctx.lineTo(x, y + h - cut)
  ctx.lineTo(x, y + cut)
  ctx.closePath()
}

function traceRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + w - r, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + r)
  ctx.lineTo(x + w, y + h - r)
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  ctx.lineTo(x + r, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
}

function updateMachineTexture() {
  const surface = scene?.userData.machineSurface
  const texture = scene?.userData.machineTexture
  if (!surface || !texture) return
  const ctx = surface.getContext('2d')
  const display = theme.machineDisplay ?? defaultTableTheme.machineDisplay!
  const style = display.frameStyle

  // 1. 外盘底色渐变
  const gradient = ctx.createRadialGradient(256, 256, 28, 256, 256, 345)
  gradient.addColorStop(0, display.outerGradient[0])
  gradient.addColorStop(1, display.outerGradient[1])
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 512, 512)

  // 2. 分主题外框与角饰工艺
  ctx.save()
  if (style === 'happy') {
    traceRoundedRect(ctx, 20, 20, 472, 472, 34)
    ctx.strokeStyle = display.outerStroke
    ctx.lineWidth = 8
    ctx.stroke()
    traceRoundedRect(ctx, 42, 42, 428, 428, 24)
    ctx.strokeStyle = display.innerStroke
    ctx.lineWidth = 3.5
    ctx.stroke()
  } else if (style === 'llm') {
    traceChamferRect(ctx, 20, 20, 472, 472, 30)
    ctx.strokeStyle = display.outerStroke
    ctx.lineWidth = 6
    ctx.stroke()
    traceChamferRect(ctx, 42, 42, 428, 428, 20)
    ctx.strokeStyle = display.innerStroke
    ctx.lineWidth = 2.5
    ctx.stroke()
    // 科技刻度标尺线
    ctx.strokeStyle = 'rgba(110, 214, 255, .42)'
    ctx.lineWidth = 2
    for (let tick = 156; tick <= 356; tick += 20) {
      const len = tick === 256 ? 11 : 6
      ctx.beginPath()
      ctx.moveTo(tick, 44)
      ctx.lineTo(tick, 44 + len)
      ctx.moveTo(tick, 468)
      ctx.lineTo(tick, 468 - len)
      ctx.moveTo(44, tick)
      ctx.lineTo(44 + len, tick)
      ctx.moveTo(468, tick)
      ctx.lineTo(468 - len, tick)
      ctx.stroke()
    }
  } else if (style === 'rosewood') {
    ctx.strokeStyle = display.outerStroke
    ctx.lineWidth = 7
    ctx.strokeRect(22, 22, 468, 468)
    ctx.strokeStyle = display.innerStroke
    ctx.lineWidth = 3
    ctx.strokeRect(42, 42, 428, 428)
    // 四角典雅回纹拐角
    ctx.strokeStyle = display.outerStroke
    ctx.lineWidth = 3
    const corners: [number, number, number, number][] = [
      [50, 50, 1, 1],
      [462, 50, -1, 1],
      [50, 462, 1, -1],
      [462, 462, -1, -1],
    ]
    corners.forEach(([cx, cy, sx, sy]) => {
      ctx.beginPath()
      ctx.moveTo(cx, cy + sy * 36)
      ctx.lineTo(cx, cy)
      ctx.lineTo(cx + sx * 36, cy)
      ctx.lineTo(cx + sx * 36, cy + sy * 16)
      ctx.lineTo(cx + sx * 16, cy + sy * 16)
      ctx.lineTo(cx + sx * 16, cy + sy * 28)
      ctx.stroke()
    })
  } else if (style === 'anime') {
    // 手绘赛璐璐双描边（墨黑硬边 + 暖奶油细框）
    traceRoundedRect(ctx, 18, 18, 476, 476, 20)
    ctx.strokeStyle = display.outerStroke
    ctx.lineWidth = 10
    ctx.stroke()
    traceRoundedRect(ctx, 36, 36, 440, 440, 14)
    ctx.strokeStyle = display.innerStroke
    ctx.lineWidth = 4
    ctx.stroke()
  } else {
    // 默认墨玉：切角鎏金双线 + 四角菱形微钉
    traceChamferRect(ctx, 22, 22, 468, 468, 22)
    ctx.strokeStyle = display.outerStroke
    ctx.lineWidth = 7
    ctx.stroke()
    traceChamferRect(ctx, 44, 44, 424, 424, 15)
    ctx.strokeStyle = display.innerStroke
    ctx.lineWidth = 3
    ctx.stroke()
    ctx.fillStyle = display.outerStroke
    ;[[66, 66], [446, 66], [66, 446], [446, 446]].forEach(([dx, dy]) => {
      ctx.beginPath()
      ctx.moveTo(dx, dy - 7)
      ctx.lineTo(dx + 7, dy)
      ctx.lineTo(dx, dy + 7)
      ctx.lineTo(dx - 7, dy)
      ctx.closePath()
      ctx.fill()
    })
  }
  ctx.restore()

  // 3. 当前行动方光条
  const activeSeat = props.currentPlayer >= 0 && props.currentPlayer < 4 ? props.currentPlayer : 0
  const edges: readonly [number, number, number, number][] = [
    [130, 468, 382, 468],
    [468, 130, 468, 382],
    [130, 44, 382, 44],
    [44, 130, 44, 382],
  ]
  const [x1, y1, x2, y2] = edges[activeSeat]!
  ctx.save()
  ctx.lineCap = 'round'
  if (style === 'anime') {
    // 赛璐璐硬边高光条（先墨黑描边，再主色填充，再亮边条）
    ctx.strokeStyle = '#1e241f'
    ctx.lineWidth = 20
    ctx.beginPath()
    ctx.moveTo(x1, y1)
    ctx.lineTo(x2, y2)
    ctx.stroke()
    ctx.strokeStyle = display.activeBarColor
    ctx.lineWidth = 13
    ctx.beginPath()
    ctx.moveTo(x1, y1)
    ctx.lineTo(x2, y2)
    ctx.stroke()
    ctx.strokeStyle = 'rgba(255, 245, 224, .75)'
    ctx.lineWidth = 3.5
    ctx.beginPath()
    ctx.moveTo(x1, y1)
    ctx.lineTo(x2, y2)
    ctx.stroke()
  } else {
    ctx.strokeStyle = display.activeBarColor
    ctx.shadowColor = display.activeBarGlow
    ctx.shadowBlur = style === 'llm' ? 24 : 18
    ctx.lineWidth = style === 'llm' ? 12 : 14
    ctx.beginPath()
    ctx.moveTo(x1, y1)
    ctx.lineTo(x2, y2)
    ctx.stroke()
    ctx.shadowBlur = 0
    ctx.strokeStyle = 'rgba(255, 255, 255, .58)'
    ctx.lineWidth = 3.5
    ctx.beginPath()
    ctx.moveTo(x1, y1)
    ctx.lineTo(x2, y2)
    ctx.stroke()
  }
  ctx.restore()

  // 4. 中央剩余牌数内屏
  ctx.save()
  if (style === 'happy' || style === 'anime') {
    traceRoundedRect(ctx, 140, 140, 232, 232, style === 'happy' ? 28 : 16)
  } else if (style === 'llm' || style === 'jade') {
    traceChamferRect(ctx, 140, 140, 232, 232, style === 'llm' ? 22 : 14)
  } else {
    ctx.beginPath()
    ctx.rect(140, 140, 232, 232)
  }
  ctx.fillStyle = display.innerBg
  ctx.fill()
  if (style === 'llm') {
    ctx.save()
    ctx.clip()
    ctx.fillStyle = 'rgba(110, 214, 255, .055)'
    for (let sy = 146; sy < 370; sy += 8) ctx.fillRect(140, sy, 232, 2)
    ctx.restore()
  }
  ctx.strokeStyle = display.innerBorder
  ctx.lineWidth = style === 'anime' ? 4 : 3
  ctx.stroke()

  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = display.countFont
  if (style === 'anime') {
    ctx.lineJoin = 'round'
    ctx.lineWidth = 6
    ctx.strokeStyle = '#1e241f'
    ctx.strokeText(String(props.wallCount), 256, 260)
  } else {
    ctx.shadowColor = display.countGlow
    ctx.shadowBlur = style === 'llm' ? 16 : 10
  }
  ctx.fillStyle = display.countColor
  ctx.fillText(String(props.wallCount), 256, 260)
  ctx.restore()

  // 5. 四向风位文字（当家行动方高亮）
  const winds: readonly { seat: number; x: number; y: number }[] = [
    { seat: 2, x: 256, y: 88 },
    { seat: 1, x: 424, y: 256 },
    { seat: 0, x: 256, y: 424 },
    { seat: 3, x: 88, y: 256 },
  ]
  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = display.windFont
  winds.forEach(({ seat, x, y }) => {
    const isActive = seat === activeSeat
    const text = windForSeat(seat, props.dealerIndex)
    if (style === 'anime') {
      ctx.lineJoin = 'round'
      ctx.lineWidth = 4
      ctx.strokeStyle = '#1e241f'
      ctx.strokeText(text, x, y)
      ctx.shadowBlur = 0
    } else if (isActive) {
      ctx.shadowColor = display.activeBarGlow
      ctx.shadowBlur = 12
    } else {
      ctx.shadowBlur = 0
    }
    ctx.fillStyle = isActive ? display.activeWindColor : display.windColor
    ctx.fillText(text, x, y)
  })
  ctx.restore()
  texture.needsUpdate = true
}

function addStaticMesh(geometry, material, x, y, z) {
  own(geometry)
  const item = new THREE.Mesh(geometry, material)
  item.position.set(x, y, z)
  item.castShadow = theme.staticTableCastShadow !== false
  item.receiveShadow = true
  scene.add(item)
  return item
}

function addTable() {
  const microGrain = !options.animeTable && !options.surfaceTexture && theme.surfaceMicroGrain
    ? makeSurfaceMicroGrainTexture(theme.surfaceMicroGrain.roughnessFloor)
    : null
  const jade = own(tileMaterial({
    ...theme.table.jade,
    ...(microGrain
      ? {
        bumpMap: microGrain,
        bumpScale: theme.surfaceMicroGrain!.bumpScale,
        roughnessMap: microGrain,
      }
      : {}),
    ...(options.surfaceTexture
      ? {
        map: theme.tableGuide
          ? composeSurfaceWithGuide(options.surfaceTexture)
          : options.surfaceTexture,
        color: theme.tableSurfaceTexture?.tint ?? 0xffffff,
      }
      : theme.tableFelt || theme.tableVignette
        ? { map: makeTableSurfaceTexture() }
        : {}),
  }))
  const darkJade = own(tileMaterial({ ...theme.table.darkJade }))
  const gold = own(tileMaterial({ ...theme.table.gold }))
  const goldHighlight = own(tileMaterial({ ...theme.table.goldHighlight }))
  const machine = own(tileMaterial({ ...theme.table.machine }))
  scene.userData.tileSide = trackTileMaterial(own(tileMaterial({
    ...tileEnvironmentParams,
    ...tileAoParams,
    ...theme.tile.side,
    ...(options.animeTable ? { color: 0xc8b7a5 } : {}),
  })))
  scene.userData.faceSide = trackTileMaterial(own(tileMaterial({
    ...tileEnvironmentParams,
    ...tileAoParams,
    ...theme.tile.faceSide,
  })))
  scene.userData.tileBottom = trackTileMaterial(own(tileMaterial({
    ...tileEnvironmentParams,
    ...tileAoParams,
    ...theme.tile.bottom,
    ...(options.animeTable ? { color: 0xc4bba8 } : {}),
  })))
  scene.userData.backMaterial = trackTileMaterial(own(tileMaterial({
    map: makeBackTexture(),
    ...tileEnvironmentParams,
    ...tileAoParams,
    ...theme.tile.back,
  })))
  scene.userData.highlightMaterial = own(new THREE.MeshStandardMaterial({ ...theme.highlight }))
  // 牌体几何由整桌共享，避免每次手牌、牌河更新时重复构建和销毁圆角网格。
  // 绿色牌背层略微内收，白色正面层形成完整外轮廓。
  const tileGeometry = theme.tileGeometry ?? { segments: 6, baseRadius: .07, capRadius: .072 }
  scene.userData.tileBaseGeometry = own(new RoundedBoxGeometry(.68, .22, .94, tileGeometry.segments, tileGeometry.baseRadius))
  scene.userData.tileCapGeometry = own(new RoundedBoxGeometry(.69, .34, .95, tileGeometry.segments, tileGeometry.capRadius))
  if (theme.tileAoIntensity) {
    ;[scene.userData.tileBaseGeometry, scene.userData.tileCapGeometry].forEach((geometry: THREE.BufferGeometry) => {
      const uv = geometry.getAttribute('uv')
      if (uv) geometry.setAttribute('uv1', uv.clone())
    })
  }

  // 墨玉台芯、鎏金托边与双层金线保持原有牌桌尺寸，不影响牌河和副露坐标。
  // 几何正方形：宽 = 深 = 21.8，桌身中心保持在 z=-1.65。
  // 素面主题（plainSurface）：只建桌身 + 台面两层，跳过鎏金托边/金线/饰钉。
  // 带包边的主题：桌身/台面随边框外扩（外移约 1.5 个麻将，避免边框悬空/露底）。
  const hasWideTrim = Boolean(theme.woodTrim || theme.edgeTrim)
  const tableHalf = hasWideTrim ? 12.5 : 10.9
  const surfaceHalf = hasWideTrim ? 11.65 : 10.52
  addStaticMesh(new RoundedBoxGeometry(tableHalf * 2, .54, tableHalf * 2, 3, .18), darkJade, 0, -.37, -1.65)
  addStaticMesh(new RoundedBoxGeometry(surfaceHalf * 2, .18, surfaceHalf * 2, 3, .12), jade, 0, -.02, -1.62)
  if (!theme.plainSurface) {
    addStaticMesh(new RoundedBoxGeometry(21.46, .22, 21.46, 3, .13), gold, 0, -.14, -1.65)

    const railY = .1
    addStaticMesh(new THREE.BoxGeometry(20.55, .075, .105), goldHighlight, 0, railY, -11.87)
    addStaticMesh(new THREE.BoxGeometry(20.55, .075, .105), goldHighlight, 0, railY, 8.57)
    addStaticMesh(new THREE.BoxGeometry(.105, .075, 20.44), goldHighlight, -10.22, railY, -1.65)
    addStaticMesh(new THREE.BoxGeometry(.105, .075, 20.44), goldHighlight, 10.22, railY, -1.65)
    addStaticMesh(new THREE.BoxGeometry(19.96, .05, .045), gold, 0, .105, -11.57)
    addStaticMesh(new THREE.BoxGeometry(19.96, .05, .045), gold, 0, .105, 8.27)
    addStaticMesh(new THREE.BoxGeometry(.045, .05, 19.84), gold, -9.92, .105, -1.65)
    addStaticMesh(new THREE.BoxGeometry(.045, .05, 19.84), gold, 9.92, .105, -1.65)

    const cornerGeometry = own(new THREE.CylinderGeometry(.24, .3, .1, 12))
    ;[[-9.93, -11.59], [9.93, -11.59], [-9.93, 8.29], [9.93, 8.29]].forEach(([x, z]) => {
      const stud = addStaticMesh(cornerGeometry.clone(), goldHighlight, x, .16, z)
      stud.rotation.y = Math.PI / 4
    })
  }

  // 木质包边（woodTrim）：台面四周一圈宽大木纹框，回字形挤出几何一体成型（四角零重叠，避免 z-fighting 闪烁）。
  // 台面 21.04 见方（半宽 10.52）、顶面 y≈.07；桌身半宽 10.9；牌河最远约 ±10.2（框内沿不得内缩越过）。
  // 木框：内沿 10.2（牌河边界）、外沿 11.0，条宽 .8；垂直厚度取半个麻将厚度（.34 × .5 = .17）。
  if (theme.woodTrim) {
    // 顶面：全幅木纹 + 噪点凹凸/光泽不均；立面（内/外/底面）：纯色木料，避免立面 UV 拉伸成塑料感。
    const woodFinish = theme.woodTrimMaterial ?? {}
    const woodDetail = makeWoodDetailTexture()
    const woodTop = own(tileMaterial({
      map: makeWoodTexture(),
      bumpMap: woodDetail,
      bumpScale: .01,
      roughnessMap: woodDetail,
      color: 0xffffff,
      roughness: .45,
      metalness: .05,
      clearcoat: .3,
      clearcoatRoughness: .3,
      ...woodFinish,
    }))
    const woodSide = own(tileMaterial({
      color: theme.woodTrimSideColor ?? 0x6b421f,
      roughness: .5,
      metalness: .05,
      clearcoat: .25,
      clearcoatRoughness: .35,
      ...woodFinish,
    }))
    // 木框保持原有宽度，避免影响共享牌墙空间。
    // 台面/桌身已随之外扩（surfaceHalf 11.65 / tableHalf 12.5），框不悬空、绒布无露底。
    const outer = 24.8
    const inner = 23.2
    // ⚠️ shape 必须建在第一象限（0..24.8）：ExtrudeGeometry 顶面 UV 按 shape 坐标/包围盒生成，
    // 若中心在原点则 UV 为 -0.5..0.5，ClampToEdge 下纹理只剩 1/4 象限 + 边缘拉伸（伪重复）。
    const shape = new THREE.Shape()
    shape.moveTo(0, 0)
    shape.lineTo(outer, 0)
    shape.lineTo(outer, outer)
    shape.lineTo(0, outer)
    shape.closePath()
    const hole = new THREE.Path()
    hole.moveTo(inner, inner)
    hole.lineTo(inner, outer - inner)
    hole.lineTo(outer - inner, outer - inner)
    hole.lineTo(outer - inner, inner)
    hole.closePath()
    shape.holes.push(hole)
    const woodTrimThickness = .34 * .5
    const frameGeometry = own(new THREE.ExtrudeGeometry(shape, { depth: woodTrimThickness, bevelEnabled: false }))
    // ExtrudeGeometry 材质组顺序：[0]=侧面, [1]=顶面, [2]=底面
    // 位置补偿：shape 中心 (12.4,12.4) → 世界 (0, 桌心 z=-1.65)；深度 .16 旋转后 y 0..0.16 → 中心 .08 → pos.y=.06（顶 .22）
    const frame = addStaticMesh(frameGeometry, [woodSide, woodTop, woodSide], -12.4, .05, 10.75)
    frame.rotation.x = -Math.PI / 2 // XY 平面挤出 → 水平放置，挤出方向朝上（顶 .22、底 .05）
  }

  // 非木质主题使用中等宽度的硬质包边：保留边缘层次，但不压过桌面主体。
  if (!theme.woodTrim && theme.edgeTrim) {
    const outerHalf = 12.4
    const innerHalf = outerHalf - (theme.edgeTrimWidth ?? .65)
    const outer = outerHalf * 2
    const inner = outerHalf - innerHalf
    const trimShape = new THREE.Shape()
    trimShape.moveTo(0, 0)
    trimShape.lineTo(outer, 0)
    trimShape.lineTo(outer, outer)
    trimShape.lineTo(0, outer)
    trimShape.closePath()
    const trimHole = new THREE.Path()
    trimHole.moveTo(inner, inner)
    trimHole.lineTo(inner, outer - inner)
    trimHole.lineTo(outer - inner, outer - inner)
    trimHole.lineTo(outer - inner, inner)
    trimHole.closePath()
    trimShape.holes.push(trimHole)
    const trimMaterial = own(tileMaterial({ ...theme.edgeTrim }))
    const trimGeometry = own(new THREE.ExtrudeGeometry(trimShape, { depth: .17, bevelEnabled: false }))
    const trim = addStaticMesh(
      trimGeometry,
      theme.edgeTrimTopMatchesSurface ? [trimMaterial, jade, trimMaterial] : trimMaterial,
      -outerHalf,
      .05,
      -1.65 + outerHalf,
    )
    trim.rotation.x = -Math.PI / 2
  }

  // 包边嵌线与角饰：同时支持红木木框（黄铜金丝内嵌）与硬质包边主题差异化结构。
  if (hasWideTrim && theme.edgeAccent) {
    const accentMaterial = own(tileMaterial(theme.edgeAccentMaterial ?? {
      ...theme.table.goldHighlight,
      color: 0xe2c15f,
      emissive: 0x4b350a,
      emissiveIntensity: .32,
      roughness: .3,
      metalness: .82,
      clearcoat: .26,
      clearcoatRoughness: .24,
    }))
    const accentStyle = theme.edgeAccentStyle ?? (theme.woodTrim ? 'brass-inlay' : 'champagne')
    const addRailSquare = (offset: number, length: number, width: number, height: number, y: number, material: TileMaterial) => {
      addStaticMesh(new THREE.BoxGeometry(length, height, width), material, 0, y, -1.65 - offset)
      addStaticMesh(new THREE.BoxGeometry(length, height, width), material, 0, y, -1.65 + offset)
      addStaticMesh(new THREE.BoxGeometry(width, height, length), material, -offset, y, -1.65)
      addStaticMesh(new THREE.BoxGeometry(width, height, length), material, offset, y, -1.65)
    }

    if (accentStyle === 'double-jade') {
      // 默认墨玉：外细亮金 + 内嵌暗金双层鎏金嵌线 + 四角切角金钉
      const innerMaterial = own(tileMaterial(theme.edgeAccentSecondaryMaterial ?? theme.table.gold))
      addRailSquare(12.1, 24.28, .085, .048, .244, accentMaterial)
      addRailSquare(11.82, 23.7, .05, .034, .237, innerMaterial)
      const studGeometry = own(new THREE.CylinderGeometry(.17, .21, .065, 8))
      ;[[-11.96, -13.61], [11.96, -13.61], [-11.96, 10.31], [11.96, 10.31]].forEach(([x, z]) => {
        const stud = addStaticMesh(studGeometry, accentMaterial, x, .252, z)
        stud.rotation.y = Math.PI / 8
      })
    } else if (accentStyle === 'brass-inlay') {
      // 红木金丝：紧贴木框内沿的精致黄铜金丝内嵌线 + 四角方铜铆件
      addRailSquare(11.82, 23.72, .072, .036, .238, accentMaterial)
      const cornerBrass = own(new THREE.BoxGeometry(.34, .042, .34))
      ;[[-11.82, -13.47], [11.82, -13.47], [-11.82, 10.17], [11.82, 10.17]].forEach(([x, z]) => {
        addStaticMesh(cornerBrass, accentMaterial, x, .241, z)
      })
    } else if (accentStyle === 'tech-glow') {
      // 大模型专属：科技冰蓝光导细线 + 四角节点块
      addRailSquare(11.98, 24.02, .07, .044, .242, accentMaterial)
      const nodeGeometry = own(new THREE.BoxGeometry(.26, .054, .26))
      ;[[-11.98, -13.63], [11.98, -13.63], [-11.98, 10.33], [11.98, 10.33]].forEach(([x, z]) => {
        const node = addStaticMesh(nodeGeometry, accentMaterial, x, .247, z)
        node.rotation.y = Math.PI / 4
      })
    } else if (accentStyle === 'champagne') {
      // 欢乐麻将：圆润明快香槟金嵌条 + 四角圆润金扣
      addRailSquare(11.98, 23.96, .085, .046, .243, accentMaterial)
      const capGeometry = own(new THREE.CylinderGeometry(.16, .18, .058, 16))
      ;[[-11.98, -13.63], [11.98, -13.63], [-11.98, 10.33], [11.98, 10.33]].forEach(([x, z]) => {
        addStaticMesh(capGeometry, accentMaterial, x, .249, z)
      })
    } else {
      // 大模型二次元：保留克制暖香槟细线
      addRailSquare(11.98, 23.1, .09, .05, .245, accentMaterial)
    }
  }

  const machineTop = own(tileMaterial({
    map: makeMachineTexture(),
    ...theme.table.machineTop,
  }))
  const machineBottom = own(tileMaterial({ ...theme.table.machineBottom }))
  const machineScale = theme.machineScale ?? 1
  const machineRelief = theme.machineRelief ?? 1
  addStaticMesh(new RoundedBoxGeometry(3.85 * machineScale, .2 * machineRelief, 3.85 * machineScale, 3, .22), gold, 0, .14, PLAY_AREA_OFFSET_Z)
  addStaticMesh(new RoundedBoxGeometry(3.58 * machineScale, .16 * machineRelief, 3.58 * machineScale, 3, .18), darkJade, 0, .25, PLAY_AREA_OFFSET_Z)
  const machineGeometry = own(new RoundedBoxGeometry(3.35 * machineScale, .28 * machineRelief, 3.35 * machineScale, 3, .16))
  const machineMesh = new THREE.Mesh(machineGeometry, [machine, machine, machineTop, machineBottom, machine, machine])
  machineMesh.position.set(0, .21 + (machineRelief - 1) * .1, PLAY_AREA_OFFSET_Z)
  machineMesh.castShadow = true
  machineMesh.receiveShadow = true
  scene.add(machineMesh)
}

  return {
    addTable,
    updateMachineTexture,
    makeFaceMaterial,
    makeDimmedHorseTile,
    makeGoldGlow,
    makeGoldVerticalGlow,
    getAtlasCapGeometry,
    atlasCellUvFor,
    getAtlasMaterial,
    getJokerAtlasMaterial,
    getWildcardAtlasMaterial,
    getZhongAtlasMaterial,
    forEachFaceMaterial(callback: (material: TileMaterial) => void) {
      faceMaterials.forEach(callback)
    },
    invalidateTileFaces() {
      faceMaterials.clear()
      atlasMaterial = null
      jokerAtlasMaterial = null
      wildcardAtlasMaterial = null
      zhongAtlasMaterial = null
    },
  }
}
