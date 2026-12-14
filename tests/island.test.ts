import { expect, test } from 'bun:test'
import { hall } from '../src/berghain.ts'
import { characterRunSpeed, characterSoleHeight } from '../src/character-data.ts'
import { resolvePlayerStyle, streetLooks, swimwearFor } from '../src/character-style.ts'
import { yardSeats, yardSolids } from '../src/courtyard.ts'
import { buildIsland } from '../src/island-mesh.ts'
import {
  beachWidth,
  islandFloor,
  islandSurface,
  islandZ,
  limitToIsland,
  seaLevel,
  shoreDistance,
  shoreline,
  swimLimit,
  terrainReach,
  wadingDepth
} from '../src/island.ts'
import { stageBoxes } from '../src/open-air.ts'
import { createPlayerMotion } from '../src/player-motion.ts'
import type { Vec3 } from '../src/types.ts'
import { floorAt, walkable } from '../src/venue.ts'
import { washroomSolids } from '../src/washroom.ts'

test('the club, both stages, washroom and seats are on the flat part of the island', () => {
  for (const sign of [-1, 1]) expect(islandFloor(sign * (hall.width / 2 + 1), -hall.depth - 1)).toBe(0)
  for (const { edges } of stageBoxes) for (const point of edges) expect(islandFloor(...point)).toBe(0)
  for (const { x, z, w, d } of [...yardSolids, ...washroomSolids]) {
    for (const u of [x - w, x + w]) for (const v of [z - d, z + d]) expect(islandFloor(u, v)).toBe(0)
  }
  for (const { position: [x, , z] } of yardSeats) expect(islandFloor(x, z)).toBe(0)
  expect(seaLevel).toBeLessThan(0)
})

test('the sand mesh follows the walking surface between shoreline samples', () => {
  const { vertices, indices } = buildIsland()
  let maxError = 0
  for (let i = 0; i < vertices.length; i += 4) {
    maxError = Math.max(maxError, Math.abs(vertices[i + 1] - islandSurface(vertices[i], vertices[i + 2])))
  }
  expect(maxError).toBeLessThan(.021)
  let maxGap = 0, last = 0
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 4, b = indices[i + 1] * 4, c = indices[i + 2] * 4
    last = Math.max(last, a, b, c)
    const x = (vertices[a] + vertices[b] + vertices[c]) / 3
    const y = (vertices[a + 1] + vertices[b + 1] + vertices[c + 1]) / 3
    const z = (vertices[a + 2] + vertices[b + 2] + vertices[c + 2]) / 3
    maxGap = Math.max(maxGap, Math.abs(y - islandSurface(x, z)))
  }
  expect(maxGap).toBeLessThan(.06)
  expect(last).toBe(vertices.length - 4)
})

test('the coast has coves and headlands and the offshore limit follows them', () => {
  const radii = shoreline.map(([x, z]) => Math.hypot(x, z - islandZ))
  expect(Math.max(...radii) - Math.min(...radii)).toBeGreaterThan(30)
  for (const [x, z] of shoreline) {
    expect(shoreDistance(x, z)).toBeCloseTo(0)
    const limit = limitToIsland(x * 2, islandZ + (z - islandZ) * 2)
    expect(shoreDistance(...limit)).toBeCloseTo(30, 5)
    expect(walkable(...limit)).toBeTrue()
  }
})

