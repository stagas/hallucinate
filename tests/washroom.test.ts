import { expect, test } from 'bun:test'
import { createPlayer } from '../src/actors.ts'
import { boundsInFrustum, createCameraMatrix, updateCameraMatrix } from '../src/camera-matrix.ts'
import { characterHeight, characterSoleHeight } from '../src/character-data.ts'
import { createPartyDraw } from '../src/character-draw.ts'
import { defaultPlayerStyle, streetLooks, topColors } from '../src/character-style.ts'
import { sweepBuilding } from '../src/entrance-camera.ts'
import { layout, local, world } from '../src/layout.ts'
import { createPlayerMotion } from '../src/player-motion.ts'
import type { Player, Vec3 } from '../src/types.ts'
import { floorAt, indoors, walkable } from '../src/venue.ts'
import { createWashroomActions, createWashroomTrip } from '../src/washroom-actions.ts'
import { cubicleCamera, nearbyFixture, sink, sinkX, stallAt, stallFront, stalls, taps, washroom } from '../src/washroom.ts'
import { testRig } from './character-rig.ts'

const { x, z, depth, half, floor, ceiling, c, s } = washroom
const y = floor + characterSoleHeight

// Describe the test strides and sight lines in the room's own coordinates.
function point(u: number, v: number, height = y): Vec3 {
  const [px, pz] = world(washroom, u, v)
  return [px, height, pz]
}

function roomPosition([px, height, pz]: Vec3): Vec3 {
  const [u, v] = local(washroom, px, pz)
  return [u, height, v]
}

function guest(position: Vec3) {
  return createPlayer(streetLooks[0].style, position, 12)
}

test('leaving the WC starts a five-minute trip with a gentle onset and a four-minute fade', () => {
  const trip = createWashroomTrip(), player = guest(point(0, depth + 1))
  expect(trip(player, 0)).toBeUndefined()
  player.position = point(0, 0)
  expect(trip(player, 1)).toBeUndefined()
  player.position = point(0, depth + 1)
  const afterExit = (seconds: number) => trip(player, 2 + seconds)
  expect(afterExit(0)?.strength).toBe(0)
  expect(afterExit(.75)?.strength).toBeCloseTo(.5)
  expect(afterExit(1.5)?.strength).toBe(1)
  expect(afterExit(60)?.strength).toBe(1)
  expect(afterExit(180)?.strength).toBeCloseTo(.5)
  expect(afterExit(299)?.strength).toBeGreaterThan(0)
  expect(afterExit(299)?.strength).toBeLessThan(.01)
  expect(afterExit(300)).toBeUndefined()
})

test('each WC exit advances the effect, even during a trip, and sitting ends it until the next exit', () => {
  const trip = createWashroomTrip(), player = guest(point(0, 0))
  const kinds = new Set<number>()
  for (let i = 0; i < 4; i++) {
    player.position = point(0, 0)
    trip(player, i * 5)
    player.position = point(0, depth + 1)
    const { age, kind } = trip(player, i * 5 + 1)!
    expect(age).toBe(0)
    kinds.add(kind)
    expect(trip(player, i * 5 + 4)?.kind).toBe(kind)
  }
  expect(kinds.size).toBe(4)
  player.seated = true
  expect(trip(player, 20)).toBeUndefined()
  player.seated = false
  expect(trip(player, 21)).toBeUndefined()
  player.position = point(0, 0)
  expect(trip(player, 22)).toBeUndefined()
  player.position = point(0, depth + 1)
  expect(trip(player, 23)?.kind).toBe(0)
})

