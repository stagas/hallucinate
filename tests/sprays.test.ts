import { expect, test } from 'bun:test'
import { createPlayer } from '../src/actors.ts'
import { sampleDancePose } from '../src/character-dances.ts'
import { createPartyDraw } from '../src/character-draw.ts'
import { characterPoseJoints } from '../src/character-parts.ts'
import { poseSprayArm } from '../src/character-sprayers.ts'
import { defaultPlayerStyle } from '../src/character-style.ts'
import { danceCount, danceFormat, danceFps } from '../src/dance-assets.ts'
import { seaLevel, wadingDepth } from '../src/island.ts'
import { normalize, subtract } from '../src/math.ts'
import { bubblesHeld, foamHeld, sprayCode } from '../src/protocol.ts'
import { createSprays, sprayBuffer, sprayStride } from '../src/sprays.ts'
import type { Vec3 } from '../src/types.ts'
import { testRig } from './character-rig.ts'

const player = { position: [0, .04, -35] as Vec3 }

test('foam stays below the shoulder as the dancer turns across the aim direction', async () => {
  const joint = (name: string) => characterPoseJoints.indexOf('mixamorig:' + name)
  const left = joint('LeftArm'), right = joint('RightArm'), elbow = joint('LeftForeArm'), wrist = joint('LeftHand')
  const pose: Vec3[] = []
  for (let i = 1; i <= danceCount; i++) {
    const bytes = Bun.gunzipSync(await Bun.file(new URL('../public' + danceFormat.path(i), import.meta.url)).bytes())
    const clip = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2)
    let highest = -Infinity
    for (let frame = 0; frame < clip.length / danceFormat.frameSize; frame++) {
      const time = frame / danceFps
      sampleDancePose(clip, time, pose)
      const across = normalize(subtract(pose[left], pose[right]))
      poseSprayArm(pose[left], pose[elbow], pose[wrist], across, time * 2, true, 1, time)
      highest = Math.max(highest, pose[wrist][1] - pose[left][1])
    }
    expect(highest).toBeLessThan(0)
  }
})

test('both sprays follow their rendered hands, even when the camera turns behind the avatar', async () => {
  const draw = createPartyDraw(await testRig(), [], [])
  const actor = createPlayer({ ...defaultPlayerStyle, hairIndex: 0 }, [...player.position], 1)
  actor.turn = 0
  for (const angle of [0, Math.PI]) {
    const sprays = createSprays()
    sprays.set(actor, sprayCode(bubblesHeld | foamHeld, angle))
    const render = () => draw(actor, [], [0, 2, 0], sprays.time, 0, false, undefined, 0, sprays)
    const both = render().boxes
    expect(both.every(Number.isFinite)).toBe(true)
    const { bubble, foam } = sprays.pose(actor)!
    // At turn zero anatomical right is the negative world X direction.
    expect(bubble.tip[0]).toBeLessThan(-.2)
    expect(foam.tip[0]).toBeGreaterThan(.2)
    sprays.update(.016, actor)
    for (const [pool, hand] of [[sprays.bubbles, bubble], [sprays.foam, foam]] as const) {
      expect(pool.end).toBeGreaterThan(0)
      for (let i = 0; i < pool.end; i += sprayStride) {
        for (let axis = 0; axis < 3; axis++) {
          expect(Math.abs(pool.data[i + axis] - hand.tip[axis])).toBeLessThan(.026)
        }
      }
    }
    sprays.set(actor, sprayCode(foamHeld, angle))
    sprays.update(.3, actor)
    const single = render().boxes
    expect(single.length).toBeLessThan(both.length)
    expect(bubble.posed).toBe(false)
    expect(foam.posed).toBe(true)
    sprays.set(actor, 0)
    sprays.update(.3, actor)
    expect(render().boxes.length).toBeLessThan(single.length)
    expect(sprays.pose(actor)).toBeUndefined()
  }
})

test('a short tap throws one burst along the camera heading even between frames', () => {
  const sprays = createSprays()
  sprays.set(player, sprayCode(bubblesHeld | foamHeld, Math.PI / 2))
  sprays.set(player, 0)
  for (let i = 0; i < 60; i++) sprays.update(1 / 60, player)
  expect(sprays.bubbles.end).toBe(3 * sprayStride)
  expect(sprays.foam.end).toBe(22 * sprayStride)
  expect(sprays.bubbles.data[4]).toBeGreaterThan(1.6)
  expect(sprays.foam.data[4]).toBeGreaterThan(3.3)
  expect(sprays.foam.data[10]).toBe(0)
  sprays.update(11, player)
  expect(sprays.bubbles.end + sprays.foam.end).toBe(0)
})

test('holding, turning and releasing preserve the two independent emission rates', () => {
  const sprays = createSprays()
  for (let i = 0; i < 60; i++) {
    sprays.set(player, sprayCode(i < 24 ? 3 : bubblesHeld, i * .01))
    sprays.update(1 / 60, player)
  }
  expect(sprays.bubbles.end / sprayStride).toBe(19 * 3)
  expect(sprays.foam.end / sprayStride).toBe(2 * 22)
  sprays.remove(player)
  const end = sprays.bubbles.end
  sprays.update(.1, player)
  expect(sprays.bubbles.end).toBe(end)
})

test('distant throws are culled and foam from a swimmer settles on the water', () => {
  const sprays = createSprays()
  const swimmer = { position: [0, seaLevel - wadingDepth, 87] as Vec3 }
  sprays.set(swimmer, sprayCode(foamHeld, 0))
  sprays.update(.02, player)
  expect(sprays.foam.end).toBe(0)
  sprays.update(.02, swimmer)
  expect(sprays.foam.end).toBe(22 * sprayStride)
  for (let i = 0; i < sprays.foam.end; i += sprayStride) expect(sprays.foam.data[i + 10]).toBeCloseTo(seaLevel)
})

test('a full spray buffer keeps recent launches and reuses the same storage', () => {
  const pool = sprayBuffer(16)
  const data = pool.data
  for (let i = 0; i < 100; i++) data[pool.reserve()] = i
  expect(pool.data).toBe(data)
  expect(pool.end).toBeLessThanOrEqual(data.length)
  expect(data[pool.end - sprayStride]).toBe(99)
  expect(data[0]).toBeGreaterThanOrEqual(84)
})
