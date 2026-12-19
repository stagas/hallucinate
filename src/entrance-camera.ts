import { doorX, hall } from './berghain.ts'
import { createDoorwayCamera } from './camera-doorway.ts'
import { cameraBetween, cameraRadius, type CameraSweep } from './camera-flight.ts'
import { roofHeight, wallDepth } from './club-facade.ts'
import { kiosk, kioskWalls } from './courtyard.ts'
import { type Frame, placed } from './layout.ts'
import { wallHalf, wallHeight, wallOffset } from './photo-wall.ts'
import { terrainReach } from './island.ts'
import { rock } from './rock.ts'
import { stageBoxes, stageFrame, stageScreenBox } from './open-air.ts'
import type { createSwingDoorPhysics } from './swing-doors.ts'
import { doorwayZ, leafThickness, leafWidth } from './swing-doors.ts'
import type { Player, Vec3 } from './types.ts'
import { indoors, orbitDistance } from './venue.ts'
import { inWashroom, washroom, washroomWalls } from './washroom.ts'
import { roundProps, sweepProp } from './yard-obstacles.ts'

const half = hall.width / 2, jamb = hall.doorWidth / 2
const side = half + wallDepth, back = -hall.depth - wallDepth
const gallery: [Vec3, Vec3][] = [[[wallOffset - .08, 0, -wallHalf], [wallOffset + .08, wallHeight, wallHalf]]]
const walls: [Vec3, Vec3][] = [
  [[-side, 0, 0], [doorX - jamb, hall.height, wallDepth]],
  [[doorX + jamb, 0, 0], [side, hall.height, wallDepth]],
  [[doorX - jamb, hall.doorHeight - .07, 0], [doorX + jamb, hall.height, wallDepth]],
  [[-side, 0, back], [-half, hall.height, 0]],
  [[half, 0, back], [side, hall.height, 0]],
  [[-half, 0, back], [half, hall.height, -hall.depth]],
  [[-side, hall.height, back], [side, roofHeight, wallDepth]]
]

function toLocal(f: Frame, p: Vec3, out: Vec3) {
  const x = p[0] - f.x, z = p[2] - f.z
  out[0] = x * f.c - z * f.s
  out[1] = p[1]
  out[2] = x * f.s + z * f.c
}
// Sweep the two planes of the gable so a high orbit stays under the roof.
function roofSweep(from: Vec3, to: Vec3, radius: number) {
  if (Math.max(from[1], to[1]) + radius < kiosk.eaves - .4) return 1
  const slope = (kiosk.peak - kiosk.eaves) / kiosk.half
  let clear = 1
  for (const side of [-1, 1]) {
    const a = from[1] - (kiosk.peak + kiosk.deck) + side * slope * from[0]
    const b = to[1] - (kiosk.peak + kiosk.deck) + side * slope * to[0]
    if (a === b) continue
    const t = ((a < b ? -.18 - radius : .18 + radius) - a) / (b - a)
    if (t < 0 || t > clear) continue
    const u = side * (from[0] + t * (to[0] - from[0])), v = from[2] + t * (to[2] - from[2])
    if (u >= -radius && u <= kiosk.half + .65 + radius && v <= .65 + radius && v >= -kiosk.depth - .65 - radius) clear = t
  }
  return clear
}

// The doorway flight is allowed through the aperture. The orbit still
// respects the walls, even when the target is just outside the building.
export function sweepBuilding(from: Vec3, to: Vec3, radius: number) {
  let club = sweepWalls(walls, from, to, radius)
  const left = Math.min(from[0], to[0]) - radius, right = Math.max(from[0], to[0]) + radius
  if (left < kiosk.x + 21 && right > kiosk.x - 21) {
    toLocal(kiosk, from, localFrom)
    toLocal(kiosk, to, localTo)
    club = Math.min(club, sweepWalls(kioskWalls, localFrom, localTo, radius), roofSweep(localFrom, localTo, radius))
  }
  if (left < washroom.x + 8 && right > washroom.x - 8) {
    toLocal(washroom, from, localFrom)
    toLocal(washroom, to, localTo)
    club = Math.min(club, sweepWalls(washroomWalls, localFrom, localTo, Math.min(radius, cameraRadius)))
  }
  for (const prop of roundProps) club = Math.min(club, sweepProp(prop, from, to, radius))
  club = Math.min(club, sweepProp(rock, from, to, radius))
  return Math.min(club, sweepStage(stageWalls, from, to, radius))
}

// Ordinary orbit allows scenery between the player and the eye. Keep the
// screen solid and prevent the eye from entering the club from outdoors.
function outdoorOrbit(from: Vec3, to: Vec3, radius: number) {
  let clear = sweepStage(screenWalls, from, to, radius)
  toLocal(placed.fireLounge, from, localFrom)
  toLocal(placed.fireLounge, to, localTo)
  clear = Math.min(clear, sweepWalls(gallery, localFrom, localTo, radius))
  if (Math.abs(to[0]) < side + radius && to[2] > back - radius && to[2] < wallDepth + radius && to[1] < roofHeight + radius) {
    clear = Math.min(clear, sweepWalls(walls, from, to, radius))
  }
  if (inWashroom(from[0], from[2])) {
    toLocal(washroom, from, localFrom)
    toLocal(washroom, to, localTo)
    clear = Math.min(clear, sweepWalls(washroomWalls, localFrom, localTo, cameraRadius))
  }
  return clear
}

function sweepStage(boxes: [Vec3, Vec3][], from: Vec3, to: Vec3, radius: number) {
  // A single foam burst sweeps dozens of segments. Reuse the two endpoints
  // in stage space and avoid allocating points for every droplet.
  const [x, z, cos, sin] = stageFrame
  const u = cos * (from[0] - x) - sin * (from[2] - z), v = sin * (from[0] - x) + cos * (from[2] - z)
  const a = cos * (to[0] - x) - sin * (to[2] - z), b = sin * (to[0] - x) + cos * (to[2] - z)
  if (Math.min(u, a) > 17 + radius || Math.max(u, a) < -17 - radius || Math.min(v, b) > 7 + radius || Math.max(v, b) < -2 - radius) return 1
  localFrom[0] = u
  localFrom[1] = from[1]
  localFrom[2] = v
  localTo[0] = a
  localTo[1] = to[1]
  localTo[2] = b
  return sweepWalls(boxes, localFrom, localTo, radius)
}

const localFrom: Vec3 = [0, 0, 0], localTo: Vec3 = [0, 0, 0]
const stageWalls: [Vec3, Vec3][] = stageBoxes.map(({ u, v, w, d, top }) => [[u - w, 0, v - d], [u + w, top, v + d]])

const screenWalls = [stageWalls[stageBoxes.indexOf(stageScreenBox)]]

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
        let clear = outdoorOrbit(center, wanted, .23)
        if (stallSweep && inWashroom(x, z)) clear = Math.min(clear, stallSweep(center, wanted, cameraRadius))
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
