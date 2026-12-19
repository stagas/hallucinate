import { doorX, hall } from './berghain.ts'
import { characterHeight, characterSoleHeight } from './character-data.ts'
import { loungeReach, seatingGroups } from './courtyard.ts'
import { stageBoxes, stageDistanceSq } from './open-air.ts'
import { rock, rockEdges, rockLip } from './rock.ts'
import { type CollisionEdge, slideCircle } from './slide-circle.ts'
import type { DoorObstacle } from './swing-doors.ts'
import type { Player, Point, Vec3 } from './types.ts'
import { indoors, sceneSolids } from './venue.ts'
import { nearProp, roundProps } from './yard-obstacles.ts'

// CityVibe's pedestrianObstacle is a 24 cm square. The moving avatar is
// the circle. The contact query includes 1 cm of padding beyond its radius.
export const obstacleRadius = .45
const half = .12
const padding = .01

export function overlapsPerson(x: number, z: number, actor: Player) {
  const p = actor.position
  const dx = Math.max(0, p[0] - half - x, x - (p[0] + half))
  const dz = Math.max(0, p[2] - half - z, z - (p[2] + half))
  return dx * dx + dz * dz <= (obstacleRadius + padding) ** 2
}

export function sameLevel(y: number, actor: Player, height: number) {
  const feet = y - characterSoleHeight, bottom = actor.position[1] - characterSoleHeight
  return feet < bottom + characterHeight - 1e-6 && feet + height > bottom
}

type Box = { left: number; right: number; back: number; front: number; radius: number }
const boxes: Box[] = [], edges: CollisionEdge[] = []

const roundBases = roundProps.map(prop => {
  const base = Array.from({ length: 16 }, (_, i): Point => {
    const angle = i * Math.PI / 8
    return [prop.x + prop.radius * Math.cos(angle), prop.z + prop.radius * Math.sin(angle)]
  })
  return { prop, outline: base.map((a, i) => ({ a, b: base[(i + 1) % base.length], radius: 0 })) }
})

const frontWall: CollisionEdge[] = [
  { a: [-hall.width / 2, 0], b: [doorX - hall.doorWidth / 2, 0], radius: obstacleRadius },
  { a: [doorX + hall.doorWidth / 2, 0], b: [hall.width / 2, 0], radius: obstacleRadius }
]

// Scene.collideRoom specialized to the hall's props, people and swinging leaves.
export function collideRoom(
  from: Vec3,
  x: number,
  z: number,
  step: number,
  propRadius: number,
  people?: readonly Player[],
  doors?: readonly DoorObstacle[]
) {
  const ox = from[0], oz = from[2]
  const origin: Point = [ox, oz]
  const left = Math.min(ox, x), right = Math.max(ox, x), back = Math.min(oz, z), front = Math.max(oz, z)
  function add(cx: number, cz: number, w: number, d: number, radius: number) {
    const reach = radius + padding
    if (cx - w > right + reach || cx + w < left - reach || cz - d > front + reach || cz + d < back - reach) return
    boxes.push({ left: cx - w, right: cx + w, back: cz - d, front: cz + d, radius })
  }
  for (const solid of sceneSolids(ox, oz)) {
    if (solid.top <= from[1] - characterSoleHeight + step) continue
    if ('corners' in solid) {
      const { x, z, w, d, c, s, corners } = solid
      const rx = Math.abs(c) * w + Math.abs(s) * d + propRadius + padding
      const rz = Math.abs(s) * w + Math.abs(c) * d + propRadius + padding
      if (x + rx < left || x - rx > right || z + rz < back || z - rz > front) continue
      for (let i = 0; i < 4; i++) edges.push({ a: corners[i], b: corners[(i + 1) % 4], radius: propRadius })
    } else add(solid.x, solid.z, solid.w, solid.d, propRadius)
  }
  if (!indoors(ox, oz)) for (const group of seatingGroups) {
    const reach = loungeReach(group) + propRadius
    if (group.x < left - reach || group.x > right + reach || group.z < back - reach || group.z > front + reach) continue
    for (const { top, corners } of group.furniture) {
      if (top <= from[1] - characterSoleHeight + step) continue
      for (let i = 0; i < 4; i++) edges.push({ a: corners[i], b: corners[(i + 1) % 4], radius: propRadius })
    }
  }
  for (const { prop, outline } of roundBases) {
    if (!nearProp(prop, ox, oz, 2)) continue
    for (const edge of outline) {
      edge.radius = propRadius
      edges.push(edge)
    }
  }
  if (from[1] - characterSoleHeight + step < rockLip && nearProp(rock, ox, oz, 2)) {
    for (const edge of rockEdges) {
      edge.radius = propRadius
      edges.push(edge)
    }
  }
  if (stageDistanceSq(ox, oz) < 21 ** 2) {
    for (const { top, edges: corners } of stageBoxes) {
      if (top <= from[1] - characterSoleHeight + step) continue
      for (let i = 0; i < 4; i++) edges.push({ a: corners[i], b: corners[(i + 1) % 4], radius: propRadius })
    }
  }
  if (people) { for (const { position: p } of people) add(p[0], p[2], half, half, obstacleRadius) }
  if (back < .5 && front > -.5) edges.push(...frontWall)
  if (doors) {
    for (const { outer, collisionRadius } of doors) {
      for (let i = 0; i < 4; i++) edges.push({ a: outer[i], b: outer[(i + 1) % 4], radius: collisionRadius })
    }
  }
  if (!boxes.length && !edges.length) return [x, z] as Point

  // A fresh network pose may start inside a square. Restore the origin
  // on its nearest edge before sweeping the original requested stride.
  for (let pass = 0; pass < 4; pass++) {
    let corrected = false
    for (const { left, right, back, front, radius } of boxes) {
      const [px, pz] = origin
      if (px < left || px >= right || pz < back || pz >= front) continue
      const gap = Math.min(pz - back, right - px, front - pz, px - left)
      if (gap === pz - back) origin[1] = back - radius
      else if (gap === right - px) origin[0] = right + radius
      else if (gap === front - pz) origin[1] = front + radius
      else origin[0] = left - radius
      corrected = true
    }
    if (!corrected) break
  }
  for (const { left, right, back, front, radius } of boxes) {
    const a: Point = [left, back], b: Point = [right, back], c: Point = [right, front], d: Point = [left, front]
    edges.push({ a, b, radius }, { a: b, b: c, radius }, { a: c, b: d, radius }, { a: d, b: a, radius })
  }
  const point: Point = [origin[0] + (x - ox), origin[1] + (z - oz)]
  slideCircle(point, origin, edges)
  boxes.length = edges.length = 0
  return point
}
