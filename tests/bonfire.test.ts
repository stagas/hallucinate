import { expect, test } from 'bun:test'
import { characterSoleHeight } from '../src/character-data.ts'
import { buildCourtyard } from '../src/courtyard-mesh.ts'
import { availableSeat, fireLounge, standBesideSeat, yardSeats } from '../src/courtyard.ts'
import { sweepBuilding } from '../src/entrance-camera.ts'
import { layout, local, placed, world } from '../src/layout.ts'
import { nearPhotoWall, wallHalf, wallHeight, wallOffset } from '../src/photo-wall.ts'
import { createPlayerMotion } from '../src/player-motion.ts'
import type { Vec3 } from '../src/types.ts'
import { floorAt, walkable } from '../src/venue.ts'
import { bonfire } from '../src/yard-obstacles.ts'

const { x, z, radius } = bonfire

test('each of the four couches seats three guests facing the fire with space to stand up', () => {
  expect([x, z]).toEqual([layout.fireLounge.x, layout.fireLounge.z])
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
  for (const turn of fireLounge.turns) {
    const dx = Math.sin(turn + Math.PI / 4), dz = Math.cos(turn + Math.PI / 4)
    const p: Vec3 = [x + 5 * dx, characterSoleHeight, z + 5 * dz]
    const motion = createPlayerMotion(p)
    motion.move(1, -dx * 5, -dz * 5)
    expect(p[1]).toBeCloseTo(characterSoleHeight + bonfire.step)
    expect((p[0] - x) * dx + (p[2] - z) * dz).toBeCloseTo(radius + .19, 1)
    // Continued pressure can slide along the rim, but never through it.
    motion.move(1, -dx * 5, -dz * 5)
    expect(Math.hypot(p[0] - x, p[2] - z)).toBeCloseTo(radius + .19, 1)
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

test('the photo wall leaves a walkable gap behind the couch and stops a player on both sides', () => {
  const site = placed.fireLounge
  for (const v of [-wallHalf, 0, wallHalf]) {
    const [x, z] = world(site, wallOffset, v)
    expect(floorAt(x, z)).toBeCloseTo(wallHeight)
    expect(walkable(x, z)).toBeFalse()
  }
  for (const side of [-1, 1]) {
    const [x, z] = world(site, wallOffset + side * 1.5, 0)
    expect(floorAt(x, z, .19)).toBe(0)
    const p: Vec3 = [x, characterSoleHeight, z]
    expect(nearPhotoWall(p)).toBe(side < 0)
    const motion = createPlayerMotion(p)
    motion.move(1, -3 * side * site.c, 3 * side * site.s)
    expect(local(site, p[0], p[2])[0]).toBeCloseTo(wallOffset + side * (.08 + .19), 1)
  }
})
