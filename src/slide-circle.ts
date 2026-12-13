import type { Point } from './types.ts'

// CityVibe src/city-spatial.ts. Keep the same contact skin, edge order and sweep tolerances.
export type CollisionEdge = { a: Point; b: Point; radius: number }

type SweepSegment = {
  ax: number
  az: number
  bx: number
  bz: number
  dx: number
  dz: number
  length: number
  lengthSquared: number
  tx: number
  tz: number
  radius: number
}
const sweepSegments: SweepSegment[] = []

export function slideCircle(point: Point, origin: Point, edges: CollisionEdge[]) {
  const dx = point[0] - origin[0], dz = point[1] - origin[1]
  if (!edges.length) {
    const moving = Math.hypot(dx, dz) > 0.000001
    point[0] = origin[0] + (moving ? dx : 0)
    point[1] = origin[1] + (moving ? dz : 0)
    return
  }
  const skin = 0.002
  const left = Math.min(point[0], origin[0]), right = Math.max(point[0], origin[0])
  const back = Math.min(point[1], origin[1]), front = Math.max(point[1], origin[1])
  let count = 0
  for (const { a, b, radius } of edges) {
    if (
      Math.max(a[0], b[0]) + radius + skin < left || Math.min(a[0], b[0]) - radius - skin > right || Math.max(a[1], b[1]) + radius + skin < back
      || Math.min(a[1], b[1]) - radius - skin > front
    ) continue
    const ax = a[0], az = a[1], bx = b[0], bz = b[1]
    let segment = sweepSegments[count]
    if (!segment || segment.ax !== ax || segment.az !== az || segment.bx !== bx || segment.bz !== bz) {
      const dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz)
      if (length === 0) throw new Error('Degenerate collision edge')
      sweepSegments[count] = segment = {
        ax,
        az,
        bx,
        bz,
        dx,
        dz,
        length,
        lengthSquared: dx * dx + dz * dz,
        tx: dx / length,
        tz: dz / length,
        radius: 0
      }
    }
    segment.radius = radius + skin
    count++
  }
  let moveX = dx, moveZ = dz
  point[0] = origin[0]
  point[1] = origin[1]
  // Restore clearance when refreshed geometry or a network update starts inside an obstacle.
  for (let pass = 0; pass < 4; pass++) {
    let corrected = false
    for (let i = 0; i < count; i++) {
      const edge = sweepSegments[i]
      const t = !edge.lengthSquared
        ? 0
        : Math.max(0, Math.min(1, ((point[0] - edge.ax) * edge.dx + (point[1] - edge.az) * edge.dz) / edge.lengthSquared))
      const dx = point[0] - (edge.ax + t * edge.dx), dz = point[1] - (edge.az + t * edge.dz)
      if (Math.abs(dx) >= edge.radius || Math.abs(dz) >= edge.radius) continue
      const distance = Math.hypot(dx, dz)
      if (distance < edge.radius) {
        const push = edge.radius - distance
        point[0] += (distance > 0 ? dx / distance : -edge.tz) * push
        point[1] += (distance > 0 ? dz / distance : edge.tx) * push
        corrected = true
      }
    }
    if (!corrected) break
  }
  // Sweep to contact, then keep only motion along the surface, independent of world axes.
  for (let pass = 0; pass < 8 && Math.hypot(moveX, moveZ) > 0.000001; pass++) {
    let time = 1
    let normalX = 0, normalZ = 0, hit = false
    const speed = moveX ** 2 + moveZ ** 2
    for (let i = 0; i < count; i++) {
      const { ax, az, bx, bz, tx, tz, length, radius } = sweepSegments[i]
      const offset = (point[0] - ax) * (-tz) + (point[1] - az) * tx
      const velocity = moveX * (-tz) + moveZ * tx
      if (velocity !== 0) {
        for (let side = -1; side <= 1; side += 2) {
          const next = (side * radius - offset) / velocity
          if (!(next >= -0.0000001 && next <= time)) continue
          const along = (point[0] + moveX * next - ax) * tx + (point[1] + moveZ * next - az) * tz
          const nx = (-tz) * side, nz = tx * side
          if (along >= 0 && along <= length && moveX * nx + moveZ * nz < -0.00000001) {
            time = Math.max(0, next)
            normalX = nx
            normalZ = nz
            hit = true
          }
        }
      }
      for (let index = 0; index < 2; index++) {
        const x = point[0] - (index === 0 ? ax : bx), z = point[1] - (index === 0 ? az : bz)
        const dot = x * moveX + z * moveZ
        const discriminant = dot * dot - speed * (x * x + z * z - radius * radius)
        if (discriminant >= 0) {
          const next = (-dot - Math.sqrt(discriminant)) / speed
          if (!(next >= -0.0000001 && next <= time)) continue
          const nx = (x + moveX * next) / radius, nz = (z + moveZ * next) / radius
          if (moveX * nx + moveZ * nz < -0.00000001) {
            time = Math.max(0, next)
            normalX = nx
            normalZ = nz
            hit = true
          }
        }
      }
    }
    point[0] += moveX * time
    point[1] += moveZ * time
    if (!hit) break
    moveX *= 1 - time
    moveZ *= 1 - time
    const inward = Math.min(0, moveX * normalX + moveZ * normalZ)
    moveX -= normalX * inward
    moveZ -= normalZ * inward
  }
}