test('the lawn reaches the open WC entrance, with solid walls and a ceiling for jumps and orbits', () => {
  expect([x, z]).toEqual([layout.wc.x, layout.wc.z])
  expect(indoors(x, z)).toBeFalse()
  expect(walkable(x, z)).toBeTrue()
  const p = point(0, depth + 2.5, characterSoleHeight)
  const motion = createPlayerMotion(p)
  motion.move(1, -5 * s, -5 * c)
  expect(p[1]).toBeCloseTo(y)
  expect(roomPosition(p)[2]).toBeLessThan(depth)
  motion.jump()
  motion.move(.21, 0, 0)
  expect(p[1] + characterHeight).toBeLessThan(floor + ceiling)
  motion.move(1, 0, 0)
  expect(p[1]).toBeCloseTo(y)
  motion.move(2, -5 * c, 5 * s)
  expect(roomPosition(p)[0]).toBeCloseTo(-half + .19, 2)
  expect(sweepBuilding([x, 1, z], point(0, 8, 1), .18)).toBe(1)
  expect(sweepBuilding([x, 1, z], [x, 6, z], .18)).toBeLessThan(.45)
  expect(sweepBuilding([x, 1, z], point(-7, 0, 1), .18)).toBeLessThan(.8)
})

test('all four cubicles swing both ways, self-close, and allow sitting and flushing without getting stuck', () => {
  expect(stalls).toHaveLength(4)
  for (const stall of stalls) {
    const p = point(stall.u, 1.8)
    const player = guest(p), motion = createPlayerMotion(p)
    const used: number[] = []
    const wc = createWashroomActions(player, new Map(), i => used.push(i), new AbortController().signal, () => true)
    expect(wc.prompt()).toBeUndefined()
    const a = point(stall.doorU, stallFront + 1, 1), b = point(stall.doorU, stallFront - 1, 1)
    expect(motion.stallDoors.sweep(a, b, .18)).toBeLessThan(.5)
    expect(motion.stallDoors.state()[stall.index * 3 + 1]).toBe(0)
    motion.move(1.3, -5 * s, -5 * c)
    expect(motion.stallDoors.state()[stall.index * 3 + 1]).toBeGreaterThan(.7)
    expect(motion.stallDoors.state()[stall.index * 3 + 2]).toBe(1)
    expect(nearbyFixture(p)).toBe(stall)
    expect(roomPosition(p)[2]).toBeGreaterThan(roomPosition(stall.seat)[2] + .4)
    expect(wc.prompt()).toEqual({ label: 'Use toilet', actionable: true })
    expect(wc.interact()).toBeTrue()
    expect(player.seatPose).toBe('chair')
    expect(p).toEqual(stall.seat)
    const eye: Vec3 = [0, 0, 0], target: Vec3 = [0, 0, 0]
    expect(cubicleCamera(p, eye, target, true)).toBeTrue()
    expect(stallAt(eye[0], eye[2])).toBe(stall)
    expect(eye[1]).toBeLessThan(floor + ceiling)
    motion.move(7, 0, 0)
    expect(motion.stallDoors.state()[stall.index * 3 + 1]).toBeCloseTo(0)
    expect(wc.prompt()).toEqual({ label: 'Flush toilet', actionable: true })
    wc.interact()
    expect(player.seated).toBeFalse()
    expect(p).toEqual([stall.beside.x, y, stall.beside.z])
    expect(floorAt(p[0], p[2], .19)).toBe(floor)
    wc.update(2.19)
    wc.interact()
    expect(wc.prompt()).toEqual({ label: 'Flushing…', actionable: false })
    expect(used).toEqual([stall.index])
    wc.update(.02)
    expect(wc.water.size).toBe(0)
    motion.move(.73, 5 * s, 5 * c)
    expect(roomPosition(p)[2]).toBeGreaterThan(stallFront)
    expect(motion.stallDoors.state()[stall.index * 3 + 1]).toBeLessThan(-.7)
    expect(cubicleCamera(p, eye, target, false)).toBeFalse()
  }
})

