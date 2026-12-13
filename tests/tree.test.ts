import { expect, test } from 'bun:test'
import { characterSoleHeight } from '../src/character-data.ts'
import { sweepBuilding } from '../src/entrance-camera.ts'
import { createPlayerMotion } from '../src/player-motion.ts'
import { growTree } from '../src/tree-geometry.ts'
import { tree } from '../src/tree-site.ts'
import type { Vec3 } from '../src/types.ts'
import { walkable } from '../src/venue.ts'

test('the tree stands on the right when walking out, blocking movement and camera rays through its trunk', () => {
  const { x, z, radius } = tree
  expect(x).toBeLessThan(0)
  expect(z).toBeGreaterThan(0)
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
  let height = 0, width = 0, lower = 0, upper = 0
  for (let i = 0; i < vertices.length; i += 10) {
    height = Math.max(height, vertices[i + 1])
    width = Math.max(width, Math.abs(vertices[i]), Math.abs(vertices[i + 2]))
    if (vertices[i + 9] === 1) {
      const radius = Math.hypot(vertices[i], vertices[i + 2])
      if (vertices[i + 1] < 10) lower = Math.max(lower, radius)
      if (vertices[i + 1] > 20) upper = Math.max(upper, radius)
    }
  }
  expect(lower).toBeGreaterThan(18)
  expect(upper).toBeGreaterThan(0)
  expect(upper).toBeLessThan(lower * .5)
  expect(height).toBeGreaterThan(20)
  expect(height).toBeLessThan(31)
  expect(width).toBeLessThan(22)
})
