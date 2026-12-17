import * as THREE from 'three'

export interface TableSceneRenderProfile {
  readonly camera: {
    readonly fov: number
    readonly positionY: number
    readonly positionZ: number
    readonly lookAtZ: number
  }
  readonly toneMapping: THREE.ToneMapping
  readonly exposure: number
  readonly fog: boolean
  readonly fogColor?: number
  readonly hemisphere: {
    readonly skyColor: number
    readonly groundColor: number
    readonly intensity: number
  }
  readonly keyLight: {
    readonly color: number
    readonly intensity: number
    readonly position: readonly [number, number, number]
    readonly targetZ: number
  }
  readonly fillLight?: {
    readonly color: number
    readonly intensity: number
    readonly position: readonly [number, number, number]
  }
  readonly areaLights?: readonly {
    readonly color: number
    readonly intensity: number
    readonly width: number
    readonly height: number
    readonly position: readonly [number, number, number]
    readonly target: readonly [number, number, number]
  }[]
  readonly shadows: {
    readonly mapType: THREE.ShadowMapType
    readonly mapSize: number
    readonly cameraSize: number
    readonly near: number
    readonly far: number
    readonly bias: number
    readonly normalBias: number
    readonly radius: number
    readonly blurSamples: number
  }
  readonly outline?: {
    readonly thickness: number
    readonly color: readonly [number, number, number]
    readonly alpha: number
  }
}

const PBR_SHARED_CAMERA = { fov: 40, positionY: 19.6, positionZ: 13.4, lookAtZ: .1 } as const
const PBR_SHARED_SHADOWS = {
  mapType: THREE.PCFSoftShadowMap,
  mapSize: 2048,
  cameraSize: 16.5,
  near: .5,
  far: 45,
  bias: -.00035,
  normalBias: .02,
  radius: 2.5,
  blurSamples: 8,
} as const

/** 默认墨玉及 4 套 PBR 主题基准配置：轻长焦机位 + 立体明暗光照 + 2048 紧贴软阴影。 */
export const DEFAULT_TABLE_SCENE_PROFILE: TableSceneRenderProfile = {
  camera: PBR_SHARED_CAMERA,
  toneMapping: THREE.ACESFilmicToneMapping,
  exposure: .98,
  fog: true,
  fogColor: 0x04120c,
  hemisphere: { skyColor: 0xf6eed6, groundColor: 0x061812, intensity: 1.02 },
  keyLight: { color: 0xffe8be, intensity: 3.35, position: [-6.5, 16, 8.5], targetZ: -.6 },
  fillLight: { color: 0xd8eadf, intensity: .42, position: [7.5, 9, 6.5] },
  shadows: PBR_SHARED_SHADOWS,
}

export const HAPPY_MAHJONG_SCENE_PROFILE: TableSceneRenderProfile = {
  camera: PBR_SHARED_CAMERA,
  toneMapping: THREE.ACESFilmicToneMapping,
  exposure: 1.02,
  fog: true,
  fogColor: 0x062028,
  hemisphere: { skyColor: 0xfaf7e8, groundColor: 0x0c3440, intensity: 1.12 },
  keyLight: { color: 0xfff0d4, intensity: 3.45, position: [-6.5, 16, 8.5], targetZ: -.6 },
  fillLight: { color: 0xbceaf2, intensity: .48, position: [7.5, 9, 6.5] },
  shadows: PBR_SHARED_SHADOWS,
}

export const ROSEWOOD_SCENE_PROFILE: TableSceneRenderProfile = {
  camera: PBR_SHARED_CAMERA,
  toneMapping: THREE.ACESFilmicToneMapping,
  exposure: .96,
  fog: true,
  fogColor: 0x160704,
  hemisphere: { skyColor: 0xffe7c8, groundColor: 0x240b06, intensity: .98 },
  keyLight: { color: 0xffdfa8, intensity: 3.3, position: [-6.5, 16, 8.5], targetZ: -.6 },
  fillLight: { color: 0xf2c69c, intensity: .42, position: [7.5, 9, 6.5] },
  shadows: PBR_SHARED_SHADOWS,
}

export const LLM_SCENE_PROFILE: TableSceneRenderProfile = {
  camera: PBR_SHARED_CAMERA,
  toneMapping: THREE.ACESFilmicToneMapping,
  exposure: .94,
  fog: true,
  fogColor: 0x040b22,
  hemisphere: { skyColor: 0xe2eeff, groundColor: 0x050e28, intensity: 1.04 },
  keyLight: { color: 0xebf3ff, intensity: 3.25, position: [-6.5, 16, 8.5], targetZ: -.6 },
  fillLight: { color: 0x9cc8ff, intensity: .5, position: [7.5, 9, 6.5] },
  shadows: PBR_SHARED_SHADOWS,
}

