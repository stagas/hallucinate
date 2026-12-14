import { expect, test } from 'bun:test'
import { indoorDancerCount, partyDancers } from '../src/actors.ts'
import { createBeachBalls, stepBeachBalls } from '../src/ball-physics.ts'
import { encodeBalls } from '../src/beach-balls.ts'
import { crowdContact, staffForBars } from '../src/crowd-motion.ts'
import { createLocalBalls } from '../src/local-balls.ts'
import { createPlayerMotion } from '../src/player-motion.ts'
import type { Vec3 } from '../src/types.ts'
import { ballRepair, createSharedCrowd, crowdHash, encodeNudges, encodeWorldCheck } from '../src/world-sync.ts'

test('a nudged dancer deflects a falling ball at the same spot for the mover, observer and late joiner', () => {
  const dancers = partyDancers(), others = partyDancers(), joined = partyDancers()
  const mover = createSharedCrowd(dancers), observer = createSharedCrowd(others), late = createSharedCrowd(joined)
  const [x, y, z] = dancers[indoorDancerCount].position
  function drop(room: typeof mover) {
    const ball = { position: [x, 4, z] as Vec3, velocity: [0, -2, 0] as Vec3, active: true }
    for (let i = 0; i < 60 && ball.velocity[1] < 0; i++) stepBeachBalls([ball], 1, room.world)
    return ball
  }
  const initial = drop(mover)
  const pending = new Set<number>()
  const contact = crowdContact(dancers, index => {
    mover.world.move(index)
    pending.add(index)
  })
  const motion = createPlayerMotion([x, y, z + .59], contact)
  for (let i = 0; i < 30; i++) motion.move(1 / 60, 0, -5)
  expect(pending.has(indoorDancerCount)).toBe(true)
  expect(drop(observer)).toEqual(initial)
  observer.receive(new DataView(encodeNudges(dancers, pending).buffer))
  late.receive(new DataView(observer.snapshot().buffer))
  const after = drop(mover)
  expect(Math.hypot(after.velocity[0], after.velocity[2])).toBeGreaterThan(.1)
  expect(after).toEqual(drop(observer))
  expect(after).toEqual(drop(late))
  expect(crowdHash([...joined, ...staffForBars()])).toBe(crowdHash(dancers))
})

test('repair clears stale nudges and moves collision shapes across grid boundaries', () => {
  const dancers = partyDancers(), world = createSharedCrowd(dancers)
  const initial = world.snapshot()
  const i = dancers.length - 1
  const [x, , z] = dancers[i].position
  const hit = () => {
    const ball = { position: [x, 2.67, z] as Vec3, velocity: [0, -2, 0] as Vec3, active: true }
    stepBeachBalls([ball], 3, world.world)
    return ball.velocity[1]
  }
  expect(hit()).toBeGreaterThan(0)
  world.set(i, x + 7, z)
  expect(hit()).toBeLessThan(0)
  world.receive(new DataView(initial.buffer))
  expect(hit()).toBeGreaterThan(0)
  expect(world.snapshot()).toEqual(initial)
})

test('ball checks tolerate ordinary timing differences and repair only the diverged ball', () => {
  const server = createBeachBalls(), local = createLocalBalls()
  server[0].active = true
  server[0].velocity = [1, 5, 0]
  local.receive(new DataView(encodeBalls(server).buffer))
  const check = () => local.checks.receive(new DataView(encodeWorldCheck([], server).buffer))
  local.update(.2)
  stepBeachBalls(server, 6)
  check()
  expect(local.checks.repair(30)).toBe(0)
  stepBeachBalls(server, 12)
  check()
  local.update(.2)
  expect(local.checks.repair(30)).toBe(0)
  server[2].position[0] += 1
  check()
  expect(local.checks.repair(29)).toBe(0)
  expect(local.checks.repair(1)).toBe(4)
  check()
  local.receive(new DataView(encodeBalls(server, 4).slice().buffer))
  expect(local.checks.repair(30)).toBe(0)
})

test('a stale matching sample cannot hide drift on an idle client', () => {
  const balls = createBeachBalls(), local = createLocalBalls()
  local.receive(new DataView(encodeBalls(balls).buffer))
  local.balls[1].position[0] += 1
  local.checks.receive(new DataView(encodeWorldCheck([], balls).buffer))
  expect(local.checks.repair(30)).toBe(2)
})

test('a late repair cannot rewind a new hit', () => {
  const balls = createBeachBalls(), local = createLocalBalls()
  local.receive(new DataView(encodeBalls(balls).buffer))
  balls[0].position[0] += 2
  local.checks.receive(new DataView(encodeWorldCheck([], balls).buffer))
  expect(local.checks.repair(30)).toBe(1)
  const repair = encodeBalls(balls, 1)
  repair[0] = ballRepair
  const [x, , z] = local.balls[0].position
  expect(local.update(.02, [x, 0, z - 1])).toBeDefined()
  const position: Vec3 = [...local.balls[0].position]
  local.receive(new DataView(repair.buffer, repair.byteOffset, repair.byteLength))
  expect(local.balls[0].position).toEqual(position)
  expect(local.balls[0].active).toBe(true)
})
