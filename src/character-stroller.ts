import { characterSoleHeight, strollerHandle, strollerLength } from './character-data.ts'
import type { VertexWriter } from './character-geometry.ts'
import { addCharacterBox, characterFaceMaterial, characterSurfaceMaterial, prepareVertexTemplate } from './character-geometry.ts'
import { addBox, addQuad, addTriangle } from './geometry.ts'
import { scale } from './math.ts'
import type { Vec3, Vertex } from './types.ts'

const fabric: Vec3 = [0.15, 0.36, 0.32]
const piping: Vec3 = [0.25, 0.50, 0.44]
const lining: Vec3 = [0.10, 0.17, 0.16]
const frame: Vec3 = [0.22, 0.25, 0.27]
const rubber: Vec3 = [0.055, 0.057, 0.06]
const rim: Vec3 = [0.43, 0.48, 0.49]
const blanket: Vec3 = [0.93, 0.64, 0.35]
const hat: Vec3 = [0.95, 0.84, 0.67]
const tireRadius = 0.13
const tireWidth = 0.044
const wheelPositions = [0.56, strollerLength - tireRadius]

function strollerMesh() {
  const mesh: Vertex[] = []
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, color: Vec3) => addBox(mesh, x, y, z, w, h, d, color, 0)
  const quad = (a: Vec3, b: Vec3, c: Vec3, d: Vec3, color: Vec3) => addQuad(mesh, a, b, c, d, color, 0)
  const beam = (x: number, y: number, z: number, endY: number, endZ: number, width: number, color: Vec3) => {
    const angle = Math.atan2(endZ - z, endY - y)
    const thickness = width * 0.5
    const dy = -Math.sin(angle) * thickness, dz = Math.cos(angle) * thickness
    for (const side of [-1, 1]) {
      const edge = x + side * thickness
      quad([edge, y - dy, z - dz], [edge, endY - dy, endZ - dz], [edge, endY + dy, endZ + dz], [edge, y + dy, z + dz], color)
      quad(
        [x - thickness, y + side * dy, z + side * dz],
        [x + thickness, y + side * dy, z + side * dz],
        [x + thickness, endY + side * dy, endZ + side * dz],
        [x - thickness, endY + side * dy, endZ + side * dz],
        color
      )
    }
  }

  for (const side of [-1, 1]) {
    const x = side * strollerHandle.width / 2
    beam(x, strollerHandle.height, strollerHandle.forward, 0.51, 0.68, 0.027, frame)
    beam(x, 0.51, 0.68, tireRadius, wheelPositions[1], 0.027, frame)
    beam(x, 0.51, 1.03, tireRadius, wheelPositions[0], 0.027, frame)
  }
  box(0, strollerHandle.height, strollerHandle.forward, strollerHandle.width + 0.04, 0.035, 0.039, rubber)
  for (const z of wheelPositions) box(0, tireRadius, z, 0.54, 0.028, 0.028, frame)
  box(0, 0.31, 0.82, 0.43, 0.10, 0.43, lining)

  const lower: Vec3[] = [[-0.20, 0.48, 0.60], [0.20, 0.48, 0.60], [0.21, 0.48, 1.11], [-0.21, 0.48, 1.11]]
  const upper: Vec3[] = [[-0.25, 0.75, 0.54], [0.25, 0.75, 0.54], [0.25, 0.68, 1.22], [-0.25, 0.68, 1.22]]
  for (let i = 0; i < 4; i++) {
    const next = (i + 1) % 4
    quad(lower[i], lower[next], upper[next], upper[i], fabric)
    const inner = (index: number): Vec3 => [upper[index][0] * 0.90, upper[index][1] - 0.013, (upper[index][2] - 0.88) * 0.91 + 0.88]
    quad(upper[i], upper[next], inner(next), inner(i), piping)
  }
  box(0, 0.63, 0.87, 0.43, 0.07, 0.57, lining)
  box(0, 0.715, 0.99, 0.34, 0.12, 0.35, blanket)
  box(0, 0.784, 0.94, 0.33, 0.026, 0.045, hat)

  // Three cross-sections give the canopy a bowed top and an open front.
  const canopy = (z: number, bottom: number, rise: number, width: number) =>
    Array.from({ length: 9 }, (_, i): Vec3 => {
      const angle = i / 8 * Math.PI
      return [Math.cos(angle) * width, bottom + Math.sin(angle) * rise, z]
    })
  const rear = canopy(0.565, 0.72, 0.10, 0.237)
  const crown = canopy(0.65, 0.73, 0.28, 0.25)
  const opening = canopy(0.81, 0.73, 0.25, 0.251)
  for (let i = 0; i < 8; i++) {
    const next = i + 1
    quad(rear[i], rear[next], crown[next], crown[i], scale(fabric, 0.86))
    quad(crown[i], crown[next], opening[next], opening[i], fabric)
    const lip = (index: number): Vec3 => [opening[index][0] * 0.94, 0.73 + (opening[index][1] - 0.73) * 0.93, 0.82]
    quad(opening[i], opening[next], lip(next), lip(i), piping)
    addTriangle(mesh, [0, 0.72, 0.565], rear[i], rear[next], fabric, 0)
  }
  return mesh
}

