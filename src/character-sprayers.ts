import { reachArm } from './character-arms.ts'
import { addCharacterBox, characterJetpackMaterial, type VertexWriter } from './character-geometry.ts'
import { lerpVec3, mix, smoothstep } from './math.ts'
import type { SprayHand } from './sprays.ts'
import type { Vec3 } from './types.ts'

const cyan: Vec3 = [.03, .86, .98], blue: Vec3 = [.09, .29, .75], pink: Vec3 = [1, .14, .49]
const plum: Vec3 = [.52, .11, .57], gold: Vec3 = [1, .81, .08], tangerine: Vec3 = [1, .34, .04]
const white: Vec3 = [.95, .99, 1], ink: Vec3 = [.06, .04, .16]
type Piece = { a: Vec3; b: Vec3; width: number; depth: number; color: Vec3; ring?: boolean }

// Build the two palm-sized toys once. Coordinates are in centimetres from
// the centre of the grip, with +Z pointing out of the toy.
function toy(foam: boolean) {
  const pieces: Piece[] = []
  function block(x: number, y: number, z: number, w: number, h: number, d: number, color: Vec3) {
    pieces.push({ a: [x, y - h / 2, z], b: [x, y + h / 2, z], width: w, depth: d, color })
  }
  block(0, 0, 0, 5, 17, 5, foam ? plum : blue)
  block(0, -8, 0, 6, 2, 6, foam ? pink : gold)
  if (foam) {
    block(0, 10, 4, 13, 11, 23, pink)
    block(0, 10, -5, 14, 12, 4, plum)
    block(0, 10, -8, 9, 8, 3, white)
    block(0, 10, 16, 10, 9, 5, plum)
    block(0, 10, 20, 13, 12, 4, white)
    block(0, 10, 22, 8, 7, 1, pink)
    // Rubber duck riding on top.
    block(0, 18, 3, 10, 6, 13, gold)
    block(0, 21, -3, 7, 3, 4, gold)
    block(0, 23, 7, 9, 8, 8, gold)
    block(0, 22, 12, 8, 2, 4, tangerine)
    for (const s of [-1, 1]) {
      block(4.5 * s, 24, 8.5, 1, 2, 2, ink)
      block(5 * s, 18, 3, 2, 4, 7, tangerine)
      block(6.5 * s, 10, 5, 1, 4, 9, white)
    }
    return { pieces, tip: [0, 10, 23] as Vec3 }
  }
  block(0, 10, 5, 13, 12, 21, cyan)
  block(0, 10, -6, 9, 8, 5, blue)
  block(0, 10, -10, 4, 14, 5, gold)
  block(0, 17, 2, 4, 5, 8, blue)
  block(0, 10, 16, 8, 7, 4, blue)
  for (const s of [-1, 1]) {
    block(6.5 * s, 12, 10, 2, 6, 6, white)
    block(7.5 * s, 12, 11, 1, 3, 3, ink)
    block(7 * s, 9, 0, 3, 4, 8, blue)
    block(8 * s, 9, -3, 3, 5, 4, cyan)
  }
  const rim = (i: number): Vec3 => [7 * Math.cos(i * Math.PI / 4), 10 + 7 * Math.sin(i * Math.PI / 4), 20]
  for (let i = 0; i < 8; i++) pieces.push({ a: rim(i), b: rim(i + 1), width: 4, depth: 2.4, color: gold, ring: true })
  return { pieces, tip: [0, 10, 22] as Vec3 }
}

const fish = toy(false), duck = toy(true)
const a: Vec3 = [0, 0, 0], b: Vec3 = [0, 0, 0]
const rimBasis = { side: [0, 0, 0] as Vec3 }
const unlit = (color: Vec3) => color

export function poseSprayArm(
  shoulder: Vec3, elbow: Vec3, wrist: Vec3, across: Vec3, angle: number, foam: boolean, weight: number, time: number
) {
  const side = foam ? 1 : -1
  const dx = Math.sin(angle), dz = Math.cos(angle)
  const bob = side * Math.sin(time * 7)
  // Steer around the torso horizontally. A shoulder twist in a dance
  // should change the elbow bend without lifting the hand above the face.
  const flat = Math.hypot(across[0], across[2])
  const sx = flat > .001 ? across[0] / flat : dz
  const sz = flat > .001 ? across[2] / flat : -dx
  const forward = dz * sx - dx * sz
  const outward = side * (dx * sx + dz * sz)
  const sweep = mix(Math.max(.04, .4 + outward), 1.28, 1 - smoothstep(-.8, .25, forward))
  const reach = .43 + .022 * bob
  const front = Math.cos(sweep) * reach
  const out = side * Math.sin(sweep) * reach
  const goal: Vec3 = [
    sx * out - sz * front,
    -.145 + .035 * bob - .09 * side * across[1],
    sz * out + sx * front
  ]
  const hint: Vec3 = [side * sx * .55, -1, side * sz * .55]
  if (weight === 1) {
    reachArm(shoulder, elbow, wrist, goal, hint)
  } else {
    const e: Vec3 = [...elbow], w: Vec3 = [...wrist]
    reachArm(shoulder, e, w, goal, hint)
    lerpVec3(elbow, e, weight)
    lerpVec3(wrist, w, weight)
  }
}

export function drawSprayer(
  target: VertexWriter, boxes: VertexWriter, start: Vec3, end: Vec3, hand: SprayHand, angle: number, foam: boolean
) {
  const model = foam ? duck : fish
  const dx = Math.sin(angle), dz = Math.cos(angle)
  rimBasis.side[0] = dx
  rimBasis.side[2] = dz
  const scale = hand.weight * .01
  // The hand is the last section of the forearm mesh, beyond the rig wrist.
  const x = end[0] + (start[0] - end[0]) * .105
  const y = end[1] + (start[1] - end[1]) * .105
  const z = end[2] + (start[2] - end[2]) * .105
  function place(p: Vec3, v: Vec3) {
    p[0] = x + (v[0] * dz + v[2] * dx) * scale
    p[1] = y + v[1] * scale
    p[2] = z + (v[2] * dz - v[0] * dx) * scale
  }
  for (const piece of model.pieces) {
    place(a, piece.a)
    place(b, piece.b)
    addCharacterBox(target, boxes, a, b, piece.width * scale, piece.depth * scale, piece.color, 0, angle, false,
      unlit, characterJetpackMaterial, dx, dz, piece.ring ? rimBasis : undefined)
  }
  place(hand.tip, model.tip)
  hand.posed = true
}
