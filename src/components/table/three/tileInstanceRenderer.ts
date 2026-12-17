import * as THREE from 'three'
import type { TileType } from '../../../game/core/contracts/types'

interface TileInstanceRendererOptions {
  capacity?: number
  scene: THREE.Scene
  ownDynamic<T>(resource: T): T
  dynamicGroups: THREE.Object3D[]
  getAtlasMaterial(): THREE.Material
  getJokerAtlasMaterial?: () => THREE.Material
  getWildcardAtlasMaterial?: () => THREE.Material
  getZhongAtlasMaterial?: () => THREE.Material
  getAtlasCapGeometry(): THREE.BufferGeometry
  atlasCellUvFor(tile: TileType): { u: number; v: number }
  resolveFace?: (tile: TileType) => { face: TileType; isZhong?: boolean }
  isJoker?: (tile: TileType) => boolean
  isWildcard?: (tile: TileType) => boolean
  /** 二次元接触阴影：传入牌下阴影所在的桌面 Y（如 0.075），为每张牌铺一块柔和贴片阴影。 */
  contactShadowY?: number
}

const TILE_BASE_OFFSET = new THREE.Matrix4().makeTranslation(0, -.06, 0)
const TILE_CAP_OFFSET = new THREE.Matrix4().makeTranslation(0, .13, 0)
const UP_AXIS = new THREE.Vector3(0, 1, 0)
const SHADOW_X_AXIS = new THREE.Vector3()
const SHADOW_YAW_QUAT = new THREE.Quaternion()
export const CONTACT_SHADOW_QUAT = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0))
// 主光在左上（[-4,22,6]），接触阴影应偏向右后（+x、-z），而不是正中心对称的一圈。
export const CONTACT_SHADOW_OFFSET_X = 0.16
export const CONTACT_SHADOW_OFFSET_Z = -0.16

/**
 * 提取牌体在水平桌面（XZ 平面）上的朝向角，构造与左右/上下座位牌体对齐的接触阴影四元数。
 * 通过投影牌体局部 +X 轴（牌宽方向）避免立牌绕 X 旋转 -90° 时的欧拉万向锁。
 */
export function contactShadowQuaternionForTile(
  tileQuaternion: THREE.Quaternion,
  target = new THREE.Quaternion(),
): THREE.Quaternion {
  SHADOW_X_AXIS.set(1, 0, 0).applyQuaternion(tileQuaternion)
  const horizontalLenSq = SHADOW_X_AXIS.x * SHADOW_X_AXIS.x + SHADOW_X_AXIS.z * SHADOW_X_AXIS.z
  const yaw = horizontalLenSq > 1e-6 ? Math.atan2(-SHADOW_X_AXIS.z, SHADOW_X_AXIS.x) : 0
  SHADOW_YAW_QUAT.setFromAxisAngle(UP_AXIS, yaw)
  return target.copy(SHADOW_YAW_QUAT).multiply(CONTACT_SHADOW_QUAT)
}

// 牌下双层软芯接触阴影：鼠尾草暗绿 #1b2920（外晕 0.11 + 核心 0.26），消除纯黑脏灰与牌体发飘感。
export function makeContactShadowTexture() {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  const drawRoundedShadow = (inset: number, radius: number, fillStyle: string, blurPx: number) => {
    const x = inset
    const y = inset
    const w = size - inset * 2
    const h = size - inset * 2
    ctx.save()
    ctx.filter = `blur(${blurPx}px)`
    ctx.fillStyle = fillStyle
    ctx.beginPath()
    ctx.moveTo(x + radius, y)
    ctx.lineTo(x + w - radius, y)
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius)
    ctx.lineTo(x + w, y + h - radius)
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h)
    ctx.lineTo(x + radius, y + h)
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius)
    ctx.lineTo(x, y + radius)
    ctx.quadraticCurveTo(x, y, x + radius, y)
    ctx.closePath()
    ctx.fill()
    ctx.restore()
  }
  drawRoundedShadow(size * .13, size * .11, 'rgba(27, 41, 32, .11)', 12)
  drawRoundedShadow(size * .22, size * .08, 'rgba(27, 41, 32, .26)', 6)
  return new THREE.CanvasTexture(canvas)
}

