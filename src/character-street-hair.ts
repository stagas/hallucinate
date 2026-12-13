import { hairFit } from './character-parts.ts'
import { add, cross, normalize, scale, subtract } from './math.ts'
import type { HairMesh, Vec3 } from './types.ts'

export type HairMeshPack = 'pants' | 'skirt' | 'modern'

type Cut = {
  name: string
  shape: 'crop' | 'bob' | 'long' | 'fringe' | 'knot' | 'pony' | 'side-pony' | 'sweep' | 'buzz' | 'fade' | 'shaved-bun'
  sweep?: number
  lift?: number
  length?: number
  part?: number
  templeLocks?: boolean
}

const partedPonytail: Cut = { name: 'Centre-part ponytail', shape: 'pony', part: 0, templeLocks: true }
const cuts: Record<HairMeshPack, Cut[]> = {
  pants: [
    { name: 'Side sweep', shape: 'sweep', sweep: 0.80, part: -0.045 },
    { name: 'Brushed back', shape: 'sweep', sweep: -0.25, lift: 0.025 },
    { name: 'Parted waves', shape: 'sweep', sweep: 0.48, part: 0.035, length: 0.035 },
    { name: 'Textured crop', shape: 'crop', lift: -0.012 },
    { name: 'Quiff', shape: 'sweep', sweep: 0.32, lift: 0.063 },
    { name: 'Faux hawk', shape: 'crop', part: 0, lift: 0.048, length: -0.032 }
  ],
  skirt: [
    { name: 'Soft bob', shape: 'bob', sweep: 0.15 },
    { name: 'Shoulder waves', shape: 'long', length: -0.043 },
    { name: 'Long side part', shape: 'long', part: -0.050, sweep: 0.53, length: 0.034 }
  ],
  modern: [
    { name: 'Textured pixie', shape: 'crop', sweep: 0.32, length: 0.018 },
    { name: 'High bun', shape: 'knot', lift: 0.026 },
    { name: 'Middle-part curtains', shape: 'bob', part: 0, length: -0.075 },
    { name: 'Curly fringe', shape: 'fringe', lift: 0.037, length: -0.058 },
    { name: 'Modern mullet', shape: 'crop', length: 0.12 },
    { name: 'Cornrows', shape: 'sweep', sweep: -0.47, lift: -0.035, length: 0.022 },
    { name: 'High bun undercut', shape: 'knot', length: -0.043, lift: 0.017 },
    { name: 'Twisted topknot', shape: 'knot' },
    { name: 'Choppy blond crop', shape: 'crop' },
    { name: 'Tipped bob', shape: 'bob' },
    { name: 'Long layered waves', shape: 'long' },
    { name: 'Fringe bob', shape: 'fringe' },
    { name: 'High ponytail', shape: 'pony' },
    { name: 'Side ponytail', shape: 'side-pony' },
    { name: 'Buzz cut', shape: 'buzz' },
    { name: 'High fade', shape: 'fade' },
    { name: 'Shaved undercut bun', shape: 'shaved-bun' },
    partedPonytail
  ]
}
export const streetHairCuts = [...cuts.pants, ...cuts.skirt, ...cuts.modern]
export const partedPonytailIndex = streetHairCuts.indexOf(partedPonytail) + 1
function isShavedShape(shape: Cut['shape'] | undefined) {
  return shape === 'buzz' || shape === 'fade' || shape === 'shaved-bun'
}

export function hasShavedSides(hairIndex: number) {
  return isShavedShape(streetHairCuts[hairIndex - 1]?.shape)
}

const tau = Math.PI * 2

