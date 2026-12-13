import { mix } from './math.ts'

export const torsoStart = -0.06
export const torsoEnd = 1.02
export const skirtWaistRise = 0.04

export function torsoHemFloor(torsoLength: number, skirt: boolean) {
  const hem = skirt ? skirtWaistRise + 0.001 : -0.008
  return -torsoStart / (torsoEnd - torsoStart) + hem / torsoLength
}
export const miniThighStart = 0.48
export const miniThighShadowEnd = 0.76

export type BodyRing = [height: number, width: number, depth: number, x?: number, z?: number]

export function torsoWidthScale(female: boolean) {
  return female ? 0.88 : 1
}

export function torsoRings(female: boolean, hem = -0.035): BodyRing[] {
  return [
    [hem, female ? 0.82 : 0.96, 0.94],
    [hem + 0.04, female ? 0.845 : 0.99, 0.98],
    [0.35, female ? 0.88 : 0.92, 0.97],
    [0.82, female ? 1.075 : 1.055, 1.02],
    [0.95, female ? 1.04 : 1.025, 0.97],
    [1, 0.91, 0.88]
  ]
}

export function bodySection(rings: BodyRing[], height: number) {
  for (let i = 1; i < rings.length; i++) {
    const [low, width, depth] = rings[i - 1]
    const [high, nextWidth, nextDepth] = rings[i]
    if (height <= high) {
      const t = Math.max(0, (height - low) / (high - low))
      return { width: mix(width, nextWidth, t), depth: mix(depth, nextDepth, t) }
    }
  }
  const [, width, depth] = rings[rings.length - 1]
  return { width, depth }
}

export function thighRings(): BodyRing[] {
  return [[0, 0.89, 0.91], [0.54, 0.92, 0.92], [1.035, 0.82, 0.84]]
}

export function fittedBodyRing(rings: BodyRing[], height: number, widthEase = 0, depthEase = 0): BodyRing {
  const section = bodySection(rings, height)
  return [height, section.width + widthEase, section.depth + depthEase]
}
