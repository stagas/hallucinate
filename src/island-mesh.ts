import { beachHeight, beachWidth, islandZ, seaLevel, shoreDistance, shoreline } from './island.ts'

// Trace spokes through the actual waterline. Allow extra room along oblique
// spokes so even the sides of coves end on level lawn and in deep blue water.
export function buildIsland() {
  const sides = shoreline.length, sand = 22, shallows = 6
  const vertices = [0, -.02, islandZ, -100], indices: number[] = []
  for (const [x, z] of shoreline) {
    const radius = Math.hypot(x, z - islandZ), dx = x / radius, dz = (z - islandZ) / radius
    function span(direction: number, target: number) {
      let reach = target
      while (reach < radius && direction * shoreDistance(x + dx * reach * direction, z + dz * reach * direction) < target) reach += 2
      return reach
    }
    const land = span(-1, beachWidth + 4)
    const water = span(1, 15)
    for (let j = -sand; j <= shallows; j++) {
      const offset = j < 0 ? land * j / sand : water * j / shallows
      const u = x + dx * offset, v = z + dz * offset
      const d = j === 0 ? 0 : shoreDistance(u, v)
      // Keep the club floor and rugs clear of the lawn even at grazing angles.
      vertices.push(u, beachHeight(d) - .02 * Math.min(1, Math.max(0, -d / beachWidth)), v, d)
    }
    vertices.push(800 * dx, seaLevel, islandZ + 800 * dz, 800)
  }
  const stride = sand + shallows + 2
  for (let i = 0; i < sides; i++) {
    const a = 1 + i * stride, b = 1 + (i + 1) % sides * stride
    indices.push(0, b, a)
    for (let j = 0; j < stride - 1; j++) {
      const u = a + j, v = b + j
      indices.push(u, v, u + 1, v, v + 1, u + 1)
    }
  }
  return { vertices: new Float32Array(vertices), indices: new Uint16Array(indices) }
}
