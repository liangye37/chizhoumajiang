import type { ShowcaseThemeVisual, ShowcaseTier } from './showcaseTypes'
import {
  createTableFxTrails,
  SPARK_OPTIONS,
  TRAIL_OPTIONS,
  trailBudget,
  type SparkStrength,
  type TrailPath,
} from '../../table/three/tableFxTrails'

export { SPARK_OPTIONS, TRAIL_OPTIONS, trailBudget, type SparkStrength, type TrailPath }

type MotionTier = Extract<ShowcaseTier, 'light' | 'medium' | 'climax'>

export function createShowcaseTrails(
  tier: MotionTier,
  visual: ShowcaseThemeVisual,
  strength: SparkStrength,
  path: TrailPath,
  mobile: boolean,
) {
  return createTableFxTrails(tier, visual, { strength, path, mobile })
}
