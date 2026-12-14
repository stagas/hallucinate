import { doorX, hall } from './berghain.ts'
import { createDoorwayCamera } from './camera-doorway.ts'
import { cameraBetween, cameraRadius, type CameraSweep } from './camera-flight.ts'
import { roofHeight, wallDepth } from './club-facade.ts'
import { kiosk, yardSolids } from './courtyard.ts'
import { terrainReach } from './island.ts'
import { rock } from './rock.ts'
import { stageBoxes, stageFrame } from './open-air.ts'
import type { createSwingDoorPhysics } from './swing-doors.ts'
import { doorwayZ, leafThickness, leafWidth } from './swing-doors.ts'
import type { Player, Vec3 } from './types.ts'
import { indoors, orbitDistance } from './venue.ts'
import { inWashroom, washroom, washroomWalls } from './washroom.ts'
import { roundProps, sweepProp } from './yard-obstacles.ts'

const half = hall.width / 2, jamb = hall.doorWidth / 2
const side = half + wallDepth, back = -hall.depth - wallDepth
const walls: [Vec3, Vec3][] = [
  [[-side, 0, 0], [doorX - jamb, hall.height, wallDepth]],
  [[doorX + jamb, 0, 0], [side, hall.height, wallDepth]],
  [[doorX - jamb, hall.doorHeight - .07, 0], [doorX + jamb, hall.height, wallDepth]],
  [[-side, 0, back], [-half, hall.height, 0]],
  [[half, 0, back], [side, hall.height, 0]],
  [[-half, 0, back], [half, hall.height, -hall.depth]],
  [[-side, hall.height, back], [side, roofHeight, wallDepth]]
]

for (const { x, z, w, d, top } of yardSolids) {
  if (top >= kiosk.eaves) walls.push([[x - w, 0, z - d], [x + w, top, z + d]])
}
// Sweep the two planes of the gable so a high orbit stays under the roof.
function roofSweep(from: Vec3, to: Vec3, radius: number) {
  if (Math.max(from[1], to[1]) + radius < kiosk.eaves - .4) return 1
  const slope = (kiosk.peak - kiosk.eaves) / kiosk.half
  let clear = 1
  for (const side of [-1, 1]) {
    const a = from[1] - (kiosk.peak + kiosk.deck) + side * slope * (from[2] - kiosk.z)
    const b = to[1] - (kiosk.peak + kiosk.deck) + side * slope * (to[2] - kiosk.z)
    if (a === b) continue
    const t = ((a < b ? -.18 - radius : .18 + radius) - a) / (b - a)
    if (t < 0 || t > clear) continue
    const u = side * (from[2] + t * (to[2] - from[2]) - kiosk.z), v = kiosk.x - from[0] - t * (to[0] - from[0])
    if (u >= -radius && u <= kiosk.half + .65 + radius && v <= .65 + radius && v >= -kiosk.depth - .65 - radius) clear = t
  }
  return clear
}

// The doorway flight is allowed through the aperture. The orbit still
// respects the walls, even when the target is just outside the building.
export function sweepBuilding(from: Vec3, to: Vec3, radius: number) {
  let club = Math.min(sweepWalls(walls, from, to, radius), roofSweep(from, to, radius))
  if (Math.min(from[0], to[0]) < washroom.x + washroom.half + 1 && Math.max(from[0], to[0]) > washroom.x - washroom.half - 1) {
    club = Math.min(club, sweepWalls(washroomWalls, from, to, Math.min(radius, cameraRadius)))
  }
  for (const prop of roundProps) club = Math.min(club, sweepProp(prop, from, to, radius))
  club = Math.min(club, sweepProp(rock, from, to, radius))
  // A single foam burst sweeps dozens of segments. Reuse the two endpoints
  // in stage space and avoid allocating points for every droplet.
  const [x, z, cos, sin] = stageFrame
  const u = cos * (from[0] - x) - sin * (from[2] - z), v = sin * (from[0] - x) + cos * (from[2] - z)
  const a = cos * (to[0] - x) - sin * (to[2] - z), b = sin * (to[0] - x) + cos * (to[2] - z)
  if (Math.min(u, a) > 17 + radius || Math.max(u, a) < -17 - radius || Math.min(v, b) > 7 + radius || Math.max(v, b) < -2 - radius) return club
  stageFrom[0] = u
  stageFrom[1] = from[1]
  stageFrom[2] = v
  stageTo[0] = a
  stageTo[1] = to[1]
  stageTo[2] = b
  return Math.min(club, sweepWalls(stageWalls, stageFrom, stageTo, radius))
}

