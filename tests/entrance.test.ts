import { expect, test } from 'bun:test'
import { clubLights, doorX, hall } from '../src/berghain.ts'
import { characterSoleHeight, pedestrianWalkStride } from '../src/character-data.ts'
import { buildFacade, windowSize } from '../src/club-facade.ts'
import { staffForBars, updateStaff } from '../src/crowd-motion.ts'
import { createEntranceCamera, sweepBuilding } from '../src/entrance-camera.ts'
import { stagePoint } from '../src/open-air.ts'
import { rock } from '../src/rock.ts'
import { tree } from '../src/tree-site.ts'
import { createPlayerMotion } from '../src/player-motion.ts'
import { doorwayZ } from '../src/swing-doors.ts'
import type { Vec3 } from '../src/types.ts'
import { walkable } from '../src/venue.ts'

for (const side of [-1, 1]) {
  test('push through the entrance from ' + (side < 0 ? 'inside' : 'outside') + ' with a trailing camera', () => {
    const p: Vec3 = [doorX, characterSoleHeight, 6 * side], eye: Vec3 = [0, 0, 0]
    const motion = createPlayerMotion(p)
    const entrance = createEntranceCamera(motion.hinges, p, eye)
    for (let i = 0; i < 460; i++) {
      entrance.update(1 / 60)
      if (i < 180) motion.move(1 / 60, 0, -5 * side)
      entrance.orbit([p[0], p[1] + 1.28, p[2]], 0, 0, side, 5, 1 / 60)
      if (i === 40) expect(motion.hinges.opening(hall)).toBe(0)
      if (i === 83) {
        const [left, right] = motion.hinges.turns()
        expect(left * side).toBeLessThan(-.4)
        expect((right - Math.PI) * side).toBeGreaterThan(.4)
      }
    }
    expect(p[2] * side).toBeLessThan(-8)
    expect(eye[2] * side).toBeLessThan(-3)
    expect(motion.hinges.opening(hall)).toBeLessThan(.01)
  })
  test('a position restored between the leaves can move ' + (side < 0 ? 'in' : 'out'), () => {
    const p: Vec3 = [doorX, characterSoleHeight, doorwayZ]
    createPlayerMotion(p).move(.7, 0, 5 * side)
    expect(p[2] * side).toBeGreaterThan(2)
  })
}

test('a single leaf yields under contact and cannot close through a stopped guest', () => {
  const p: Vec3 = [doorX - .9, characterSoleHeight, 2]
  const motion = createPlayerMotion(p)
  motion.move(.4, 0, -5)
  const [a, b] = motion.hinges.turns()
  expect(a).toBeLessThan(-.3)
  expect(b).toBe(Math.PI)
  const eye: Vec3 = [0, 1.4, 8]
  motion.hinges.update(hall, p, 5, false, eye, .18)
  expect(motion.hinges.opening(hall)).toBeGreaterThan(.25)
  motion.move(.75, 0, -5)
  motion.hinges.update(hall, p, 5, false, eye, .18)
  expect(motion.hinges.opening(hall)).toBeLessThan(.01)
})

test('the hall shell blocks movement and camera rays except at the doorway', () => {
  const p: Vec3 = [doorX + 5, characterSoleHeight, 4]
  const motion = createPlayerMotion(p)
  motion.move(2, 0, -5)
  expect(p[2]).toBeGreaterThan(.4)
  expect(motion.hinges.opening(hall)).toBe(0)
  expect(walkable(hall.width, -10)).toBeTrue()
  expect(walkable(0, -hall.depth - 10)).toBeTrue()
  expect(sweepBuilding([doorX, 1, 5], [doorX, 1, -5], .18)).toBe(1)
  expect(sweepBuilding([doorX, 4, 5], [doorX, 4, -5], .18)).toBeLessThan(.5)
  expect(sweepBuilding([30, 1, -10], [0, 1, -10], .18)).toBeLessThan(.5)
})

test('windows on all four walls sample the nearest two ceiling fixtures in beam order', () => {
  const mesh = buildFacade(), lights = clubLights(hall)
  const walls = new Set<string>()
  const stride = 11
  for (let i = 0; i < mesh.length; i += stride * 6) {
    if (Math.abs(mesh[i + 7]) !== 1) continue
    const x = (mesh[i] + mesh[i + stride * 2]) / 2
    const z = (mesh[i + 2] + mesh[i + stride * 2 + 2]) / 2
    const frontOrBack = mesh[i + 7] === 1
    walls.add(frontOrBack ? z > 0 ? 'front' : 'back' : x > 0 ? 'right' : 'left')
    expect(mesh[i + 6]).toBeCloseTo(frontOrBack ? x : z)
    expect(mesh[i + 1]).toBeCloseTo(windowSize[1])
    expect(mesh[i + stride * 2 + 1]).toBeCloseTo(windowSize[1] + windowSize[2])
    const distances = lights.map(light => Math.hypot(light.x - x, light.z - z))
    const [near, far] = [...distances].sort((a, b) => a - b)
    expect(distances[mesh[i + 8] - 1]).toBeCloseTo(near)
    expect(distances[mesh[i + 9] - 1]).toBeCloseTo(far)
    expect(mesh[i + 10]).toBeGreaterThan(0)
    expect(mesh[i + 10]).toBeLessThanOrEqual(.5)
  }
  expect(walls.size).toBe(4)
})

test('bartenders use distance for walk phase and blend back to a stationary idle', () => {
  const staff = staffForBars(), actor = staff[0]
  updateStaff(staff, 0)
  const x = actor.position[0]
  updateStaff(staff, .5)
  expect(actor.mode).toBe('walk')
  expect(actor.modeTime).toBeCloseTo((actor.position[0] - x) / pedestrianWalkStride)
  updateStaff(staff, 2.51)
  expect(actor.motionBlend).toBeLessThan(1)
  updateStaff(staff, 3.2)
  expect(actor.motionBlend).toBe(0)
  expect(actor.mode).toBe('stand')
  expect(actor.idleClipIndex).toBe(0)
})

test('outdoor scenery can hide the avatar without changing orbit distance', () => {
  for (const { x, z } of [tree, rock]) {
    const center: Vec3 = [x, 1, z - 4], eye: Vec3 = [0, 0, 0]
    const camera = createEntranceCamera(createPlayerMotion(center).hinges, center, eye)
    camera.orbit(center, 0, 0, 1, 8, 1 / 60)
    expect(eye).toEqual([x, 1, z + 4])
    expect(sweepBuilding(center, eye, .23)).toBeLessThan(1)
  }
})

test('the outdoor video screen still bounds the orbit', () => {
  const center = stagePoint(0, 5, 4), eye: Vec3 = [0, 0, 0]
  const camera = createEntranceCamera(createPlayerMotion(center).hinges, center, eye)
  camera.orbit(center, 0, 0, 1, 8, 1 / 60)
  expect(eye[2]).toBeLessThan(stagePoint(0, 5, 0)[2])
})