test('the player wades two metres, swims to the 30-metre limit, slides along it and can leave the water', () => {
  for (const index of [0, 40, 90, 150, 210, 280, 310]) {
    const [u, v] = shoreline[index], [a, b] = shoreline[index + 1]
    const length = Math.hypot(a - u, b - v)
    const x = (b - v) / length, z = (u - a) / length
    const p: Vec3 = [(u + a) / 2 - x * beachWidth, characterSoleHeight, (v + b) / 2 - z * beachWidth]
    const motion = createPlayerMotion(p)
    const offshore = () => shoreDistance(p[0], p[2])
    const move = (distance: number) =>
      motion.move(Math.abs(distance) / characterRunSpeed, x * characterRunSpeed * Math.sign(distance), z * characterRunSpeed * Math.sign(distance))
    move(beachWidth - .25)
    expect(motion.swimming).toBeFalse()
    expect(motion.airTime).toBeUndefined()
    expect(p[1]).toBeCloseTo(floorAt(p[0], p[2]) + characterSoleHeight, 6)
    move(1.25)
    expect(motion.swimming).toBeFalse()
    expect(motion.airTime).toBeUndefined()
    expect(p[1]).toBeCloseTo(seaLevel - wadingDepth / 2 + characterSoleHeight, 6)
    expect(islandSurface(p[0], p[2])).toBe(seaLevel)
    move(.95)
    expect(motion.swimming).toBeFalse()
    const beforeSwim = p[1]
    move(.1)
    expect(motion.swimming).toBeTrue()
    expect(p[1]).toBeCloseTo(beforeSwim, 2)
    motion.jump()
    expect(motion.airTime).toBeUndefined()
    move(35)
    expect(offshore()).toBeCloseTo(30, 6)
    expect(walkable(p[0], p[2])).toBeTrue()
    expect(walkable(p[0] + x, p[2] + z)).toBeFalse()
    const [ox, , oz] = p
    move(2)
    expect(p).toEqual([ox, seaLevel - wadingDepth + characterSoleHeight, oz])
    motion.move(.2, -z * characterRunSpeed, x * characterRunSpeed)
    expect(offshore()).toBeCloseTo(swimLimit, 1)
    expect(Math.hypot(p[0] - ox, p[2] - oz)).toBeGreaterThan(.9)
    move(-29)
    expect(motion.swimming).toBeFalse()
    expect(motion.airTime).toBeUndefined()
    // After sliding, the same heading can meet a different part of the curve.
    expect(offshore()).toBeCloseTo(1, 1)
    expect(p[1]).toBeCloseTo(floorAt(p[0], p[2]) + characterSoleHeight, 6)
    move(-16)
    expect(motion.swimming).toBeFalse()
    expect(p[1]).toBeCloseTo(characterSoleHeight, 6)
  }
})

test('a running jump stays airborne until the avatar touches the sea', () => {
  const x = shoreline[0][0] - .5
  const p: Vec3 = [x, floorAt(x, islandZ) + characterSoleHeight, islandZ]
  const motion = createPlayerMotion(p)
  motion.jump()
  motion.move(.4, characterRunSpeed, 0)
  expect(p[0]).toBeGreaterThan(shoreline[0][0])
  expect(motion.swimming).toBeFalse()
  motion.move(.6, characterRunSpeed, 0)
  expect(motion.swimming).toBeTrue()
  expect(p[1]).toBeCloseTo(seaLevel - wadingDepth + characterSoleHeight)
})

test('camera and pointer rays reach the slope and the surface from below the venue floor', () => {
  const x = shoreline[0][0] + 2, y = seaLevel + 1
  const t = terrainReach([x, y, islandZ], -1, 0, 0, 45, .18)
  expect(islandFloor(x - t, islandZ)).toBeCloseTo(y - .18, 3)
  expect(terrainReach([x, y, islandZ], .8, -.6, 0, 600)).toBeCloseTo(1 / .6, 3)
  expect(terrainReach([x, y, islandZ], .8, .6, 0, 45)).toBe(45)
})

test('beach outfits preserve the original colours without changing the saved look or its cached meshes', () => {
  for (const { style } of streetLooks) {
    const saved = { ...style }
    const original = resolvePlayerStyle(style)
    const look = swimwearFor(style)
    const suit = look.resolvedStyle
    expect(suit.topMode).toBe(original.female ? 'bikini' : 'skin')
    expect(suit.bottomMode).toBe('pants')
    expect(suit.bottomCut).toBe(original.female ? 'briefs' : undefined)
    expect(suit.shirt).toBe(original.shirt)
    expect(suit.pants).toBe(original.pants)
    expect(suit.shoe).toBe(original.skin)
    expect(suit.socks).toBe(0)
    expect(suit.backpackColor).toBeUndefined()
    expect(swimwearFor(style)).toBe(look)
    expect(style).toEqual(saved)
    expect(resolvePlayerStyle(style)).toBe(original)
    expect(original.swimwear).toBeUndefined()
  }
})
