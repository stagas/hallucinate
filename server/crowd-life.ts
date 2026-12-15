import { indoorDancerCount, stageDancerCount } from '../src/actors.ts'
import { hitBeachBall } from '../src/ball-physics.ts'
import { drinks } from '../src/bars.ts'
import { type BallState, separateBall } from '../src/beach-balls.ts'
import { doorX } from '../src/berghain.ts'
import { characterRunSpeed } from '../src/character-data.ts'
import { kiosk, pavilionFloor, seatingGroups, standBesideSeat, type YardSeat, yardSeats } from '../src/courtyard.ts'
import { danceCount } from '../src/dance-assets.ts'
import { type GuestUpdate, sampleTrip, type Step, type Stop, type Trip } from '../src/guest-trips.ts'
import { beachWidth, shoreline, wadingDistance } from '../src/island.ts'
import { world } from '../src/layout.ts'
import { seededRandom } from '../src/math.ts'
import { onDanceFloor } from '../src/open-air.ts'
import { anchors } from '../src/tree-swing.ts'
import type { Player, Point, Vec3 } from '../src/types.ts'
import { floorAt, indoors, seats, stageFront } from '../src/venue.ts'
import { inWashroom, stalls, taps, washroom } from '../src/washroom.ts'
import type { createSharedCrowd } from '../src/world-sync.ts'
import { createGuestRoutes } from './guest-routes.ts'

const barStart = indoorDancerCount + stageDancerCount
const stools = yardSeats.filter(s => s.stool), couches = yardSeats.filter(s => !s.stool)
const loungeSeats = seatingGroups.map(group =>
  couches.filter(({ position: [x, , z] }) => Math.hypot(x - group.x, z - group.z) < group.sofaRadius + .5)
)
// Targets per hundred outings. Shifts within a dance group are independent.
const frequency = { inside: 22, outside: 22, couch: 22, hallBar: 9, bar: 7, barDance: 8, swing: 5, wc: 4, swim: 1 }
type Activity = keyof typeof frequency | 'shuffle'
const activities = Object.entries(frequency).flatMap(([name, count]) => Array<Activity>(count).fill(name as Activity))
const maxTravelers = 20
type Group = 'hall' | 'stage' | 'kiosk'
type Crowd = ReturnType<typeof createSharedCrowd>

function group(i: number): Group {
  return i < indoorDancerCount ? 'hall' : i < barStart ? 'stage' : 'kiosk'
}

