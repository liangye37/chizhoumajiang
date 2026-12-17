import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { createShowcaseTrails, SPARK_OPTIONS, TRAIL_OPTIONS, trailBudget } from './showcaseTrails'
import { SHOWCASE_THEME_VISUALS } from './showcaseTypes'

describe('预览台火花与游丝', () => {
  it('三档动作依次增强，移动端减少绘制量', () => {
    for (const { id } of SPARK_OPTIONS) {
      const light = trailBudget('light', id, false)
      const medium = trailBudget('medium', id, false)
      const climax = trailBudget('climax', id, false)
      const mobile = trailBudget('climax', id, true)
      expect(light.sparks).toBeLessThan(medium.sparks)
      expect(medium.sparks).toBeLessThan(climax.sparks)
      expect(light.strands).toBe(0)
      expect(medium.strands).toBeLessThan(climax.strands)
      expect(mobile.strands).toBeLessThan(climax.strands)
      expect(mobile.sparks).toBeLessThan(climax.sparks)
    }
  })

  it('五个主题的九种组合都可恢复到同一帧，结束时无残留', () => {
    const camera = new Vector3(0, 17, 14)
    for (const visual of Object.values(SHOWCASE_THEME_VISUALS)) {
      for (const spark of SPARK_OPTIONS) {
        for (const path of TRAIL_OPTIONS) {
          const effect = createShowcaseTrails('climax', visual, spark.id, path.id, false)
          const { position, fade } = effect.mesh.geometry.attributes
          effect.update(.4, camera)
          expect(fade.array.some(a => a > 0)).toBe(true)
          expect(position.array.every(Number.isFinite)).toBe(true)
          const first = position.array.slice()
          effect.update(.78, camera)
          expect(fade.array.some(a => a > 0)).toBe(true)
          effect.update(.4, camera)
          expect(first.every((v, i) => v === position.array[i])).toBe(true)
          effect.update(1, camera)
          expect(fade.array.every(a => a === 0)).toBe(true)
          effect.dispose()
        }
      }
    }
  })
})
