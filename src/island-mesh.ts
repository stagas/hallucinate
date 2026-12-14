import { beachRadius, islandSurface, islandZ, shoreRadius } from './island.ts'

// One indexed surface from the lawn to the horizon. Only the curved strip
// of sand needs radial subdivisions. Water writes depth like solid ground
// so the swimmer's limbs pass below the surface without a second pass.
export function buildIsland() {
  const sides = 256, slopes = 18
  const vertices = [0, -.02, islandZ], indices: number[] = []
  for (let ring = 0; ring <= slopes + 1; ring++) {
    const radius = ring > slopes ? 800 : beachRadius + (shoreRadius - beachRadius) * ring / slopes
    // Keep the club floor and rugs clear of the lawn even at grazing angles.
    const y = islandSurface(radius, islandZ) - .02 * Math.max(0, 1 - ring / slopes)
    const start = vertices.length / 3
    for (let i = 0; i < sides; i++) {
      const angle = i * 2 * Math.PI / sides
      vertices.push(radius * Math.sin(angle), y, islandZ + radius * Math.cos(angle))
      const a = start + i, b = start + (i + 1) % sides
      if (ring === 0) indices.push(0, a, b)
      else indices.push(a - sides, a, b, b, b - sides, a - sides)
    }
  }
  return { vertices: new Float32Array(vertices), indices: new Uint16Array(indices) }
}
