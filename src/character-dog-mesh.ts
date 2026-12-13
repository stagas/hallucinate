import { characterSoleHeight } from './character-data.ts'
import { dogPeeDuration, type WalkingDog } from './character-dog.ts'
import { addCharacterBox, type VertexWriter } from './character-geometry.ts'
import { dogColors } from './character-style.ts'
import { mix, smoothstep } from './math.ts'
import type { Vec3 } from './types.ts'

const dark: Vec3 = [0.045, 0.042, 0.038]
const collar: Vec3 = [0.61, 0.13, 0.075]
const leash: Vec3 = [0.32, 0.095, 0.055]
const clasp: Vec3 = [0.68, 0.57, 0.36]
const spray: Vec3 = [0.89, 0.72, 0.24]

export function addWalkingDog(
  vertices: VertexWriter,
  boxes: VertexWriter,
  shadow: VertexWriter | undefined,
  dog: WalkingDog,
  colorIndex: number,
  grip: Vec3 | undefined,
  time: number,
  local: boolean,
  light: (color: Vec3, point: Vec3, normal: Vec3) => Vec3,
  simple = false
) {
  const { position, turn, stride, motion, sniff } = dog
  const { coat, trim } = dogColors[colorIndex]
  const sin = Math.sin(turn), cos = Math.cos(turn)
  const ground = position[1] - characterSoleHeight
  const point = (x: number, y: number, z: number): Vec3 => [position[0] + x * cos + z * sin, ground + y, position[2] - x * sin + z * cos]
  const basis = { side: [cos, 0, -sin] as Vec3 }
  const beam = (a: Vec3, b: Vec3, width: number, depth: number, color: Vec3) =>
    addCharacterBox(vertices, boxes, a, b, width, depth, color, 0, turn, local, light, undefined, sin, cos, basis)
  const bob = Math.abs(Math.sin(stride)) * 0.017 * motion
  const peeTime = dog.mark?.peeTime ?? 0
  const legRaise = smoothstep(0, 0.24, peeTime) * smoothstep(0, 0.22, dogPeeDuration - peeTime)
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, color: Vec3) =>
    beam(point(x, y - h / 2 + bob, z), point(x, y + h / 2 + bob, z), w, d, color)

  box(0, 0.335, -0.055, 0.265, 0.235, 0.57, coat)
  for (const side of [-1, 1]) {
    for (const end of [-1, 1]) {
      const x = side * 0.091, z = end > 0 ? 0.14 : -0.245
      const phase = stride + side * Math.PI / 2 + end * 0.74
      const swing = Math.sin(phase) * 0.13 * motion
      const raise = end < 0 && side > 0 ? legRaise : 0
      const pawX = x + 0.16 * raise
      const pawZ = z + swing - 0.035 * raise
      const lift = Math.max(0, Math.cos(phase)) * 0.082 * motion + 0.22 * raise
      beam(point(pawX, lift + (simple ? 0.006 : 0.038), pawZ), point(x, 0.285 + bob, z), 0.078, 0.085, trim)
      if (!simple) beam(point(pawX, lift + 0.006, pawZ + 0.023), point(pawX, lift + 0.059, pawZ + 0.023), 0.091, 0.12, coat)
    }
  }

  const dip = sniff * (0.98 + 0.10 * Math.sin(time * 12))
  const headSin = Math.sin(dip), headCos = Math.cos(dip)
  const head = (x: number, y: number, z: number) => point(x, 0.40 + bob + y * headCos - z * headSin, 0.17 + y * headSin + z * headCos)
  const headBox = (x: number, y: number, z: number, w: number, h: number, d: number, color: Vec3) =>
    beam(head(x, y - h / 2, z), head(x, y + h / 2, z), w, d, color)
  headBox(0, 0.023, 0.037, 0.158, 0.18, 0.16, coat)
  if (!simple) headBox(0, 0.055, 0.073, 0.181, 0.036, 0.175, collar)
  if (!simple) headBox(0, 0.08, -0.009, 0.042, 0.026, 0.036, clasp)
  headBox(0, 0.126, 0.185, 0.225, 0.195, 0.218, coat)
  headBox(0, 0.048, 0.310, 0.154, 0.105, 0.137, trim)
  if (!simple) headBox(0, 0.067, 0.378, 0.075, 0.052, 0.025, dark)
  for (const side of [-1, 1]) {
    if (!simple) headBox(side * 0.104, 0.125, 0.256, 0.028, 0.031, 0.037, dark)
    headBox(side * 0.104, 0.240, 0.132, 0.066, 0.102, 0.083, trim)
  }

  const wag = Math.sin(time * 6) * mix(0.16, 0.10, motion)
  beam(point(0, 0.388 + bob, -0.31), point(wag, 0.54 + bob, -0.52), 0.071, 0.07, coat)

  if (!simple && legRaise > 0.9) {
    const drop = (t: number) => point(0.10 + 0.47 * t, 0.24 + 0.035 * t - 0.27 * t * t, -0.22 - 0.18 * t)
    const phase = (peeTime * 4) % 1
    for (let i = 0; i < 4; i++) {
      const t = (i + phase) / 4
      beam(drop(t), drop(Math.min(1, t + 0.10)), 0.012, 0.012, spray)
    }
  }

  if (!grip) return
  const clip = head(0, 0.089, -0.009)
  const distance = Math.hypot(clip[0] - grip[0], clip[2] - grip[2])
  const sag = Math.max(0.045, 0.23 - 0.13 * distance)
  let start = grip
  const segments = simple ? 1 : 5
  for (let i = 1; i <= segments; i++) {
    const t = i / segments
    const end: Vec3 = [mix(grip[0], clip[0], t), mix(grip[1], clip[1], t) - 4 * sag * t * (1 - t), mix(grip[2], clip[2], t)]
    addCharacterBox(vertices, boxes, start, end, 0.018, 0.018, leash, 0, turn, local, light)
    start = end
  }
  if (shadow) {
    addCharacterBox(shadow, shadow, point(0, 0.21, -0.05), point(0, 0.45, -0.05), 0.27, 0.60, coat, 0, turn, false, light, undefined, sin, cos, basis)
  }
}
