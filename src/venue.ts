import { barCenters, barTiles, barWidth, tileSize, tileStep, tileZ } from './bars.ts'
import {
  clubFirstLight,
  clubLightColumns,
  clubLightRows,
  clubLightSpacing,
  clubMirrorDrop,
  clubMirrorRadius,
  clubScreen,
  doorX as door,
  hall,
  mirrorCenter
} from './berghain.ts'
import { kiosk, loungeFloorAt, yardSolids } from './courtyard.ts'
import { addBox, addDisc, addQuad, addTriangle } from './geometry.ts'
import { islandFloor, shoreDistance, swimLimit } from './island.ts'
import { stageFloorAt } from './open-air.ts'
import { rockFloorAt } from './rock.ts'
import type { Vec3, Vertex } from './types.ts'
import { inWashroom, washroomSolids } from './washroom.ts'
import { nearProp, roundProps } from './yard-obstacles.ts'

const { width, depth, height, stage, stageWidth, stageDepth } = hall
const half = width / 2
export const screen = clubScreen(hall)
const booth = stage - 0.3
export const stageTop = 0.66
export const stageFront = stage + stageDepth / 2
const jamb = hall.doorWidth / 2
export const seats: Vec3[] = []
type Solid = { x: number; z: number; w: number; d: number; top: number }
export const solids: Solid[] = []

