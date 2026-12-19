import { local } from './layout.ts'
import { ballClearanceSq, type VisibleBall } from './beach-balls.ts'
import { doorX, hall } from './berghain.ts'
import { characterHeight, characterSoleHeight } from './character-data.ts'
import { fallPoseEnd, gravity, jumpApex, jumpDuration, jumpEndSpeed, jumpOffset } from './character-jump.ts'
import type { crowdContact } from './crowd-motion.ts'
import { deepWater, inSea, limitToIsland } from './island.ts'
import { collideRoom } from './room-collision.ts'
import { createSwingDoorPhysics, type DoorObstacle } from './swing-doors.ts'
import type { Player, Vec3 } from './types.ts'
import { floorAt, walkable } from './venue.ts'
import { createStallDoors } from './washroom-doors.ts'
import { inWashroom, washroom } from './washroom.ts'

const stepHeight = .2
const radius = .19
type Flight = { kind: 'jump'; takeoff: number; elapsed: number } | { kind: 'fall'; speed: number }

export function playerFloor(x: number, z: number) {
  return floorAt(x, z, radius) + characterSoleHeight
}

export function createPlayerMotion(
  position: Vec3,
  contact?: ReturnType<typeof crowdContact>,
  height = () => characterHeight,
  hinges = createSwingDoorPhysics(),
  stallDoors = createStallDoors(position),
  balls: readonly VisibleBall[] = []
) {
  hinges.update(hall, position, 0, false, position, .18)
  let doors: DoorObstacle[] | undefined
  function underLintel(x: number, z: number) {
    return Math.abs(z) < .5 && Math.abs(x - doorX) < hall.doorWidth / 2
  }
  function headroom(x: number, z: number) {
    if (underLintel(x, z)) return hall.doorHeight
    if (inWashroom(x, z, .24)) return washroom.floor + (local(washroom, x, z)[1] > washroom.depth - .15 ? 2.65 : washroom.ceiling)
    return Infinity
  }
  let flight: Flight | undefined
  let dirX = 0, dirZ = 0

  function resolveMove(x: number, z: number, people = contact?.people) {
    const step = flight ? 0 : stepHeight
    // Clip only the inward part of a stride. This keeps the avatar outside
    // a ball while waiting for the bounce, and allows sliding past its side.
    for (const { position: ball } of balls) {
      const dx = x - ball[0], dz = z - ball[2], d2 = dx * dx + dz * dz
      const clearance = ballClearanceSq(ball[1], position[1], height())
      if (d2 >= clearance) continue
      // When landing on a ball, never turn an existing overlap into a
      // longer stride. The ball itself yields the rest of the distance.
      const startSq = (position[0] - ball[0]) ** 2 + (position[2] - ball[2]) ** 2
      if (d2 >= startSq) continue
      if (!d2) return
      const scale = Math.sqrt(Math.min(clearance, startSq) / d2)
      x = ball[0] + dx * scale
      z = ball[2] + dz * scale
    }
    const point = collideRoom(position, x, z, step, radius, people, doors)
    if (!walkable(...point)) return
    if (position[1] + height() > headroom(...point)) return
    const floor = playerFloor(...point)
    if (floor > position[1] + step) return
    const progress = (point[0] - position[0]) * dirX + (point[1] - position[2]) * dirZ
    return { point, floor, progress }
  }

  function commitMove(move: ReturnType<typeof resolveMove>) {
    if (!move || move.progress <= .0001) return false
    position[0] = move.point[0]
    position[2] = move.point[1]
    if (!flight) {
      if (move.floor < position[1] - stepHeight) flight = { kind: 'fall', speed: 0 }
      else position[1] = move.floor
    }
    return true
  }

  // CityVibe local-character.ts checks one full stride. Only yield to a
  // pedestrian the player would actually reach after colliding with props.
  function advance(stride: number) {
    const x = position[0] + dirX * stride, z = position[2] + dirZ * stride
    if (inSea(position[0], position[2])) {
      // Project the whole stride onto the boundary. Resolving X and Z
      // separately would drift sideways when swimming directly out to sea.
      commitMove(resolveMove(...limitToIsland(x, z)))
      return
    }
    doors = inWashroom(position[0], position[2])
      ? stallDoors.obstacles(x, z)
      : Math.abs(position[2]) < 5
      ? hinges.obstacles(position, [x, position[1], z])
      : undefined
    if (contact?.touches(position, x, z, height())) {
      const clear = resolveMove(x, z, [])
      if (clear && clear.progress > .0001) {
        const sidestep = contact.nudge(position, clear.point, dirX, dirZ)
        if (sidestep) {
          const shifted = resolveMove(x - dirZ * sidestep, z + dirX * sidestep)
          if (shifted && (flight || shifted.floor >= position[1] - stepHeight) && commitMove(shifted)) return
        }
      }
    }
    if (commitMove(resolveMove(x, z))) return
    const xMove = resolveMove(x, position[2])
    const zMove = resolveMove(position[0], z)
    commitMove(xMove && zMove ? (xMove.progress > zMove.progress ? xMove : zMove) : xMove ?? zMove)
  }

  function descend(height: number) {
    const floor = playerFloor(position[0], position[2])
    if (height <= floor + 1e-6) {
      position[1] = floor
      flight = undefined
    } else position[1] = height
  }

  return {
    hinges,
    stallDoors,
    fall() {
      if (!flight) flight = { kind: 'fall', speed: 0 }
    },
    jump() {
      if (!flight && !deepWater(position[0], position[2])) flight = { kind: 'jump', takeoff: position[1], elapsed: 0 }
    },
    get swimming() {
      return !flight && deepWater(position[0], position[2])
    },
    get airTime() {
      if (!flight) return undefined
      // Hold the last airborne pose until contact. Both local and remote
      // avatars use this clip time alongside their actual world height.
      const time = flight.kind === 'jump' ? flight.elapsed : jumpApex + flight.speed / gravity
      return Math.min(time, fallPoseEnd)
    },
    move(dt: number, vx: number, vz: number, peers?: ReadonlyMap<number, Player>) {
      stallDoors.update(dt, peers)
      if (!flight && !vx && !vz) return
      const speed = Math.hypot(vx, vz)
      if (speed) {
        dirX = vx / speed
        dirZ = vz / speed
        contact?.gather(position, 1 + speed * dt)
      }
      for (let remaining = dt; remaining > 1e-8;) {
        const jump = flight?.kind === 'jump' ? flight : undefined
        const rising = jump && jump.elapsed < jumpApex
        const end = rising ? jumpApex : jumpDuration
        const step = Math.min(remaining, .02, jump ? end - jump.elapsed : Infinity)
        remaining -= step

        // Clear obstacles on the way up, then check for landing at the
        // destination so crossing a platform edge never snaps to the floor.
        if (jump) jump.elapsed += step
        if (jump && rising) {
          position[1] = jump.takeoff + jumpOffset(jump.elapsed)
          const roof = headroom(position[0], position[2])
          if (position[1] + height() > roof) {
            position[1] = roof - height() - .02
            flight = { kind: 'fall', speed: 0 }
          }
        }
        if (speed) advance(speed * step)

        if (jump && !rising) {
          descend(jump.takeoff + jumpOffset(jump.elapsed))
          if (flight && jump.elapsed >= jumpDuration) flight = { kind: 'fall', speed: jumpEndSpeed }
        } else if (flight?.kind === 'fall') {
          const drop = (flight.speed + gravity * step / 2) * step
          flight.speed += gravity * step
          descend(position[1] - drop)
        }
      }
    }
  }
}
