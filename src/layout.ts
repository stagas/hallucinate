import positions from './exterior-layout.json'
import type { Point } from './types.ts'

// All pivots are in world metres. Positive yaw turns local +Z toward +X.
export type Layout = typeof positions
export type Site = keyof Layout
export type Placement = Layout[Site]
export const sites = Object.keys(positions) as Site[]
export const barLounges = ['wineLounge', 'emeraldLounge'] as const
export const layout = positions

export function frame({ x, z, yawDegrees }: Placement) {
  const turn = yawDegrees * Math.PI / 180
  const c = Math.cos(turn), s = Math.sin(turn)
  return { x, z, turn, c, s }
}
export type Frame = ReturnType<typeof frame>
export function local(f: Frame, x: number, z: number): Point {
  return [f.c * (x - f.x) - f.s * (z - f.z), f.s * (x - f.x) + f.c * (z - f.z)]
}
export function world(f: Frame, u: number, v: number): Point {
  return [f.x + f.c * u + f.s * v, f.z - f.s * u + f.c * v]
}
function frames(data: Layout) {
  return Object.fromEntries(sites.map(id => [id, frame(data[id])])) as Record<Site, Frame>
}
export const placed = frames(layout)

// The server and simulation always use the published layout. Only rendering
// and picking read the local draft, even after the placement HUD closes.
export let preview = placed
export function previewLayout(data?: Layout) {
  if (!data || data === layout) {
    preview = placed
    return
  }
  preview = frames(data)
  for (const id of sites) if (data[id] === layout[id]) preview[id] = placed[id]
}

export function reposition(data: Layout, id: Site, next: Placement): Layout {
  const result = { ...data, [id]: next }
  if (id === 'bar') {
    const before = frame(data.bar), after = frame(next)
    for (const key of barLounges) {
      const seat = data[key]
      const [x, z] = world(after, ...local(before, seat.x, seat.z))
      result[key] = { x, z, yawDegrees: seat.yawDegrees + next.yawDegrees - data.bar.yawDegrees }
    }
  }
  return result
}

export function orientedBox(f: Frame, u: number, v: number, w: number, d: number, top: number) {
  const [x, z] = world(f, u, v)
  const corners = [[-w, -d], [w, -d], [w, d], [-w, d]].map(([a, b]) => world(f, u + a, v + b))
  return { x, z, w, d, top, c: f.c, s: f.s, corners }
}

export function degrees(value: number) {
  const turn = value % 360
  return turn < -180 ? turn + 360 : turn > 180 ? turn - 360 : turn
}

export function copyLayout(data: Layout) {
  const rows = sites.map(id => {
    const { x, z, yawDegrees } = data[id]
    // Preserve the exact published heading on objects that haven't moved.
    const pose = data[id] === layout[id] ? data[id] : {
      x: +x.toFixed(4),
      z: +z.toFixed(4),
      yawDegrees: +degrees(yawDegrees).toFixed(6)
    }
    return `  "${id}": { "x": ${pose.x}, "z": ${pose.z}, "yawDegrees": ${pose.yawDegrees} }`
  })
  return '{\n' + rows.join(',\n') + '\n}\n'
}
