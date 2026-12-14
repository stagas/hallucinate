import { expect, test } from 'bun:test'
import { hall } from '../src/berghain.ts'
import { characterRunSpeed, characterSoleHeight } from '../src/character-data.ts'
import { resolvePlayerStyle, streetLooks, swimwearFor } from '../src/character-style.ts'
import { yardSeats, yardSolids } from '../src/courtyard.ts'
import { buildIsland } from '../src/island-mesh.ts'
import { beachRadius, islandDistanceSq, islandFloor, islandSurface, islandZ, seaLevel, shoreRadius, terrainReach, wadingDepth, worldLimit } from '../src/island.ts'
import { stageBoxes } from '../src/open-air.ts'
import { createPlayerMotion } from '../src/player-motion.ts'
import type { Vec3 } from '../src/types.ts'
import { floorAt, walkable } from '../src/venue.ts'
import { washroomSolids } from '../src/washroom.ts'

test('the club, both stages, washroom and seats are on the flat part of the island', () => {
  expect(islandFloor(hall.width / 2 + 1, -hall.depth - 1)).toBe(0)
  for (const { edges } of stageBoxes) for (const point of edges) expect(islandFloor(...point)).toBe(0)
  for (const { x, z, w, d } of [...yardSolids, ...washroomSolids]) {
    expect(islandFloor(Math.abs(x) + w, z + Math.sign(z - islandZ) * d)).toBe(0)
  }
  for (const { position: [x, , z] } of yardSeats) expect(islandFloor(x, z)).toBe(0)
  expect(seaLevel).toBeLessThan(0)
  const { vertices, indices } = buildIsland()
  let maxError = 0
  for (let i = 0; i < vertices.length; i += 3) {
    maxError = Math.max(maxError, Math.abs(vertices[i + 1] - islandSurface(vertices[i], vertices[i + 2])))
  }
  expect(maxError).toBeLessThan(.021)
  expect(Math.max(...indices)).toBe(vertices.length / 3 - 1)
})

test('the player wades two metres, swims to the 30-metre limit, slides along it and can leave the water', () => {
  for (const angle of [0, .61, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const x = Math.cos(angle), z = Math.sin(angle)
    const p: Vec3 = [x * beachRadius, characterSoleHeight, islandZ + z * beachRadius]
    const motion = createPlayerMotion(p)
    const radius = () => Math.sqrt(islandDistanceSq(p[0], p[2]))
    const move = (distance: number) => motion.move(Math.abs(distance) / characterRunSpeed,
      x * characterRunSpeed * Math.sign(distance), z * characterRunSpeed * Math.sign(distance))
    move(shoreRadius - beachRadius - .25)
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
    expect(radius() - shoreRadius).toBeCloseTo(30, 6)
    expect(walkable(p[0], p[2])).toBeTrue()
    expect(walkable(p[0] + x, p[2] + z)).toBeFalse()
    const [ox, , oz] = p
    move(2)
    expect(p).toEqual([ox, seaLevel - wadingDepth + characterSoleHeight, oz])
    motion.move(.2, -z * characterRunSpeed, x * characterRunSpeed)
    expect(radius()).toBeCloseTo(worldLimit, 5)
    expect(Math.hypot(p[0] - ox, p[2] - oz)).toBeGreaterThan(.9)
    move(-29)
    expect(motion.swimming).toBeFalse()
    expect(motion.airTime).toBeUndefined()
    expect(p[1]).toBeCloseTo(seaLevel - wadingDepth / 2 + characterSoleHeight, 2)
    move(-16)
    expect(motion.swimming).toBeFalse()
    expect(p[1]).toBeCloseTo(characterSoleHeight, 6)
  }
})

test('a running jump stays airborne until the avatar touches the sea', () => {
  const x = shoreRadius - .5
  const p: Vec3 = [x, floorAt(x, islandZ) + characterSoleHeight, islandZ]
  const motion = createPlayerMotion(p)
  motion.jump()
  motion.move(.4, characterRunSpeed, 0)
  expect(p[0]).toBeGreaterThan(shoreRadius)
  expect(motion.swimming).toBeFalse()
  motion.move(.6, characterRunSpeed, 0)
  expect(motion.swimming).toBeTrue()
  expect(p[1]).toBeCloseTo(seaLevel - wadingDepth + characterSoleHeight)
})

test('camera and pointer rays reach the slope and the surface from below the venue floor', () => {
  const x = shoreRadius + 2, y = seaLevel + 1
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
