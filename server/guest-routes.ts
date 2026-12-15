import { hall } from '../src/berghain.ts'
import { seatingGroups, yardSolids } from '../src/courtyard.ts'
import { stageBoxes, stageFrame, stagePoint } from '../src/open-air.ts'
import { rock } from '../src/rock.ts'
import type { Player, Point } from '../src/types.ts'
import { solids } from '../src/venue.ts'
import { washroom } from '../src/washroom.ts'
import { roundProps } from '../src/yard-obstacles.ts'

// Rasterize the existing collision boxes once on the server. Routes end at
// the shore or entrance and use authored strides through doors and water.
const extent = 160, width = extent * 2 + 1, size = width * width, origin = (size - 1) / 2
const cell = (x: number, z: number) => origin + Math.round(2 * x) + Math.round(2 * z) * width
const point = (i: number): Point => [(i % width - extent) / 2, (Math.floor(i / width) - extent) / 2]
const blocked = new Uint8Array(size)
const offsets = [-1, 1, -width, width]
type Box = { x: number; z: number; w: number; d: number; c?: number; s?: number }

function block({ x, z, w, d, c = 1, s = 0 }: Box) {
  const wx = Math.abs(c) * w + Math.abs(s) * d + .5
  const wz = Math.abs(s) * w + Math.abs(c) * d + .5
  for (let i = Math.ceil(2 * (x - wx)); i <= 2 * (x + wx); i++) {
    for (let j = Math.ceil(2 * (z - wz)); j <= 2 * (z + wz); j++) {
      const dx = i / 2 - x, dz = j / 2 - z
      if (Math.abs(c * dx - s * dz) < w + .32 && Math.abs(s * dx + c * dz) < d + .32) blocked[origin + i + j * width] = 1
    }
  }
}
blocked.fill(1, 0, width)
blocked.fill(1, size - width)
for (let i = 0; i < size; i += width) {
  blocked[i] = 1
  blocked[i + width - 1] = 1
}
for (const side of [-1, 1]) {
  block({ x: side * hall.width / 2, z: -hall.depth / 2, w: .26, d: hall.depth / 2 })
  block({ x: 0, z: side === 1 ? 0 : -hall.depth, w: hall.width / 2, d: .26 })
}
block({ ...washroom, w: washroom.half, d: washroom.depth })
for (const shape of [...solids, ...yardSolids]) if (shape.top > .2) block(shape)
for (const group of seatingGroups) for (const piece of group.furniture) block(piece)
for (const { u, v, w, d } of stageBoxes) {
  const [x, , z] = stagePoint(u, 0, v)
  block({ x, z, w, d, c: stageFrame[2], s: stageFrame[3] })
}
for (const prop of [...roundProps, rock]) block({ ...prop, w: prop.radius + .25, d: prop.radius + .25 })

export function createGuestRoutes(actors: Player[]) {
  const people = new Uint32Array(size), seen = new Uint32Array(size), parent = new Int32Array(size)
  // Bucket the frontier by remaining grid distance, closest first.
  // Linked indices avoid heap allocations and sorting.
  const heads = new Int32Array(width * 2), next = new Int32Array(size)
  let search = 0
  let stamp = 0

  function clear(a: Point, b: Point) {
    const dx = b[0] - a[0], dz = b[1] - a[1]
    const n = Math.ceil(Math.hypot(dx, dz) * 5)
    for (let k = 1; k <= n; k++) {
      const i = cell(a[0] + dx * k / n, a[1] + dz * k / n)
      if (people[i] === stamp || blocked[i]) return false
    }
    return true
  }
  return {
    prepare(index: number) {
      stamp++
      for (let j = 0; j < actors.length; j++) {
        if (j === index) continue
        const [x, , z] = actors[j].position
        const center = cell(x, z)
        people[center] = stamp
        for (const offset of offsets) people[center + offset] = stamp
      }
    },
    route(a: Point, b: Point): Point[] | undefined {
      if (Math.max(Math.abs(a[0]), Math.abs(a[1]), Math.abs(b[0]), Math.abs(b[1])) >= extent / 2 - .25) return
      const start = cell(...a), goal = cell(...b)
      if (blocked[goal] || people[goal] === stamp) return
      if (clear(a, b)) return [b]
      // Only detour for a blocked segment. Bound the work and abandon
      // inaccessible destinations instead of trying again in the same tick.
      search++
      heads.fill(-1)
      heads[0] = start
      next[start] = -1
      seen[start] = search
      let nearest = 0
      const gx = goal % width, gz = Math.floor(goal / width)
      for (let n = 0; n < 1200 && seen[goal] !== search; n++) {
        while (nearest < heads.length && heads[nearest] < 0) nearest++
        if (nearest === heads.length) return
        const i = heads[nearest]
        heads[nearest] = next[i]
        for (const offset of offsets) {
          const j = i + offset
          if (seen[j] === search || people[j] === stamp || blocked[j]) continue
          seen[j] = search
          parent[j] = i
          const d = Math.abs(j % width - gx) + Math.abs(Math.floor(j / width) - gz)
          next[j] = heads[d]
          heads[d] = j
          nearest = Math.min(nearest, d)
        }
      }
      if (seen[goal] !== search) return
      // String-pull back to the last point still in sight. Only the corners
      // get sent, and the same polyline is followed home in reverse.
      const path = [b]
      let anchor = b, previous = b
      for (let i = goal; i !== start;) {
        i = parent[i]
        const p = i === start ? a : point(i)
        if (!clear(anchor, p)) {
          path.push(previous)
          anchor = previous
        }
        previous = p
      }
      return path.reverse()
    }
  }
}
