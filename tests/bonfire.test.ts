import { expect, test } from 'bun:test'
import { characterSoleHeight } from '../src/character-data.ts'
import { buildCourtyard } from '../src/courtyard-mesh.ts'
import { availableSeat, fireLounge, standBesideSeat, yardSeats } from '../src/courtyard.ts'
import { sweepBuilding } from '../src/entrance-camera.ts'
import { createPlayerMotion } from '../src/player-motion.ts'
import type { Vec3 } from '../src/types.ts'
import { floorAt, walkable } from '../src/venue.ts'
import { bonfire } from '../src/yard-obstacles.ts'

const { x, z, radius } = bonfire

test('each of the four couches seats three guests facing the fire with space to stand up', () => {
  expect([x, z]).toEqual([39.3, 22.5])
  const seats = yardSeats.filter(({ position: p }) => Math.hypot(p[0] - x, p[2] - z) < 5)
  expect(seats).toHaveLength(12)
  expect(fireLounge.turns).toHaveLength(4)
  for (const turn of fireLounge.turns) {
    const row = seats.filter(seat => seat.turn === turn)
    expect(row).toHaveLength(3)
    for (const seat of row) {
      const p: Vec3 = [...seat.position]
      expect(seat.stool).toBeFalse()
      expect((x - p[0]) * Math.sin(turn) + (z - p[2]) * Math.cos(turn)).toBeCloseTo(fireLounge.sofaRadius - .12)
      standBesideSeat(p, turn)
      expect(Math.hypot(p[0] - x, p[2] - z)).toBeGreaterThan(bonfire.paving)
      expect(floorAt(p[0], p[2], .19)).toBe(0)
      p[1] = characterSoleHeight
      expect(availableSeat(p, new Map())).toBe(seat)
    }
  }
})

test('the gaps lead onto the paving and movement stops at the metal rim', () => {
  expect(walkable(x, z)).toBeFalse()
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const p: Vec3 = [x + 5 * dx, characterSoleHeight, z + 5 * dz]
    createPlayerMotion(p).move(2, -dx * 5, -dz * 5)
    expect(p[1]).toBeCloseTo(characterSoleHeight + bonfire.step)
    expect((p[0] - x) * dx + (p[2] - z) * dz).toBeCloseTo(radius + .19, 1)
  }
  expect(sweepBuilding([x, .4, z - 3], [x, .4, z + 3], .2)).toBeLessThan(.5)
  expect(sweepBuilding([x, 1.5, z - 3], [x, 1.5, z + 3], .2)).toBe(1)
})

test('the fire and sofas share one opaque and one glow batch at each detail level', () => {
  const { data, batches } = buildCourtyard()
  const fire = batches.filter(b => b.center[0] === x && b.center[2] === z)
  expect(fire).toHaveLength(2)
  const near = fire.find(b => b.detail === 'near')!, far = fire.find(b => b.detail === 'far')!
  expect(far.count).toBeLessThan(near.count / 10)
  for (const batch of [near, far]) {
    const { first, count, halos } = batch
    expect(count % 3).toBe(0)
    expect(halos).toBeGreaterThan(0)
    expect(data.subarray(first * 11, (first + count + halos) * 11).every(Number.isFinite)).toBeTrue()
  }
})
