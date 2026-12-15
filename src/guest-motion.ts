import { drinks } from './bars.ts'
import { doorX } from './berghain.ts'
import { guestHeight, type GuestUpdate, sampleTrip, type Trip } from './guest-trips.ts'
import { deepWater, seaLevel } from './island.ts'
import { smoothAngle } from './math.ts'
import { doorwayZ } from './swing-doors.ts'
import type { createTreeSwing } from './tree-swing.ts'
import type { Player, Vec3 } from './types.ts'
import { type Fixture, fixtures, stallFront, stalls, washroom } from './washroom.ts'
import type { createSharedCrowd } from './world-sync.ts'

export type GuestEvents = {
  order(index: number, actor: Player, drink: string): void
  useWater(fixture: Fixture, peer: Player): void
  pushDoor(index: number, angle: number): void
}
type Visitor = { actor: Player; trip: Trip; step: number; yielded: boolean }
type Swing = ReturnType<typeof createTreeSwing>

// The shared crowd retains the last agreed dance spots for nudges and
// checksums. Only travelers temporarily leave the batched dancer renderer.
export function createGuestMotion(
  crowd: Player[],
  homes: Player[],
  shared: ReturnType<typeof createSharedCrowd>,
  local: Player,
  peers: ReadonlyMap<number, Player>,
  swings: Swing[],
  events: GuestEvents
) {
  const active = new Map<number, Visitor>()
  const sample: Vec3 = [0, 0, 0]
  let offset = 0

  function finish(index: number) {
    const guest = active.get(index)
    if (!guest) return
    for (const swing of swings) swing.release(guest.actor)
    crowd[index] = homes[index]
    shared.world.move(index)
    active.delete(index)
  }
  function reset() {
    for (const index of active.keys()) finish(index)
  }
  function occupied([x, , z]: Vec3) {
    if ((local.position[0] - x) ** 2 + (local.position[2] - z) ** 2 < .6 ** 2) return true
    for (const { position: p } of peers.values()) {
      if ((p[0] - x) ** 2 + (p[2] - z) ** 2 < .6 ** 2) return true
    }
    return false
  }
  function doors(x: number, z: number, dx: number, dz: number) {
    if (Math.abs(x - doorX) < 1.5 && Math.abs(z - doorwayZ) < 1.65 && dz) {
      const angle = Math.sign(dz) * Math.min(1.34, 1.65 + Math.sign(dz) * (z - doorwayZ))
      // Keep the other leaf free for traffic in the opposite direction.
      if (x < doorX) events.pushDoor(0, angle)
      else events.pushDoor(1, -angle)
    }
    const u = x - washroom.x, v = z - washroom.z
    if (Math.abs(u) > 7 || Math.abs(v) > 7) return
    const depth = u * washroom.s + v * washroom.c - stallFront
    if (Math.abs(depth) > 1.4) return
    const side = u * washroom.c - v * washroom.s
    for (const stall of stalls) {
      if (Math.abs(side - stall.doorU) > .55) continue
      const dir = Math.sign(dx * washroom.s + dz * washroom.c)
      events.pushDoor(stall.index + 2, -dir * Math.min(1.4, 1.4 + depth * dir))
    }
  }

  return {
    reset,
    receive(update: GuestUpdate, seconds: number) {
      const delta = update.now - seconds
      if (update.snapshot) {
        reset()
        offset = delta
      } else {
        // Avoid visible speed changes from packet jitter.
        offset += Math.abs(delta - offset) > .5 ? delta - offset : (delta - offset) * .075
      }
      for (const index of update.ends) finish(index)
      for (const [index, clip] of update.dances) homes[index].idleClipIndex = clip
      for (const trip of update.starts) {
        const home = homes[trip.index]
        const actor: Player = { ...home, position: [...home.position], crowdDancer: false, roaming: true, idleClipIndex: 0 }
        crowd[trip.index] = actor
        active.set(trip.index, { actor, trip, step: 0, yielded: false })
      }
    },
    update(seconds: number, dt: number) {
      const now = seconds + offset
      for (const guest of active.values()) {
        const { actor, trip } = guest
        const i = sampleTrip(trip, now, sample)
        const from = trip.steps[i - 1], to = trip.steps[i], stop = to.stop
        const first = guest.step === 0
        const entering = guest.step !== i
        guest.step = i
        const p = actor.position
        const dx = to.x - from.x, dz = to.z - from.z
        const swimming = sample[1] < seaLevel && deepWater(sample[0], sample[2])
        const moving = !stop
        if (moving) {
          if (!first) actor.distance = (actor.distance ?? 0) + Math.hypot(sample[0] - p[0], sample[2] - p[2])
          doors(sample[0], sample[2], dx, dz)
        }
        const turn = stop?.turn ?? Math.atan2(dx, dz)
        actor.turn = first ? turn : smoothAngle(actor.turn, turn, 14, dt)
        actor.motionBlend = swimming ? 0 : actor.motionBlend + (Number(moving) - actor.motionBlend) * (1 - Math.exp(-19 * dt))
        actor.mode = swimming ? (moving ? 'swimMove' : 'swimStand') : moving ? 'run' : 'stand'
        actor.idleClipIndex = stop?.clip ?? 0
        actor.crowdDancer = actor.idleClipIndex > 0
        shared.world.move(trip.index, sample)
        if (stop?.action === 'swing') {
          const swing = swings[stop.fixture!]
          if (entering && !swing.rider && !occupied(sample)) swing.sit(actor)
          if (swing.rider === actor) continue
        } else if (actor.seatPose === 'swing') {
          for (const swing of swings) swing.release(actor)
        }
        if (stop?.seat && occupied(sample)) guest.yielded = true
        actor.seated = !!stop?.seat && !guest.yielded
        actor.seatPose = actor.seated ? (stop?.action === 'couch' ? 'bench' : 'chair') : undefined
        if (stop?.seat && guest.yielded) {
          p[0] = to.x
          p[1] = guestHeight(to.x, to.z)
          p[2] = to.z
        } else {
          p[0] = sample[0]
          p[1] = sample[1]
          p[2] = sample[2]
        }
        if (!entering || !stop) continue
        if (!guest.yielded && stop.drink !== undefined && now - trip.start - from.t < 1) events.order(trip.index, actor, drinks[stop.drink])
        if ((stop.action === 'flush' && !guest.yielded || stop.action === 'wash') && !occupied(p)) {
          events.useWater(fixtures[stop.fixture!], actor)
        }
      }
    }
  }
}