// Berlin's building-club-interior in hall coordinates. Generate collision boxes
// alongside the static triangles so the stage steps and platforms stay aligned.
function buildInterior() {
  const mesh: Vertex[] = []
  const concrete: Vec3 = [0.32, 0.30, 0.29], dark: Vec3 = [0.15, 0.14, 0.16], steel: Vec3 = [0.23, 0.22, 0.25]
  const accent: Vec3 = [1, 0.035, 0.02]
  // CityVibe's Berghain shelves alternate across each bar, mirrored at the entrance.
  const shelves = [[.23, 1.58], [-.26, 2.03], [.27, 2.72], [-.19, 3.20]]
  const shelfLength = tileStep * 6 + .18
  function box(x: number, y: number, z: number, w: number, h: number, d: number, color: Vec3, glow = 0, solid = false, material = 0) {
    addBox(mesh, x, y, z, w, h, d, color, glow, material)
    if (solid) solids.push({ x, z, w: w / 2, d: d / 2, top: y + h / 2 })
  }
  for (const side of [-1, 1]) {
    box(door + side * 2.16, hall.doorHeight / 2, -0.13, 0.12, hall.doorHeight, 0.5, steel)
    box(door + side * 2.27, 2.38, -0.43, 0.12, 0.3, 0.11, accent, 0.65)
    // Centre each counter between the jamb and its side wall.
    const bar = (door + side * (jamb + half)) / 2
    box(bar, 0.55, -2.47, barWidth, 1.1, 0.72, dark, 0, true)
    box(bar, 1.13, -2.47, 8.5, 0.06, 0.8, steel)
    box(bar, 0.97, -2.85, barWidth, 0.04, 0.04, accent, 0.85)
    box(bar, 0.16, -1.47, barWidth, 0.32, 1.4, steel, 0, true)
    box(bar, .54, -.68, barWidth - .14, 1.08, .34, dark)
    box(bar, 1.12, -.65, barWidth, .085, .45, steel)
    solids.push({ x: bar, z: -.49, w: barWidth / 2, d: .255, top: 3.98 })
    barCenters.push(bar)
    for (const [row, [offset, top]] of shelves.entries()) {
      const center = bar + side * offset * barWidth
      box(center, top - .048, -.75, shelfLength, .096, .43, [.30, .036, .064], .24)
      box(center, top - .048, -.97, shelfLength - .10, .030, .025, [.77, .035, .095], .94)
      for (const end of [-1, 1]) box(center + end * 1.12, top - .065, -.28, .065, .06, .56, steel)
      const r = tileSize / 2, y = top + r
      for (let col = 0; col < 6; col++) {
        const x = center + (2.5 - col) * tileStep, index = row * 6 + col
        barTiles.push({ x, y, index })
        // Material 5 stores the tile center and atlas index in the paint attribute.
        addQuad(mesh, [x - r, y - r, tileZ], [x - r, y + r, tileZ], [x + r, y + r, tileZ], [x + r, y - r, tileZ], [x, y, index], 0, 5)
      }
    }
    for (let i = -2; i <= 2; i++) {
      const x = bar + i * (barWidth / 5)
      seats.push([x, 0.62, -3.53])
      box(x, 0.29, -3.53, 0.11, 0.58, 0.11, steel)
      box(x, 0.57, -3.53, 0.48, 0.1, 0.48, dark, 0, true)
    }
  }
  box(door, hall.doorHeight - .02, -.13, hall.doorWidth, .10, .50, steel)
  box(door, 2.89, -0.42, 1.65, 0.12, 0.15, accent, 0.75)
  box(0, stageTop / 2, stage, stageWidth, stageTop, stageDepth, dark, 0, true)
  for (let step = 1; step <= 3; step++) {
    const y = step * stageTop / 4
    box(0, y / 2, stageFront + (4 - step) * 0.45 - 0.225, 6, y, 0.45, concrete, 0, true)
  }
  box(0, 0.45, stageFront + 0.03, stageWidth - 0.2, 0.06, 0.035, accent, 0.75)
  box(0, stageTop + 0.36, booth, 6.2, 0.72, 1.48, steel, 0.24, true)
  box(0, stageTop + 0.77, booth + 0.045, 6.5, 0.13, 1.67, dark, 0, true)
  for (const x of [-1.3, 0, 1.3]) {
    box(x, stageTop + 0.86, booth + 0.13, 0.84, 0.06, 0.65, steel)
    if (x === 0) { for (const fader of [-0.23, 0, 0.23]) box(fader, stageTop + 0.91, booth + 0.11, 0.03, 0.035, 0.41, accent, 0.4) }
    else {
      addDisc(mesh, [x, stageTop + 0.9, booth + 0.13], 0.29, 0.26, 'y', accent, 0.5)
      addDisc(mesh, [x, stageTop + 0.91, booth + 0.13], 0.18, 0.16, 'y', dark, 0)
    }
  }
  box(0, stageTop + 0.57, booth + 0.753, 6.05, 0.07, 0.035, accent, 0.7)
  const main = stageWidth / 2 - 2.1
  for (const side of [-1, 1]) {
    for (const [across, z, y, s] of [
      [main, stage + 1.2, stageTop, 2.15],
      [main + 1.55, stage + 1.2, stageTop, 1.05],
      [width * 0.42, -depth * 0.45, 0, 1.05],
      [width * 0.42, -depth * 0.19, 0, 1]
    ]) {
      const x = side * across, w = 0.71 * s, d = 0.79 * s
      box(x, y + 0.72 * s, z, w, 1.44 * s, d, dark, 0, true)
      box(x, y + 1.64 * s, z, w * 0.82, 0.54 * s, d * 0.82, steel, 0, true)
      for (const [lift, r, face] of [[0.39, 0.165, 0.5], [0.90, 0.24, 0.5], [1.64, 0.15, 0.41]]) {
        const radius = r * s
        addDisc(mesh, [x, y + lift * s, z + d * face + 0.026], radius, radius, 'z', steel, z < stage + 3 ? 0.5 : 0.15)
        addDisc(mesh, [x, y + lift * s, z + d * face + 0.051], radius * 0.7, radius * 0.7, 'z', dark, 0)
      }
    }
    box(side * (screen.half + 0.45), screen.top + 0.45, screen.z + 0.10, 0.66, 0.58, 0.46, steel)
    box(side * (screen.half + 0.45), screen.top + 0.45, screen.z + 0.34, 0.36, 0.28, 0.04, dark)
  }
  const { top, bottom, z, corners } = screen
  addQuad(mesh, ...corners, dark, 0, 2)
  box(0, (bottom + top) / 2, z - 0.13, screen.half * 2 + 0.34, top - bottom + 0.34, 0.19, dark)
  for (const y of [bottom - 0.12, top + 0.12]) box(0, y, z, screen.half * 2 + 0.4, 0.08, 0.11, accent, 0.55)
  const [, mirrorY, mirrorZ] = mirrorCenter
  box(0, height - (clubMirrorDrop - clubMirrorRadius) / 2, mirrorZ, 0.05, clubMirrorDrop - clubMirrorRadius, 0.05, steel)
  function sphere(row: number, col: number): Vec3 {
    const lat = row / 18 * Math.PI, lon = col / 18 * Math.PI
    const radius = clubMirrorRadius * Math.sin(lat)
    return [radius * Math.cos(lon), mirrorY + clubMirrorRadius * Math.cos(lat), mirrorZ + radius * Math.sin(lon)]
  }
  for (let row = 0; row < 18; row++) {
    for (let col = 0; col < 36; col++) {
      const a = sphere(row, col), c = sphere(row + 1, col + 1)
      if (row) addTriangle(mesh, a, sphere(row, col + 1), c, steel, 0, 3)
      if (row < 17) addTriangle(mesh, a, c, sphere(row + 1, col), steel, 0, 3)
    }
  }
  for (let row = 0; row < clubLightRows(stage); row++) {
    const z = -clubFirstLight - row * clubLightSpacing, y = height - 2.4
    box(0, y, z, width - 0.8, 0.38, 0.45, steel)
    for (const side of [-1, 1]) {
      box(side * (half - 0.14), y / 2, z, 0.28, y, 0.6, dark)
      box(side * (half - 0.34), 3, z, 0.12, 2.7, 0.26, accent, 1)
    }
    for (const fraction of clubLightColumns) {
      box(width * fraction, y - 0.42, z, 0.59, 0.5, 0.57, dark)
      box(width * fraction, y - 0.7, z, 0.37, 0.07, 0.37, steel, 1, false, 4)
    }
  }
  // Draw the shell last so the fixtures and video mask occluded wall fragments.
  addQuad(mesh, [-half, 0, 0], [half, 0, 0], [half, 0, -depth], [-half, 0, -depth], concrete, 0, 1)
  box(0, height + 0.1, -depth / 2, width, 0.2, depth, dark)
  box(0, height / 2, -depth - .005, width, height, .01, concrete)
  // Leave the opening clear through the entire front wall.
  for (const [left, right, bottom] of [[-half, door - jamb, 0], [door + jamb, half, 0], [door - jamb, door + jamb, hall.doorHeight]]) {
    box((left + right) / 2, (height + bottom) / 2, .005, right - left, height - bottom, .01, concrete)
  }
  for (const side of [-1, 1]) box(side * (half + 0.005), height / 2, -depth / 2, 0.01, height, depth, concrete)
  return new Float32Array(mesh.flat())
}

