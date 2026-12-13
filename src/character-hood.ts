import type { VertexWriter } from './character-geometry.ts'
import { addCharacterQuad, addFlatTriangle, characterMaterial, reserveFloats } from './character-geometry.ts'
import { cross, mix, normalize, scale, subtract } from './math.ts'
import type { Vec3 } from './types.ts'

type Profile = Vec3[]

// Each half-profile runs from the top center to the bottom center.
function symmetric(half: Profile): Profile {
  return [...half, ...half.slice(1, -1).reverse().map(([side, height, depth]): Vec3 => [-side, height, depth])]
}

const raisedRim = symmetric([
  [0, 1.21, 0.62],
  [0.36, 1.16, 0.62],
  [0.52, 1.04, 0.58],
  [0.58, 0.76, 0.55],
  [0.58, 0.37, 0.49],
  [0.51, 0.035, 0.43],
  [0, -0.10, 0.39]
])
const raisedCrown = symmetric([
  [0, 1.29, -0.08],
  [0.38, 1.24, -0.09],
  [0.57, 1.08, -0.11],
  [0.64, 0.78, -0.13],
  [0.64, 0.37, -0.16],
  [0.57, -0.025, -0.22],
  [0, -0.15, -0.24]
])
const raisedBack = symmetric([
  [0, 1.16, -0.63],
  [0.30, 1.11, -0.69],
  [0.46, 0.94, -0.72],
  [0.54, 0.71, -0.75],
  [0.53, 0.35, -0.70],
  [0.48, -0.04, -0.65],
  [0, -0.12, -0.56]
])
const foldedRim = symmetric([
  [0, 1.05, -0.47],
  [0.18, 1.05, -0.48],
  [0.34, 1.015, -0.56],
  [0.39, 0.97, -0.70],
  [0.32, 0.93, -0.91],
  [0.19, 0.907, -1.02],
  [0, 0.90, -1.05]
])
const foldedCrown = symmetric([
  [0, 0.975, -0.43],
  [0.19, 0.972, -0.46],
  [0.37, 0.95, -0.58],
  [0.39, 0.912, -0.76],
  [0.32, 0.86, -1.03],
  [0.19, 0.826, -1.13],
  [0, 0.819, -1.17]
])
const foldedBack = symmetric([
  [0, 0.89, -0.43],
  [0.17, 0.886, -0.45],
  [0.31, 0.862, -0.54],
  [0.32, 0.824, -0.67],
  [0.25, 0.782, -0.80],
  [0.14, 0.76, -0.89],
  [0, 0.75, -0.94]
])

const raised = {
  rim: raisedRim,
  crown: raisedCrown,
  back: raisedBack,
  lining: raisedRim.map(([x, y, z]): Vec3 => [x * 0.91, mix(0.54, y, 0.86), z - 0.074]),
  backCenter: [0, 0.56, -0.79] as Vec3
}
const folded = {
  rim: foldedRim,
  crown: foldedCrown,
  back: foldedBack,
  lining: foldedRim.map(([x, y, z]): Vec3 => [x * 0.85, y - 0.024, mix(-0.71, z, 0.85)]),
  backCenter: [0, 0.83, -0.65] as Vec3,
  liningCenter: [0, 0.902, -0.73] as Vec3
}

function hoodTemplate({ rim, crown, back, lining, backCenter }: typeof raised, liningCenter?: Vec3) {
  const length = rim.length
  const points = [...rim, ...crown, ...back, ...lining, backCenter]
  if (liningCenter) points.push(liningCenter)
  const faces: { points: number[]; shade: number }[] = []
  const indices: number[] = []
  function face(shade: number, a: number, b: number, c: number, d?: number) {
    const points = d === undefined ? [a, b, c] : [a, b, c, d]
    faces.push({ points, shade })
    for (const index of d === undefined ? points : [a, b, c, a, c, d]) indices.push(index * 4 + shade)
  }
  for (let index = 0; index < length; index++) {
    const next = (index + 1) % length
    face(0, index, next, length + next, length + index)
    face(0, length + index, length + next, 2 * length + next, 2 * length + index)
    face(1, 3 * length + index, 3 * length + next, next, index)
    face(0, 2 * length + index, 2 * length + next, 4 * length)
    if (liningCenter) face(2, 3 * length + next, 3 * length + index, 4 * length + 1)
  }
  return { points, faces, indices: Uint32Array.from(indices), coordinates: Float64Array.from(points.flat()) }
}

