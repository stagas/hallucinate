import { expect, test } from 'bun:test'
import { createCrowd } from '../src/actors.ts'
import { createBeachBalls, hitBeachBalls, stepBeachBalls } from '../src/ball-physics.ts'
import { ballRadius as r, encodeBalls } from '../src/beach-balls.ts'
import { characterRunSpeed, characterSoleHeight } from '../src/character-data.ts'
import { entranceLounge } from '../src/courtyard.ts'
import { islandSurface, islandZ, seaLevel, shoreDistance, shoreline, swimLimit } from '../src/island.ts'
import { createLocalBalls as createBallView } from '../src/local-balls.ts'
import { stagePoint } from '../src/open-air.ts'
import { createPlayerMotion } from '../src/player-motion.ts'
import type { Vec3 } from '../src/types.ts'
import { roundProps } from '../src/yard-obstacles.ts'

function moving(position: Vec3, velocity: Vec3) {
  return { position, velocity, active: true }
}

test('three stationary beach balls sleep until touched, launch high and far and settle', () => {
  const balls = createBeachBalls()
  expect(balls).toHaveLength(3)
  expect(stepBeachBalls(balls)).toBe(0)
  const { position: p, velocity: v } = balls[1]
  const z = p[2]
  expect(hitBeachBalls(balls, p[0], 2, z - 1)).toBe(false)
  expect(hitBeachBalls(balls, p[0], 0, z - r - .46)).toBe(true)
  for (let i = 0; i < 20; i++) expect(stepBeachBalls(balls)).toBe(2)
  expect(p[1]).toBeGreaterThan(4.8)
  expect(p[2] - z).toBeGreaterThan(4.7)
  let rebounds = 0
  for (let i = 0; i < 180; i++) {
    const falling = v[1] < 0
    stepBeachBalls(balls)
    if (falling && v[1] > 0) {
      if (!rebounds) expect(p[2] - z).toBeGreaterThan(9)
      rebounds++
    }
    expect(p[1]).toBeGreaterThanOrEqual(r)
  }
  expect(rebounds).toBeGreaterThan(2)
  expect(stepBeachBalls(balls)).toBe(0)
  expect(v).toEqual([0, 0, 0])
})

test('running into a ball stops at contact even before a server reply, with room to slide past', () => {
  const view = createBallView(), balls = createBeachBalls()
  const [x, , z] = balls[1].position
  const player: Vec3 = [x, characterSoleHeight, z - 2]
  const motion = createPlayerMotion(player, undefined, undefined, undefined, undefined, view.balls)
  motion.move(.45, 0, characterRunSpeed)
  expect(z - player[2]).toBeCloseTo(r + .46)
  view.receive(new DataView(encodeBalls(balls).buffer))
  expect(view.update(.016, player)).toBeDefined()
  expect(hitBeachBalls(balls, x, player[1], Math.round(player[2] * 100) / 100)).toBe(true)
  motion.move(.15, characterRunSpeed, 1)
  expect(player[0]).toBeGreaterThan(x + .6)
  expect(Math.hypot(player[0] - x, player[2] - z)).toBeGreaterThanOrEqual(r + .46 - 1e-6)
  stepBeachBalls(balls)
  expect(balls[1].position[2]).toBeGreaterThan(z)
})

test('a late incoming packet and a deep server overlap both separate the ball from the player', () => {
  const balls = createBeachBalls(), view = createBallView()
  const [x, , z] = balls[0].position
  const player: Vec3 = [x, characterSoleHeight, z - r - .46]
  balls[0].position[2] -= .75
  view.receive(new DataView(encodeBalls(balls, 1).slice().buffer))
  for (let i = 0; i < 5; i++) {
    view.update(.01, player)
    expect(view.balls[0].position[2] - player[2]).toBeGreaterThanOrEqual(r + .46 - 1e-6)
  }
  expect(hitBeachBalls(balls, ...player)).toBe(true)
  expect(balls[0].position[2] - player[2]).toBeCloseTo(r + .46)
  balls[0].position = [x, 2.2, player[2]]
  expect(hitBeachBalls(balls, ...player)).toBe(true)
  expect(balls[0].position[1]).toBeCloseTo(player[1] + 1.7 + r)
})

test('ball impacts transfer momentum, wake a neighbour, and handle exact overlap', () => {
  const balls = createBeachBalls()
  const [a, b] = balls
  a.position = [0, r, 7]
  a.velocity = [2.8, 0, 0]
  a.active = true
  b.position = [2 * r, r, 7]
  expect(stepBeachBalls(balls)).toBe(3)
  expect(b.velocity[0]).toBeGreaterThan(2)
  expect(b.position[0] - a.position[0]).toBeGreaterThanOrEqual(2 * r)
  b.position = [...a.position]
  stepBeachBalls(balls)
  expect(b.position.every(Number.isFinite)).toBe(true)
  expect(b.position[0] - a.position[0]).toBeGreaterThanOrEqual(2 * r)
})