const stageFrom: Vec3 = [0, 0, 0], stageTo: Vec3 = [0, 0, 0]
const stageWalls: [Vec3, Vec3][] = stageBoxes.map(({ u, v, w, d, top }) => [[u - w, 0, v - d], [u + w, top, v + d]])

function sweepWalls(boxes: [Vec3, Vec3][], from: Vec3, to: Vec3, radius: number) {
  let clear = 1
  // Include the small contact allowance used by the exact entry test.
  const margin = 1e-5
  const padX = radius + margin * Math.abs(to[0] - from[0]), padZ = radius + margin * Math.abs(to[2] - from[2])
  const left = Math.min(from[0], to[0]) - padX, right = Math.max(from[0], to[0]) + padX
  const back = Math.min(from[2], to[2]) - padZ, front = Math.max(from[2], to[2]) + padZ
  for (const [low, high] of boxes) {
    if (left > high[0] || right < low[0] || back > high[2] || front < low[2]) continue
    let entry = -Infinity, exit = Infinity
    for (let i = 0; i < 3; i++) {
      const d = to[i] - from[i]
      const a = low[i] - radius - from[i], b = high[i] + radius - from[i]
      if (!d) {
        if (a > 0 || b < 0) {
          exit = -Infinity
          break
        }
      } else {
        entry = Math.max(entry, (d > 0 ? a : b) / d)
        exit = Math.min(exit, (d > 0 ? b : a) / d)
      }
    }
    if (entry >= -1e-7 && exit >= entry) clear = Math.min(clear, Math.max(0, entry - margin))
  }
  return clear
}

export function createEntranceCamera(hinges: ReturnType<typeof createSwingDoorPhysics>, position: Vec3, eye: Vec3, stallSweep?: CameraSweep) {
  const door = createDoorwayCamera(sweepBuilding)
  const width = leafWidth(hall.doorWidth, 2)
  const swing = {
    clearance: width + Math.abs(doorwayZ) + leafThickness / 2 + cameraRadius,
    open: () => Math.sin(hinges.opening(hall)) * width > cameraRadius
  }
  const push = (from: Vec3, to: Vec3, radius: number) => hinges.cameraSweep(from, to, radius, position)
  let previousZ = position[2]
  return {
    update(dt: number, guests?: ReadonlyMap<number, Player>) {
      previousZ = position[2]
      hinges.update(hall, position, dt, !!door.crossing, eye, cameraRadius, guests)
    },
    orbit(center: Vec3, vx: number, vy: number, vz: number, zoom: number, dt: number) {
      const [x, y, z] = center
      const inside = indoors(x, z)
      if ((previousZ < 0) !== (z < 0) && Math.abs(x - doorX) < jamb) {
        door.start({ point: [x, Math.min(y, 1.6), 0], normal: [0, z < 0 ? -1 : 1], swing }, eye)
      }
      const reach = inside ? orbitDistance(center, vx, vy, vz, zoom) : terrainReach(center, vx, vy, vz, zoom, .18)
      let wanted: Vec3 = [x + vx * reach, y + vy * reach, z + vz * reach]
      if (!inside) {
        let clear = sweepBuilding(center, wanted, .23)
        if (stallSweep && inWashroom(x, z, 2)) clear = Math.min(clear, stallSweep(center, wanted, cameraRadius))
        if (clear < 1) wanted = cameraBetween(center, wanted, clear)
      }
      const through = door.move(eye, center, wanted, dt, p => p, push)
      const next = through ?? cameraBetween(center, wanted, hinges.sweepLeaves(center, wanted, cameraRadius))
      eye[0] = next[0]
      eye[1] = next[1]
      eye[2] = next[2]
      if (Math.hypot(eye[0] - x, eye[1] - y, eye[2] - z) < .05) {
        eye[0] = x + vx * .08
        eye[1] = y + vy * .08
        eye[2] = z + vz * .08
      }
    }
  }
}
