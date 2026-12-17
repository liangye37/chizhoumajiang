import * as THREE from 'three'
import type { TableThemeName } from '../../../theme/themeIdentity'

export const SPARK_OPTIONS = [
  { id: 'subtle', label: '克制' },
  { id: 'rich', label: '华丽' },
  { id: 'firework', label: '猛烈' },
] as const

export const TRAIL_OPTIONS = [
  { id: 'orbit', label: '水平环绕' },
  { id: 'spiral', label: '螺旋上升' },
  { id: 'converge', label: '交错汇聚' },
] as const

export type SparkStrength = typeof SPARK_OPTIONS[number]['id']
export type TrailPath = typeof TRAIL_OPTIONS[number]['id']
export type TrailMotionTier = 'light' | 'medium' | 'climax'

/** 正式对局启用的火花强度与游丝轨迹：Q4C（猛烈）+ Q5C（交错汇聚）。 */
export const DEFAULT_GAME_SPARK_STRENGTH: SparkStrength = 'firework'
export const DEFAULT_GAME_TRAIL_PATH: TrailPath = 'converge'

export interface TrailVisualInput {
  id: TableThemeName
  sparkHexes: readonly number[]
}

export interface TableFxTrailsOptions {
  strength?: SparkStrength
  path?: TrailPath
  mobile?: boolean
}

export interface TrailBudget {
  sparks: number
  strands: number
  reach: number
}

export interface TableFxTrails {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
  budget: TrailBudget
  update(p: number, cameraPosition: THREE.Vector3): void
  dispose(): void
}

const TAU = Math.PI * 2
const { smoothstep, clamp } = THREE.MathUtils

export function trailBudget(tier: TrailMotionTier, strength: SparkStrength, mobile: boolean): TrailBudget {
  const density = { subtle: 12, rich: 28, firework: 54 }[strength]
  const scale = { light: .24, medium: .55, climax: 1 }[tier]
  return {
    sparks: Math.round(density * scale * (mobile ? .6 : 1)),
    strands: tier === 'light' ? 0 : tier === 'medium' ? 2 : mobile ? 3 : 4,
    reach: { subtle: 2.15, rich: 3.65, firework: 5.15 }[strength] * Math.sqrt(scale),
  }
}

