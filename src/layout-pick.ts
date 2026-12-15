import { hall } from './berghain.ts'
import { kiosk, pillars, rugHalf, seatingGroups } from './courtyard.ts'
import { local, placed, preview, type Site } from './layout.ts'
import { openAirPlacement } from './open-air.ts'
import { anchors } from './tree-swing.ts'
import type { Vec3 } from './types.ts'
import { washroom } from './washroom.ts'

// Ray tests run only on a selection/drag press. Use component-local volumes
// so a rug, its table and every sofa share one target, even under the bar.
export function pickSite(eye: Vec3, ray: Vec3) {
  let nearest = Infinity, hit: Site | undefined
  let origin = eye, direction = ray
  function accept(id: Site | undefined, t: number) {
    if (t > .01 && t < nearest) {
      nearest = t
      hit = id
    }
  }
  function box(id: Site | undefined, x: number, y: number, z: number, w: number, h: number, d: number) {
    let a = -Infinity, b = Infinity
    const center = [x, y, z], half = [w, h, d]
    for (let i = 0; i < 3; i++) {
      const diff = center[i] - origin[i], speed = direction[i]
      if (Math.abs(speed) < 1e-8) {
        if (Math.abs(diff) > half[i]) return
        continue
      }
      const mid = diff / speed, span = half[i] / Math.abs(speed)
      a = Math.max(a, mid - span)
      b = Math.min(b, mid + span)
      if (a > b) return
    }
    accept(id, a > 0 ? a : b)
  }
  function oval(id: Site, y: number, w: number, h: number, d: number) {
    const x = origin[0] / w, z = origin[2] / d, v = (origin[1] - y) / h
    const dx = direction[0] / w, dz = direction[2] / d, dy = direction[1] / h
    const a = dx * dx + dy * dy + dz * dz, b = x * dx + v * dy + z * dz
    const disc = b * b - a * (x * x + v * v + z * z - 1)
    if (disc >= 0) accept(id, (-b - Math.sqrt(disc)) / a)
  }
  function enter(id: Site) {
    const f = preview[id], [x, z] = local(f, eye[0], eye[2])
    origin = [x, eye[1], z]
    direction = [ray[0] * f.c - ray[2] * f.s, ray[1], ray[0] * f.s + ray[2] * f.c]
  }

  // The permanent buildings block picking through their walls.
  box(undefined, 0, hall.height / 2, -hall.depth / 2, hall.width / 2, hall.height / 2, hall.depth / 2)
  box(undefined, openAirPlacement.x, 7, openAirPlacement.z, 13, 7, .55)
  box(undefined, openAirPlacement.x, .34, openAirPlacement.z - 2, 15, .34, 3)
  enter('rock')
  oval('rock', .48, 1.84, 1, 1.5)
  enter('statue')
  oval('statue', 1, 1.72, 1.55, 1.64)
  oval('statue', 2.64, 1.05, 1.74, .92)
  enter('tree')
  oval('tree', 6.7, 8.6, 3.75, 8.6)
  oval('tree', 9.65, 5.85, 3.45, 5.85)
  box('tree', 0, 2.2, 0, 1.04, 2.25, 1.04)
  for (const anchor of anchors) {
    const [x, z] = local(placed.tree, anchor.x, anchor.z)
    box('tree', x, anchor.pivot / 2 + .3, z, .48, anchor.pivot / 2, .48)
  }
  enter('wc')
  box('wc', 0, 1.76, .4, washroom.half + .31, 1.8, washroom.depth + .75)
  enter('bar')
  const half = kiosk.depth / 2
  box('bar', 0, .06, 0, kiosk.half, .08, half)
  box('bar', 0, 2.4, half - .32, kiosk.half, 2.4, .4)
  box('bar', 0, .76, half - 2.6, 5.4, .76, .6)
  for (const { x, z } of pillars) box('bar', x, 2.4, z + half, .27, 2.4, .27)
  // Follow the gable, leaving the open sides clear for the lounge targets.
  for (let i = -13; i <= 13; i++) {
    const top = kiosk.peak + kiosk.deck - Math.abs(i) * (kiosk.peak - kiosk.eaves) / kiosk.half
    box('bar', i, top - .2, 0, .51, .5, half + .7)
    if (top > 4.7) box('bar', i, (top + 4.7) / 2, -half, .51, (top - 4.7) / 2, .36)
  }
  for (const { id, sofaRadius } of seatingGroups) {
    enter(id)
    const r = id === 'fireLounge' ? 2.25 : rugHalf
    box(id, 0, .1, 0, r, .11, r)
    box(id, 0, .4, 0, .85, .45, .68)
    box(id, 0, .74, -sofaRadius, 1.56, .74, .59)
    for (const side of [-1, 1]) box(id, side * sofaRadius, .74, 0, .59, .74, 1.56)
    if (id === 'fireLounge') box(id, 0, .74, sofaRadius, 1.56, .74, .59)
  }
  if (hit) return { id: hit, distance: nearest }
}
