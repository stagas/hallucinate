import { expect, test } from 'bun:test'
import { pickSite } from '../src/layout-pick.ts'
import { barLounges, copyLayout, frame, layout, local, placed, preview, previewLayout, reposition, sites, world } from '../src/layout.ts'
import { openAirPlacement } from '../src/open-air.ts'

test('the placement picker selects exterior groups and leaves both stages fixed', () => {
  for (const id of sites) {
    const { x, z } = placed[id]
    // Aim under the roof for each of the bar lounges.
    const height = barLounges.some(key => id === key) ? 3 : 125
    expect(pickSite([x, height, z], [0, -1, 0])?.id).toBe(id)
  }
  for (const id of ['stageLounge', 'treeLounge', 'entranceLounge'] as const) {
    for (const [u, v] of [[0, -2.43], [-2.43, 0], [2.43, 0]]) {
      const [x, z] = world(placed[id], u, v)
      expect(pickSite([x, 2, z], [0, -1, 0])?.id).toBe(id)
    }
  }
  expect(pickSite([0, 100, -12], [0, -1, 0])).toBeUndefined()
  expect(pickSite([openAirPlacement.x, 100, openAirPlacement.z], [0, -1, 0])).toBeUndefined()
})

test('dragging and turning the bar preserves both seating groups in bar space', () => {
  const draft = reposition(layout, 'bar', { x: -40, z: 25, yawDegrees: 34 })
  const json = JSON.parse(copyLayout(draft))
  expect(Object.keys(json)).toEqual(sites)
  for (const key of barLounges) {
    const [u, v] = local(placed.bar, placed[key].x, placed[key].z)
    const [a, b] = local(frame(json.bar), json[key].x, json[key].z)
    expect(a).toBeCloseTo(u, 3)
    expect(b).toBeCloseTo(v, 3)
    const angle = frame(json[key]).turn - frame(json.bar).turn
    expect(Math.cos(angle - placed[key].turn + placed.bar.turn)).toBeCloseTo(1)
  }
  expect(json.stageLounge).toEqual(layout.stageLounge)
  expect(reposition(draft, 'wineLounge', layout.wineLounge).bar).toBe(draft.bar)
})

test('draft picking follows the new position and clearing the draft restores the published layout', () => {
  const next = { x: 16, z: 6, yawDegrees: -89.5 }
  const draft = reposition(layout, 'rock', next)
  try {
    previewLayout(draft)
    expect(pickSite([next.x, 25, next.z], [0, -1, 0])?.id).toBe('rock')
    expect(preview.rock).toEqual(frame(next))
    expect(placed.rock).toEqual(frame(layout.rock))
    expect(JSON.parse(copyLayout(draft)).rock).toEqual(next)
  } finally {
    previewLayout()
  }
  expect(preview).toBe(placed)
  expect(JSON.parse(copyLayout(layout))).toEqual(layout)
})
