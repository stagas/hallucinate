import { expect, test } from 'bun:test'
import { hall } from '../src/berghain.ts'
import { characterRunSpeed, characterSoleHeight } from '../src/character-data.ts'
import { fallPoseEnd, gravity, jumpApex, jumpDuration, jumpEndSpeed, jumpOffset } from '../src/character-jump.ts'
import { createPlayerMotion } from '../src/player-motion.ts'
import type { Vec3 } from '../src/types.ts'
import { floorAt, stageFront, stageTop } from '../src/venue.ts'

function startAt(x: number, z: number) {
  const position: Vec3 = [x, floorAt(x, z, .19) + characterSoleHeight, z]
  return { position, motion: createPlayerMotion(position) }
}

for (
  const [label, x, z, landing] of [
    ['booth', 0, hall.stage - .3, stageTop],
    ['speaker', hall.width * .42, -hall.depth * .19, 0],
    ['stage edge', 6, stageFront - .4, 0]
  ] as const
) {
  test(`stepping off the ${label} falls from rest and lands even after releasing movement`, () => {
    const { position, motion } = startAt(x, z)
    const top = position[1]
    const floor = landing + characterSoleHeight
    const dt = 1 / 60
    for (let frame = 0; frame < 60 && motion.airTime === undefined; frame++) motion.move(dt, 0, characterRunSpeed)
    expect(motion.airTime).toBeCloseTo(jumpApex + dt)
    expect(position[1]).toBeCloseTo(top - gravity * dt * dt / 2, 6)
    motion.jump()
    // Keep moving long enough to clear the speaker's wider base.
    motion.move(.04, 0, characterRunSpeed)
    motion.move(.16, 0, 0)
    expect(position[1]).toBeCloseTo(top - gravity * (dt + .2) ** 2 / 2, 6)
    expect(position[1]).toBeGreaterThan(floor)
    motion.move(.1, 0, 0)
    expect(motion.airTime).toBe(fallPoseEnd)
    motion.move(.5, 0, 0)
    expect(motion.airTime).toBeUndefined()
    expect(position[1]).toBeCloseTo(floor)
  })
}

test('jumping off the booth carries the downward speed past the end of the clip', () => {
  const { position, motion } = startAt(0, hall.stage - .3)
  const top = position[1]
  motion.jump()
  motion.move(jumpDuration, characterRunSpeed, 0)
  expect(position[1]).toBeCloseTo(top)
  expect(motion.airTime).toBe(fallPoseEnd)
  motion.move(.05, 0, 0)
  expect(position[1]).toBeCloseTo(top - jumpEndSpeed * .05 - gravity * .05 ** 2 / 2)
  motion.move(.05, 0, 0)
  expect(motion.airTime).toBeUndefined()
  expect(position[1]).toBeCloseTo(stageTop + characterSoleHeight)
})

test('normal jumps can land on the booth and the stairs stay grounded in both directions', () => {
  const { position, motion } = startAt(0, stageFront + 2)
  for (const direction of [-1, 1]) {
    motion.move(.6, 0, direction * characterRunSpeed)
    expect(motion.airTime).toBeUndefined()
    expect(position[1]).toBeCloseTo(characterSoleHeight + (direction < 0 ? stageTop : 0))
  }
  motion.move(.6, 0, -characterRunSpeed)
  motion.jump()
  motion.move(jumpApex, 0, -characterRunSpeed)
  expect(position[1]).toBeCloseTo(stageTop + characterSoleHeight + jumpOffset(jumpApex))
  motion.move(jumpDuration - jumpApex, 0, 0)
  expect(motion.airTime).toBeUndefined()
  expect(position[1]).toBeGreaterThan(stageTop + characterSoleHeight)
  expect(position[1]).toBeCloseTo(floorAt(position[0], position[2]) + characterSoleHeight)
})

test('stopping on the lower speaker ledge catches the fall there', () => {
  const { position, motion } = startAt(hall.width * .42, -hall.depth * .19)
  motion.move(.55 / characterRunSpeed, 0, characterRunSpeed)
  const ledge = floorAt(position[0], position[2], .19) + characterSoleHeight
  expect(ledge).toBeGreaterThan(characterSoleHeight)
  expect(position[1]).toBeGreaterThan(ledge)
  motion.move(.4, 0, 0)
  expect(motion.airTime).toBeUndefined()
  expect(position[1]).toBeCloseTo(ledge)
})
