import { expect, test } from 'bun:test'
import { createPlayer, partyDancers } from '../src/actors.ts'
import { characterSoleHeight } from '../src/character-data.ts'
import { createPartyDraw } from '../src/character-draw.ts'
import { bottomColors, defaultPlayerStyle } from '../src/character-style.ts'
import { danceCount, danceFormat, danceFps } from '../src/dance-assets.ts'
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