export const characterHoodTemplates = [hoodTemplate(folded, folded.liningCenter), hoodTemplate(raised)] as const
const hoodPositions = new Float32Array(Math.max(...characterHoodTemplates.map(template => template.coordinates.length)))
const hoodShades = [1, 0.96, 0.52]
export type BuildCharacterHood = (
  target: VertexWriter,
  up: boolean,
  base: Vec3,
  top: Vec3,
  across: Vec3,
  front: Vec3,
  width: number,
  depth: number,
  color: Vec3,
  material: number
) => void

export function addCharacterHood(
  target: VertexWriter,
  base: Vec3,
  top: Vec3,
  side: Vec3,
  width: number,
  depth: number,
  color: Vec3,
  up: boolean,
  lit: boolean,
  light: (color: Vec3, point: Vec3, normal: Vec3) => Vec3,
  simple: boolean,
  build?: BuildCharacterHood
) {
  const axis = normalize(subtract(top, base))
  const front = normalize(cross(side, axis))
  const across = cross(axis, front)
  const material = characterMaterial(false, simple)
  if (build && !lit) {
    build(target, up, base, top, across, front, width, depth, color, material)
    return
  }
  const template = characterHoodTemplates[Number(up)]
  if (!lit) {
    writeFlatHood(target, template, base, top, across, front, width, depth, color, material)
    return
  }
  const points = template.points.map(point)
  const colors = [color, scale(color, 0.96), scale(color, 0.52)]
  for (const { points: [a, b, c, d], shade } of template.faces) {
    if (d === undefined) {
      const first = points[a], second = points[b], third = points[c]
      addFlatTriangle(
        target,
        first[0],
        first[1],
        first[2],
        second[0],
        second[1],
        second[2],
        third[0],
        third[1],
        third[2],
        colors[shade],
        0.02,
        material
      )
    } else addCharacterQuad(target, points[a], points[b], points[c], points[d], colors[shade], 0.02, lit, light, material)
  }

  function point([x, y, z]: Vec3): Vec3 {
    const acrossDistance = x * width
    const frontDistance = z * depth
    return [
      mix(base[0], top[0], y) + across[0] * acrossDistance + front[0] * frontDistance,
      mix(base[1], top[1], y) + across[1] * acrossDistance + front[1] * frontDistance,
      mix(base[2], top[2], y) + across[2] * acrossDistance + front[2] * frontDistance
    ]
  }
}

function writeFlatHood(
  target: VertexWriter,
  template: ReturnType<typeof hoodTemplate>,
  base: Vec3,
  top: Vec3,
  across: Vec3,
  front: Vec3,
  width: number,
  depth: number,
  color: Vec3,
  material: number
) {
  // All NPC faces share the template's vertex order and three fabric shades.
  const { points, indices } = template
  const positions = hoodPositions
  for (let i = 0; i < points.length; i++) {
    const [x, y, z] = points[i]
    const w = x * width, d = z * depth
    positions[i * 3] = mix(base[0], top[0], y) + across[0] * w + front[0] * d
    positions[i * 3 + 1] = mix(base[1], top[1], y) + across[1] * w + front[1] * d
    positions[i * 3 + 2] = mix(base[2], top[2], y) + across[2] * w + front[2] * d
  }
  reserveFloats(target, indices.length * 11)
  const data = target.data
  let at = target.length
  for (const index of indices) {
    const pos = (index >>> 2) * 3, shade = hoodShades[index & 3]
    data[at++] = positions[pos]
    data[at++] = positions[pos + 1]
    data[at++] = positions[pos + 2]
    data[at++] = color[0] * shade
    data[at++] = color[1] * shade
    data[at++] = color[2] * shade
    data[at++] = 0.02
    data[at++] = material
    data[at++] = 0
    data[at++] = 0
    data[at++] = 0
  }
  target.length = at
}
