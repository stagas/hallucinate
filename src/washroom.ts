import type { SwingDoorRoom } from './swing-doors.ts'
import type { Vec3 } from './types.ts'

// The open porch faces the garden (+Z). All fixtures, solids and the worker
// mesh use this same frame. As in Berlin, each stall is 2.15 by 3.15 m.
export const washroom = { x: -46.5, z: -8.4, floor: .09, half: 5.05, depth: 3.9, opening: 1.85, ceiling: 3.12 }
const { x, z, floor, half, depth, opening, ceiling } = washroom
export const stallWidth = 2.15, stallFront = -depth + 3.15, doorWidth = 1.48
export const bowlZ = -depth + .525, sinkX = half - .53, sinkZ = 1.56
export const sink = { rim: 1.0075, spout: 1.17, reach: .44, duration: 3 }

export const stalls = Array.from({ length: 4 }, (_, index) => {
  const u = (index - 1.5) * stallWidth
  const cx = x + u, cz = z + bowlZ
  const dx = cx + stallWidth / 2 - .12 - doorWidth / 2, dz = z + stallFront
  const room: SwingDoorRoom = {
    door: [dx, dz],
    normal: [0, 1],
    floor,
    leafZ: 0,
    doorWidth,
    doorHeight: 2.12,
    local: (x, z) => [x - dx, z - dz],
    point: (x, y, z) => [dx + x, floor + y, dz + z]
  }
  return {
    kind: 'toilet' as const,
    duration: 2.2,
    index,
    room,
    u,
    outlet: [cx, floor + .405, cz] as Vec3,
    seat: [cx, floor + .49, cz] as Vec3,
    beside: { x: cx, z: cz + .93 }
  }
})
export const taps = [-1, 0, 1].map((n, i) => {
  const v = sinkZ + n * .98
  return {
    kind: 'tap' as const,
    duration: sink.duration,
    index: stalls.length + i,
    v,
    outlet: [x + sinkX, floor + .92, z + v] as Vec3,
    beside: { x: x + sinkX - sink.reach, z: z + v }
  }
})
export const fixtures = [...stalls, ...taps]
export type Fixture = typeof fixtures[number]
export type Stall = typeof stalls[number]

export function inWashroom(px: number, pz: number, pad = 0) {
  return Math.abs(px - x) <= half + pad && Math.abs(pz - z) <= depth + pad
}

export function stallAt(px: number, pz: number) {
  if (pz >= z + stallFront || pz <= z - depth) return
  return stalls[Math.floor((px - x) / stallWidth + 2)]
}

export function nearbyFixture([px, y, pz]: Vec3): Fixture | undefined {
  if (Math.abs(y - floor) > .55 || !inWashroom(px, pz)) return
  const stall = stallAt(px, pz)
  if (stall && Math.hypot(px - stall.outlet[0], pz - stall.outlet[2]) <= 1.35) return stall
  if (pz > z + stallFront && px < x + half - .865) {
    const tap = taps[Math.max(0, Math.min(2, 1 + Math.round((pz - z - sinkZ) / .98)))]
    if (Math.hypot(px - tap.outlet[0], pz - tap.outlet[2]) <= 1.28) return tap
  }
}

// CityVibe's high oblique shot. Shorten the boom against the partitions,
// staying just above the door even as the player walks over the threshold.
export function cubicleCamera(p: Vec3, eye: Vec3, target: Vec3, seated: boolean) {
  const stall = stallAt(p[0], p[2])
  if (!stall) return false
  const left = stall.outlet[0] - stallWidth / 2
  const scale = Math.max(.02, Math.min(1, (p[0] - left - .08) / .718, (z + stallFront - p[2] + .12) / .539))
  eye[0] = p[0] - .718 * scale
  eye[1] = Math.min(p[1] + 2.671, floor + 2.9)
  eye[2] = p[2] + .539 * scale
  target[0] = p[0]
  target[1] = Math.min(p[1] + (seated ? .62 : 1.2), eye[1] - .35)
  target[2] = p[2]
  return true
}

export const washroomSolids: { x: number; z: number; w: number; d: number; top: number }[] = []
export const washroomWalls: [Vec3, Vec3][] = []
function solid(u: number, v: number, width: number, length: number, height: number) {
  const cx = x + u, cz = z + v, w = width / 2, d = length / 2, top = floor + height
  washroomSolids.push({ x: cx, z: cz, w, d, top })
  if (height > 1) washroomWalls.push([[cx - w, 0, cz - d], [cx + w, top, cz + d]])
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
  [[x - half - .48, floor + ceiling, z - depth - .48], [x + half + .48, floor + ceiling + .38, z + depth + 1.33]],
  [[x - opening, floor + 2.65, z + depth], [x + opening, floor + ceiling, z + depth + .24]]
)
for (let i = -2; i <= 2; i++) solid(i * stallWidth, (stallFront - depth) / 2, .07, 3.15, 2.29)
for (const { u, room } of stalls) {
  const center = room.door[0] - x
  for (const side of [-1, 1]) {
    const a = u + side * stallWidth / 2, b = center + side * doorWidth / 2
    solid((a + b) / 2, stallFront, Math.abs(b - a), .08, 2.24)
  }
  solid(u, -depth + .425, .49, .78, .49)
}
solid(half - .38, sinkZ, .76, 3.22, 1.8)
