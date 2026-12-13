import { expect, test } from 'bun:test'
import { createPlayer } from '../src/actors.ts'
import { characterSoleHeight } from '../src/character-data.ts'
import { streetLooks } from '../src/character-style.ts'
import { crowdContact, staffForBars, updateStaff } from '../src/crowd-motion.ts'
import { createPlayerMotion } from '../src/player-motion.ts'
import type { Point, Vec3 } from '../src/types.ts'

function walk(points: Point[], vx = 0, vz = -5, frames = 1, dt = .016) {
  const player: Vec3 = [0, characterSoleHeight, -30]
  const actors = points.map(([x, z], i) => createPlayer(streetLooks[0].style, [x, characterSoleHeight, -30 + z], i))
  const nudges: number[] = []
  const motion = createPlayerMotion(player, crowdContact(actors, i => nudges.push(i)))
  for (let frame = 0; frame < frames; frame++) motion.move(dt, vx, vz)
  return { player, actors, nudges }
}

// Flat-floor reference positions from CityVibe local-character and pedestrian-paths.
// The starting player position is the origin of each example.
function at([x, , z]: Vec3, expectedX: number, expectedZ: number) {
  expect(x).toBeCloseTo(expectedX, 9)
  expect(z + 30).toBeCloseTo(expectedZ, 9)
}

test('a head-on contact shares the sidestep and sweeps the remaining forward motion', () => {
  const { player, actors, nudges } = walk([[0, -.59]])
  expect(nudges).toEqual([0])
  at(player, .06, -.078)
  at(actors[0].position, -.06, -.65)
})

test('a diagonal approach produces a single nudge along the full stride', () => {
  const { player, actors, nudges } = walk([[.425, -.425]], Math.SQRT1_2 * 5, -Math.SQRT1_2 * 5)
  expect(nudges).toEqual([0])
  at(player, .085833469085, .006480918531)
  at(actors[0].position, .425, -.509852813742)
})

test('a glancing hit slides around the corner of the updated obstacle', () => {
  const { player, actors } = walk([[.36, -.45]])
  at(player, -.051108829760, -.075792581560)
  at(actors[0].position, .406852128567, -.496852128567)
})

test('try the other side when blocked and stop at contact when neither is free', () => {
  const one = walk([[0, -.59], [-.59, -.59]])
  at(one.player, -.06, -.078)
  at(one.actors[0].position, .06, -.65)
  const both = walk([[0, -.59], [-.59, -.59], [.59, -.59]])
  at(both.player, 0, -.018)
  expect(both.nudges).toEqual([])
})

test('both dancers yield before the player slides between them', () => {
  const { player, actors, nudges } = walk([[-.3, -.47], [.3, -.47]])
  expect(nudges).toEqual([0, 1])
  at(actors[0].position, -.350575332575, -.520575332575)
  at(actors[1].position, .350575332575, -.520575332575)
  at(player, .008556888380, -.006843673439)
})

test('running past a dancer clears contact without pushing them along indefinitely', () => {
  const { player, actors } = walk([[0, -1]], 0, -5, 30, 1 / 60)
  at(player, .307677242733, -2.486753020898)
  at(actors[0].position, -.306614139601, -1.306614139601)
})

test('a bartender holds the nudge until walking to the next station', () => {
  const staff = staffForBars()
  updateStaff(staff, 5)
  const [x, y, z] = staff[0].position
  const p: Vec3 = [x - .59, y, z]
  createPlayerMotion(p, crowdContact(staff, () => {})).move(.016, 5, 0)
  updateStaff(staff, 6)
  expect(staff[0].position[0]).toBeCloseTo(x + .06, 9)
  expect(staff[0].position[2]).toBeCloseTo(z - .06, 9)
  updateStaff(staff, 18)
  expect(staff[0].position[0]).toBeCloseTo(x - 2.94, 9)
  expect(staff[0].position[2]).toBeCloseTo(z, 9)
})
