import { expect, test } from 'bun:test'
import { createPlayer, partyDancers } from '../src/actors.ts'
import { prepareHairMeshes } from '../src/character-assets.ts'
import { characterSoleHeight } from '../src/character-data.ts'
import { createPartyDraw } from '../src/character-draw.ts'
import { streetHairMeshes } from '../src/character-street-hair.ts'
import { accessories, bottomColors, defaultPlayerStyle } from '../src/character-style.ts'
import { breakdanceClip, breakdanceDuration, danceCount, danceFormat, danceFps, waveClip, waveDuration, waveLoopStart } from '../src/dance-assets.ts'
import { createDancerBatch, createDancerBuffer, cullDancers } from '../src/dancer-batch.ts'
import { testRig } from './character-rig.ts'

test('nearby dancers have different tops, bottoms and clips throughout the venue', () => {
  const dancers = partyDancers()
  expect(new Set(dancers.map(a => a.idleClipIndex)).size).toBe(danceCount)
  const combinations = new Set<string>()
  for (const [i, a] of dancers.entries()) {
    const { topStyleIndex, bottomStyleIndex } = a.style
    const key = [a.position[2] > 0, topStyleIndex, bottomStyleIndex, a.idleClipIndex].join('/')
    expect(combinations.has(key)).toBeFalse()
    combinations.add(key)
    for (let j = 0; j < i; j++) {
      const b = dancers[j]
      if (Math.hypot(a.position[0] - b.position[0], a.position[2] - b.position[2]) >= 6) continue
      expect(topStyleIndex).not.toBe(b.style.topStyleIndex)
      expect(bottomStyleIndex).not.toBe(b.style.bottomStyleIndex)
      expect(a.idleClipIndex).not.toBe(b.idleClipIndex)
    }
  }
})

test('breakdance follows elapsed time through the handstand and returns to the selected dance', async () => {
  const clips: Int16Array[] = []
  for (const index of [1, breakdanceClip]) {
    const bytes = Bun.gunzipSync(await Bun.file('public' + danceFormat.path(index)).bytes())
    clips[index] = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2)
  }
  expect(clips[breakdanceClip].length).toBe(breakdanceDuration * danceFps * danceFormat.frameSize)
  const actor = createPlayer(defaultPlayerStyle, [0, characterSoleHeight, -40], 1)
  actor.idleClipIndex = 1
  const draw = createPartyDraw(await testRig(), streetHairMeshes('pants', 0), clips)
  const headHeight = (time: number, song: number) => draw(actor, [], [0, 2, -38], time, song).hair[2]
  actor.gesture = { kind: 'breakdance', startedAt: 10 }
  expect(headHeight(12.5, 23)).toBeLessThan(.45)
  expect(headHeight(12.5, 240)).toBeLessThan(.45)
  const end = headHeight(10 + breakdanceDuration, 240)
  actor.gesture = undefined
  expect(end).toBeGreaterThan(1)
  expect(end).toBeCloseTo(headHeight(17, 240))
})

test('the Club wave lifts both hands, loops while held and lowers them on release', async () => {
  const bytes = Bun.gunzipSync(await Bun.file('public' + danceFormat.path(waveClip)).bytes())
  const clips: Int16Array[] = []
  clips[waveClip] = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2)
  expect(clips[waveClip].length).toBe(waveDuration * danceFps * danceFormat.frameSize)
  const actor = createPlayer({ ...defaultPlayerStyle, hairIndex: 0 }, [0, characterSoleHeight, -40], 1)
  const draw = createPartyDraw(await testRig(), [], clips)
  const raised = (time: number) => {
    const { vertices } = draw(actor, [], [0, 2, -38], time, 0)
    const sides = new Set<number>()
    for (let i = 0; i < vertices.length; i += 11) {
      if (vertices[i + 1] > 1.8) sides.add(Math.sign(vertices[i]))
    }
    return sides.size
  }
  actor.gesture = { kind: 'wave', startedAt: 0, releaseAfter: waveLoopStart }
  expect(raised(.8)).toBe(2)
  expect(raised(1.95)).toBe(0)
  actor.gesture = { kind: 'wave', startedAt: 2, releaseAfter: Infinity }
  expect(raised(7)).toBe(2)
  actor.gesture.releaseAfter = 5
  expect(raised(8)).toBe(0)
})

