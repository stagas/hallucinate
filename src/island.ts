import type { Point, Vec3 } from './types.ts'

// All venue geometry is in metres relative to the club floor. The plateau
// includes both rear corners of the hall and the back of the outdoor stage.
export const islandZ = -10
export const beachRadius = 75
export const shoreRadius = 88
export const seaLevel = -2.6
export const swimRadius = shoreRadius + 2
export const wadingDepth = .8
export const worldLimit = shoreRadius + 30

export function islandDistanceSq(x: number, z: number) {
  return x * x + (z - islandZ) ** 2
}

export function inSea(x: number, z: number) {
  return islandDistanceSq(x, z) >= shoreRadius ** 2
}

export function deepWater(x: number, z: number) {
  return islandDistanceSq(x, z) >= swimRadius ** 2
}

// The seabed slopes down to waist height. Keep the same anchor below the
// swimmer so running into the first stroke and standing up both blend smoothly.
export function islandFloor(x: number, z: number) {
  const d = islandDistanceSq(x, z)
  if (d <= beachRadius ** 2) return 0
  if (d >= swimRadius ** 2) return seaLevel - wadingDepth
  if (d >= shoreRadius ** 2) {
    const t = (Math.sqrt(d) - shoreRadius) / (swimRadius - shoreRadius)
    return seaLevel - wadingDepth * t * t * (3 - 2 * t)
  }
  const t = (Math.sqrt(d) - beachRadius) / (shoreRadius - beachRadius)
  return seaLevel * t * t * (3 - 2 * t)
}

// The mesh, camera and click targets stay on the visible surface.
export function islandSurface(x: number, z: number) {
  return inSea(x, z) ? seaLevel : islandFloor(x, z)
}

export function limitToIsland(x: number, z: number): Point {
  const d = islandDistanceSq(x, z)
  if (d <= worldLimit ** 2) return [x, z]
  const scale = worldLimit / Math.sqrt(d)
  return [x * scale, islandZ + (z - islandZ) * scale]
}

// First hit along a unit ray. Only probe the band between sea and lawn.
// In particular an orbit from the water can hit rising sand even looking up.
export function terrainReach([x, y, z]: Vec3, dx: number, dy: number, dz: number, reach: number, clearance = 0) {
  const start = y - clearance
  if (start >= 0 && start + dy * reach >= 0) return reach
  let t = start > 0 ? -start / dy : 0
  if (dy < 0) reach = Math.min(reach, (seaLevel - start) / dy)
  const endOfBand = dy > 0 ? Math.min(reach, -start / dy) : reach
  const hit = (r: number) => start + r * dy <= islandSurface(x + r * dx, z + r * dz)
  if (hit(t)) return t
  while (t < endOfBand) {
    let end = Math.min(t + .5, endOfBand)
    if (hit(end)) {
      for (let i = 0; i < 10; i++) {
        const mid = (t + end) / 2
        if (hit(mid)) end = mid
        else t = mid
      }
      return t
    }
    t = end
  }
  return reach
}
