import { expect, test } from 'bun:test'
import { createPlayer } from '../src/actors.ts'
import { boundsInFrustum, createCameraMatrix, updateCameraMatrix } from '../src/camera-matrix.ts'
import { characterHeight, characterSoleHeight } from '../src/character-data.ts'
import { createPartyDraw } from '../src/character-draw.ts'
import { defaultPlayerStyle, streetLooks, topColors } from '../src/character-style.ts'
import { sweepBuilding } from '../src/entrance-camera.ts'
import { createPlayerMotion } from '../src/player-motion.ts'
import type { Player, Vec3 } from '../src/types.ts'
import { floorAt, indoors, walkable } from '../src/venue.ts'
import { createWashroomActions } from '../src/washroom-actions.ts'
import { cubicleCamera, nearbyFixture, sink, stallAt, stallFront, stalls, taps, washroom } from '../src/washroom.ts'
import { testRig } from './character-rig.ts'

const { x, z, depth, half, floor, ceiling } = washroom
const y = floor + characterSoleHeight

function guest(position: Vec3) {
  return createPlayer(streetLooks[0].style, position, 12)
}

test('the lawn reaches the open WC entrance, with solid walls and a ceiling for jumps and orbits', () => {
  expect([x, z]).toEqual([-46.5, -8.4])
  expect(indoors(x, z)).toBeFalse()
  expect(walkable(x, z)).toBeTrue()
  const p: Vec3 = [x, characterSoleHeight, z + depth + 2.5]
  const motion = createPlayerMotion(p)
  motion.move(1, 0, -5)
  expect(p[1]).toBeCloseTo(y)
  expect(p[2]).toBeLessThan(z + depth)
  motion.jump()
  motion.move(.21, 0, 0)
  expect(p[1] + characterHeight).toBeLessThan(floor + ceiling)
  motion.move(1, 0, 0)
  expect(p[1]).toBeCloseTo(y)
  motion.move(2, -5, 0)
  expect(p[0]).toBeCloseTo(x - half + .19, 2)
  expect(sweepBuilding([x, 1, z], [x, 1, z + 8], .18)).toBe(1)
  expect(sweepBuilding([x, 1, z], [x, 6, z], .18)).toBeLessThan(.45)
  expect(sweepBuilding([x, 1, z], [x - 7, 1, z], .18)).toBeLessThan(.8)
})

test('all four cubicles swing both ways, self-close, and allow sitting and flushing without getting stuck', () => {
  expect(stalls).toHaveLength(4)
  for (const stall of stalls) {
    const p: Vec3 = [stall.outlet[0], y, z + 1.8]
    const player = guest(p), motion = createPlayerMotion(p)
    const used: number[] = []
    const wc = createWashroomActions(player, new Map(), i => used.push(i), new AbortController().signal, () => true)
    expect(wc.prompt()).toBeUndefined()
    const door = stall.room.door
    const a: Vec3 = [door[0], 1, door[1] + 1], b: Vec3 = [door[0], 1, door[1] - 1]
    expect(motion.stallDoors.sweep(a, b, .18)).toBeLessThan(.5)
    expect(motion.stallDoors.state()[stall.index * 3 + 1]).toBe(0)
    motion.move(1.3, 0, -5)
    expect(motion.stallDoors.state()[stall.index * 3 + 1]).toBeGreaterThan(.7)
    expect(motion.stallDoors.state()[stall.index * 3 + 2]).toBe(1)
    expect(nearbyFixture(p)).toBe(stall)
    expect(p[2]).toBeGreaterThan(stall.seat[2] + .4)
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
    motion.move(.73, 0, 5)
    expect(p[2]).toBeGreaterThan(z + stallFront)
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
  p[2] = z
  wc.update(.01)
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
    const p: Vec3 = [tap.beside.x - .3, y, tap.beside.z + .16]
    const player = guest(p), used: number[] = []
    const wc = createWashroomActions(player, new Map(), i => used.push(i), new AbortController().signal, () => true)
    expect(nearbyFixture([x + half + .32, y, p[2]])).toBeUndefined()
    expect(nearbyFixture([p[0], y + 1, p[2]])).toBeUndefined()
    expect(wc.prompt()).toEqual({ label: 'Wash hands', actionable: true })
    wc.interact()
    expect(p).toEqual([tap.beside.x, y, tap.beside.z])
    expect(floorAt(p[0], p[2], .19)).toBe(floor)
    expect(player.turn).toBe(Math.PI / 2)
    expect(used).toEqual([tap.index])
    wc.update(.4)
    expect(player.handWashTime).toBe(.4)
    const eye: Vec3 = [0, 0, 0], target: Vec3 = [0, 0, 0], camera = createCameraMatrix()
    wc.camera(eye, target)
    expect(eye[2]).toBeLessThan(z + depth)
    updateCameraMatrix(camera, eye, target, 1366, 768, 1, 600)
    expect(boundsInFrustum(camera.frustum, x - washroom.opening, floor, z + depth, x + washroom.opening, floor + 2.65, z + depth + .2)).toBeFalse()
    p[0] -= .11
    wc.update(2.59)
    expect(player.handWashTime).toBeUndefined()
    expect(wc.water.has(tap)).toBeTrue()
    wc.update(.02)
    expect(wc.water.size).toBe(0)
  }
})

test('hands and sleeves clear the sink rim on the way to and from the water', async () => {
  const draw = createPartyDraw(await testRig(), [], [])
  const tap = taps[1], front = x + half - .76
  for (const [bodyIndex, mode] of ['sleeveless', 'pullover'].entries()) {
    const style = { ...defaultPlayerStyle, bodyIndex, hairIndex: 0, topStyleIndex: topColors.findIndex(c => c.mode === mode) }
    const player = createPlayer(style, [tap.beside.x, y, tap.beside.z], 12)
    player.turn = Math.PI / 2
    // Sample both transitions and opposing strokes, including the thickness of the rendered cuffs.
    for (const t of [.1, .14, .17, .22, .3, .39, .52, .65, 1.5, 2.7, 2.78, 2.83, 2.86, 2.9]) {
      player.handWashTime = t
      const { vertices } = draw(player, [], [0, 2, 0], t, t)
      let lowest = Infinity, atSpout = -Infinity
      for (let i = 0; i < vertices.length; i += 11) {
        const px = vertices[i], height = vertices[i + 1] - floor, pz = vertices[i + 2]
        if (px < front || height < .49) continue // Feet can extend beneath the vanity.
        lowest = Math.min(lowest, height)
        if (Math.abs(px - tap.outlet[0]) < .04 && Math.abs(pz - tap.outlet[2]) < .04) atSpout = Math.max(atSpout, height)
      }
      expect(lowest).toBeGreaterThan(sink.rim)
      expect(atSpout).toBeLessThan(sink.spout)
      if (t >= .3 && t <= 2.7) expect(atSpout).toBeGreaterThan(sink.rim)
    }
  }
})
