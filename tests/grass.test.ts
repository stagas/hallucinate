import { expect, test } from 'bun:test'
import { createCrowd } from '../src/actors.ts'
import { buddha } from '../src/buddha.ts'
import { createCameraMatrix, updateCameraMatrix } from '../src/camera-matrix.ts'
import { kiosk, lounges, rugHalf } from '../src/courtyard.ts'
import { buildGrassField } from '../src/grass-field.ts'
import { danceWear } from '../src/grass-paths.ts'
import { grassLayers, visiblePatches } from '../src/grass.ts'
import { danceFan, stageLocal, stagePoint } from '../src/open-air.ts'
import { rotateTree, tree, uplights } from '../src/tree-site.ts'
import { anchors } from '../src/tree-swing.ts'
import type { Vec3 } from '../src/types.ts'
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
  expect(heightAt(6, 22)).toBe(255)
  expect(map[main + 3]).toBeGreaterThan(0)
  expect(map[main + 3]).toBeLessThan(map[shortcut + 3])
  expect(map[shortcut + 3]).toBeLessThan(230)
  expect(map[main + 1]).toBeGreaterThan(map[main])
  expect(map[main] / map[main + 1]).toBeGreaterThan(map[shortcut] / map[shortcut + 1])
  expect(heightAt(kiosk.x + kiosk.depth + 1.5, kiosk.z)).toBeLessThan(230)
  expect(heightAt(bonfire.x - 4.3, bonfire.z)).toBeLessThan(230)
  expect(heightAt(buddha.x - 2.3, buddha.z - 2)).toBeLessThan(230)
  for (const { x, z } of anchors) expect(heightAt(x, z)).toBeLessThan(230)
  for (const { x, z, y, turns } of lounges) {
    if (y) continue
    const d = rugHalf + 1.18
    expect(heightAt(x + d * Math.sin(turns[0]), z + d * Math.cos(turns[0]))).toBeLessThan(230)
  }
})

test('grass stays clear of the club, bar, rugs and tree fixtures', () => {
  expect(heightAt(0, -10)).toBe(0)
  expect(heightAt(buddha.x, buddha.z)).toBe(0)
  expect(heightAt(bonfire.x, bonfire.z)).toBe(0)
  expect(heightAt(bonfire.x + bonfire.paving, bonfire.z)).toBe(0)
  expect(heightAt(bonfire.x + 2.45, bonfire.z + 2.45)).toBe(0)
  expect(heightAt(kiosk.x + kiosk.depth / 2, kiosk.z)).toBe(0)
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
    const offsets = new Float32Array(1024)
    const count = visiblePatches(camera, eye, reach, offsets)
    const result = new Set<string>()
    for (let i = 0; i < count; i++) result.add(offsets[i * 2] + ',' + offsets[i * 2 + 1])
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
