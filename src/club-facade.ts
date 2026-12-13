import { clubLights, doorX, hall } from './berghain.ts'
import { addQuad } from './geometry.ts'
import type { Vec3, Vertex } from './types.ts'

const half = hall.width / 2, depth = hall.depth
const concrete: Vec3 = [.105, .11, .125], steel: Vec3 = [.058, .062, .075]
const sill = 4.65, head = 20.25, radius = 1.28
const glass = .035
export const wallDepth = .13, roofHeight = hall.height + .45
export const windowSize: Vec3 = [radius, sill, head - sill]

// Fixture IDs match the one-based beam instances. Bake the two closest lights
// into the glass so only their shared swing and blackout data change per frame.
function windowLights(lights: ReturnType<typeof clubLights>, [x, , z]: Vec3): Vec3 {
  const [a, b] = lights.map((light, i) => ({
    id: i + 1,
    distance: (x - light.x) ** 2 + (z - light.z) ** 2
  })).sort((a, b) => a.distance - b.distance)
  return [a.id, b.id, a.distance / (a.distance + b.distance)]
}

export function buildFacade() {
  const mesh: Vertex[] = []
  const lights = clubLights(hall)
  for (const face of ['front', 'right', 'back', 'left']) {
    const end = face === 'front' || face === 'back'
    const length = end ? hall.width : depth
    function at(u: number, y: number, d = wallDepth): Vec3 {
      if (face === 'front') return [half - u, y, d]
      if (face === 'back') return [u - half, y, -depth - d]
      if (face === 'right') return [half + d, y, u - depth]
      return [-half - d, y, -u]
    }
    function wall(left: number, right: number, low: number, high: number, paint = concrete) {
      addQuad(mesh, at(left, low), at(right, low), at(right, high), at(left, high), paint, 0)
    }
    const start = -wallDepth, finish = length + wallDepth
    const base = hall.doorHeight + .5, cap = roofHeight - .16
    if (face === 'front') {
      const center = half - doorX, jamb = hall.doorWidth / 2
      wall(start, center - jamb, 0, base)
      wall(center + jamb, finish, 0, base)
      wall(center - jamb, center + jamb, hall.doorHeight, base)
    } else wall(start, finish, 0, base)
    wall(start, finish, cap, roofHeight, steel)

    const count = end ? 8 : 16, pitch = (length - 2) / count
    for (let i = 0; i < count; i++) {
      const u = 1 + (i + .5) * pitch, left = u - radius, right = u + radius
      const center = at(u, sill, glass)
      const lighting = windowLights(lights, center)
      const origin = end ? center[0] : center[2]
      const bayLeft = i === 0 ? start : u - pitch / 2
      const bayRight = i === count - 1 ? finish : u + pitch / 2
      const bay = [at(bayLeft, base), at(bayRight, base), at(bayRight, cap), at(bayLeft, cap)]
      const frame = [at(left, sill), at(right, sill), at(right, head), at(left, head)]
      const pane = [at(left, sill, glass), at(right, sill, glass), at(right, head, glass), at(left, head, glass)]
      // Keep glass, recess and surrounding wall in the same draw. The sign
      // selects the horizontal axis, the last three fields select the lights.
      function litQuad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, kind: number) {
        for (const point of [a, b, c, a, c, d]) {
          mesh.push([...point, ...concrete, origin, end ? kind : -kind, ...lighting])
        }
      }
      litQuad(pane[0], pane[1], pane[2], pane[3], 1)
      for (let j = 0; j < 4; j++) {
        const next = (j + 1) % 4
        litQuad(frame[j], frame[next], pane[next], pane[j], 2)
        litQuad(bay[j], bay[next], frame[next], frame[j], 3)
      }
    }
  }
  const x = half + wallDepth, z = -depth - wallDepth
  addQuad(mesh, [-x, roofHeight, z], [x, roofHeight, z], [x, roofHeight, wallDepth], [-x, roofHeight, wallDepth], steel, 0)
  return new Float32Array(mesh.flat())
}