export function createCrowdLife(actors: Player[], shared: Crowd, occupied: (x: number, z: number) => boolean, random = seededRandom(4321)) {
  const routes = createGuestRoutes(actors)
  const active = new Map<number, Trip>()
  const bag: Activity[] = []
  const moved = new Set<number>()
  const nearby = new Float32Array(danceCount + 1)
  const pick = <T>(a: readonly T[]) => a[Math.floor(random() * a.length)]
  let nextVisit = 0, nextShuffle = 3, retries = 0

  function newDance(index: number, x: number, z: number) {
    nearby.fill(25)
    for (const actor of actors) {
      const [px, , pz] = actor.position
      const d = (x - px) ** 2 + (z - pz) ** 2
      if (d < nearby[actor.idleClipIndex]) nearby[actor.idleClipIndex] = d
    }
    nearby[actors[index].idleClipIndex] = -1
    let best = 1 + Math.floor(random() * danceCount)
    for (let i = 1; i <= danceCount; i++) if (nearby[i] > nearby[best]) best = i
    return best
  }

  function taken(x: number, z: number) {
    if (occupied(x, z)) return true
    for (const trip of active.values()) {
      for (const step of trip.steps) {
        if (!step.stop) continue
        if ((step.x - x) ** 2 + (step.z - z) ** 2 < 1) return true
      }
    }
    return false
  }

  function danceSpot(area: Group, index: number, shuffle: boolean): Point | undefined {
    const [x, , z] = actors[index].position
    for (let tries = 0; tries < 16; tries++) {
      let px: number, pz: number
      if (shuffle) {
        const angle = random() * 2 * Math.PI, distance = 2 + random() * 5
        px = x + Math.sin(angle) * distance
        pz = z + Math.cos(angle) * distance
      } else if (area === 'kiosk') {
        ;[px, pz] = world(kiosk, random() * 8 - 4, -6.2 - random() * 6.8)
      } else {
        const other = area === 'hall' ? Math.floor(random() * indoorDancerCount) : indoorDancerCount + Math.floor(random() * stageDancerCount)
        px = actors[other].position[0] + random() * 6 - 3
        pz = actors[other].position[2] + random() * 6 - 3
      }
      const valid = area === 'hall'
        ? Math.abs(px) < 15 && pz > stageFront + 1 && pz < -9
        : area === 'stage'
        ? onDanceFloor(px, pz)
        : pavilionFloor(px, pz)
      if (!valid || floorAt(px, pz, .9) > .2 || taken(px, pz)) continue
      if (!actors.some(({ position: p }) => (px - p[0]) ** 2 + (pz - p[2]) ** 2 < 1.55 ** 2)) return [px, pz]
    }
  }

  function plan(activity: Activity, now: number, choices?: YardSeat[]): Trip | undefined {
    const start = activity === 'outside' || activity === 'hallBar' ? 0 : indoorDancerCount
    const count = start === 0 ? indoorDancerCount : actors.length - start
    const index = activity === 'shuffle' ? Math.floor(random() * actors.length) : start + Math.floor(random() * count)
    if (active.has(index)) return
    const [x, , z] = actors[index].position
    if (occupied(x, z)) return
    routes.prepare(index)
    const steps: Step[] = [{ x, z, t: 0 }]
    const trip = { index, start: now, steps }
    const last = () => steps[steps.length - 1]
    function run([x, z]: Point, speed = characterRunSpeed) {
      const prev = last(), distance = Math.hypot(x - prev.x, z - prev.z)
      if (distance > .001) steps.push({ x, z, t: prev.t + distance / speed })
    }
    function stay(seconds: number, stop: Stop) {
      const { x, z, t } = last()
      steps.push({ x, z, t: t + seconds, stop })
    }
    function approach(target: Point) {
      const path = routes.route([last().x, last().z], target)
      if (!path) return false
      for (const point of path) run(point)
      return true
    }
    let back: number
    if (activity === 'wc') {
      const stall = pick(stalls), tap = pick(taps)
      const porch = world(washroom, 0, washroom.depth + 1.75)
      const aisle = world(washroom, stall.doorU, 1)
      if (
        taken(stall.beside.x, stall.beside.z) || taken(tap.beside.x, tap.beside.z)
        || occupied(stall.seat[0], stall.seat[2]) || !approach(porch)
      ) return
      back = steps.length - 1
      run(world(washroom, 0, 1.65))
      run(aisle)
      run([stall.beside.x, stall.beside.z])
      stay(5 + random() * 5, { action: 'toilet', turn: washroom.turn, seat: stall.seat, fixture: stall.index })
      stay(1.3, { action: 'flush', turn: washroom.turn + Math.PI, fixture: stall.index })
      run(aisle)
      run([tap.beside.x, tap.beside.z])
      stay(tap.duration + .1, { action: 'wash', turn: washroom.turn + Math.PI / 2, fixture: tap.index })
      run(world(washroom, 0, 2.4))
      run(porch)
    } else if (activity === 'swim') {
      // The signed-distance field is truncated inland. A sparse scan of the
      // shoreline once per swim keeps the choice local, even on the lawn.
      let nearest = Infinity, at = 0
      for (let i = 0; i < shoreline.length; i += 3) {
        const [px, pz] = shoreline[i]
        const score = Math.hypot(x - px, z - pz) + random() * 10
        if (score < nearest) {
          nearest = score
          at = i
        }
      }
      const [sx, sz] = shoreline[at], [ex, ez] = shoreline[at + 1]
      const length = Math.hypot(ex - sx, ez - sz)
      const nx = (ez - sz) / length, nz = (sx - ex) / length
      const beach = (depth: number, along = 0): Point => [sx + depth * nx - along * nz, sz + depth * nz + along * nx]
      if (!approach(beach(-beachWidth))) return
      back = steps.length - 1
      const wade = beach(wadingDistance + .1), depth = 7 + random() * 6
      const side = random() < .5 ? 3 : -3
      run(wade)
      run(beach(depth, side), 2)
      stay(3 + random() * 5, { action: 'float', turn: Math.atan2(-nx, -nz) })
      run(beach(depth, -side), 2)
      run(wade, 2)
      run(beach(-beachWidth))
    } else if (activity === 'swing') {
      const site = pick(anchors)
      if (taken(site.beside.x, site.beside.z) || occupied(site.x, site.z) || !approach([site.beside.x, site.beside.z])) return
      back = steps.length - 1
      stay(12 + random() * 10, { action: 'swing', turn: site.turn, fixture: anchors.indexOf(site) })
      stay(.55, { action: 'stand', turn: site.turn })
    } else if (activity === 'couch' || activity === 'hallBar' || activity === 'bar') {
      const indoor = activity === 'hallBar'
      const { position, turn, stool } = choices ? pick(choices) : indoor
        ? { position: pick(seats), turn: 0, stool: true }
        : pick(activity === 'bar' ? stools : couches)
      const p: Vec3 = [...position]
      if (indoor) p[2] = -4.42
      else standBesideSeat(p, turn)
      if (taken(p[0], p[2]) || occupied(position[0], position[2]) || !approach([p[0], p[2]])) return
      back = steps.length - 1
      const stop: Stop = { action: stool ? 'stool' : 'couch', seat: position, turn }
      if (stool) stay(1 + random(), stop)
      stay(stool ? 7 + random() * 10 : 45 + random() * 45, { ...stop, drink: stool ? Math.floor(random() * drinks.length) : undefined })
      stay(.55, { action: 'stand', turn })
    } else {
      const shuffle = activity === 'shuffle'
      const area = shuffle ? group(index) : activity === 'inside' ? 'hall' : activity === 'outside' ? 'stage' : 'kiosk'
      const spot = danceSpot(area, index, shuffle)
      if (!spot) return
      if (activity === 'inside' || activity === 'outside') {
        const out = activity === 'outside'
        const lane = doorX + (out ? .78 : -.78)
        if (!approach([lane, out ? -5 : 3])) return
        run([lane, out ? 3 : -5])
      }
      if (!approach(spot)) return
      back = steps.length - 1
      const turn = shuffle ? actors[index].turn : area === 'hall' ? Math.PI : area === 'kiosk' ? kiosk.turn : 0
      stay(shuffle ? .65 : 9 + random() * 11, { action: 'dance', turn, clip: newDance(index, ...spot) })
      if (shuffle) return { ...trip, relocate: true }
    }
    for (let i = back - 1; i >= 0; i--) run([steps[i].x, steps[i].z])
    stay(.45, { action: 'dance', turn: actors[index].turn, clip: actors[index].idleClipIndex })
    return trip
  }

  // Split a stride on either leg of a visit, keeping the planned destination
  // and all later actions intact. Avoid stopping in tight spaces or in water.
  function danceBreak({ index, steps }: Trip) {
    const end = steps[steps.length - 1].t
    for (let attempt = 0; attempt < 6; attempt++) {
      const t = 1 + random() * (end - 2)
      const i = steps.findIndex(step => step.t > t)
      if (i <= 0 || steps[i].stop) continue
      const a = steps[i - 1], b = steps[i]
      const f = (t - a.t) / (b.t - a.t)
      const x = a.x + f * (b.x - a.x), z = a.z + f * (b.z - a.z)
      if (Math.abs(z) < 5 || inWashroom(x, z, 2) || floorAt(x, z, 1) !== 0 || taken(x, z)) continue
      if (actors.some(({ position: p }) => (x - p[0]) ** 2 + (z - p[2]) ** 2 < 1.4 ** 2)) continue
      const duration = 2.5 + 5 * random()
      const turn = Math.atan2(b.x - a.x, b.z - a.z) + random() - .5
      for (let j = i; j < steps.length; j++) steps[j].t += duration
      steps.splice(i, 0, { x, z, t }, { x, z, t: t + duration, stop: { action: 'dance', turn, clip: newDance(index, x, z) } })
      return
    }
  }

  // Populate a new room mid-visit, including one guest at each lounge.
  // A bounded retry covers an obstructed approach or an already busy guest.
  function populate(activity: Activity, choices?: YardSeat[]) {
    if (choices && !choices.length) return
    for (let attempt = 0; attempt < 8; attempt++) {
      const trip = plan(activity, 0, choices)
      if (!trip) continue
      const i = trip.steps.findIndex(step => step.stop)
      const arrival = trip.steps[i - 1].t, duration = trip.steps[i].t - arrival
      let elapsed = arrival + duration * random() * (activity === 'couch' ? .4 : .75)
      if (activity === 'inside' || activity === 'outside') elapsed = arrival * (.2 + .6 * random())
      if (activity === 'swim') elapsed = arrival - random() * 2
      trip.start = -elapsed
      active.set(trip.index, trip)
      return
    }
  }
  for (const choices of loungeSeats) populate('couch', choices)
  for (const side of [-1, 1]) {
    const choices = seats.filter(p => p[0] * side > 0).map(position => ({ position, turn: 0, stool: true }))
    populate('hallBar', choices)
  }
  for (const activity of ['bar', 'barDance', 'swing', 'wc', 'swim', 'inside', 'outside'] as const) populate(activity)

  const ballPosition: Vec3 = [0, 0, 0]
  const contacts = new Uint8Array(actors.length)
  return {
    active,
    moved,
    snapshot(now: number): GuestUpdate {
      return { now, snapshot: true, starts: [...active.values()], ends: [], dances: actors.map((a, i) => [i, a.idleClipIndex]) }
    },
    // Only the room kicks balls on behalf of guests. Clients receive the
    // initial impact once, just as they do for a real player's contact.
    updateBalls(now: number, balls: BallState[]) {
      let impacts = 0
      for (const trip of active.values()) {
        const step = sampleTrip(trip, now, ballPosition)
        shared.world.move(trip.index, ballPosition)
        const [x, y, z] = ballPosition
        let touching = 0
        if (!trip.steps[step].stop && !indoors(x, z)) {
          for (let i = 0; i < balls.length; i++) {
            const ball = balls[i], bit = 1 << i
            if (Math.abs(ball.position[0] - x) > 1.5 || Math.abs(ball.position[2] - z) > 1.5) continue
            if (contacts[trip.index] & bit) {
              if (separateBall(ball.position, x, y, z)) touching |= bit
            } else if (hitBeachBall(ball, x, y, z)) {
              touching |= bit
              impacts |= bit
            }
          }
        }
        contacts[trip.index] = touching
      }
      return impacts
    },
    tick(now: number): GuestUpdate {
      const update: GuestUpdate = { now, starts: [], ends: [], dances: [] }
      moved.clear()
      for (const [i, trip] of active) {
        const last = trip.steps[trip.steps.length - 1]
        if (now < trip.start + last.t) continue
        if (trip.relocate) {
          shared.set(i, last.x, last.z)
          moved.add(i)
          actors[i].idleClipIndex = last.stop!.clip!
          update.dances.push([i, actors[i].idleClipIndex])
        } else shared.world.move(i)
        update.ends.push(i)
        active.delete(i)
        contacts[i] = 0
      }
      for (let n = 0; n < 3; n++) {
        const index = Math.floor(random() * actors.length)
        if (active.has(index)) continue
        const actor = actors[index]
        actor.idleClipIndex = newDance(index, actor.position[0], actor.position[2])
        update.dances.push([index, actor.idleClipIndex])
      }
      // Reserve two slots for short changes of place even during long visits.
      if (active.size < maxTravelers) {
        let activity: Activity | undefined
        if (now >= nextVisit && active.size < maxTravelers - 2) {
          if (!bag.length) {
            bag.push(...activities)
            for (let i = bag.length - 1; i > 0; i--) {
              const j = Math.floor(random() * (i + 1))
              const a = bag[i]
              bag[i] = bag[j]
              bag[j] = a
            }
          }
          activity = bag[bag.length - 1]
          nextVisit = now + .6 + random() * .6
        } else if (now >= nextShuffle) {
          activity = 'shuffle'
          nextShuffle = now + 1 + random()
        }
        if (activity) {
          const trip = plan(activity, now)
          // Try a different guest or seat next time, never loop on an
          // obstructed destination or let a busy swing stall the room.
          if (activity !== 'shuffle' && (trip || ++retries >= 4)) {
            bag.pop()
            retries = 0
          }
          if (trip) {
            if (!trip.relocate && random() < .65) danceBreak(trip)
            active.set(trip.index, trip)
            update.starts.push(trip)
          }
        }
      }
      return update
    }
  }
}
