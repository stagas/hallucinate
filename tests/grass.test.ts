import { expect, test } from 'bun:test'
import { createCrowd } from '../src/actors.ts'
import { buddha } from '../src/buddha.ts'
import { createCameraMatrix, updateCameraMatrix } from '../src/camera-matrix.ts'
import { fireLounge, kiosk, lounges, rugHalf } from '../src/courtyard.ts'
import { buildGrassField } from '../src/grass-field.ts'
import { danceWear } from '../src/grass-paths.ts'
import { grassLayers, patchStride, visiblePatches } from '../src/grass.ts'
import { world } from '../src/layout.ts'
import { danceFan, deckFront, stageLocal, stagePoint } from '../src/open-air.ts'
import { rotateTree, tree, uplights } from '../src/tree-site.ts'
import { anchors } from '../src/tree-swing.ts'
import type { Vec3 } from '../src/types.ts'
import { washroom } from '../src/washroom.ts'
import { bonfire } from '../src/yard-obstacles.ts'

const { width, height, map, texelsPerMeter } = buildGrassField()
function pixel(x: number, z: number) {
  const i = Math.floor(width / 2 + x * texelsPerMeter), j = Math.floor(height / 2 + z * texelsPerMeter)
  return (j * width + i) * 4
}
function heightAt(x: number, z: number) {
  return map[pixel(x, z) + 3]
}

test('grass is shortest under the packed rows of dancers and recovers towards the back', () => {
  const front: number[] = [], back: number[] = []
  for (const { position: [x, , z] } of createCrowd(true)) {
    const row = stageLocal(x, z)[1] < 21 ? front : back
    row.push(heightAt(x, z))
  }
  const average = (row: number[]) => row.reduce((a, b) => a + b, 0) / row.length
  expect(Math.min(...front, ...back)).toBeGreaterThan(0)
  expect(average(front)).toBeLessThan(110)
  expect(average(back)).toBeGreaterThan(average(front))
  expect(average(back)).toBeLessThan(200)
})

test('dance wear fades at the same radius across the semicircle', () => {
  function wear(radius: number, angle: number) {
    const [x, , z] = stagePoint(radius * Math.sin(angle), 0, danceFan.origin + radius * Math.cos(angle))
    return danceWear(x, z)
  }
  for (const angle of [-1, 0, 1]) {
    expect(wear(15, angle)).toBeCloseTo(wear(15, 0))
    expect(wear(15, angle)).toBeGreaterThan(wear(20, angle))
    expect(wear(20, angle)).toBeGreaterThan(0)
    expect(wear(danceFan.radius, angle)).toBeCloseTo(0)
  }
})

test('the packed rows wear evenly across both sides of the stage', () => {
  const samples = 13 * texelsPerMeter
  function meanHeight(side: number, v: number) {
    let total = 0
    for (let i = 0; i < samples; i++) {
      const [x, , z] = stagePoint(side * (i + .5) / texelsPerMeter, 0, v)
      total += heightAt(x, z)
    }
    return total / samples
  }
  for (const v of [9, 14, 19]) {
    expect(Math.abs(meanHeight(-1, v) - meanHeight(1, v))).toBeLessThan(16)
  }
})

test('worn paths curve through taller grass and lighter shortcuts stay greener', () => {
  const main = pixel(2.4, 11), shortcut = pixel(13.2, 8.6)
  expect(heightAt(0, 11)).toBe(255)
  expect(heightAt(6, 22)).toBeGreaterThan(250) // Slight compression at the edge of the stage light.
  expect(map[main + 3]).toBeGreaterThan(0)
  expect(map[main + 3]).toBeLessThan(map[shortcut + 3])
  expect(map[shortcut + 3]).toBeLessThan(230)
  expect(map[main + 1]).toBeGreaterThan(map[main])
  expect(map[main] / map[main + 1]).toBeGreaterThan(map[shortcut] / map[shortcut + 1])
  expect(heightAt(...world(kiosk, 0, -kiosk.depth - 1.5))).toBeLessThan(230)
  expect(heightAt(bonfire.x - 4.3, bonfire.z)).toBeLessThan(230)
  expect(heightAt(buddha.x - 2.3, buddha.z - 2)).toBeLessThan(230)
  for (const { x, z } of anchors) expect(heightAt(x, z)).toBeLessThan(230)
  for (const { x, z, y, turns } of lounges) {
    if (y) continue
    const d = rugHalf + 1.18
    expect(heightAt(x + d * Math.sin(turns[0]), z + d * Math.cos(turns[0]))).toBeLessThan(230)
  }
})

