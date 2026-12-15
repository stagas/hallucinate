import { expect, test } from 'bun:test'
import { createPlayer, partyDancers } from '../src/actors.ts'
import { drinks, pickDrink } from '../src/bars.ts'
import { characterRunSpeed, characterSoleHeight, sitDownDuration } from '../src/character-data.ts'
import { createPartyDraw } from '../src/character-draw.ts'
import { defaultPlayerStyle } from '../src/character-style.ts'
import {
  availableSeat,
  counterZ,
  entranceLounge,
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
import { danceFormat } from '../src/dance-assets.ts'
import { sweepBuilding } from '../src/entrance-camera.ts'
import { layout } from '../src/layout.ts'
import { danceCenter } from '../src/open-air.ts'
import { createPlayerMotion } from '../src/player-motion.ts'
import type { Vec3 } from '../src/types.ts'
import { floorAt, walkable } from '../src/venue.ts'
import { testRig } from './character-rig.ts'

test('both bench poses ease onto the cushion and rise without dropping through the rug', async () => {
  const file = Bun.file(new URL('../public' + danceFormat.path(1), import.meta.url))
  const dance = Bun.gunzipSync(await file.bytes())
  const draw = createPartyDraw(await testRig(), [], [undefined, new Int16Array(dance.buffer, dance.byteOffset, dance.byteLength / 2)])
  const { x, z, turns } = entranceLounge
  const seat = yardSeats.find(s => s.turn === turns[0] && Math.hypot(s.position[0] - x, s.position[2] - z) < 2.33)!
  for (const bodyIndex of [0, 1]) {
    const feet: Vec3 = [...seat.position]
    standBesideSeat(feet, seat.turn)
    feet[1] = characterSoleHeight
    const actor = createPlayer({ ...defaultPlayerStyle, bodyIndex, hairIndex: 0 }, [...feet], 1)
    actor.turn = seat.turn
    function height(t: number) {
      const { vertices } = draw(actor, [], [0, 2, 0], t, t)
      let bottom = Infinity, top = -Infinity
      for (let i = 1; i < vertices.length; i += 11) {
        bottom = Math.min(bottom, vertices[i])
        top = Math.max(top, vertices[i])
      }
      // Allow for the beveled soles of the dance clip.
      expect(bottom).toBeGreaterThan(-.035)
      return top
    }
    const standing = height(3)
    actor.position = [...seat.position]
    actor.seated = true
    actor.seatPose = 'bench'
    expect(height(3.01)).toBeCloseTo(standing, 2)
    const halfway = height(3.01 + sitDownDuration / 2)
    const sitting = height(4)
    expect(halfway).toBeLessThan(standing - .03)
    expect(halfway).toBeGreaterThan(sitting + .03)
    actor.position = feet
    actor.seated = false
    actor.seatPose = undefined
    actor.idleClipIndex = 1
    expect(height(4.01)).toBeCloseTo(sitting, 2)
    for (let i = 1; i <= 24; i++) height(4.01 + i / 60)
    expect(height(4.45)).toBeGreaterThan(sitting + .05)
  }
})

test('guests returning to view already sit or stand at their current location', async () => {
  const rig = await testRig()
  const draw = createPartyDraw(rig, [], [])
  const eye: Vec3 = [0, 2, 0]
  const player = createPlayer({ ...defaultPlayerStyle, hairIndex: 0 }, [0, characterSoleHeight, 0], 1)
  const seat = yardSeats.find(s => s.turn === entranceLounge.turns[0])!
  const feet: Vec3 = [seat.position[0] - 6, characterSoleHeight, seat.position[2]]
  const guest = createPlayer({ ...defaultPlayerStyle, hairIndex: 0 }, feet, 2)
  guest.turn = seat.turn
  draw(player, [guest], eye, 0, 0)
  for (const time of [5, 10]) {
    draw(player, [], eye, time - .1, time - .1)
    guest.seated = !guest.seated
    guest.seatPose = guest.seated ? 'bench' : undefined
    guest.position = guest.seated ? [...seat.position] : feet
    const actual = draw(player, [guest], eye, time, time)
    const fresh = createPartyDraw(rig, [], [])(player, [guest], eye, time, time)
    expect(actual.vertices.length).toBe(fresh.vertices.length)
    expect(actual.vertices.every((v, i) => v === fresh.vertices[i])).toBeTrue()
  }
})

test('all outdoor seats have a clear approach and face the table or the counter', () => {
  const outdoor = lounges.filter(group => group.y === 0)
  expect(new Set(outdoor.map(group => group.style)).size).toBe(outdoor.length)
  expect(lounges.length - outdoor.length).toBe(2)
  const barDanceCenter = kioskPoint(0, kiosk.deck, -9.625)
  for (const { id, x, y, z, turns } of lounges) {
    const site = layout[id]
    expect([x, z]).toEqual([site.x, site.z])
    const facing = site.yawDegrees * Math.PI / 180
    // Each three-sided lounge opens toward its own dance floor.
    const [tx, , tz] = y === kiosk.deck ? barDanceCenter : danceCenter
    const bearing = Math.atan2(tx - x, tz - z)
    expect(Math.cos(turns[0] - bearing)).toBeGreaterThan(Math.cos(Math.PI / 4))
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
test('runners slide around every coffee table corner while a direct approach stops at the edge', () => {
  for (const { y, furniture } of lounges) {
    const { x, z, c, s, w, d } = furniture[0]
    for (const dir of [-1, 1]) {
      for (const side of [-1, 0, 1]) {
        const u = side * (w + .1), v = dir * (d + .48)
        const p: Vec3 = [x + c * u + s * v, y + characterSoleHeight, z - s * u + c * v]
        const motion = createPlayerMotion(p)
        for (let i = 0; i < 24; i++) motion.move(1 / 60, -dir * s * characterRunSpeed, -dir * c * characterRunSpeed)
        const along = dir * ((p[0] - x) * s + (p[2] - z) * c)
        if (side) {
          expect(along).toBeLessThan(-d)
          expect(side * ((p[0] - x) * c - (p[2] - z) * s)).toBeGreaterThanOrEqual(w + .19)
        } else expect(along).toBeCloseTo(d + .19, 2)
        expect(p[1]).toBeCloseTo(y + characterSoleHeight)
      }
    }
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