// The origin is the top of the head box. Positive Z faces the forehead.
export function streetHairMeshes(pack: HairMeshPack, firstIndex: number, coarse = false): HairMesh[] {
  return cuts[pack].map(({ name, shape, sweep: sweepBias, lift = 0, length = 0, part, templeLocks }, cut) => {
    const positions: number[] = [], shading: number[] = []
    const long = shape === 'long', fringe = shape === 'fringe', ponytail = shape === 'pony' || shape === 'side-pony'
    const bob = shape === 'bob' || long || fringe, crop = shape === 'crop'
    const width = bob ? 0.166 : 0.157
    const depth = 0.15
    const corners = 12
    const ring = (radius: number, y: number, center: Vec3, tall = 0) => Array.from({ length: corners }, (_, i): Vec3 => {
      const a = i * tau / corners
      return [center[0] + radius * Math.sin(a), center[1] + y + tall * Math.cos(3 * a), center[2] + radius * Math.cos(a)]
    })
    function face(a: Vec3, b: Vec3, c: Vec3, tone: number, dyed = false) {
      const n = normalize(cross(subtract(b, a), subtract(c, a)))
      for (const point of [a, b, c]) {
        positions.push(...point)
        shading.push(...n, dyed ? -tone : tone)
      }
    }
    function join(upper: Vec3[], lower: Vec3[], tone: number, dyed = false) {
      for (let i = 0; i < upper.length; i++) {
        const j = (i + 1) % upper.length
        face(upper[i], lower[i], lower[j], tone, dyed)
        face(upper[i], lower[j], upper[j], tone, dyed)
      }
    }
    function addKnot(center: Vec3) {
      const knot = [[0.036, 0.089], [0.071, 0.055], [0.078, 0.012], [0.052, -0.052]].map(([r, y]) => ring(r, y, center, 0.006))
      for (let j = 0; j < corners; j++) face(add(center, [0, 0.076, 0]), knot[0][j], knot[0][(j + 1) % corners], 1.04)
      for (let j = 1; j < knot.length; j++) join(knot[j - 1], knot[j], 1.07 - j * 0.045)
    }
    function mesh() {
      // Keep the vertex attributes adjacent for a single upload after transfer.
      const packed = new Float32Array(positions.length + shading.length)
      packed.set(positions)
      packed.set(shading, positions.length)
      return { name, index: firstIndex + cut, localTriangles: packed.subarray(0, positions.length), crownShading: packed.subarray(positions.length) }
    }
    if (isShavedShape(shape)) {
      // Leave a depth gap above the scalp in both the beveled and square head LODs.
      const w = hairFit.width / 2 + 0.007, d = hairFit.depth / 2 + 0.007
      const outline = coarse
        ? [[-1, 1], [0, 1], [1, 1], [1, -1], [0, -1], [-1, -1]]
        : [[-0.80, 1], [0, 1], [0.80, 1], [1, 0.68], [1, -0.68], [0.80, -1], [0, -1], [-0.80, -1], [-1, -0.68], [-1, 0.68]]
      const buzz = shape === 'buzz', bun = shape === 'shaved-bun'
      const height = buzz ? 0.014 : bun ? 0.034 : 0.023
      const top: Vec3 = [0, height, bun ? -0.066 : 0]
      const rim = outline.map(([x, z]): Vec3 => [x * w, 0.009, z * d])
      const hairline = outline.map(([x, z]): Vec3 => {
        const nape = (1 - z) / 2
        const drop = buzz ? 0.047 + 0.085 * nape : 0.027 + 0.036 * nape
        return [x * w, -drop + 0.009 * Math.abs(x) * Math.max(0, z), z * d]
      })
      for (let i = 0; i < rim.length; i++) {
        face(top, rim[i], rim[(i + 1) % rim.length], 0.98 + 0.045 * Math.cos(i * 2.4), buzz)
      }
      const blend = hairline.map(([x, y, z]): Vec3 => [x, y * 0.48, z])
      join(rim, blend, buzz ? 0.94 : 0.89, buzz)
      join(blend, hairline, 1.0, true)
      // Turn the cut edge into the scalp so the hairline stays attached in profile.
      join(hairline, hairline.map(([x, y, z]) => [x * 0.84, y - 0.008, z * 0.84]), 1.0, true)
      if (bun) addKnot([0, 0.060, -0.079])
      return mesh()
    }
    const crown: Vec3 = [part ?? (crop ? -0.035 : -0.02), (bob ? 0.14 : 0.117) + lift, -0.035]
    function contour(a: number, radius: number, y: number): Vec3 {
      const x = Math.sin(a),
        z = Math.cos(a)
      // A rounded-square outline clears the corners of the block head at the temples.
      const fit = radius / (x ** 8 + z ** 8) ** 0.125
      return [x * width * fit, y, z * depth * fit]
    }
    // Keep the centre-part ponytail clear of the head corners through pose and LOD changes.
    const radii = templeLocks ? [0.35, 0.79, 1.03, 1.04] : [0.35, 0.79, 0.97, 0.95]
    const rings = radii.map((r, layer) => Array.from({ length: corners }, (_, i) => {
      const a = i * tau / corners
      const y =
        [bob ? 0.125 : 0.093, bob ? 0.078 : 0.068, 0.014, -0.043 - (long ? 0.26 : bob ? 0.136 : 0.064) * (1 - Math.max(0, Math.cos(a)))][layer]
      const point = contour(a, r, y + (layer < 2 ? lift : 0) + 0.009 * Math.sin(3 * a))
      point[0] += crown[0] * (1 - r)
      point[2] += crown[2] * (1 - r)
      return point
    }))
    for (let i = 0; i < corners; i++) face(crown, rings[0][i], rings[0][(i + 1) % corners], 0.92)
    for (let i = 1; i < rings.length; i++) join(rings[i - 1], rings[i], 0.92 - i * 0.045)

    const count = bob ? 15 : 17
    const tufts = bob || ponytail ? 0 : 9
    for (let i = 0; i < count + tufts; i++) {
      const tuft = i >= count
      const a = tuft ? (i - count + 0.54) * tau / tufts : (i + 0.16) * tau / count
      const variation = Math.sin(2.4 * i)
      const front = Math.max(0, Math.cos(a))
      const sweep = sweepBias === undefined
        ? bob ? 0.23 * Math.sin(a) : crop ? 0.15 + variation * 0.62 : 0.44 + variation * 0.20
        : sweepBias + variation * 0.14
      const endY = (long
        ? -0.37 + front ** 3 * 0.28
        : fringe
        ? (front > 0.72 ? -0.105 : -0.20)
        : bob
        ? -0.207 + front ** 2 * 0.125
        : crop
        ? -0.095 + front * 0.049
        : -0.102 + front * 0.043) + variation * (fringe ? 0.004 : 0.017) - length * (1 - front)
      const flick = crop && i % 3 === 1 ? -1 : 1
      const path = tuft
        ? [
          contour(a - flick * 0.92, 0.23, 0.10),
          contour(a - flick * 0.52, 0.62, 0.125 + variation * 0.012),
          contour(a - flick * 0.30, 0.88, 0.096),
          contour(a - flick * 0.12, 1.06, 0.081 + variation * 0.017),
          contour(a, 1.20 + variation * 0.075, 0.055 + variation * 0.030)
        ]
        : [
          contour(a - sweep * 1.7, 0.31, bob ? 0.125 : 0.091),
          contour(a - sweep, 0.82, 0.075 + variation * 0.013),
          contour(a, crop ? 1.12 : 1.04, 0.015),
          contour(a + sweep * 0.45, crop ? 1.16 : 1.08, endY * 0.48),
          contour(a + sweep * 0.58, 1.09, endY)
        ]
      for (let k = 0; k < 3; k++) path[k][1] += lift * (1 - k / 3)
      const tone = (tuft ? 1.16 : 1.01) + variation * 0.16
      const around: Vec3 = [Math.cos(a), 0, -Math.sin(a)]
      // A triangular lock retains the crest and both silhouette edges at distance.
      const section = coarse ? [[-1, 0.32], [0.08, 1], [1, 0.38]] : [[-1, 0.32], [0.08, 1], [1, 0.38], [0.80, -0.55], [-0.84, -0.63]]
      const strand = path.map((p, k) => {
        const tangent = normalize(subtract(path[Math.min(k + 1, 4)], path[Math.max(0, k - 1)]))
        const lift = normalize(cross(tangent, around))
        const across = normalize(cross(lift, tangent))
        const w = [0.023, 0.044, 0.040, tuft ? 0.029 : 0.025, tuft ? 0.006 : crop ? 0.009 : 0.021][k]
        const thick = [0.014, 0.026, 0.023, 0.019, 0.013][k]
        return section.map(([x, h]) => add(p, add(scale(across, x * w), scale(lift, h * thick))))
      })
      // Strand sections wind around the root-to-tip axis.
      for (let k = 1; k < strand.length; k++) join(strand[k - 1], strand[k], tone, i % 3 !== 1 && k >= (front > 0.35 || i % 2 ? 3 : 4))
      const tip = strand[strand.length - 1]
      for (let j = 1; j < tip.length - 1; j++) face(tip[0], tip[j + 1], tip[j], tone * 0.76, i % 3 !== 1)
    }
    if (shape === 'knot') addKnot([-0.027, 0.122 + lift, -0.060])
    if (templeLocks) {
      for (const side of [-1, 1]) {
        const sections = [
          [0.012, 0.117, -0.025, 0.012],
          [0.069, 0.106, 0.070, 0.025],
          [0.122, 0.067, 0.132, 0.027],
          [0.148, -0.012, 0.157, 0.024],
          [0.144, -0.110, 0.165, 0.018],
          [0.132, -0.185, 0.153, 0.004]
        ].map(([x, y, z, radius]) => ring(radius, y, [side * x, 0, z]))
        for (let i = 1; i < sections.length; i++) join(sections[i - 1], sections[i], 1.08)
      }
    }
    if (ponytail) {
      const side = shape === 'side-pony'
      const tail = [
        ring(0.038, side ? -0.03 : 0.095, [side ? 0.105 : 0, 0, -0.12]),
        ring(0.064, side ? -0.11 : 0.025, [side ? 0.148 : 0.015, 0, -0.17]),
        ring(0.052, side ? -0.24 : -0.13, [side ? 0.165 : 0.032, 0, -0.185]),
        ring(0.024, side ? -0.38 : -0.30, [side ? 0.152 : 0.044, 0, -0.18])
      ]
      for (let j = 1; j < tail.length; j++) join(tail[j - 1], tail[j], 1.03 - j * 0.045)
      const tip: Vec3 = side ? [0.142, -0.412, -0.175] : [0.049, -0.335, -0.177]
      for (let j = 0; j < corners; j++) face(tail[3][j], tip, tail[3][(j + 1) % corners], 0.85)
    }
    return mesh()
  })
}