test('indexed hair preserves triangle order, hard edges and dye on every cut', async () => {
  const packs = ['pants', 'skirt', 'modern'] as const
  const { meshes } = await prepareHairMeshes([...packs])
  const originals = packs.flatMap(pack => streetHairMeshes(pack, 0))
  expect(meshes.length).toBe(originals.length)
  for (const [index, original] of originals.entries()) {
    const { indices, localTriangles, crownShading } = meshes[index]
    if (!indices) throw new Error(`Missing hair indices for ${original.name}`)
    expect(indices.length * 3).toBe(original.localTriangles.length)
    expect(localTriangles.length).toBeLessThan(original.localTriangles.length)
    // The rasterizer interpolates position but takes both flat varyings from corner 3.
    expect(original.localTriangles.every((v, i) => v === localTriangles[indices[Math.floor(i / 3)] * 3 + i % 3])).toBeTrue()
    expect(original.crownShading.every((v, i) => v === crownShading[indices[Math.floor(i / 12) * 3 + 2] * 4 + i % 4])).toBeTrue()
  }
})

test('offscreen crowd bounds follow extended arms, camera turns and nudges', () => {
  const actor = createPlayer(defaultPlayerStyle, [-1, 0, -1], 1)
  const plane = new Float64Array([2, 0, 2, 0])
  const actors = [actor]
  cullDancers(actors, plane, [[0, 1, 0], [1, 1, 0]])
  expect(actors).toHaveLength(1)
  cullDancers(actors, plane, [[0, 1, 0]])
  expect(actors).toHaveLength(0)
  actor.position[0] += 1.5
  actors.push(actor)
  cullDancers(actors, plane, [[0, 1, 0]])
  expect(actors).toHaveLength(1)
  cullDancers(actors, new Float64Array([0, 0, 1, 0]), [[0, 1, 0]])
  expect(actors).toHaveLength(0)
})

function recordDancerDraws(gpuGarments = false) {
  const calls: number[][] = [], uploads: number[] = [], types: number[] = []
  const textures: Float32Array[] = []
  let mesh = new Float32Array(0)
  let offset = [0, 0, 0]
  const gl = {
    UNSIGNED_SHORT: 0x1403,
    UNSIGNED_INT: 0x1405,
    createBuffer() {
      return {}
    },
    createVertexArray() {
      return {}
    },
    createTexture() {
      return {}
    },
    bindTexture() {},
    texParameteri() {},
    texImage2D() {},
    texSubImage2D(_target: number, _level: number, _x: number, _y: number, w: number, h: number, _format: number, _type: number, data: Float32Array) {
      textures.push(data.slice(0, w * h * 4))
    },
    bindBuffer() {},
    bindVertexArray() {},
    enableVertexAttribArray() {},
    vertexAttribPointer() {},
    uniform3f(_: unknown, x: number, y: number, z: number) {
      offset = [x, y, z]
    },
    bufferData(_: unknown, data: Float32Array | Uint16Array | Uint32Array, _usage: number, _start: number, count: number) {
      uploads.push(count * data.BYTES_PER_ELEMENT)
      if (gpuGarments && data instanceof Float32Array) mesh = data.slice(0, count)
    },
    drawElements(_: unknown, count: number, type: number, start: number) {
      types.push(type)
      calls.push([start / (type === 0x1403 ? 2 : 4), count, ...offset])
    }
  } as unknown as WebGL2RenderingContext
  return { calls, uploads, types, textures, mesh: () => mesh, submit: createDancerBuffer(gl, null, gpuGarments) }
}

