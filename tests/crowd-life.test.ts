import { expect, test } from 'bun:test'
import { createCrowdLife } from '../server/crowd-life.ts'
import { partyDancers } from '../src/actors.ts'
import { createBeachBalls } from '../src/ball-physics.ts'
import { drinks } from '../src/bars.ts'
import { hall } from '../src/berghain.ts'
import { characterRunSpeed } from '../src/character-data.ts'
import { pavilionFloor, seatingGroups } from '../src/courtyard.ts'
import { createGuestMotion } from '../src/guest-motion.ts'
import { decodeGuests, encodeGuests, type GuestUpdate, sampleTrip } from '../src/guest-trips.ts'
import { deepWater, shoreDistance, shoreline, swimLimit } from '../src/island.ts'
import { anchors, createTreeSwing } from '../src/tree-swing.ts'
import type { Vec3 } from '../src/types.ts'
import { indoors } from '../src/venue.ts'
import { createSharedCrowd, crowdHash, encodeNudges } from '../src/world-sync.ts'

function room() {
  const actors = partyDancers()
  const shared = createSharedCrowd(actors)
  return { actors, shared, life: createCrowdLife(actors, shared, () => false) }
}

function client() {
  const homes = partyDancers(), visible = homes.slice()
  const shared = createSharedCrowd(homes)
  const swings = anchors.map(createTreeSwing)
  const orders: string[] = [], water: string[] = [], doors = new Set<number>()
  const local = { ...homes[0], position: [0, 0, -40] as Vec3 }
  const motion = createGuestMotion(visible, homes, shared, local, new Map(), swings, {
    order: (_, actor, drink) => {
      expect(actor.seatPose).toBe('chair')
      expect(drinks).toContain(drink)
      orders.push(drink)
    },
    useWater: fixture => water.push(fixture.kind),
    pushDoor: index => {
      doors.add(index)
    }
  })
  function receive(update: GuestUpdate) {
    motion.receive(decodeGuests(new DataView(encodeGuests(update).buffer)), update.now)
  }
  function frame(t: number) {
    for (const ride of swings) ride.update(.05)
    motion.update(t, .05)
  }
  return { visible, shared, homes, local, orders, water, doors, swings, receive, frame }
}

test('new rooms start mid-visit across the lounges, bars, swing, WC and water', () => {
  const { actors, life } = room()
  const c = client()
  c.receive(life.snapshot(0))
  c.frame(0)
  const roaming = c.visible.filter(p => p.roaming)
  for (const group of seatingGroups) {
    expect(roaming.some(({ position: [x, , z], seatPose }) => seatPose === 'bench' && Math.hypot(group.x - x, group.z - z) < group.sofaRadius + .5))
      .toBeTrue()
  }
  expect(roaming.some(p => p.mode === 'swimMove')).toBeTrue()
  expect(roaming.some(p => p.idleClipIndex && pavilionFloor(p.position[0], p.position[2]))).toBeTrue()
  expect(c.swings.some(ride => ride.rider?.roaming)).toBeTrue()
  const runner = roaming.find(p => p.mode === 'run')!
  const start = runner.distance!
  c.frame(.05)
  expect(runner.distance! - start).toBeCloseTo(characterRunSpeed * .05)
  expect(runner.motionBlend).toBeGreaterThan(0)
  for (let i = 2; i < 400; i++) c.frame(i / 20)
  expect(c.orders).toHaveLength(3)
  expect(c.water).toEqual(['toilet', 'tap'])
  expect([...c.doors].some(i => i >= 2)).toBeTrue()
  expect(crowdHash(c.homes)).toBe(crowdHash(actors))
  expect(c.swings.every(ride => !ride.rider)).toBeTrue()
})

test('room updates keep dance changes, relocations and late arrivals aligned', () => {
  const { actors, life, shared } = room()
  const c = client()
  c.receive(life.snapshot(0))
  let moves = 0
  for (let i = 1; i <= 120; i++) {
    const update = life.tick(i / 2)
    if (life.moved.size) {
      moves += life.moved.size
      c.shared.receive(new DataView(encodeNudges(actors, life.moved).buffer))
    }
    c.receive(update)
    c.frame(i / 2)
  }
  expect(moves).toBeGreaterThan(0)
  expect(c.homes.map(a => a.idleClipIndex)).toEqual(actors.map(a => a.idleClipIndex))
  expect(crowdHash(c.homes)).toBe(crowdHash(actors))
  const late = client()
  late.shared.receive(new DataView(shared.snapshot().buffer))
  late.receive(life.snapshot(60))
  late.frame(60)
  for (const [i, actor] of c.visible.entries()) {
    if (actor.seatPose === 'swing') continue
    expect(late.visible[i].position).toEqual(actor.position)
    expect(late.visible[i].mode).toBe(actor.mode)
  }
})

