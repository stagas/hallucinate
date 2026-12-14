import { expect, test } from 'bun:test'
import { buddha } from '../src/buddha.ts'
import { createCameraMatrix, updateCameraMatrix } from '../src/camera-matrix.ts'
import { kiosk, lounges, rugHalf } from '../src/courtyard.ts'
import { buildGrassField } from '../src/grass-field.ts'
import { grassLayers, visiblePatches } from '../src/grass.ts'
import { stagePoint } from '../src/open-air.ts'
import { rotateTree, tree, uplights } from '../src/tree-site.ts'
import type { Vec3 } from '../src/types.ts'
import { bonfire } from '../src/yard-obstacles.ts'

test('grass grows across the dance area and stays clear of the club, bar, rugs and tree fixtures', () => {
  const { width, height, map, texelsPerMeter } = buildGrassField()
  function heightAt(x: number, z: number) {
    const i = Math.floor(width / 2 + x * texelsPerMeter), j = Math.floor(height / 2 + z * texelsPerMeter)
    return map[(j * width + i) * 4 + 3]
  }
  for (const distance of [8, 15, 25, 34, 36]) {
    const [x, , z] = stagePoint(0, 0, distance)
    expect(heightAt(x, z)).toBe(255)
  }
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