test('outdoor footprints cast a dark edge that fades through shorter, worn grass', () => {
  function check(x: number, z: number, dx: number, dz: number) {
    function light(distance: number) {
      const i = pixel(x + dx * distance, z + dz * distance)
      return map[i] + 2 * map[i + 1] + map[i + 2]
    }
    expect(light(.15)).toBeLessThan(.85 * light(1.65))
    const worn = heightAt(x + dx, z + dz)
    expect(worn).toBeGreaterThan(0)
    expect(worn).toBeLessThan(220)
  }
  check(0, 0, 0, 1)
  check(...world(kiosk, 0, -kiosk.depth), -kiosk.s, -kiosk.c)
  check(...world(washroom, 0, washroom.depth + 1.28), washroom.s, washroom.c)
  check(tree.x + tree.radius, tree.z, 1, 0)
  check(buddha.x - buddha.radius, buddha.z, -1, 0)
  // Sample the grass between the couches, clear of the upholstery shadows.
  for (const turn of fireLounge.turns) {
    const dx = Math.sin(turn + Math.PI / 4), dz = Math.cos(turn + Math.PI / 4)
    check(bonfire.x + dx * bonfire.paving, bonfire.z + dz * bonfire.paving, dx, dz)
  }
  for (const { x, z, y, turns } of lounges) {
    if (y) continue
    const dx = Math.sin(turns[0]), dz = Math.cos(turns[0])
    check(x + rugHalf * dx, z + rugHalf * dz, dx, dz)
  }
  for (const [u, v, direction] of [[0, danceFan.origin, 1], [9, deckFront, 1], [0, -2, -1]]) {
    const [x, , z] = stagePoint(u, 0, v)
    const [px, , pz] = stagePoint(u, 0, v + direction)
    check(x, z, px - x, pz - z)
    expect(heightAt(2 * x - px, 2 * z - pz)).toBe(0)
  }
})

test('the statue and outdoor carpets match the warm grass at the bar', () => {
  function compare(x: number, z: number, dx: number, dz: number) {
    for (const distance of [.15, 1.65]) {
      const bar = pixel(...world(kiosk, 0, -kiosk.depth - distance))
      const sample = pixel(x + dx * distance, z + dz * distance)
      for (let c = 0; c < 3; c++) expect(Math.abs(map[sample + c] - map[bar + c])).toBeLessThan(12)
    }
  }
  compare(buddha.x - buddha.radius, buddha.z, -1, 0)
  for (const { x, z, y, turns } of lounges) {
    if (y) continue
    const dx = Math.sin(turns[0]), dz = Math.cos(turns[0])
    compare(x + rugHalf * dx, z + rugHalf * dz, dx, dz)
  }
})

test('grass stays clear of the club, bar, rugs and tree fixtures', () => {
  expect(heightAt(0, -10)).toBe(0)
  expect(heightAt(buddha.x, buddha.z)).toBe(0)
  expect(heightAt(bonfire.x, bonfire.z)).toBe(0)
  expect(heightAt(bonfire.x + bonfire.paving, bonfire.z)).toBe(0)
  for (const turn of fireLounge.turns) {
    const x = bonfire.x - fireLounge.sofaRadius * Math.sin(turn)
    const z = bonfire.z - fireLounge.sofaRadius * Math.cos(turn)
    expect(heightAt(x, z)).toBe(0)
  }
  expect(heightAt(...world(kiosk, 0, -kiosk.depth / 2))).toBe(0)
  for (const { x, z, turns } of lounges) {
    const s = Math.sin(turns[0]), c = Math.cos(turns[0])
    expect(heightAt(x, z)).toBe(0)
    for (const u of [-rugHalf, rugHalf]) {
      for (const v of [-rugHalf, rugHalf]) expect(heightAt(x + c * u + s * v, z - s * u + c * v)).toBe(0)
    }
  }
  for (const [x, z] of uplights) {
    const [dx, dz] = rotateTree(x, z)
    expect(heightAt(tree.x + dx, tree.z + dz)).toBe(0)
  }
})

test('grass patches stay anchored in the world and drop out with distance and elevation', () => {
  const camera = createCameraMatrix()
  function patches(eye: Vec3, reach: number) {
    updateCameraMatrix(camera, eye, [0, 0, 5], 1366, 768)
    const offsets = new Float32Array(512 * patchStride)
    const count = visiblePatches(camera, eye, reach, offsets)
    const result = new Set<string>()
    for (let i = 0; i < count; i++) result.add(offsets[i * patchStride] + ',' + offsets[i * patchStride + 1])
    expect(result.size).toBe(count)
    return result
  }
  for (const { reach } of grassLayers) {
    for (const x of [-.1, .1]) {
      const tiles = patches([x, 1, 0], reach)
      expect(tiles.has('0,2')).toBeTrue()
      expect(tiles.has('0,-4')).toBeFalse()
      expect(tiles.has('0,16')).toBeFalse()
    }
    expect(patches([0, reach, 0], reach).size).toBe(0)
  }
})
