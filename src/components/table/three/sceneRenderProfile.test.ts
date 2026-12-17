import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import {
  DEFAULT_TABLE_SCENE_PROFILE,
  HAPPY_MAHJONG_SCENE_PROFILE,
  LLM_ANIME_SCENE_PROFILE,
  LLM_SCENE_PROFILE,
  ROSEWOOD_SCENE_PROFILE,
  applyDirectionalShadowProfile,
  applyRendererProfile,
  responsiveCameraFov,
  shadowMapSizeForQuality,
  tableCameraPosition,
  tableSceneRenderProfile,
} from './sceneRenderProfile'

describe('五主题 Three.js 渲染配置', () => {
  it('为四套 PBR 主题提供轻长焦机位、独立雾色/光照与 2048 软阴影，llmAnime 保持专属配置', () => {
    expect(tableSceneRenderProfile('jade')).toBe(DEFAULT_TABLE_SCENE_PROFILE)
    expect(tableSceneRenderProfile('unknown')).toBe(DEFAULT_TABLE_SCENE_PROFILE)
    expect(tableSceneRenderProfile('happyMahjong')).toBe(HAPPY_MAHJONG_SCENE_PROFILE)
    expect(tableSceneRenderProfile('rosewood')).toBe(ROSEWOOD_SCENE_PROFILE)
    expect(tableSceneRenderProfile('llm')).toBe(LLM_SCENE_PROFILE)
    expect(tableSceneRenderProfile('llmAnime')).toBe(LLM_ANIME_SCENE_PROFILE)

    const pbrProfiles = [
      DEFAULT_TABLE_SCENE_PROFILE,
      HAPPY_MAHJONG_SCENE_PROFILE,
      ROSEWOOD_SCENE_PROFILE,
      LLM_SCENE_PROFILE,
    ]
    for (const profile of pbrProfiles) {
      expect(profile.camera).toEqual({ fov: 40, positionY: 19.6, positionZ: 13.4, lookAtZ: .1 })
      expect(profile.toneMapping).toBe(THREE.ACESFilmicToneMapping)
      expect(profile.exposure).toBeGreaterThanOrEqual(.94)
      expect(profile.exposure).toBeLessThanOrEqual(1.02)
      expect(profile.hemisphere.intensity).toBeGreaterThanOrEqual(.95)
      expect(profile.hemisphere.intensity).toBeLessThanOrEqual(1.15)
      expect(profile.fog).toBe(true)
      expect(profile.fogColor).toBeTypeOf('number')
      expect(profile.fillLight).toBeDefined()
      expect(profile.shadows.mapType).toBe(THREE.PCFSoftShadowMap)
      expect(profile.shadows.mapSize).toBe(2048)
      expect(profile.shadows.cameraSize).toBe(16.5)
      expect(profile.shadows.far).toBe(45)
      expect(profile.shadows.radius).toBe(2.5)
    }
    expect(new Set(pbrProfiles.map((profile) => profile.fogColor)).size).toBe(pbrProfiles.length)

    expect(LLM_ANIME_SCENE_PROFILE.camera.fov).toBe(40)
    expect(LLM_ANIME_SCENE_PROFILE.camera.positionY).toBeGreaterThan(DEFAULT_TABLE_SCENE_PROFILE.camera.positionY)
    expect(LLM_ANIME_SCENE_PROFILE.camera.positionZ).toBeGreaterThan(DEFAULT_TABLE_SCENE_PROFILE.camera.positionZ)
    expect(LLM_ANIME_SCENE_PROFILE.toneMapping).toBe(THREE.NeutralToneMapping)
    expect(LLM_ANIME_SCENE_PROFILE.exposure).toBe(1)
    expect(LLM_ANIME_SCENE_PROFILE.fog).toBe(false)
    expect(LLM_ANIME_SCENE_PROFILE.areaLights).toHaveLength(2)
    expect(LLM_ANIME_SCENE_PROFILE.shadows.mapSize).toBe(2048)
    expect(LLM_ANIME_SCENE_PROFILE.shadows.mapType).toBe(THREE.VSMShadowMap)
  })

  it('把色彩管理和软阴影应用到 WebGLRenderer', () => {
    const renderer = {
      outputColorSpace: '',
      toneMapping: THREE.NoToneMapping,
      toneMappingExposure: 0,
      shadowMap: { enabled: false, type: THREE.BasicShadowMap },
    }
    applyRendererProfile(renderer as never, LLM_ANIME_SCENE_PROFILE)
    expect(renderer.outputColorSpace).toBe(THREE.SRGBColorSpace)
    expect(renderer.toneMapping).toBe(THREE.NeutralToneMapping)
    expect(renderer.toneMappingExposure).toBe(1)
    expect(renderer.shadowMap).toEqual({ enabled: true, type: THREE.VSMShadowMap })

    applyRendererProfile(renderer as never, ROSEWOOD_SCENE_PROFILE)
    expect(renderer.toneMapping).toBe(THREE.ACESFilmicToneMapping)
    expect(renderer.toneMappingExposure).toBe(.96)
    expect(renderer.shadowMap).toEqual({ enabled: true, type: THREE.PCFSoftShadowMap })
  })

  it('配置主方向光阴影视锥并随质量档位缩放贴图（含移动端 1024→512）', () => {
    const light = new THREE.DirectionalLight()
    applyDirectionalShadowProfile(light, DEFAULT_TABLE_SCENE_PROFILE)
    expect(light.castShadow).toBe(true)
    expect(light.shadow.mapSize.x).toBe(2048)
    expect(light.shadow.camera.left).toBe(-16.5)
    expect(light.shadow.camera.right).toBe(16.5)
    expect(light.shadow.camera.near).toBe(.5)
    expect(light.shadow.camera.far).toBe(45)
    expect(light.shadow.radius).toBe(2.5)
    expect(shadowMapSizeForQuality(DEFAULT_TABLE_SCENE_PROFILE, 1024)).toBe(2048)
    expect(shadowMapSizeForQuality(DEFAULT_TABLE_SCENE_PROFILE, 512)).toBe(1024)

    const mobileProfile = {
      ...DEFAULT_TABLE_SCENE_PROFILE,
      shadows: { ...DEFAULT_TABLE_SCENE_PROFILE.shadows, mapSize: 1024 },
    }
    expect(shadowMapSizeForQuality(mobileProfile, 1024)).toBe(1024)
    expect(shadowMapSizeForQuality(mobileProfile, 512)).toBe(512)

    applyDirectionalShadowProfile(light, LLM_ANIME_SCENE_PROFILE)
    expect(light.shadow.camera.left).toBe(-17.5)
    expect(light.shadow.radius).toBe(4)
    expect(light.shadow.blurSamples).toBe(16)
  })

  it.each([
    DEFAULT_TABLE_SCENE_PROFILE,
    HAPPY_MAHJONG_SCENE_PROFILE,
    ROSEWOOD_SCENE_PROFILE,
    LLM_SCENE_PROFILE,
    LLM_ANIME_SCENE_PROFILE,
  ])('普通摸打保持固定机位，胡牌 shake 结束后精确复原', (profile) => {
    const idle = tableCameraPosition(profile)
    expect(idle).toEqual([0, profile.camera.positionY, profile.camera.positionZ])

    const shaken = tableCameraPosition(profile, .075, -.055)
    expect(shaken).toEqual([.075, profile.camera.positionY, profile.camera.positionZ - .055])

    const restored = tableCameraPosition(profile)
    expect(restored).toEqual(idle)
  })

  it.each([DEFAULT_TABLE_SCENE_PROFILE, LLM_ANIME_SCENE_PROFILE])('平板窄宽比保持 16:9 的水平视野', (profile) => {
    const referenceAspect = 16 / 9
    const tabletAspect = 4 / 3
    const fittedFov = responsiveCameraFov(profile.camera.fov, tabletAspect)
    expect(fittedFov).toBeGreaterThan(profile.camera.fov)
    expect(responsiveCameraFov(profile.camera.fov, referenceAspect)).toBe(profile.camera.fov)
    expect(responsiveCameraFov(profile.camera.fov, 21 / 9)).toBe(profile.camera.fov)

    const baseHorizontalTangent = Math.tan(THREE.MathUtils.degToRad(profile.camera.fov) / 2) * referenceAspect
    const tabletHorizontalTangent = Math.tan(THREE.MathUtils.degToRad(fittedFov) / 2) * tabletAspect
    expect(tabletHorizontalTangent).toBeCloseTo(baseHorizontalTangent, 10)
  })

  it.each([DEFAULT_TABLE_SCENE_PROFILE, LLM_ANIME_SCENE_PROFILE])('任意有效宽高比都连续保持水平视野且宽屏不放大', (profile) => {
    const aspects = [4 / 3, 1.4, 1.5, 1.599, 1.6, 1.777, 16 / 9, 1.999, 2, 2.17, 21 / 9]
    const fitted = aspects.map((aspect) => responsiveCameraFov(profile.camera.fov, aspect))
    for (let index = 1; index < fitted.length; index += 1) {
      expect(fitted[index]).toBeLessThanOrEqual(fitted[index - 1] + 1e-10)
    }
    for (const [index, aspect] of aspects.entries()) {
      const fov = fitted[index]
      if (aspect >= 16 / 9) expect(fov).toBe(profile.camera.fov)
      else {
        const horizontal = Math.tan(THREE.MathUtils.degToRad(fov) / 2) * aspect
        const reference = Math.tan(THREE.MathUtils.degToRad(profile.camera.fov) / 2) * (16 / 9)
        expect(horizontal).toBeCloseTo(reference, 10)
      }
    }
  })
})