export function createTileInstanceRenderer(options: TileInstanceRendererOptions) {
  const INSTANCE_CAPACITY = options.capacity ?? 260
  let baseMesh: THREE.InstancedMesh | null = null
  let backCapMesh: THREE.InstancedMesh | null = null
  let atlasCapMesh: THREE.InstancedMesh | null = null
  let jokerAtlasCapMesh: THREE.InstancedMesh | null = null
  let wildcardAtlasCapMesh: THREE.InstancedMesh | null = null
  let zhongAtlasCapMesh: THREE.InstancedMesh | null = null
  let shadowMesh: THREE.InstancedMesh | null = null
  let atlasUvAttribute: THREE.InstancedBufferAttribute | null = null
  let atlasUvData: Float32Array | null = null
  let jokerAtlasUvAttribute: THREE.InstancedBufferAttribute | null = null
  let jokerAtlasUvData: Float32Array | null = null
  let wildcardAtlasUvAttribute: THREE.InstancedBufferAttribute | null = null
  let wildcardAtlasUvData: Float32Array | null = null
  let zhongAtlasUvAttribute: THREE.InstancedBufferAttribute | null = null
  let zhongAtlasUvData: Float32Array | null = null
  let backCapCount = 0
  let atlasCapCount = 0
  let jokerAtlasCapCount = 0
  let wildcardAtlasCapCount = 0
  let zhongAtlasCapCount = 0
  let instanceCount = 0
  const matrix = new THREE.Matrix4()
  const scaleVector = new THREE.Vector3()
  const shadowMatrix = new THREE.Matrix4()
  const shadowPosition = new THREE.Vector3()
  const shadowQuaternion = new THREE.Quaternion()
  const shadowScale = new THREE.Vector3()

  function createCap(topMaterial: THREE.Material, geometry: THREE.BufferGeometry) {
    const cap = options.ownDynamic(new THREE.InstancedMesh(
      geometry,
      [options.scene.userData.tileSide, options.scene.userData.tileSide, topMaterial,
        options.scene.userData.tileBottom, options.scene.userData.tileSide, options.scene.userData.tileSide],
      INSTANCE_CAPACITY,
    ))
    cap.castShadow = true
    cap.receiveShadow = true
    cap.frustumCulled = false
    options.scene.add(cap)
    options.dynamicGroups.push(cap)
    return cap
  }

  function canReuse() {
    return Boolean(
      baseMesh?.parent === options.scene
      && backCapMesh?.parent === options.scene
      && atlasCapMesh?.parent === options.scene
      && jokerAtlasCapMesh?.parent === options.scene
      && wildcardAtlasCapMesh?.parent === options.scene
      && zhongAtlasCapMesh?.parent === options.scene
      && (options.contactShadowY == null || shadowMesh?.parent === options.scene),
    )
  }

  function begin(reuse = false) {
    if (!reuse || !canReuse()) {
      baseMesh = options.ownDynamic(new THREE.InstancedMesh(
        options.scene.userData.tileBaseGeometry,
        [options.scene.userData.faceSide, options.scene.userData.faceSide, options.scene.userData.faceSide,
          options.scene.userData.backMaterial, options.scene.userData.faceSide, options.scene.userData.faceSide],
        INSTANCE_CAPACITY,
      ))
      baseMesh.castShadow = true
      baseMesh.receiveShadow = true
      baseMesh.frustumCulled = false
      options.scene.add(baseMesh)
      options.dynamicGroups.push(baseMesh)
      backCapMesh = createCap(options.scene.userData.tileBottom, options.scene.userData.tileCapGeometry)
      atlasCapMesh = createCap(options.getAtlasMaterial(), options.getAtlasCapGeometry())
      jokerAtlasCapMesh = createCap(
        options.getJokerAtlasMaterial?.() ?? options.getAtlasMaterial(),
        options.ownDynamic(options.getAtlasCapGeometry().clone()),
      )
      wildcardAtlasCapMesh = createCap(
        options.getWildcardAtlasMaterial?.() ?? options.getAtlasMaterial(),
        options.ownDynamic(options.getAtlasCapGeometry().clone()),
      )
      zhongAtlasCapMesh = createCap(
        options.getZhongAtlasMaterial?.() ?? options.getAtlasMaterial(),
        options.ownDynamic(options.getAtlasCapGeometry().clone()),
      )
      if (options.contactShadowY != null) {
        const shadowTexture = options.ownDynamic(makeContactShadowTexture())
        const shadowMaterial = options.ownDynamic(new THREE.MeshBasicMaterial({
          map: shadowTexture,
          transparent: true,
          depthWrite: false,
        }))
        shadowMesh = options.ownDynamic(new THREE.InstancedMesh(
          options.ownDynamic(new THREE.PlaneGeometry(1.15, 1.45)),
          shadowMaterial,
          INSTANCE_CAPACITY,
        ))
        shadowMesh.frustumCulled = false
        shadowMesh.renderOrder = 1
        options.scene.add(shadowMesh)
        options.dynamicGroups.push(shadowMesh)
      }
      atlasUvData = new Float32Array(INSTANCE_CAPACITY * 2)
      atlasUvAttribute = new THREE.InstancedBufferAttribute(atlasUvData, 2)
      atlasCapMesh.geometry.setAttribute('aUvOffset', atlasUvAttribute)
      jokerAtlasUvData = new Float32Array(INSTANCE_CAPACITY * 2)
      jokerAtlasUvAttribute = new THREE.InstancedBufferAttribute(jokerAtlasUvData, 2)
      jokerAtlasCapMesh.geometry.setAttribute('aUvOffset', jokerAtlasUvAttribute)
      wildcardAtlasUvData = new Float32Array(INSTANCE_CAPACITY * 2)
      wildcardAtlasUvAttribute = new THREE.InstancedBufferAttribute(wildcardAtlasUvData, 2)
      wildcardAtlasCapMesh.geometry.setAttribute('aUvOffset', wildcardAtlasUvAttribute)
      zhongAtlasUvData = new Float32Array(INSTANCE_CAPACITY * 2)
      zhongAtlasUvAttribute = new THREE.InstancedBufferAttribute(zhongAtlasUvData, 2)
      zhongAtlasCapMesh.geometry.setAttribute('aUvOffset', zhongAtlasUvAttribute)
    }
    backCapCount = 0
    atlasCapCount = 0
    jokerAtlasCapCount = 0
    wildcardAtlasCapCount = 0
    zhongAtlasCapCount = 0
    instanceCount = 0
  }

  function set(baseIndex: number, capMesh: THREE.InstancedMesh, capIndex: number, position: THREE.Vector3, quaternion: THREE.Quaternion, scale: number) {
    scaleVector.setScalar(scale)
    matrix.compose(position, quaternion, scaleVector)
    baseMesh!.setMatrixAt(baseIndex, matrix.multiply(TILE_BASE_OFFSET))
    matrix.compose(position, quaternion, scaleVector)
    capMesh.setMatrixAt(capIndex, matrix.multiply(TILE_CAP_OFFSET))
    // setMatrixAt only mutates the CPU-side buffer. Mark both attributes dirty so
    // deal/discard/meld tween matrices are uploaded on the next render frame.
    baseMesh!.instanceMatrix.needsUpdate = true
    capMesh.instanceMatrix.needsUpdate = true
    if (shadowMesh && options.contactShadowY != null) {
      shadowPosition.set(position.x + CONTACT_SHADOW_OFFSET_X, options.contactShadowY, position.z + CONTACT_SHADOW_OFFSET_Z)
      contactShadowQuaternionForTile(quaternion, shadowQuaternion)
      shadowScale.setScalar(scale)
      shadowMatrix.compose(shadowPosition, shadowQuaternion, shadowScale)
      shadowMesh.setMatrixAt(baseIndex, shadowMatrix)
      shadowMesh.instanceMatrix.needsUpdate = true
    }
  }

  function add(position: THREE.Vector3, quaternion: THREE.Quaternion, face: TileType | null, scale = 1, initialPosition: THREE.Vector3 | null = null, initialScale: number | null = null) {
    if (instanceCount >= INSTANCE_CAPACITY) throw new Error('Tile instance capacity exceeded')
    const baseIndex = instanceCount++
    const resolved = face ? (options.resolveFace?.(face) ?? { face, isZhong: false }) : null
    const shownFace = resolved?.face ?? null
    const zhong = Boolean(resolved?.isZhong)
    const joker = Boolean(face && !zhong && options.isJoker?.(face))
    const wildcard = Boolean(face && !zhong && !joker && options.isWildcard?.(face))
    const capMesh = !shownFace ? backCapMesh!
      : zhong ? zhongAtlasCapMesh!
        : joker ? jokerAtlasCapMesh!
          : wildcard ? wildcardAtlasCapMesh!
            : atlasCapMesh!
    const capIndex = !shownFace ? backCapCount++
      : zhong ? zhongAtlasCapCount++
        : joker ? jokerAtlasCapCount++
          : wildcard ? wildcardAtlasCapCount++
            : atlasCapCount++
    if (shownFace) {
      const uv = options.atlasCellUvFor(shownFace)
      const uvData = zhong ? zhongAtlasUvData!
        : joker ? jokerAtlasUvData!
          : wildcard ? wildcardAtlasUvData!
            : atlasUvData!
      uvData[capIndex * 2] = uv.u
      uvData[capIndex * 2 + 1] = uv.v
    }
    set(baseIndex, capMesh, capIndex, initialPosition ?? position, quaternion, initialScale ?? scale)
    return { baseIndex, capMesh, capIndex }
  }

  function finish() {
    baseMesh!.count = instanceCount
    backCapMesh!.count = backCapCount
    atlasCapMesh!.count = atlasCapCount
    jokerAtlasCapMesh!.count = jokerAtlasCapCount
    wildcardAtlasCapMesh!.count = wildcardAtlasCapCount
    zhongAtlasCapMesh!.count = zhongAtlasCapCount
    if (shadowMesh) shadowMesh.count = instanceCount
    baseMesh!.instanceMatrix.needsUpdate = true
    backCapMesh!.instanceMatrix.needsUpdate = true
    atlasCapMesh!.instanceMatrix.needsUpdate = true
    jokerAtlasCapMesh!.instanceMatrix.needsUpdate = true
    wildcardAtlasCapMesh!.instanceMatrix.needsUpdate = true
    zhongAtlasCapMesh!.instanceMatrix.needsUpdate = true
    if (shadowMesh) shadowMesh.instanceMatrix.needsUpdate = true
    if (atlasUvAttribute) atlasUvAttribute.needsUpdate = true
    if (jokerAtlasUvAttribute) jokerAtlasUvAttribute.needsUpdate = true
    if (wildcardAtlasUvAttribute) wildcardAtlasUvAttribute.needsUpdate = true
    if (zhongAtlasUvAttribute) zhongAtlasUvAttribute.needsUpdate = true
  }

  return { begin, canReuse, add, set, finish }
}

export type TileInstanceRenderer = ReturnType<typeof createTileInstanceRenderer>
