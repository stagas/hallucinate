import { createPlayer } from './actors.ts'
import { barCenters } from './bars.ts'
import { characterSoleHeight, pedestrianWalkStride } from './character-data.ts'
import { streetLooks } from './character-style.ts'
import { kiosk, kioskPoint, kioskTurn, pavilionFloor } from './courtyard.ts'
import { smoothAngle } from './math.ts'
import { onDanceFloor } from './open-air.ts'
import { collideRoom, obstacleRadius, overlapsPerson, sameLevel } from './room-collision.ts'
import type { Player, Point, Vec3 } from './types.ts'
import { floorAt, inside } from './venue.ts'

function stations() {
  const [x, , z] = kioskPoint(0, 0, -1.42)
  return [...barCenters.map(x => ({ x, z: -1.55 })), { x, z }]
}

export function staffForBars() {
  return stations().map(({ x, z }, i) => createPlayer(streetLooks[[6, 2, 7][i]].style, [x, crowdHeight(x, z), z], 200 + i))
}

// A bartender keeps a local nudge until the next walk to a station.
const staffRoutes = new WeakMap<Player, { x: number; z: number; station: number; t: number; seconds: number }>()
export function updateStaff(staff: Player[], seconds: number) {
  for (const [i, actor] of staff.entries()) {
    const phase = (seconds + i * 11) % 56
    const station = Math.floor(phase / 14)
    const from = [0, 1, 0, -1][station], direction = station < 1 || station === 3 ? 1 : -1
    const t = Math.min(phase % 14 / 2.5, 1)
    const route = staffRoutes.get(actor)
    const p = actor.position
    const dt = route ? Math.max(0, seconds - route.seconds) : 1
    const [oldX, , oldZ] = p
    const outside = i === barCenters.length
    const dx = outside ? kiosk.c : 1, dz = outside ? -kiosk.s : 0
    if (!route) {
      const offset = 2.94 * (from + direction * t)
      p[0] += dx * offset
      p[2] += dz * offset
      staffRoutes.set(actor, { x: oldX, z: oldZ, station, t, seconds })
    } else {
      const previous = route.station === station ? route.t : 0
      if (t > previous) {
        const blend = (t - previous) / (1 - previous)
        const offset = 2.94 * (from + direction)
        p[0] += (route.x + dx * offset - p[0]) * blend
        p[2] += (route.z + dz * offset - p[2]) * blend
        p[1] = crowdHeight(p[0], p[2])
      }
      route.station = station
      route.t = t
      route.seconds = seconds
    }
    const distance = route ? Math.hypot(p[0] - oldX, p[2] - oldZ) : t * 2.94
    const walking = t < 1
    const yaw = outside ? kioskTurn : 0
    const heading = walking && route && distance
      ? Math.atan2(p[0] - oldX, p[2] - oldZ)
      : yaw + (walking ? direction * Math.PI / 2 : Math.PI)
    actor.turn = smoothAngle(actor.turn, heading, 9, dt)
    actor.motionBlend += (Number(walking) - actor.motionBlend) * (1 - Math.exp(-13 * dt))
    if (actor.motionBlend < 1 / 32) actor.motionBlend = 0
    actor.mode = actor.motionBlend ? 'walk' : 'stand'
    actor.modeTime = ((actor.modeTime ?? 0) + distance / (pedestrianWalkStride * actor.resolvedStyle.age.size)) % 1
  }
}

function danceArea(x: number, z: number) {
  return onDanceFloor(x, z) || pavilionFloor(x, z)
}

const surfaceStepHeight = .45

// CityVibe's blocksPedestrianAt permits steps that separate an overlapping pair.
function blockedByPedestrian(actors: Player[], actor: Player, x: number, y: number, z: number, clearance = .57) {
  const from = actor.position
  return actors.some(other => {
    if (other === actor) return false
    const p = other.position
    const distanceSq = (x - p[0]) ** 2 + (z - p[2]) ** 2
    return Math.abs(y - p[1]) < .8 && distanceSq < clearance ** 2 && distanceSq < (from[0] - p[0]) ** 2 + (from[2] - p[2]) ** 2
  })
}

export function crowdHeight(x: number, z: number) {
  return floorAt(x, z) + characterSoleHeight
}

export function clearSpot(actors: Player[], actor: Player, x: number, z: number) {
  const y = crowdHeight(x, z)
  return (inside(x, z, .39) || danceArea(x, z)) && Math.abs(y - actor.position[1]) <= surfaceStepHeight
    && floorAt(x, z, .3) <= y - characterSoleHeight + surfaceStepHeight
    && !blockedByPedestrian(actors, actor, x, y, z, .555)
}

// CityVibe pedestrian-paths.ts, for the club's on-foot NPCs.
function nudgePedestrian(person: Player, from: Vec3, to: Point, neighbors: Player[]) {
  // A traveler is still solid, but a stride must not move their saved dance spot.
  if (person.seated || person.roaming) return false
  const p = person.position
  const dx = to[0] - from[0], dz = to[1] - from[2]
  const x = p[0] - from[0], z = p[2] - from[2]
  const travel = Math.hypot(dx, dz)
  const separation = Math.hypot(x, z)
  const approach = separation ? (dx * x + dz * z) / separation : travel
  if (approach <= .001) return false

  const side = x * dz - z * dx < 0 ? -1 : 1
  const scale = Math.min(approach * .75, .08) / travel
  for (const sign of [side, -side]) {
    const x = p[0] + (dx + dz * sign) * scale, z = p[2] + (dz - dx * sign) * scale
    if (!inside(x, z) && !danceArea(x, z)) continue
    const [nx, nz] = collideRoom(p, x, z, surfaceStepHeight, obstacleRadius)
    const moved = Math.hypot(nx - p[0], nz - p[2])
    if (
      moved < .001 || moved > Math.SQRT2 * scale * travel + .002 || (!inside(nx, nz) && !danceArea(nx, nz))
      || Math.hypot(nx - from[0], nz - from[2]) <= separation
    ) {
      continue
    }
    const ny = crowdHeight(nx, nz)
    if (Math.abs(ny - p[1]) > surfaceStepHeight || blockedByPedestrian(neighbors, person, nx, ny, nz)) continue
    p[0] = nx
    p[1] = ny
    p[2] = nz
    return true
  }
  return false
}

export function crowdContact(actors: Player[], nudged: (index: number) => void) {
  const nearby: number[] = [], people: Player[] = [], contacts: number[] = []
  return {
    people,
    gather(from: Vec3, reach: number) {
      nearby.length = 0
      for (let i = 0; i < actors.length; i++) {
        const p = actors[i].position
        if ((p[0] - from[0]) ** 2 + (p[2] - from[2]) ** 2 <= reach ** 2) nearby.push(i)
      }
    },
    touches(from: Vec3, x: number, z: number, height: number) {
      people.length = contacts.length = 0
      for (const i of nearby) {
        const actor = actors[i]
        if (!sameLevel(from[1], actor, height)) continue
        people.push(actor)
        if (overlapsPerson(x, z, actor)) contacts.push(i)
      }
      return contacts.length > 0
    },
    nudge(from: Vec3, target: Point, dx: number, dz: number) {
      let sidestep = 0
      for (const i of contacts) {
        const person = actors[i], [px, , pz] = person.position
        if (!overlapsPerson(target[0], target[1], person) || !nudgePedestrian(person, from, target, actors)) continue
        const lateral = (person.position[0] - px) * dz - (person.position[2] - pz) * dx
        if (Math.abs(lateral) > Math.abs(sidestep)) sidestep = lateral
        nudged(i)
      }
      return sidestep
    }
  }
}