test('resident garments reuse the mesh across samples and the whole pose across nudges', async () => {
  const bytes = Bun.gunzipSync(await Bun.file(new URL('../public' + danceFormat.path(8), import.meta.url)).bytes())
  const clip = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2)
  const draw = createPartyDraw(await testRig(), [], [undefined, clip], true)
  const style = {
    ...defaultPlayerStyle,
    hairIndex: 0,
    bodyIndex: 1,
    bottomStyleIndex: bottomColors.findIndex(b => b.mode === 'skirt' && b.cut)
  }
  const player = createPlayer(style, [0, characterSoleHeight, 28], 1)
  const actor = createPlayer(style, [1, characterSoleHeight, 30], 2)
  actor.crowdDancer = true
  actor.idleClipIndex = 1
  const sample = (frame: number) => draw(player, [actor], [0, 2, 25], 1, frame / danceFps).batches[1]
  const { submit, mesh, uploads, textures, calls } = recordDancerDraws(true)
  const batch = sample(227)
  submit(batch)
  expect(mesh().length).toBe(batch.vertices.length / 11 * 12)
  expect(textures).toHaveLength(1)
  expect(textures[0].byteLength).toBeLessThan(batch.vertices.length / 11 * 16)
  const spans = batch.vertices.indexedSpans!
  const skirt = spans.at(-1)!
  const pose = skirt.colorPose!
  expect(pose).toBeDefined()
  const section = (mesh()[skirt.start * 12 + 11] >> 1) - 1
  const shape = textures[0][section * 16 + 15]
  expect(shape).toBeGreaterThan(0)
  expect(textures[0][shape * 4] & 1).toBe(1)
  uploads.length = 0
  actor.position[0] += .125
  submit(sample(227))
  expect(calls.at(-1)!.slice(2)).toEqual([.125, 0, 0])
  expect(textures).toHaveLength(1)
  submit(sample(259))
  expect(skirt.colorPose).toBe(pose)
  expect(textures).toHaveLength(2)
  expect(textures[1]).not.toEqual(textures[0])
  expect(uploads).toEqual([])

  // A new outfit must replace the saved local coordinates and paint.
  const other = createPlayer({ ...style, bottomStyleIndex: 0 }, [...actor.position], 3)
  other.crowdDancer = true
  other.idleClipIndex = 1
  submit(draw(player, [other], [0, 2, 25], 1, 10).batches[1])
  expect(uploads.length).toBeGreaterThan(0)
  // Designer thumbnails still require CPU positions for framing.
  const preview = draw(player, [], [0, 2, 25], 1, 1, true)
  expect(preview.batches[0].vertices.indexedSpans!.every(span => !span.colorPose)).toBeTrue()
})

test('dancer index width changes before the WebGL restart index can hide a triangle', () => {
  const { submit, uploads, types } = recordDancerDraws()
  const batch = createDancerBatch()
  batch.vertices.data = new Float32Array(65538 * 11)
  for (const count of [65535, 65538, 3]) {
    batch.begin()
    batch.vertices.length = count * 11
    submit(batch)
    expect(uploads.at(-1)).toBe(count * (count <= 65535 ? 2 : 4))
  }
  expect(types).toEqual([0x1403, 0x1405, 0x1403])
})

test('nudging and culling only change draw ranges and instance placement within a dance sample', async () => {
  const bytes = Bun.gunzipSync(await Bun.file(new URL('../public' + danceFormat.path(1), import.meta.url)).bytes())
  const dance = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2)
  const rig = await testRig()
  const hair = [{ index: 0, name: 'test', localTriangles: new Float32Array(), crownShading: new Float32Array() }]
  const draw = createPartyDraw(rig, hair, [undefined, dance])
  const player = createPlayer({ ...defaultPlayerStyle, hairIndex: 0 }, [0, characterSoleHeight, 28], 1)
  const crowd = [0, 1, 2, 3].map(i => {
    const actor = createPlayer({ ...defaultPlayerStyle, accessoryIndex: accessories.Glasses }, [i, characterSoleHeight, 30], i + 2)
    actor.idleClipIndex = 1
    actor.crowdDancer = true
    return actor
  })
  const render = (actors = crowd) => draw(player, actors, [0, 2, 25], 1, 1)
  const original = render()
  const batch = original.batches[1], revision = batch.revision
  const boxes = original.boxes.slice(), hairData = original.hair.slice()
  expect(hairData.length).toBe(4 * 19)
  expect(batch.boxes.length).toBeGreaterThan(0)

  const { calls, uploads, submit } = recordDancerDraws()
  submit(batch)
  const count = calls[0][1]
  expect(calls).toEqual([[0, count, 0, 0, 0]])
  expect(count % 4).toBe(0)
  const stride = count / 4
  calls.length = uploads.length = 0

  const [a, b, , d] = crowd
  b.position[0] += .04
  b.position[1] += .12
  b.position[2] -= .07
  const moved = render([a, b, d])
  expect(moved.batches[1]).toBe(batch)
  expect(batch.revision).toBe(revision)
  expect(batch.partial).toBeTrue()
  expect(batch.ranges.map(r => r.visible)).toEqual([true, true, false, true])
  const r = batch.ranges[1]
  expect(r.dx).toBeCloseTo(.04)
  expect(r.dy).toBeCloseTo(.12)
  expect(r.dz).toBeCloseTo(-.07)
  submit(batch)
  expect(uploads).toEqual([])
  expect(calls).toEqual([
    [0, stride, 0, 0, 0],
    [stride, stride, r.dx, r.dy, r.dz],
    [stride * 3, stride, 0, 0, 0]
  ])

  // A full rebuild at the new positions must place all accessories identically.
  const reference = createPartyDraw(rig, hair, [undefined, dance])(player, [a, b, d], [0, 2, 25], 1, 1)
  for (const key of ['boxes', 'hair'] as const) {
    expect(moved[key].length).toBe(reference[key].length)
    expect(moved[key].every((v, i) => Math.abs(v - reference[key][i]) < .00001)).toBeTrue()
  }
  b.position = [1, characterSoleHeight, 30]
  const restored = render()
  expect(batch.revision).toBe(revision)
  expect(batch.partial).toBeFalse()
  expect(restored.boxes).toEqual(boxes)
  expect(restored.hair).toEqual(hairData)
  submit(batch)
  expect(calls.at(-1)).toEqual([0, count, 0, 0, 0])
  expect(uploads).toEqual([])

  // A new sample of this outfit only streams xyz and the head detail.
  const next = draw(player, crowd, [0, 2, 25], 2, 2)
  submit(next.batches[1])
  expect(uploads).toEqual([batch.vertices.length / 11 * 16])
})

