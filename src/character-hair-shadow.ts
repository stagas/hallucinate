import { hairFit } from './character-parts.ts'

import { hairShadowSize } from './character-artwork-layout.ts'
export { hairShadowSize } from './character-artwork-layout.ts'

// One channel per head plane, clockwise from the face. The crown is the common
// origin of every groom. Project only geometry on the light-facing side of the receiver.
export function bakeHairShadow(triangles: Float32Array) {
  const size = hairShadowSize
  const coverage = new Uint8Array(size * size * 4)
  const u = new Float64Array(3), v = new Float64Array(3), distance = new Float64Array(3)
  for (let side = 0; side < 4; side++) {
    const lateral = side % 2 ? 2 : 0, normal = 2 - lateral
    const width = side % 2 ? hairFit.depth : hairFit.width
    const radius = (side % 2 ? hairFit.width : hairFit.depth) / 2
    const shear = [-0.48, -0.56, 0.48, 0.56][side]
    const normalSign = side < 2 ? 1 : -1
    const lateralSign = side === 0 || side === 3 ? 1 : -1
    for (let start = 0; start < triangles.length; start += 9) {
      for (let i = 0; i < 3; i++) distance[i] = triangles[start + i * 3 + normal] * normalSign - radius
      if (Math.max(distance[0], distance[1], distance[2]) <= 0) continue
      for (let i = 0; i < 3; i++) {
        const at = start + i * 3
        const d = distance[i]
        const x = triangles[at + lateral] * lateralSign
        u[i] = size * (0.5 + (x - d * shear) / width)
        v[i] = size * (1 + (triangles[at + 1] - d * 0.84) / hairFit.width)
      }
      rasterHairShadow(coverage, size, side, u, v, distance)
    }
  }
  return coverage
}

function rasterHairShadow(coverage: Uint8Array, size: number, side: number, u: Float64Array, v: Float64Array, distance: Float64Array) {
  const ax = u[1] - u[0], ay = v[1] - v[0], bx = u[2] - u[0], by = v[2] - v[0]
  const area = ax * by - ay * bx
  if (area === 0) return
  const left = Math.max(0, Math.ceil(Math.min(u[0], u[1], u[2]) - 0.5)), right = Math.min(size - 1, Math.floor(Math.max(u[0], u[1], u[2]) - 0.5))
  const bottom = Math.max(0, Math.ceil(Math.min(v[0], v[1], v[2]) - 0.5)), top = Math.min(size - 1, Math.floor(Math.max(v[0], v[1], v[2]) - 0.5))
  for (let y = bottom; y <= top; y++) {
    const py = y + 0.5 - v[0]
    const row = y * size * 4 + side
    for (let x = left; x <= right; x++) {
      const pixel = row + x * 4
      // A covered pixel stays covered when another strand overlaps it.
      if (coverage[pixel]) continue
      const px = x + 0.5 - u[0]
      const b = (px * by - py * bx) / area, c = (ax * py - ay * px) / area, a = 1 - b - c
      if (a >= 0 && b >= 0 && c >= 0 && a * distance[0] + b * distance[1] + c * distance[2] > 0) coverage[pixel] = 255
    }
  }
}