// 每条光带沿运动路径回采，宽度方向朝向相机。整组火花和游丝共用一次绘制。
export function createTableFxTrails(
  tier: TrailMotionTier,
  visual: TrailVisualInput,
  options: TableFxTrailsOptions = {},
): TableFxTrails {
  const strength = options.strength ?? DEFAULT_GAME_SPARK_STRENGTH
  const path = options.path ?? DEFAULT_GAME_TRAIL_PATH
  const mobile = Boolean(options.mobile)
  const budget = trailBudget(tier, strength, mobile)
  const { sparks, strands, reach } = budget
  const sparkSteps = mobile ? 6 : 10
  const strandSteps = mobile ? 28 : 48
  const vertices = 2 * (sparks * (sparkSteps + 1) + strands * (strandSteps + 1))
  const geometry = new THREE.BufferGeometry()
  const positions = new THREE.BufferAttribute(new Float32Array(vertices * 3), 3).setUsage(THREE.DynamicDrawUsage)
  const fade = new THREE.BufferAttribute(new Float32Array(vertices), 1).setUsage(THREE.DynamicDrawUsage)
  const uv = new THREE.BufferAttribute(new Float32Array(vertices * 2), 2)
  const tint = new THREE.BufferAttribute(new Float32Array(vertices * 3), 3)
  const indices: number[] = []
  const palette = (visual.sparkHexes.length ? visual.sparkHexes : [0xfff2c2]).map(hex => new THREE.Color(hex))
  let cursor = 0
  const lines = Array.from({ length: sparks + strands }, (_, index) => {
    const strand = index >= sparks
    const i = strand ? index - sparks : index
    const steps = strand ? strandSteps : sparkSteps
    const start = cursor
    const color = palette[i % palette.length]
    for (let k = 0; k <= steps; k++) {
      const v = cursor
      if (k < steps) indices.push(v, v + 1, v + 2, v + 1, v + 3, v + 2)
      for (const side of [-1, 1]) {
        uv.setXY(cursor, side, k / steps)
        tint.setXYZ(cursor++, color.r, color.g, color.b)
      }
    }
    // 固定种子，切换一项时另一项的轨迹完全一致。
    const seed = (i * .754877666 + .29) % 1
    const angle = strand ? i * TAU / strands : i * 2.399963
    const delay = strand ? .19 + i * .034
      : (tier === 'climax' ? .13 : .045) + (i % 4 === 0 ? .115 : 0) + seed * .052
    const life = strand ? .78 - .024 * i : (tier === 'light' ? .64 : .36) + seed * .18
    const width = strand ? .145 - i * .014 : .056 + .048 * seed
    const radius = reach * (.5 + .5 * ((i * .41421 + .5) % 1))
    return { i, strand, start, steps, angle, seed, delay, life, width, radius }
  })

  geometry.setIndex(indices)
  geometry.setAttribute('position', positions)
  geometry.setAttribute('fade', fade)
  geometry.setAttribute('uv', uv)
  geometry.setAttribute('tint', tint)
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide, forceSinglePass: true, toneMapped: false,
    vertexShader: `
      attribute float fade;
      attribute vec3 tint;
      varying vec2 vUv;
      varying vec4 vTint;
      void main() {
        vUv = uv;
        vTint = vec4(tint, fade);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying vec4 vTint;
      void main() {
        float x = abs(vUv.x);
        float core = 1. - smoothstep(.05, .27, x);
        float tip = smoothstep(.72, .97, vUv.y);
        float glow = pow(max(0., 1. - x), 2.);
        float a = (.68 * glow + .48 * core) * vTint.a;
        gl_FragColor = vec4(mix(vTint.rgb, vec3(1.), core * (.12 + .65 * tip)), min(1., a));
        #include <colorspace_fragment>
      }
    `,
  })
  material.userData.outlineParameters = { visible: false }
  const mesh = new THREE.Mesh(geometry, material)
  mesh.name = `table-fx-trails-${strength}-${path}`
  mesh.frustumCulled = false
  const points = Array.from({ length: strandSteps + 1 }, () => new THREE.Vector3())
  const normal = new THREE.Vector3()
  const view = new THREE.Vector3()
  const scale = tier === 'climax' ? 1 : .68
  const tech = visual.id === 'llm'
  const anime = visual.id === 'llmAnime'

  function sample(line: typeof lines[number], t: number, out: THREE.Vector3) {
    const { i, angle, seed, radius } = line
    if (!line.strand) {
      // 阻力令水平方向减速，纵向先抛起再下落。
      const r = .43 + radius * t * (1.65 - .65 * t)
      const lift = (visual.id === 'rosewood' ? 1.3 : 1) * (1 + seed * 3.7)
      const height = .34 + Math.max(0, lift * t - 3.25 * t * t) * scale
      const bend = tech ? .08 * Math.sin(29 * t + i) : .13 * Math.sin(t * Math.PI)
      out.set(r * Math.cos(angle + bend), height, r * Math.sin(angle + bend))
      return
    }
    const spin = angle + t * TAU * (path === 'orbit' ? 1.32 : 1.67)
    const wobble = visual.id === 'happyMahjong' ? .16 * Math.sin(15 * t + i) : 0
    let r = 1.35 + i * .29 + wobble
    let y = .38 + .12 * i
    if (path === 'spiral') {
      r *= 1 - .96 * smoothstep(t, .23, 1)
      y += (3.85 + .41 * i) * t
    } else if (path === 'converge') {
      r *= 1.42 * (1 - smoothstep(t, .28, 1))
      y += r * (.39 + .38 * Math.sin(spin + angle))
    }
    if (tech) r += .035 * Math.sin(44 * t)
    const a = path === 'converge' && i % 2 ? -spin : spin
    out.set(scale * r * Math.cos(a), scale * y, scale * r * Math.sin(a))
  }

  function update(p: number, cameraPosition: THREE.Vector3) {
    mesh.updateWorldMatrix(true, false)
    mesh.getWorldPosition(view).sub(cameraPosition).negate()
    for (const line of lines) {
      const { steps, start, strand, width, seed } = line
      const age = (p - line.delay) / line.life
      if (age <= 0 || age >= 1) {
        fade.array.fill(0, start, start + 2 * (steps + 1))
        continue
      }
      const tail = strand ? .27 : strength === 'subtle' ? .13 : .21 + seed * .1
      const intensity = smoothstep(age, 0, .09) * (1 - smoothstep(age, strand ? .78 : .48, 1))
      for (let k = 0; k <= steps; k++) {
        sample(line, clamp(age - tail * (1 - k / steps), 0, 1), points[k])
      }
      for (let k = 0; k <= steps; k++) {
        const u = k / steps
        const point = points[k]
        const v = start + k * 2
        const taper = Math.sqrt(u) * (1 - .92 * smoothstep(u, .90, 1))
        normal.subVectors(points[Math.min(steps, k + 1)], points[Math.max(0, k - 1)])
          .cross(view).normalize().multiplyScalar(width * taper * (anime ? 1.24 : 1))
        positions.setXYZ(v, point.x - normal.x, point.y - normal.y, point.z - normal.z)
        positions.setXYZ(v + 1, point.x + normal.x, point.y + normal.y, point.z + normal.z)
        const alpha = intensity * u * (tech && strand && k % 9 === 3 ? .13 : 1)
        fade.setX(v, alpha)
        fade.setX(v + 1, alpha)
      }
    }
    positions.needsUpdate = true
    fade.needsUpdate = true
  }

  return { mesh, budget, update, dispose() { geometry.dispose(); material.dispose() } }
}
