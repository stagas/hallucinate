import { local, placed, world } from './layout.ts'
import type { Point, Vec3 } from './types.ts'

export const rock = { ...placed.rock, radius: 1.53, height: 1.46 }

// Two uneven fracture lines around a broad, gently tilted crown. The rim
// also defines the vertical sides for the player's swept circle.
const rim: Vec3[] = [
  [-1.76, .71, -.22],
  [-1.43, .86, -.96],
  [-.51, 1.06, -1.32],
  [.24, .93, -1.39],
  [1.32, 1.13, -.97],
  [1.64, 1.02, -.34],
  [1.72, .78, .35],
  [1.23, .95, 1.04],
  [.43, 1.17, 1.38],
  [-.71, .98, 1.25],
  [-1.54, .74, .82]
]
const crown: Vec3[] = [
  [-1.18, 1.18, -.31],
  [-.97, 1.24, -.68],
  [-.54, 1.32, -.96],
  [.41, 1.39, -.91],
  [1.06, 1.37, -.69],
  [1.29, 1.32, -.12],
  [1.23, 1.24, .31],
  [.74, 1.38, .82],
  [.19, 1.43, 1.02],
  [-.52, 1.33, .85],
  [-1.01, 1.22, .39]
]
const peak: Vec3 = [.24, rock.height, .15]
export const rockTop: [Vec3, Vec3, Vec3][] = []
export const rockSides: [Vec3, Vec3, Vec3][] = []
const base = rim.map(([x, , z], i): Vec3 => {
  const scale = 1 + .09 * Math.sin(i * 3.7)
  return [x * scale + .11 * z, -.12, z * scale - .09 * x]
})
const outline = rim.map(([x, , z]): Point => world(rock, x, z))
for (let i = 0; i < rim.length; i++) {
  const j = (i + 1) % rim.length
  rockSides.push([base[i], rim[i], base[j]], [base[j], rim[i], rim[j]])
  rockTop.push([rim[i], crown[i], rim[j]], [rim[j], crown[i], crown[j]], [crown[i], peak, crown[j]])
}
export const rockEdges = outline.map((a, i) => ({ a, b: outline[(i + 1) % outline.length], radius: 0 }))
export const rockLip = Math.min(...rim.map(p => p[1]))

// Interpolate the same triangles that are rendered, including the bevel.
// Only support a landing when the centre of the feet crosses the rim.
export function rockFloorAt(x: number, z: number) {
  if (Math.abs(x - rock.x) > 2 || Math.abs(z - rock.z) > 2) return 0
  const [u, v] = local(rock, x, z)
  for (const [a, b, c] of rockTop) {
    const bx = b[0] - a[0], bz = b[2] - a[2], cx = c[0] - a[0], cz = c[2] - a[2]
    const dx = u - a[0], dz = v - a[2]
    const area = cx * bz - cz * bx
    const s = cx * dz - cz * dx, t = bz * dx - bx * dz
    if (s >= -1e-8 && t >= -1e-8 && s + t <= area + 1e-8) return a[1] + ((b[1] - a[1]) * s + (c[1] - a[1]) * t) / area
  }
  return 0
}
