import type { Point, Vec3 } from './types.ts'

// Berghain's front facade is the local X axis. The dance floor is at Y = 0.
// Dimensions from Berlin way/25649554, with the 0.6 m ceiling inset.
const width = 37.86, depth = 76.5, height = 22.7
export const doorX = width * .04
export const hall = {
  door: [doorX, 0] as Point,
  normal: [0, 1] as Point,
  doorWidth: 4.2,
  doorHeight: 2.98 - .15,
  local: (x: number, z: number): Point => [x, z],
  width,
  depth,
  height,
  floor: 0,
  stage: -depth + 5.6,
  stageWidth: width * 0.76,
  stageDepth: 6.6,
  point: (x: number, y: number, z: number): Vec3 => [x, y, z]
}
export type BerghainHall = typeof hall
export const clubLightColumns = [-0.36, -0.18, 0, 0.18, 0.36]
export const clubMirrorRadius = 0.95
export const clubMirrorDrop = 5.8
export const clubMirrorDepth = 0.59
export const mirrorCenter: Vec3 = [0, hall.height - clubMirrorDrop, -hall.depth * clubMirrorDepth]
export const clubFirstLight = 5.5
export const clubLightSpacing = 7.2

export function clubLightRows(stage: number) {
  return Math.ceil((1 - clubFirstLight - stage) / clubLightSpacing)
}

export function clubLights(hall: BerghainHall) {
  const lights = []
  for (let row = 0; row < clubLightRows(hall.stage); row++) {
    for (const ratio of clubLightColumns) {
      const z = -clubFirstLight - row * clubLightSpacing
      const x = ratio * hall.width
      lights.push({ x, z, top: hall.point(x, hall.height - 3.1, z) })
    }
  }
  return lights
}

type ClubScreen = { half: number; bottom: number; top: number; z: number; corners: [Vec3, Vec3, Vec3, Vec3] }
const clubScreens = new WeakMap<BerghainHall, ClubScreen>()

export function clubScreen(hall: BerghainHall) {
  const cached = clubScreens.get(hall)
  if (cached) return cached
  const half = Math.min(10.5, hall.width * 0.30), bottom = 4.8, top = bottom + half * 2 * 9 / 16
  const z = hall.stage - 2.45
  const screen: ClubScreen = {
    half,
    bottom,
    top,
    z,
    corners: [hall.point(-half, bottom, z), hall.point(half, bottom, z), hall.point(half, top, z), hall.point(-half, top, z)]
  }
  clubScreens.set(hall, screen)
  return screen
}