test('outings favor stage changes, pause for dances, and choose a nearby beach for rare swims', () => {
  const { life } = room()
  let crossings = 0, breaks = 0, couches = 0, swims = 0, visits = 0
  const beaches = new Set<number>()
  for (let n = 0; n < 1800; n++) {
    const update = life.tick(n * .5)
    expect(life.active.size).toBeLessThanOrEqual(20)
    for (const trip of update.starts) {
      if (trip.relocate) continue
      visits++
      const { steps } = trip
      const first = steps[0]
      let crossed = false
      for (let i = 1; i < steps.length; i++) {
        const a = steps[i - 1], b = steps[i]
        expect(b.t).toBeGreaterThan(a.t)
        if (indoors(a.x, a.z) !== indoors(b.x, b.z)) {
          expect(Math.abs(a.x)).toBeLessThan(hall.doorWidth / 2)
          expect(Math.abs(b.x)).toBeLessThan(hall.doorWidth / 2)
          crossed = true
        }
        if (b.stop?.action === 'dance' && b.t - a.t > 2 && b.t - a.t < 8) {
          expect(steps[i + 1].stop).toBeUndefined()
          breaks++
        }
        if (b.stop?.action === 'couch') {
          expect(b.t - a.t).toBeGreaterThanOrEqual(45)
          couches++
        }
        if (b.stop?.action === 'float') {
          const [sx, sz] = [steps[i - 2].x, steps[i - 2].z]
          const nearest = Math.min(...shoreline.map(([x, z]) => Math.hypot(x - first.x, z - first.z)))
          expect(Math.hypot(sx - first.x, sz - first.z)).toBeLessThan(nearest + 14)
          expect(deepWater(b.x, b.z)).toBeTrue()
          expect(shoreDistance(b.x, b.z)).toBeLessThan(swimLimit)
          beaches.add(Math.round(sx / 4))
          swims++
        }
      }
      if (crossed) crossings++
      expect(steps.at(-1)!.x).toBe(first.x)
      expect(steps.at(-1)!.z).toBe(first.z)
    }
  }
  expect(crossings).toBeGreaterThan(.36 * visits)
  expect(breaks).toBeGreaterThan(.35 * visits)
  expect(couches).toBeGreaterThan(.12 * visits)
  expect(couches).toBeLessThan(crossings)
  expect(swims).toBeLessThan(.03 * visits)
  expect(beaches.size).toBeGreaterThan(1)
})

test('a passing guest launches a stationary ball once and leaves the other balls alone', () => {
  const { life } = room()
  const balls = createBeachBalls()
  const runner = [...life.active.values()].find(t => {
    const p: Vec3 = [0, 0, 0]
    const i = sampleTrip(t, 0, p)
    return !t.steps[i].stop && p[2] > 4 && p[1] > 0
  })!
  const p: Vec3 = [0, 0, 0]
  sampleTrip(runner, 0, p)
  balls[0].position = [p[0], p[1] + .9, p[2] - 1]
  expect(life.updateBalls(0, balls)).toBe(1)
  expect(balls[0].velocity[1]).toBe(7)
  expect(life.updateBalls(.01, balls)).toBe(0)
  expect(balls.slice(1).every(b => !b.active)).toBeTrue()
})

test('guests yield a seat to a player without claiming the player’s swing', () => {
  const { life } = room()
  const c = client()
  const trip = [...life.active.values()].find(t => t.steps.some(s => s.stop?.action === 'couch'))!
  const seat = trip.steps.find(s => s.stop?.action === 'couch')!.stop!.seat!
  c.receive(life.snapshot(0))
  c.frame(0)
  expect(c.visible[trip.index].seated).toBeTrue()
  c.local.position = [...seat]
  c.local.seated = true
  c.frame(.05)
  expect(c.visible[trip.index].seated).toBeFalse()
  expect(c.visible[trip.index].position).not.toEqual(seat)
  const ride = c.swings.find(s => s.rider)!
  ride.release(ride.rider!)
  ride.sit(c.local)
  c.frame(.1)
  expect(ride.rider).toBe(c.local)
})
