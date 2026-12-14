import { catmullRom, clamp, smoothstep } from './math.ts'
import type { Point, Vec3 } from './types.ts'

export const islandZ = -10
export const beachWidth = 13
export const seaLevel = -2.6
export const wadingDistance = 2
export const wadingDepth = .8
export const swimLimit = 30

// World XZ, ordered from the eastern bluff towards the stage, then around
// the bar and the back of the club. Keep the centre visible from each knot
// so the terrain can be drawn as a fan with a subdivided beach.
const controls: Point[] = [
  [90, -10],
  [84, 3],
  [68, 11],
  [65, 19],
  [73, 36],
  [73, 47],
  [57, 55],
  [48, 69],
  [33, 72],
  [18, 83],
  [2, 84],
  [-16, 77],
  [-31, 78],
  [-48, 90],
  [-63, 86],
  [-71, 68],
  [-82, 54],
  [-79, 35],
  [-68, 19],
  [-71, 8],
  [-81, -6],
  [-78, -21],
  [-59, -35],
  [-53, -47],
  [-59, -68],
  [-54, -85],
  [-31, -95],
  [-13, -110],
  [7, -113],
  [23, -100],
  [40, -94],
  [47, -77],
  [60, -65],
  [61, -51],
  [64, -38],
  [84, -23]
]

// Round tight bends so the inland edge of the sand stays smooth.
const knots = controls.map(([x, z], i): Point => {
  const a = controls[(i + controls.length - 1) % controls.length], b = controls[(i + 1) % controls.length]
  return [(a[0] + 4 * x + b[0]) / 6, (a[1] + 4 * z + b[1]) / 6]
})
const subdivisions = 10
export const shoreline: Point[] = []
for (let i = 0; i < knots.length; i++) {
  const a = knots[(i + knots.length - 1) % knots.length], b = knots[i]
  const c = knots[(i + 1) % knots.length], d = knots[(i + 2) % knots.length]
  for (let j = 0; j < subdivisions; j++) {
    const t = j / subdivisions
    shoreline.push([catmullRom(a[0], b[0], c[0], d[0], t), catmullRom(a[1], b[1], c[1], d[1], t)])
  }
}

const edges = shoreline.map(([x, z], i) => {
  const next = shoreline[(i + 1) % shoreline.length]
  const dx = next[0] - x, dz = next[1] - z
  return { x, z, dx, dz, inverse: 1 / (dx * dx + dz * dz) }
})
// Skip entire arcs when finding the nearest beach. Most gameplay happens
// well inside the lawn where we can skip the search altogether.
const arcs = knots.map((_, i) => {
  const first = i * subdivisions, end = first + subdivisions
  let left = Infinity, right = -Infinity, back = Infinity, front = -Infinity
  for (let j = first; j <= end; j++) {
    const [x, z] = shoreline[j % shoreline.length]
    left = Math.min(left, x)
    right = Math.max(right, x)
    back = Math.min(back, z)
    front = Math.max(front, z)
  }
  return { first, end, left, right, back, front }
})
const closestArc = Math.min(...arcs.map(a => Math.hypot(Math.max(a.left, -a.right, 0), Math.max(a.back - islandZ, islandZ - a.front, 0))))
const inland = closestArc - beachWidth - 5

// Signed metres from the nearest waterline, positive offshore and truncated deep inland.
// The optional outward normal is used for sliding and beach ball physics.
export function shoreDistance(x: number, z: number, normal?: Point) {
  if (x * x + (z - islandZ) ** 2 < inland ** 2) {
    if (normal) normal[0] = normal[1] = 0
    return -beachWidth - 5
  }
  let best = Infinity, nx = 0, nz = 0, side = 1
  for (const arc of arcs) {
    const u = Math.max(0, arc.left - x, x - arc.right), v = Math.max(0, arc.back - z, z - arc.front)
    if (u * u + v * v >= best) continue
    for (let i = arc.first; i < arc.end; i++) {
      const e = edges[i]
      const dx = x - e.x, dz = z - e.z
      const t = clamp((dx * e.dx + dz * e.dz) * e.inverse, 0, 1)
      const a = dx - t * e.dx, b = dz - t * e.dz
      const d = a * a + b * b
      if (d >= best) continue
      if (!d) {
        if (normal) {
          normal[0] = e.dz * Math.sqrt(e.inverse)
          normal[1] = -e.dx * Math.sqrt(e.inverse)
        }
        return 0
      }
      best = d
      side = dx * e.dz - dz * e.dx < 0 ? -1 : 1
      nx = a
      nz = b
    }
  }
  const distance = side * Math.sqrt(best)
  if (normal) {
    normal[0] = nx / distance
    normal[1] = nz / distance
  }
  return distance
}

export function inSea(x: number, z: number) {
  return shoreDistance(x, z) >= 0
}

export function deepWater(x: number, z: number) {
  return shoreDistance(x, z) >= wadingDistance
}

export function beachHeight(distance: number) {
  return distance <= -beachWidth ? 0 : seaLevel * smoothstep(-beachWidth, 0, distance)
}

// Lower the seabed to waist height over the first two metres.
export function islandFloor(x: number, z: number) {
  const d = shoreDistance(x, z)
  return d < 0 ? beachHeight(d) : seaLevel - wadingDepth * smoothstep(0, wadingDistance, d)
}

export function islandSurface(x: number, z: number) {
  return beachHeight(shoreDistance(x, z))
}

const outward: Point = [0, 0]
export function limitToIsland(x: number, z: number): Point {
  const excess = shoreDistance(x, z, outward) - swimLimit
  if (excess <= 0) return [x, z]
  return [x - outward[0] * excess, z - outward[1] * excess]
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
