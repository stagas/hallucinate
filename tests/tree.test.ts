import { expect, test } from 'bun:test'
import { createPlayer } from '../src/actors.ts'
import { characterSoleHeight } from '../src/character-data.ts'
import { streetLooks } from '../src/character-style.ts'
import { sweepBuilding } from '../src/entrance-camera.ts'
import { createPlayerMotion } from '../src/player-motion.ts'
import { layout } from '../src/layout.ts'
import { openAirScreen, stageLocal } from '../src/open-air.ts'
import { growTree } from '../src/tree-geometry.ts'
import { rotateTree, tree, uplights } from '../src/tree-site.ts'
import { anchors, besideSwing, createTreeSwing, onSwingArc, swing, swingPosition } from '../src/tree-swing.ts'
import type { Vec3 } from '../src/types.ts'
import { walkable } from '../src/venue.ts'

test('the tree stands on the left when walking out, blocking movement and camera rays through its trunk', () => {
  const { x, z, radius } = tree
  expect([x, z, tree.scale]).toEqual([layout.tree.x, layout.tree.z, .7])
  expect(x).toBeGreaterThan(0)
  expect(swing.pivot - swing.length).toBeCloseTo(.65)
  for (const seat of anchors) {
    // A ray in the rider's direction should hit the middle of the stage screen.
    const [u, v] = stageLocal(seat.x, seat.z)
    const [nextU, nextV] = stageLocal(seat.x + Math.sin(seat.turn), seat.z + Math.cos(seat.turn))
    expect(nextV).toBeLessThan(v)
    const hit = u + (nextU - u) * v / (v - nextV)
    expect(Math.abs(hit)).toBeLessThan(openAirScreen.half / 2)
  }
  expect(walkable(x, z)).toBeFalse()
  const p: Vec3 = [x, characterSoleHeight, z - 5]
  createPlayerMotion(p).move(2, 0, 5)
  expect(p[2]).toBeLessThan(z - radius)
  expect(p[2]).toBeGreaterThan(z - radius - .3)
  expect(sweepBuilding([x, 1, z - 5], [x, 1, z + 5], .18)).toBeLessThan(.5)
  expect(sweepBuilding([x + 3, 1, z - 5], [x + 3, 1, z + 5], .18)).toBe(1)
})

test('tree mesh has valid triangles and a tapered crown inside its culling bounds', () => {
  const { vertices, indices } = growTree()
  expect(indices.length % 3).toBe(0)
  expect(indices.every(i => i < vertices.length / 10)).toBeTrue()
  expect(vertices.every(Number.isFinite)).toBeTrue()
  const fixtures = uplights.map(([x, z]) => rotateTree(x, z))
  let height = 0, width = 0, lower = 0, upper = 0
  for (let i = 0; i < vertices.length; i += 10) {
    const kind = vertices[i + 9]
    if (kind >= 2 && kind <= 6) {
      const centers = kind === 2 ? fixtures : [fixtures[kind - 3]]
      expect(centers.some(([x, z]) => Math.hypot(vertices[i] - x, vertices[i + 2] - z) < .291 * tree.scale)).toBeTrue()
    }
    if (kind >= 7) continue
    height = Math.max(height, vertices[i + 1])
    width = Math.max(width, Math.abs(vertices[i]), Math.abs(vertices[i + 2]))
    if (vertices[i + 9] === 1) {
      const radius = Math.hypot(vertices[i], vertices[i + 2])
      if (vertices[i + 1] < 10 * tree.scale) lower = Math.max(lower, radius)
      if (vertices[i + 1] > 14 * tree.scale) upper = Math.max(upper, radius)
    }
  }
  expect(lower).toBeCloseTo(13.85 * .8, 1)
  expect(upper).toBeGreaterThan(0)
  expect(upper).toBeLessThan(lower * .5)
  expect(height).toBeCloseTo(19.70 * .7, 1)
  expect(height).toBeLessThan(22 * tree.scale)
  expect(width).toBeLessThan(18 * tree.scale)
})

test('the tree swing carries a single rider on taut ropes and coasts to rest when vacated', () => {
  const ride = createTreeSwing()
  const actor = createPlayer(streetLooks[0].style, [besideSwing.x, characterSoleHeight, besideSwing.z], 42)
  expect(ride.near(actor.position)).toBeTrue()
  ride.sit(actor)
  ride.sit(createPlayer(streetLooks[1].style, [swing.x, 0, swing.z], 43))
  expect(ride.rider).toBe(actor)
  expect(actor.seatPose).toBe('swing')
  let min = 0, max = 0, stretch = 0
  for (let i = 0; i < 450; i++) {
    ride.update(1 / 45)
    const [x, y, z] = actor.position
    stretch = Math.max(stretch, Math.abs(Math.hypot(x - swing.x, y - swing.pivot, z - swing.z) - swing.length))
    min = Math.min(min, ride.angle)
    max = Math.max(max, ride.angle)
  }
  expect(stretch).toBeLessThan(1e-6)
  expect(min).toBeLessThan(-.44)
  expect(max).toBeGreaterThan(.44)
  const angle = ride.angle
  ride.release(actor)
  expect(actor.seated).toBeFalse()
  expect(actor.position[1]).toBe(characterSoleHeight)
  expect(walkable(actor.position[0], actor.position[2])).toBeTrue()
  expect(ride.angle).toBe(angle)
  ride.update(.05)
  expect(ride.angle).not.toBe(angle)
  for (let i = 0; i < 240; i++) ride.update(.05)
  expect(ride.angle).toBe(0)
})

test('remote swing positions interpolate along the arc and resolve a simultaneous mount', () => {
  const ride = createTreeSwing()
  const local = createPlayer(streetLooks[0].style, [swing.x, 0, swing.z], 1)
  const remote = createPlayer(streetLooks[1].style, [swing.x, 0, swing.z], 2)
  const point: Vec3 = [0, 0, 0]
  ride.sit(local)
  swingPosition(point, -.44)
  ride.receive(remote, ...point)
  expect(ride.rider).toBe(remote)
  expect(local.seated).toBeFalse()
  swingPosition(point, .44)
  ride.receive(remote, ...point)
  ride.update(.04)
  expect(ride.angle).toBeGreaterThan(-.44)
  expect(ride.angle).toBeLessThan(.44)
  expect(onSwingArc(...remote.position)).toBeTrue()
  expect(onSwingArc(swing.x, 0, swing.z)).toBeFalse()
})
