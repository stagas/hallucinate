import { expect, test } from 'bun:test'
import { createCrowd, stageDancerCount } from '../src/actors.ts'
import { outsideMusic } from '../src/berghain-video.ts'
import { doorX } from '../src/berghain.ts'
import { characterSoleHeight } from '../src/character-data.ts'
import { sweepBuilding } from '../src/entrance-camera.ts'
import { danceFan, deckHeight, onDanceFloor, openAirScreen, stageLocal, stagePoint, stageYaw } from '../src/open-air.ts'
import { createPlayerMotion } from '../src/player-motion.ts'
import { floorAt, walkable } from '../src/venue.ts'

test('outdoor dancers start in the same fan facing the screen in every session', () => {
  const crowd = createCrowd(true)
  expect(crowd).toHaveLength(stageDancerCount)
  const layout = (actors: typeof crowd) => actors.map(({ position, turn, style, idleClipIndex }) => ({ position, turn, style, idleClipIndex }))
  expect(layout(crowd)).toEqual(layout(createCrowd(true)))
  const sectors = [0, 0, 0, 0, 0, 0]
  for (const { position: [x, , z], turn } of crowd) {
    const [u, v] = stageLocal(x, z)
    const angle = Math.atan2(u, v - danceFan.origin)
    sectors[Math.floor((angle / Math.PI + .5) * sectors.length)]++
    expect(onDanceFloor(x, z)).toBeTrue()
    expect(Math.hypot(u, v - danceFan.origin)).toBeLessThan(danceFan.radius)
    expect(walkable(x, z)).toBeTrue()
    expect(floorAt(x, z)).toBe(0)
    expect(Math.cos(turn - stageYaw)).toBeLessThan(0)
  }
  expect(Math.min(...sectors)).toBeGreaterThan(12)
  expect(Math.abs(sectors.slice(0, 3).reduce((a, b) => a + b) - crowd.length / 2)).toBeLessThan(5)
})

test('music switches at the door and stays outdoors at any distance', () => {
  expect(outsideMusic([doorX, 0, -.001])).toBeFalse()
  expect(outsideMusic([doorX, 0, 0])).toBeTrue()
  expect(outsideMusic([doorX, 0, .001])).toBeTrue()
  expect(outsideMusic(stagePoint(0, 0, 14))).toBeTrue()
  expect(outsideMusic([500, 0, -500])).toBeTrue()
})

test('screen, steps, movement and camera all follow the rotated stage', () => {
  const [left, right] = openAirScreen.corners
  expect(stageLocal(left[0], left[2])[0]).toBeCloseTo(-openAirScreen.half)
  expect(stageLocal(right[0], right[2])[0]).toBeCloseTo(openAirScreen.half)
  const p = stagePoint(0, characterSoleHeight, 8)
  const motion = createPlayerMotion(p)
  motion.move(2, -5 * Math.sin(stageYaw), -5 * Math.cos(stageYaw))
  const [u, v] = stageLocal(p[0], p[2])
  expect(u).toBeCloseTo(0)
  expect(v).toBeGreaterThan(0)
  expect(v).toBeLessThan(.25)
  expect(p[1]).toBeCloseTo(deckHeight + characterSoleHeight)
  expect(sweepBuilding(stagePoint(0, 5, 4), stagePoint(0, 5, -4), .23)).toBeLessThan(.5)
  expect(sweepBuilding(stagePoint(19, 5, 4), stagePoint(19, 5, -4), .23)).toBe(1)
})
