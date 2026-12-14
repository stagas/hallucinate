import { expect, test } from 'bun:test'
import { partyDancers } from '../src/actors.ts'
import { drinks, pickDrink } from '../src/bars.ts'
import { characterSoleHeight } from '../src/character-data.ts'
import {
  availableSeat,
  counterZ,
  kiosk,
  kioskLocal,
  kioskPoint,
  kioskMenuZ,
  kioskTiles,
  lounges,
  pavilionFloor,
  standBesideSeat,
  stoolZ,
  yardSeats
} from '../src/courtyard.ts'
import { crowdContact, crowdHeight, staffForBars, updateStaff } from '../src/crowd-motion.ts'
import { sweepBuilding } from '../src/entrance-camera.ts'
import { openAirPlacement } from '../src/open-air.ts'
import { createPlayerMotion } from '../src/player-motion.ts'
import type { Vec3 } from '../src/types.ts'
import { floorAt, walkable } from '../src/venue.ts'

test('all outdoor seats have a clear approach and face the table or the counter', () => {
  const outdoor = lounges.filter(group => group.y === 0)
  expect(new Set(outdoor.map(group => group.style)).size).toBe(outdoor.length)
  expect(lounges.length - outdoor.length).toBe(2)
  const purple = outdoor.find(group => group.style === 'rococo')!
  expect([purple.x, purple.z]).toEqual([25.7, 41.7])
  for (const { x, y, z, turns, style } of lounges) {
    const facing = y === kiosk.deck
      ? Math.atan2(0, kiosk.z - z)
      : style === 'rococo' ? Math.atan2(-x, 34.5 - z)
      : Math.atan2(openAirPlacement.x - x, openAirPlacement.z - z)
    expect(turns).toHaveLength(3)
    expect(turns[0]).toBeCloseTo(facing)
    expect(turns[1]).toBeCloseTo(facing + Math.PI / 2)
    expect(turns[2]).toBeCloseTo(facing - Math.PI / 2)
  }
  const peer = staffForBars()[0]
  for (const seat of yardSeats) {
    const p: Vec3 = [...seat.position]
    expect(walkable(p[0], p[2])).toBeTrue()
    standBesideSeat(p, seat.turn)
    const top = floorAt(p[0], p[2], .19)
    expect(top).toBeLessThanOrEqual(kiosk.deck)
    p[1] = top + characterSoleHeight
    expect(availableSeat(p, new Map())).toBe(seat)
    peer.position = seat.position
    peer.seated = true
    expect(availableSeat(p, new Map([[1, peer]]))).not.toBe(seat)
  }
})
test('outside shelf picks the same 24 emojis and rejects distant or blocked orders', () => {
  expect(kioskTiles).toHaveLength(drinks.length)
  for (const { x, y, index } of kioskTiles) {
    const player: Vec3 = kioskPoint(x, kiosk.deck + characterSoleHeight, stoolZ - 1)
    expect(pickDrink(kioskPoint(x, y, kioskMenuZ - 7), [-1, 0, 0], player)).toBe(drinks[index])
    expect(pickDrink(kioskPoint(x, y, kioskMenuZ - 7), [-1, 0, 0], [x, 0, 1])).toBeUndefined()
    expect(pickDrink(kioskPoint(x, .2, stoolZ), [-1, (y - .2) / (kioskMenuZ - stoolZ), 0], player)).toBeUndefined()
  }
})
test('the bartender walks behind the counter and pavilion dancers yield locally', () => {
  const staff = staffForBars()
  const bartender = staff[2]
  updateStaff(staff, 6.1)
  updateStaff(staff, 6.8)
  expect(bartender.mode).toBe('walk')
  updateStaff(staff, 12)
  expect(bartender.mode).toBe('stand')
  expect(kioskLocal(bartender.position)[2]).toBeGreaterThan(counterZ)
  expect(bartender.position[1]).toBeCloseTo(crowdHeight(bartender.position[0], bartender.position[2]))
  const crowd = partyDancers()
  const group = crowd.filter(p => pavilionFloor(p.position[0], p.position[2]))
  expect(group.length).toBe(10)
  for (const person of group) {
    const [x, y, z] = person.position
    expect(y).toBeCloseTo(crowdHeight(x, z))
  }
  const [x, y, z] = group[0].position
  const contact = crowdContact(crowd, i => expect(crowd[i]).toBe(group[0]))
  createPlayerMotion([x, y, z + .59], contact).move(.016, 0, -5)
  expect(group[0].position).not.toEqual([x, y, z])
  expect(partyDancers()[crowd.indexOf(group[0])].position).toEqual([x, y, z])
})
test('the center aisle steps onto the deck and stops at the bar, with the camera below the sloped roof', () => {
  const p: Vec3 = kioskPoint(0, characterSoleHeight, -kiosk.depth - 1)
  createPlayerMotion(p).move(3.2, -5, 0)
  expect(kioskLocal(p)[2]).toBeGreaterThan(counterZ - 1)
  expect(kioskLocal(p)[2]).toBeLessThan(counterZ - .4)
  expect(p[1]).toBeCloseTo(kiosk.deck + characterSoleHeight)
  const reach = (x: number) => sweepBuilding(kioskPoint(x, 1, -5), kioskPoint(x, 10, -5), .23)
  expect(reach(0)).toBeLessThan(.82)
  expect(reach(0 + 10)).toBeLessThan(reach(0) - .24)
  expect(reach(0 + 14)).toBe(1)
})