test('skirt hems stay bounded in wide dance stances and while lowering onto a seat', async () => {
  const clips: (Int16Array | undefined)[] = []
  for (let i = 1; i <= danceCount; i++) {
    const bytes = Bun.gunzipSync(await Bun.file(new URL('../public' + danceFormat.path(i), import.meta.url)).bytes())
    clips[i] = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2)
  }
  const draw = createPartyDraw(await testRig(), [], clips)
  for (const pleated of [false, true]) {
    const bottomStyleIndex = bottomColors.findIndex(b => b.mode === 'skirt' && !!b.cut === pleated)
    const style = { ...defaultPlayerStyle, bodyIndex: 1, hairIndex: 0, bottomStyleIndex }
    for (let i = 1; i <= danceCount; i++) {
      const dancer = createPlayer(style, [0, characterSoleHeight, 0], i)
      dancer.turn = 0
      dancer.idleClipIndex = i
      const frames = clips[i]!.length / danceFormat.frameSize
      // Include the deepest squat from the paired dancers in addition to regular samples.
      for (let frame = 0; frame < frames; frame++) {
        if (frame % 12 && !(i === 8 && (frame === 227 || frame === 259))) continue
        const time = frame / danceFps
        const { vertices, batches } = draw(dancer, [], [0, 2, 0], time, time)
        // The skirt is the last indexed garment on this accessory-free outfit.
        const skirt = batches[0].vertices.indexedSpans!.at(-1)!
        for (const axis of [0, 2]) {
          let min = Infinity, max = -Infinity
          for (let j = skirt.start; j < skirt.start + skirt.topology.vertexCount; j++) {
            min = Math.min(min, vertices[j * 11 + axis])
            max = Math.max(max, vertices[j * 11 + axis])
          }
          expect(max - min).toBeLessThan(.88)
        }
      }
      if (i !== 1) continue
      // Here the thighs are nearly parallel to the seated clipping plane.
      draw(dancer, [], [0, 2, 0], 8, 210 / danceFps)
      dancer.seated = true
      dancer.seatPose = 'bench'
      dancer.position = [0, .52, -.83]
      dancer.idleClipIndex = 0
      for (let frame = 0; frame <= 20; frame++) {
        const { vertices } = draw(dancer, [], [0, 2, 0], 8.1 + frame / danceFps, 8)
        let extent = 0
        for (let j = 0; j < vertices.length; j += 11) {
          extent = Math.max(extent, Math.abs(vertices[j]), Math.abs(vertices[j + 1]), Math.abs(vertices[j + 2]))
        }
        expect(extent).toBeLessThan(2)
      }
    }
  }
})
