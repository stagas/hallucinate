import { expect, test } from 'bun:test'
import { createPlayer } from '../src/actors.ts'
import { doorX } from '../src/berghain.ts'
import { readBinaryResponse } from '../src/binary-response.ts'
import { buddha } from '../src/buddha.ts'
import { characterSoleHeight } from '../src/character-data.ts'
import { streetLooks } from '../src/character-style.ts'
import { availableSeat, standBesideSeat } from '../src/courtyard.ts'
import { sweepBuilding } from '../src/entrance-camera.ts'
import { createPlayerMotion } from '../src/player-motion.ts'
import type { Vec3 } from '../src/types.ts'
import { walkable } from '../src/venue.ts'

test('the packed Buddha decodes through the rig loader into indexed, unit-height geometry', async () => {
  const file = Bun.file(new URL('../src/assets/buddha.json.gz', import.meta.url))
  const bytes = await readBinaryResponse(new Response(file))
  const { vertices, indices }: { vertices: number[]; indices: number[] } = JSON.parse(new TextDecoder().decode(bytes))
  expect(vertices.length % 8).toBe(0)
  expect(indices.length).toBe(6515 * 3)
  expect(indices.every(i => Number.isInteger(i) && i >= 0 && i < vertices.length / 8)).toBeTrue()
  expect(vertices.every(v => Number.isInteger(v) && Math.abs(v) <= 32767)).toBeTrue()
  const heights = vertices.filter((_, i) => i % 8 === 1)
  expect(Math.min(...heights)).toBe(0)
  expect(Math.max(...heights)).toBe(32767)
})

test('guests reach the lap from around the base, face the entrance and stand clear', () => {
  const { x, z, turn, radius, seat } = buddha
  expect([x, z]).toEqual([34.5, 37.1])
  expect(turn).toBeCloseTo(Math.atan2(doorX - x, -z), 6)
  expect(seat.turn).toBe(turn)
  expect(buddha.height).toBeCloseTo(4.35)
  expect(seat.position[0]).toBeCloseTo(x + .45 * Math.sin(turn))
  expect(seat.position[1]).toBeCloseTo(1.2)
  expect(seat.position[2]).toBeCloseTo(z + .45 * Math.cos(turn))
  expect(walkable(x, z)).toBeFalse()
  expect(sweepBuilding([x, 1, z - 4], [x, 1, z + 4], .18)).toBeLessThan(.5)
  expect(sweepBuilding([x, 4.65, z - 4], [x, 4.65, z + 4], .18)).toBe(1)
  const guest = createPlayer(streetLooks[0].style, [...seat.position], 1)
  guest.seated = true
  const occupied = new Map([[1, guest]])
  for (const sign of [-1, 1]) {
    const p: Vec3 = [x, characterSoleHeight, z + sign * 3]
    expect(availableSeat(p, new Map())).toBeUndefined()
    createPlayerMotion(p).move(1, 0, -sign * 4)
    expect(sign * (p[2] - z)).toBeGreaterThan(radius)
    expect(availableSeat(p, new Map())).toBe(seat)
    expect(availableSeat(p, occupied)).toBeUndefined()
  }
  const stand: Vec3 = [...seat.position]
  standBesideSeat(stand, turn)
  expect(walkable(stand[0], stand[2])).toBeTrue()
  expect(Math.hypot(stand[0] - x, stand[2] - z)).toBeGreaterThan(radius + .19)
  expect(availableSeat(stand, new Map())).toBe(seat)
})
