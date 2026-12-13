import type { VertexWriter } from './character-geometry.ts'
import { addCharacterQuad, addFlatTriangle, characterMaterial, reserveFloats } from './character-geometry.ts'
import type { hats } from './character-style.ts'
import type { Vec3 } from './types.ts'

export type Hat = Exclude<(typeof hats)[number], 'None' | undefined>
type Ring = [height: number, width: number, depth: number, forward?: number, slope?: number, side?: number]

const sides = 12
const angles = Array.from({ length: sides }, (_, index) => index * 2 * Math.PI / sides)

// Profiles are measured from the crown of the head in head widths and depths.
function shell(color: Vec3, rings: Ring[]) {
  const levels = rings.map(([height, width, depth, forward = 0, slope = 0, side = 0]) => ({
    center: [side, height, forward] as Vec3,
    rim: angles.map((angle): Vec3 => {
      const z = Math.cos(angle) * depth
      return [side + Math.sin(angle) * width, height + z * slope, forward + z]
    })
  }))
  const points = levels.flatMap(level => level.rim)
  const bottom = points.push(levels[0].center) - 1
  const top = points.push(levels[levels.length - 1].center) - 1
  const last = (levels.length - 1) * sides
  const faces: ([number, number, number] | [number, number, number, number])[] = []
  for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides
    for (let j = 0; j < last; j += sides) faces.push([j + i, j + next, j + sides + next, j + sides + i])
    faces.push([bottom, next, i], [top, last + i, last + next])
  }
  const offsets = points.map((): number[] => [])
  let count = 0
  for (const [a, b, c, d] of faces) {
    for (const index of d === undefined ? [a, b, c] : [a, b, c, a, c, d]) {
      offsets[index].push(count)
      count += 11
    }
  }
  const templates = [false, true].map(simple => {
    const data = new Float32Array(count)
    const material = characterMaterial(false, simple)
    for (let i = 0; i < count; i += 11) {
      data.set(color, i + 3)
      data[i + 6] = 0.02
      data[i + 7] = material
    }
    return data
  })
  return { color, points, faces, offsets, templates }
}

export const hatMeshes: Record<Hat, ReturnType<typeof shell>[]> = {
  Beanie: [
    // The cuff and lower crown wrap around the corners of the box-shaped head.
    shell([0.38, 0.06, 0.13], [[-0.29, 0.77, 0.78], [-0.13, 0.78, 0.79], [-0.1, 0.77, 0.78]]),
    shell([0.52, 0.09, 0.19], [[-0.12, 0.755, 0.765], [0.14, 0.75, 0.76], [0.32, 0.53, 0.54], [0.44, 0.32, 0.34], [0.47, 0.15, 0.16]])
  ],
  'Baseball cap': [
    shell([0.035, 0.12, 0.26], [[-0.23, 0.62, 0.69, 0.43, -0.14], [-0.17, 0.62, 0.69, 0.43, -0.14]]),
    shell([0.055, 0.21, 0.42], [[-0.25, 0.75, 0.76], [0.09, 0.72, 0.73], [0.27, 0.49, 0.50], [0.34, 0.22, 0.24]])
  ],
  'Bucket hat': [
    shell([0.46, 0.36, 0.23], [[-0.33, 0.96, 1.01], [-0.28, 0.96, 1.01], [-0.08, 0.73, 0.74]]),
    shell([0.61, 0.48, 0.31], [[-0.09, 0.73, 0.74], [0.24, 0.66, 0.68], [0.29, 0.52, 0.54]])
  ],
  Beret: [
    shell([0.2, 0.075, 0.25], [[-0.24, 0.73, 0.74], [-0.04, 0.73, 0.74]]),
    shell(
      [0.36, 0.15, 0.43],
      [[-0.08, 0.71, 0.74], [0.13, 0.88, 0.78, -0.04, -0.04, 0.13], [0.27, 0.78, 0.71, -0.04, -0.04, 0.16], [0.33, 0.46, 0.47, -0.04, -0.04, 0.12]]
    )
  ],
  'Baker boy cap': [
    shell([0.16, 0.105, 0.080], [[-0.21, 0.63, 0.60, 0.39, -0.14], [-0.15, 0.65, 0.61, 0.39, -0.14]]),
    shell([0.29, 0.205, 0.155], [[-0.24, 0.74, 0.75], [-0.08, 0.74, 0.75]]),
    shell([0.40, 0.30, 0.23], [[-0.10, 0.75, 0.77], [0.03, 0.83, 0.83, 0.04, -0.15], [0.19, 0.70, 0.68, 0.02, -0.18], [0.28, 0.15, 0.16, -0.08]])
  ]
}

const transformed: Vec3[] = []

export function addCharacterHat(
  target: VertexWriter,
  hat: Hat,
  crown: Vec3,
  basis: { side: Vec3; up: Vec3; front: Vec3 },
  width: number,
  depth: number,
  localReflection: boolean,
  light: Parameters<typeof addCharacterQuad>[8],
  simple: boolean
) {
  const { side, up, front } = basis
  const material = characterMaterial(false, simple)
  for (const shell of hatMeshes[hat]) {
    const { points, color } = shell
    if (!localReflection) {
      const template = shell.templates[Number(simple)]
      const start = target.length
      reserveFloats(target, template.length)
      const data = target.data
      data.set(template, start)
      const placed = transformed[0] ??= [0, 0, 0]
      for (let i = 0; i < points.length; i++) {
        point(points[i], placed)
        for (const offset of shell.offsets[i]) {
          data[start + offset] = placed[0]
          data[start + offset + 1] = placed[1]
          data[start + offset + 2] = placed[2]
        }
      }
      target.length += template.length
      continue
    }
    for (let i = 0; i < points.length; i++) point(points[i], transformed[i] ??= [0, 0, 0])
    for (const [a, b, c, d] of shell.faces) {
      const p = transformed[a], q = transformed[b], r = transformed[c]
      if (d !== undefined) addCharacterQuad(target, p, q, r, transformed[d], color, 0.02, true, light, material)
      else addFlatTriangle(target, p[0], p[1], p[2], q[0], q[1], q[2], r[0], r[1], r[2], color, 0.02, material)
    }
  }

  function point([x, y, z]: Vec3, into: Vec3) {
    into[0] = crown[0] + side[0] * x * width + up[0] * y * width + front[0] * z * depth
    into[1] = crown[1] + side[1] * x * width + up[1] * y * width + front[1] * z * depth
    into[2] = crown[2] + side[2] * x * width + up[2] * y * width + front[2] * z * depth
  }
}