/**
 * 大模型二次元主题的 3D 配置（赛璐璐默认走 MeshToonMaterial + 方向性接触阴影；
 * 关闭 animeTable 时仍保留低写实商业 3D、双面积光与 2048 VSM 软阴影回退）。
 */
export const LLM_ANIME_SCENE_PROFILE: TableSceneRenderProfile = {
  camera: { fov: 40, positionY: 20.8, positionZ: 14, lookAtZ: -.2 },
  toneMapping: THREE.NeutralToneMapping,
  exposure: 1,
  fog: false,
  hemisphere: { skyColor: 0xf6f8f6, groundColor: 0x2b3b32, intensity: .65 },
  keyLight: { color: 0xffffff, intensity: .75, position: [-4, 22, 6], targetZ: -1.65 },
  areaLights: [
    {
      color: 0xffffff,
      intensity: 4,
      width: 16,
      height: 10,
      position: [-2, 14, 6],
      target: [0, 0, -1.65],
    },
    {
      color: 0xdde8ff,
      intensity: 1.2,
      width: 10,
      height: 8,
      position: [8, 9, -7],
      target: [0, 0, -1.65],
    },
  ],
  shadows: {
    mapType: THREE.VSMShadowMap,
    mapSize: 2048,
    cameraSize: 17.5,
    near: .5,
    far: 45,
    bias: -.00035,
    normalBias: .018,
    radius: 4,
    blurSamples: 16,
  },
}

const SCENE_PROFILES_BY_THEME: Record<string, TableSceneRenderProfile> = {
  jade: DEFAULT_TABLE_SCENE_PROFILE,
  happyMahjong: HAPPY_MAHJONG_SCENE_PROFILE,
  rosewood: ROSEWOOD_SCENE_PROFILE,
  llm: LLM_SCENE_PROFILE,
  llmAnime: LLM_ANIME_SCENE_PROFILE,
}

export function tableSceneRenderProfile(themeName: string | null | undefined): TableSceneRenderProfile {
  return (themeName && SCENE_PROFILES_BY_THEME[themeName]) || DEFAULT_TABLE_SCENE_PROFILE
}

/**
 * 每帧从主题基准机位重新计算相机坐标，禁止把摸打或胡牌偏移累加到上一帧。
 * 普通对局传入零偏移；胡牌 shake 结束后的下一帧会精确回到 [0, positionY, positionZ]。
 */
export function tableCameraPosition(
  profile: TableSceneRenderProfile,
  shakeX = 0,
  shakeZ = 0,
): readonly [number, number, number] {
  return [shakeX, profile.camera.positionY, profile.camera.positionZ + shakeZ]
}

/**
 * 16:9 及更宽视口保持主题原始纵向 FOV；更窄的平板按实际 aspect 扩大纵向 FOV，
 * 从而保持相同的水平视野。只改变投影矩阵，不改牌山、牌河、中控台或麻将坐标。
 */
export function responsiveCameraFov(baseVerticalFov: number, aspect: number, referenceAspect = 16 / 9): number {
  if (!Number.isFinite(aspect) || aspect <= 0 || aspect >= referenceAspect) return baseVerticalFov
  const baseRadians = THREE.MathUtils.degToRad(baseVerticalFov)
  const fittedRadians = 2 * Math.atan(Math.tan(baseRadians / 2) * referenceAspect / aspect)
  return THREE.MathUtils.radToDeg(fittedRadians)
}

export function applyRendererProfile(
  renderer: Pick<THREE.WebGLRenderer, 'outputColorSpace' | 'toneMapping' | 'toneMappingExposure' | 'shadowMap'>,
  profile: TableSceneRenderProfile,
): void {
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = profile.toneMapping
  renderer.toneMappingExposure = profile.exposure
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = profile.shadows.mapType
}

export function applyDirectionalShadowProfile(
  light: THREE.DirectionalLight,
  profile: TableSceneRenderProfile,
): void {
  const { shadows } = profile
  light.castShadow = true
  light.shadow.mapSize.set(shadows.mapSize, shadows.mapSize)
  light.shadow.bias = shadows.bias
  light.shadow.normalBias = shadows.normalBias
  light.shadow.radius = shadows.radius
  light.shadow.blurSamples = shadows.blurSamples
  light.shadow.camera.near = shadows.near
  light.shadow.camera.far = shadows.far
  light.shadow.camera.left = -shadows.cameraSize
  light.shadow.camera.right = shadows.cameraSize
  light.shadow.camera.top = shadows.cameraSize
  light.shadow.camera.bottom = -shadows.cameraSize
  light.shadow.camera.updateProjectionMatrix()
}

/** 自适应质量以旧主题的 1024 基准缩放；llmAnime 高档保持 2048。 */
export function shadowMapSizeForQuality(profile: TableSceneRenderProfile, baselineSize: number): number {
  return Math.max(512, Math.round(profile.shadows.mapSize * baselineSize / 1024))
}