function wheelMesh() {
  const mesh: Vertex[] = []
  const rimRadius = tireRadius * 0.72
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6, b = (i + 1) * Math.PI / 6
    const point = (angle: number, radius: number, side: number): Vec3 => [side * tireWidth * 0.5, Math.cos(angle) * radius, Math.sin(angle) * radius]
    addQuad(mesh, point(a, tireRadius, -1), point(b, tireRadius, -1), point(b, tireRadius, 1), point(a, tireRadius, 1), rubber, 0)
    for (const side of [-1, 1]) {
      // Share the hub edge with the sidewall instead of layering near-coplanar faces.
      const first = side > 0 ? a : b, last = side > 0 ? b : a
      const innerFirst = point(first, rimRadius, side), innerLast = point(last, rimRadius, side)
      addQuad(mesh, innerFirst, point(first, tireRadius, side), point(last, tireRadius, side), innerLast, rubber, 0)
      addTriangle(mesh, [side * tireWidth * 0.5, 0, 0], innerFirst, innerLast, i % 2 ? frame : rim, 0)
    }
  }
  return mesh
}

function packMesh(mesh: Vertex[]) {
  // Preserve local coordinates at their original precision until the world-space write.
  const positions = new Float64Array(mesh.length * 3)
  const template = new Float32Array(mesh.length * 11)
  for (let i = 0; i < mesh.length; i++) {
    const [x, y, z, r, g, b, glow] = mesh[i]
    positions.set([x, y, z], i * 3)
    template.set([r, g, b, glow, characterSurfaceMaterial], i * 11 + 3)
  }
  return { positions, template }
}

const stroller = packMesh(strollerMesh())
const wheel = packMesh(wheelMesh())

export function addStroller(target: VertexWriter, shadow: VertexWriter | undefined, position: Vec3, turn: number, distance: number, skin: Vec3) {
  const sin = Math.sin(turn), cos = Math.cos(turn)
  const ground = position[1] - characterSoleHeight
  const roll = distance / tireRadius
  const spin = Math.sin(roll), rollCos = Math.cos(roll)
  appendStrollerMesh(target, stroller, position, ground, sin, cos)
  for (let wheelIndex = 0; wheelIndex < wheelPositions.length; wheelIndex++) {
    const z = wheelPositions[wheelIndex]
    appendStrollerMesh(target, wheel, position, ground, sin, cos, -0.263, tireRadius, z, spin, rollCos)
    appendStrollerMesh(target, wheel, position, ground, sin, cos, 0.263, tireRadius, z, spin, rollCos)
  }

  const point = (height: number, forward: number): Vec3 => [position[0] + forward * sin, ground + height, position[2] + forward * cos]
  const faceBasis = { side: [cos, 0, -sin] as Vec3 }
  const light = unlit
  addCharacterBox(target, target, point(0.75, 0.83), point(0.88, 0.80), 0.157, 0.136, skin, 0.02, turn, true, light, undefined, sin, cos, faceBasis, {
    front: characterFaceMaterial - 1
  })
  addCharacterBox(
    target,
    target,
    point(0.863, 0.803),
    point(0.903, 0.794),
    0.172,
    0.149,
    hat,
    0.02,
    turn,
    true,
    light,
    undefined,
    sin,
    cos,
    faceBasis
  )
  if (shadow) addCharacterBox(shadow, shadow, point(0.48, 0.86), point(0.79, 0.86), 0.53, 0.66, fabric, 0, turn, false, light, undefined, sin, cos)
}

const unlit = (color: Vec3) => color

// Module-level so each stroller draw avoids allocating a closure context.
function appendStrollerMesh(
  target: VertexWriter,
  { positions, template }: typeof stroller,
  position: Vec3,
  ground: number,
  sin: number,
  cos: number,
  side = 0,
  height = 0,
  forward = 0,
  wheelSin = 0,
  wheelCos = 1
) {
  prepareVertexTemplate(target, template, true)
  const data = target.data, start = target.length
  const originX = position[0], originZ = position[2]
  for (let i = 0, index = start, count = positions.length; i < count; i += 3, index += 11) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2]
    const across = x + side
    const ahead = y * wheelSin + z * wheelCos + forward
    data[index] = originX + across * cos + ahead * sin
    data[index + 1] = ground + y * wheelCos - z * wheelSin + height
    data[index + 2] = originZ - across * sin + ahead * cos
  }
  target.length = start + template.length
}