test('walls, stage screen, rotated couch backs, tree and dancers deflect the ball', () => {
  const wall = moving([4, 1, r + .16], [1, 0, -2])
  const stage = moving(stagePoint(0, 2, r), [0, 0, 2])
  const tree = roundProps[0]
  const trunk = moving([tree.x + tree.radius + r, 1, tree.z], [-2, 0, 0])
  const [x, , z] = createCrowd(true).sort((a, b) => b.position[0] - a.position[0])[0].position
  const npc = moving([x + r + .32, 1, z], [-2, 0, 0])
  const back = entranceLounge.furniture.find(f => f.top > .8 && f.w > 1)!
  const { c, s } = back
  const couch = moving([back.x - s * (back.d + r), r, back.z - c * (back.d + r)], [2 * s, 0, 2 * c])
  for (const b of [wall, stage, trunk, npc, couch]) stepBeachBalls([b])
  expect(wall.velocity[0]).toBeGreaterThan(0)
  expect(wall.velocity[2]).toBeGreaterThan(0)
  expect(stage.velocity[2]).toBeLessThan(0)
  expect(trunk.velocity[0]).toBeGreaterThan(0)
  expect(npc.velocity[0]).toBeGreaterThan(0)
  expect(couch.velocity[0] * s + couch.velocity[2] * c).toBeLessThan(0)
})

test('the beach slopes downhill, water supports a ball, and the swim limit keeps it reachable', () => {
  const beach = moving([82, islandSurface(82, islandZ) + r, islandZ], [0, -1, 0])
  stepBeachBalls([beach])
  expect(beach.velocity[0]).toBeGreaterThan(0)
  const limit = shoreline[0][0] + swimLimit
  const sea = moving([limit - r, seaLevel + r, islandZ], [2, -1, 0])
  stepBeachBalls([sea])
  expect(sea.velocity[0]).toBeLessThan(0)
  for (let i = 0; i < 100; i++) stepBeachBalls([sea])
  expect(sea.active).toBe(true)
  expect(sea.position[0]).toBeLessThan(limit - r - 1)
  const start = sea.position[0], height = sea.position[1]
  let bob = 0
  for (let i = 0; i < 80; i++) {
    stepBeachBalls([sea])
    bob = Math.max(bob, Math.abs(sea.position[1] - height))
  }
  expect(bob).toBeGreaterThan(.05)
  expect(start - sea.position[0]).toBeGreaterThan(1)
  expect(start - sea.position[0]).toBeLessThan(2.5)
  expect(sea.position[1]).toBeGreaterThan(seaLevel)
  expect(sea.position[1]).toBeLessThan(seaLevel + r)
  const drifting = structuredClone(sea)
  for (let i = 0; i < 2000 && drifting.active; i++) stepBeachBalls([drifting])
  expect(drifting.active).toBe(false)
  expect(Math.abs(shoreDistance(drifting.position[0], drifting.position[2]))).toBeLessThan(.5)
  expect(hitBeachBalls([sea], sea.position[0] - 1, seaLevel - .8, islandZ)).toBe(true)
})

test('a ball at the apex falls and a ball stranded on a high speaker rolls back into play', () => {
  const apex = moving([0, 1.8, 6], [0, .07, 0])
  stepBeachBalls([apex])
  expect(apex.position[1]).toBeLessThan(1.8)
  expect(apex.active).toBe(true)
  const speaker = moving(stagePoint(-9, 1.93 + r, 3.9), [0, 0, 0])
  for (let i = 0; i < 500 && speaker.active; i++) stepBeachBalls([speaker])
  expect(speaker.active).toBe(false)
  expect(speaker.position[1]).toBeLessThan(2)
})

test('a contact starts immediately and the peer reproduces the flight without further packets', () => {
  const local = createBallView(), peer = createBallView()
  const initial = new DataView(encodeBalls(createBeachBalls()).buffer)
  local.receive(initial)
  peer.receive(initial)
  const ball = local.balls[0], rotation = ball.rotation
  const [x, , z] = ball.position
  const player: Vec3 = [x, 0, z - 1.36]
  const hit = local.update(1 / 60, player)!
  expect(ball.position[1]).toBeGreaterThan(r)
  peer.receive(new DataView(hit.buffer, hit.byteOffset, hit.byteLength))
  peer.update(1 / 60)
  for (let i = 0; i < 180; i++) {
    expect(local.update(1 / 60, player)).toBeUndefined()
    peer.update(1 / 60)
  }
  expect(ball.rotation).not.toEqual(rotation)
  expect(peer.balls[0].position).toEqual(ball.position)
})