export const interior = buildInterior()

const empty: Solid[] = []
export function sceneSolids(x: number, z: number): (Solid | typeof yardSolids[number])[] {
  if (indoors(x, z)) return solids
  if (inWashroom(x, z, 2)) return washroomSolids
  if (Math.abs(x - kiosk.x) <= 21 && Math.abs(z - kiosk.z) <= 21) return yardSolids
  return empty
}

export function floorAt(x: number, z: number, radius = 0) {
  const terrain = islandFloor(x, z)
  if (terrain < 0) return terrain
  let top = stageFloorAt(x, z, radius)
  if (!indoors(x, z)) top = Math.max(top, loungeFloorAt(x, z, radius), rockFloorAt(x, z))
  for (const solid of sceneSolids(x, z)) {
    const dx = x - solid.x, dz = z - solid.z
    const u = 'c' in solid ? dx * solid.c - dz * solid.s : dx
    const v = 'c' in solid ? dx * solid.s + dz * solid.c : dz
    if (Math.abs(u) < solid.w + radius && Math.abs(v) < solid.d + radius) top = Math.max(top, solid.top)
  }
  return top
}

export function inside(x: number, z: number, pad = 0.4) {
  // The screen forms the stage backdrop. Keep both camera and player on the floor side.
  return Math.abs(x) < half - pad && z > screen.z + pad && z < -pad
}

// Inside stays hall-only for the crowd. Players can cross the sill or walk around the entire building.
export function indoors(x: number, z: number) {
  return Math.abs(x) < half && z > -depth && z < 0
}

export function walkable(x: number, z: number) {
  if (shoreDistance(x, z) > swimLimit + 1e-8 || stageFloorAt(x, z, .1) > 2) return false
  for (const prop of roundProps) if (nearProp(prop, x, z, .1)) return false
  if (!indoors(x, z) && floorAt(x, z) > 3) return false
  if (Math.abs(x - door) < jamb - .4 && Math.abs(z) < .8) return true
  return inside(x, z) || Math.abs(x) >= half + .4 || z >= .4 || z <= -depth - .4
}

// Clip the orbit against the room planes. In particular, keep the
// eye in front of the video even below the screen or above its top edge.
export function orbitDistance([x, y, z]: Vec3, dx: number, dy: number, dz: number, zoom: number) {
  let reach = zoom
  if (dz < 0) reach = Math.min(reach, (screen.z + .3 - z) / dz)
  if (dz > 0) reach = Math.min(reach, (-.22 - z) / dz)
  if (dx !== 0) reach = Math.min(reach, (Math.sign(dx) * (half - .22) - x) / dx)
  if (dy !== 0) reach = Math.min(reach, ((dy > 0 ? height - .25 : .18) - y) / dy)

  // Props can hide the player. Only shorten the orbit when the camera
  // itself would be inside a prop, stopping at the first clear position.
  while (reach > .18) {
    const top = floorAt(x + dx * reach, z + dz * reach, .22)
    if (!top || y + dy * reach >= top + .18) break
    reach -= .1
  }
  return Math.max(.18, reach)
}
