import { local, orientedBox, placed, world } from './layout.ts'
import type { SwingDoorRoom } from './swing-doors.ts'
import type { Vec3 } from './types.ts'

// The open porch faces the garden (+Z). All fixtures, solids and the worker
// mesh use this same frame. As in Berlin, each stall is 2.15 by 3.15 m.
export const washroom = { ...placed.wc, floor: .09, half: 5.05, depth: 3.9, opening: 1.85, ceiling: 3.12 }
const { c, s, floor, half, depth, opening, ceiling } = washroom
export const stallWidth = 2.15, stallFront = -depth + 3.15, doorWidth = 1.48
export const bowlZ = -depth + .525, sinkX = half - .53, sinkZ = 1.56
export const sink = { rim: 1.0075, spout: 1.17, reach: .44, duration: 3 }

export const stalls = Array.from({ length: 4 }, (_, index) => {
  const u = (index - 1.5) * stallWidth
  const [cx, cz] = world(washroom, u, bowlZ)
  const doorU = u + stallWidth / 2 - .12 - doorWidth / 2
  const [dx, dz] = world(washroom, doorU, stallFront)
  const pivot = { ...placed.wc, x: dx, z: dz }
  const room: SwingDoorRoom = {
    door: [dx, dz],
    normal: [s, c],
    floor,
    leafZ: 0,
    doorWidth,
    doorHeight: 2.12,
    local: (x, z) => local(pivot, x, z),
    point: (x, y, z) => [dx + c * x + s * z, floor + y, dz - s * x + c * z]
  }
  return {
    kind: 'toilet' as const,
    duration: 2.2,
    index,
    room,
    u, doorU,
    outlet: [cx, floor + .405, cz] as Vec3,
    seat: [cx, floor + .49, cz] as Vec3,
    beside: { x: cx + s * .93, z: cz + c * .93 }
  }
})
export const taps = [-1, 0, 1].map((n, i) => {
  const v = sinkZ + n * .98
  const [x, z] = world(washroom, sinkX, v)
  return {
    kind: 'tap' as const,
    duration: sink.duration,
    index: stalls.length + i,
    v,
    outlet: [x, floor + .92, z] as Vec3,
    beside: { x: x - c * sink.reach, z: z + s * sink.reach }
  }
})
export const fixtures = [...stalls, ...taps]
export type Fixture = typeof fixtures[number]
export type Stall = typeof stalls[number]

export function inWashroom(px: number, pz: number, pad = 0) {
  const x = px - washroom.x, z = pz - washroom.z
  return Math.abs(x * c - z * s) <= half + pad && Math.abs(x * s + z * c) <= depth + pad
}

export function stallAt(px: number, pz: number) {
  const [u, v] = local(washroom, px, pz)
  if (v >= stallFront || v <= -depth) return
  return stalls[Math.floor(u / stallWidth + 2)]
}

export function nearbyFixture([px, y, pz]: Vec3): Fixture | undefined {
  if (Math.abs(y - floor) > .55 || !inWashroom(px, pz)) return
  const stall = stallAt(px, pz)
  if (stall && Math.hypot(px - stall.outlet[0], pz - stall.outlet[2]) <= 1.35) return stall
  const [u, v] = local(washroom, px, pz)
  if (v > stallFront && u < half - .865) {
    const tap = taps[Math.max(0, Math.min(2, 1 + Math.round((v - sinkZ) / .98)))]
    if (Math.hypot(px - tap.outlet[0], pz - tap.outlet[2]) <= 1.28) return tap
  }
}

// CityVibe's high oblique shot. Shorten the boom against the partitions,
// staying just above the door even as the player walks over the threshold.
export function cubicleCamera(p: Vec3, eye: Vec3, target: Vec3, seated: boolean) {
  const stall = stallAt(p[0], p[2])
  if (!stall) return false
  const [u, v] = local(washroom, p[0], p[2])
  const left = stall.u - stallWidth / 2
  const scale = Math.max(.02, Math.min(1, (u - left - .08) / .718, (stallFront - v + .12) / .539))
  eye[0] = p[0] + (-c * .718 + s * .539) * scale
  eye[1] = Math.min(p[1] + 2.671, floor + 2.9)
  eye[2] = p[2] + (s * .718 + c * .539) * scale
  target[0] = p[0]
  target[1] = Math.min(p[1] + (seated ? .62 : 1.2), eye[1] - .35)
  target[2] = p[2]
  return true
}

export const washroomSolids: ReturnType<typeof orientedBox>[] = []
export const washroomWalls: [Vec3, Vec3][] = []
function solid(u: number, v: number, width: number, length: number, height: number) {
  const w = width / 2, d = length / 2, top = floor + height
  washroomSolids.push(orientedBox(washroom, u, v, w, d, top))
  if (height > 1) washroomWalls.push([[u - w, 0, v - d], [u + w, top, v + d]])
}

solid(0, .54, half * 2 + .4, depth * 2 + 1.48, 0)
solid(0, -depth - .1, half * 2, .2, ceiling)
for (const side of [-1, 1]) {
  solid(side * (half + .1), 0, .2, depth * 2 + .4, ceiling)
  solid(side * (half + opening) / 2, depth + .1, half - opening, .2, ceiling)
  solid(side * 2.65, depth + .69, .74, .74, .76)
  solid(side * (half + 2 * stallWidth) / 2, (stallFront - depth) / 2, half - 2 * stallWidth, 3.15, ceiling)
}
washroomWalls.push(
  [[-half - .48, floor + ceiling, -depth - .48], [half + .48, floor + ceiling + .38, depth + 1.33]],
  [[-opening, floor + 2.65, depth], [opening, floor + ceiling, depth + .24]]
)
for (let i = -2; i <= 2; i++) solid(i * stallWidth, (stallFront - depth) / 2, .07, 3.15, 2.29)
for (const { u, doorU: center } of stalls) {
  for (const side of [-1, 1]) {
    const a = u + side * stallWidth / 2, b = center + side * doorWidth / 2
    solid((a + b) / 2, stallFront, Math.abs(b - a), .08, 2.24)
  }
  solid(u, -depth + .425, .49, .78, .49)
}
solid(half - .38, sinkZ, .76, 3.22, 1.8)