test('standing by movement still allows flushing and another occupant wins a seat race', () => {
  const stall = stalls[2], p: Vec3 = [stall.beside.x, y, stall.beside.z]
  const player = guest(p), peers = new Map<number, Player>()
  const wc = createWashroomActions(player, peers, () => {}, new AbortController().signal, () => true)
  wc.interact()
  wc.stand()
  expect(wc.prompt()).toEqual({ label: 'Flush toilet', actionable: true })
  const aisle = point(stall.u, 0)
  p[0] = aisle[0]
  p[2] = aisle[2]
  wc.update(.01)
  p[0] = stall.beside.x
  p[2] = stall.beside.z
  wc.interact()
  expect(player.seated).toBeTrue()
  peers.set(1, { ...guest([...stall.seat]), seated: true })
  wc.update(.01)
  expect(player.seated).toBeFalse()
  expect(wc.prompt()).toEqual({ label: 'Occupied', actionable: false })
  wc.interact()
  expect(player.seated).toBeFalse()
  expect(wc.water.size).toBe(0)
})

test('all three taps align the hands, run for three seconds and release the arms on movement', () => {
  expect(taps).toHaveLength(3)
  for (const tap of taps) {
    const p = point(sinkX - sink.reach - .3, tap.v + .16)
    const player = guest(p), used: number[] = []
    const wc = createWashroomActions(player, new Map(), i => used.push(i), new AbortController().signal, () => true)
    expect(nearbyFixture(point(half + .32, tap.v))).toBeUndefined()
    expect(nearbyFixture([p[0], y + 1, p[2]])).toBeUndefined()
    expect(wc.prompt()).toEqual({ label: 'Wash hands', actionable: true })
    wc.interact()
    expect(p).toEqual([tap.beside.x, y, tap.beside.z])
    expect(floorAt(p[0], p[2], .19)).toBe(floor)
    expect(player.turn).toBeCloseTo(washroom.turn + Math.PI / 2)
    expect(used).toEqual([tap.index])
    wc.update(.4)
    expect(player.handWashTime).toBe(.4)
    const eye: Vec3 = [0, 0, 0], target: Vec3 = [0, 0, 0], camera = createCameraMatrix()
    wc.camera(eye, target)
    expect(roomPosition(eye)[2]).toBeLessThan(depth)
    updateCameraMatrix(camera, roomPosition(eye), roomPosition(target), 1366, 768, 1, 600)
    expect(boundsInFrustum(camera.frustum, -washroom.opening, floor, depth, washroom.opening, floor + 2.65, depth + .2)).toBeFalse()
    p[0] -= .11 * c
    p[2] += .11 * s
    wc.update(2.59)
    expect(player.handWashTime).toBeUndefined()
    expect(wc.water.has(tap)).toBeTrue()
    wc.update(.02)
    expect(wc.water.size).toBe(0)
  }
})

test('hands and sleeves clear the sink rim on the way to and from the water', async () => {
  const draw = createPartyDraw(await testRig(), [], [])
  const tap = taps[1], front = half - .76
  for (const [bodyIndex, mode] of ['sleeveless', 'pullover'].entries()) {
    const style = { ...defaultPlayerStyle, bodyIndex, hairIndex: 0, topStyleIndex: topColors.findIndex(c => c.mode === mode) }
    const player = createPlayer(style, [tap.beside.x, y, tap.beside.z], 12)
    player.turn = washroom.turn + Math.PI / 2
    // Sample both transitions and opposing strokes, including the thickness of the rendered cuffs.
    for (const t of [.1, .14, .17, .22, .3, .39, .52, .65, 1.5, 2.7, 2.78, 2.83, 2.86, 2.9]) {
      player.handWashTime = t
      const { vertices } = draw(player, [], [0, 2, 0], t, t)
      let lowest = Infinity, atSpout = -Infinity
      for (let i = 0; i < vertices.length; i += 11) {
        const px = vertices[i], height = vertices[i + 1] - floor, pz = vertices[i + 2]
        const [u, v] = local(washroom, px, pz)
        if (u < front || height < .49) continue // Feet can extend beneath the vanity.
        lowest = Math.min(lowest, height)
        if (Math.abs(u - sinkX) < .04 && Math.abs(v - tap.v) < .04) atSpout = Math.max(atSpout, height)
      }
      expect(lowest).toBeGreaterThan(sink.rim)
      expect(atSpout).toBeLessThan(sink.spout)
      if (t >= .3 && t <= 2.7) expect(atSpout).toBeGreaterThan(sink.rim)
    }
  }
})
