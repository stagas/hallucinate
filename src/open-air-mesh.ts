import { addBox, addQuad } from './geometry.ts'
import { deckHeight, openAirScreen, stageBoxes, stagePoint } from './open-air.ts'
import type { Vec3, Vertex } from './types.ts'

const black: Vec3 = [.078, .084, .11], steel: Vec3 = [.26, .29, .36], trim: Vec3 = [.14, .15, .19]
const { half, bottom, top } = openAirScreen

type Direction = 'down' | 'across' | 'fan' | 'sky'
function buildLamps() {
  const lamps: { u: number; y: number; v: number; id: number; direction: Direction; source: Vec3 }[] = []
  function light(u: number, y: number, v: number, direction: Direction) {
    lamps.push({ u, y, v, direction, id: lamps.length + 1, source: stagePoint(u, y, v) })
  }
  for (let i = -4; i <= 4; i++) light(i * 2.15, top + .87, .92, 'down')
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) light(side * 10.75, 4.2 + i * 2.55, 1.15, i === 2 ? 'fan' : 'across')
    light(side * 15.3, 11.86, 1.68, 'sky')
    light(side * 10.75, 15.65, 1.15, 'sky')
  }
  return lamps
}
export const stageLamps = buildLamps()

export function buildOpenAirStage() {
  const mesh: Vertex[] = []
  function box(x: number, y: number, z: number, w: number, h: number, d: number, paint = black, light = 0, kind = 0) {
    addBox(mesh, x, y, z, w, h, d, paint, light, kind)
  }
  function panel(x: number, y: number, z: number, w: number, h: number, paint: Vec3, light: number, kind: number) {
    addQuad(mesh, [x - w / 2, y - h / 2, z], [x + w / 2, y - h / 2, z], [x + w / 2, y + h / 2, z], [x - w / 2, y + h / 2, z], paint, light, kind)
  }
  function brace(x: number, y: number, z: number, w: number, h: number) {
    addQuad(mesh, [x - .05, y, z], [x + .05, y, z], [x + w + .05, y + h, z], [x + w - .05, y + h, z], steel, 0)
  }

  // The deck, stairs, screen backing, towers and cabinets share collision dimensions.
  for (const { u, v, w, d, top: y } of stageBoxes) {
    const low = y > deckHeight ? deckHeight : 0
    box(u, (y + low) / 2, v, w * 2, y - low, d * 2, black)
  }
  addQuad(mesh, [-20, 0, -4], [20, 0, -4], [20, 0, 34], [-20, 0, 34], black, 0, 2)
  panel(0, (bottom + top) / 2, 0, half * 2, top - bottom, black, 0, 1)
  for (const y of [bottom - .16, top + .16]) box(0, y, .07, 19.65, .065, .09, steel, 2, 3)
  for (const y of [top + .42, top + 1.33]) box(0, y, .36, 21.5, .15, .53, steel)
  for (let i = 0; i < 20; i++) brace(-10 + i, top + .42 + (i % 2) * .91, .56, 1, i % 2 ? -.91 : .91)

  for (const side of [-1, 1]) {
    const id = side < 0 ? 2 : 3
    box(side * (half + .16), (bottom + top) / 2, .07, .07, top - bottom + .34, .09, steel, id, 3)
    // Ladder trusses and LED ribbons flank the line arrays.
    for (const [u, z, height] of [[10.75, .8, 15.4], [15.3, 1.45, 11.6]]) {
      for (const edge of [-1, 1]) {
        box(side * u + edge * .56, (height + deckHeight) / 2, z + .02, .11, height - deckHeight, .18, steel)
        box(side * u + edge * .43, (height + deckHeight) / 2, z + .09, .07, height - deckHeight, .05, steel, id, 3)
      }
      for (let i = 0; i < Math.floor(height - 1); i++) brace(side * u + (i % 2 ? -.5 : .5), 1 + i, z + .02, i % 2 ? 1 : -1, 1)
    }
    for (let i = 0; i < 9; i++) {
      const y = 1.2 + i * .86
      box(side * 12.9, y, 2.02, 3.18, .81, .19, trim)
      panel(side * 12.9, y, 2.12, 2.98, .67, black, 0, 4)
      box(side * 12.9, y - .36, 2.14, .45, .044, .035, steel, id, 3)
    }
    for (let i = 0; i < 5; i++) {
      const u = side * (5.5 + i * 1.6)
      panel(u, 1.3, 4.81, 1.49, 1.09, black, 0, 4)
      box(u, 1.89, 4.82, 1.47, .05, .06, steel, id, 3)
    }
    for (let i = 0; i < 9; i++) {
      const h = 1.2 + (8 - i) * .54
      box(side * (11.68 + i * .31), 8.6 + h / 2, .83, .26, h, .52, black)
      panel(side * (11.68 + i * .31), 8.6 + h / 2, 1.11, .16, h, steel, id + i, 6)
    }
    box(side * 10.15, .42, 5.02, 12.4, .08, .04, steel, id, 3)
  }
  for (let i = 0; i < 3; i++) box(0, deckHeight * (3 - i) / 4 - .045, 5.51 + i * .5, 7.44, .035, .025, steel, 2, 3)

  for (const { u, y, v, id } of stageLamps) {
    box(u, y, v - .29, .68, .67, .53, trim)
    panel(u, y, v, .62, .62, [u, y, .31], id, 5)
  }
  const opaque = mesh.length
  for (const { u, y, v, id } of stageLamps) panel(u, y, v + .02, 3.4, 3.4, [u, y, 1.7], id, 7)
  return { data: new Float32Array(mesh.flat()), opaque, halos: mesh.length - opaque }
}
