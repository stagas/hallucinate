import { swingLimit } from './door-protocol.ts'
import { clamp } from './math.ts'
import type { Player, Point, Vec3 } from './types.ts'

export type SwingDoorRoom = {
  leafZ?: number
  door: Point
  normal: Point
  floor: number
  doorWidth: number
  doorHeight: number
  local(x: number, z: number): Point
  point(x: number, y: number, z: number): Vec3
}

export type DoorObstacle = { outer: Point[]; collisionRadius: number }

function boxObstacle([x, z]: Point, width: number, depth: number, angle: number) {
  const cos = Math.cos(angle), sin = Math.sin(angle)
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]): Point => [
    x + u * width / 2 * cos - v * depth / 2 * sin,
    z + u * width / 2 * sin + v * depth / 2 * cos
  ])
}

export const leafWidth = (opening: number, leaves: number) => opening / leaves - 0.035
export const hingeInset = 0.015
const hingeSide = (index: number, leaves: number) => leaves === 1 || index === 1 ? 1 : -1
export const doorwayZ = -0.13
export const leafThickness = 0.10
const radius = 0.45
const contactRadius = radius + 0.002

export function createSwingDoorPhysics(count: 1 | 2 = 2, onPush?: (index: number, angle: number) => void) {
  const leaves = Array.from({ length: count }, (_, i) => ({ side: hingeSide(i, count), angle: 0, speed: 0, hold: 0 }))
  let hall: SwingDoorRoom | undefined
  const nearby: Vec3[] = []
  let center = 0, height = 0, half = 0, width = 0
  const turn = (leaf: typeof leaves[number]) => leaf.side < 0 ? leaf.angle : Math.PI + leaf.angle
  const pivot = (leaf: typeof leaves[number]) => center + leaf.side * (half - hingeInset)
  function doorDistance(along: number, normal: number) {
    return Math.hypot(along - clamp(along, 0, width), Math.max(0, Math.abs(normal) - leafThickness / 2))
  }

  // The closest approach can be halfway through a step that grazes a leaf tip.
  function closestStep(x: number, z: number, end: number, next: number) {
    const dx = end - x, dz = next - z, length = dx * dx + dz * dz
    let time = 1, distance = doorDistance(end, next)
    const consider = (t: number) => {
      if (t < 0 || t >= 1) return
      const gap = doorDistance(x + dx * t, z + dz * t)
      if (gap < distance) {
        distance = gap
        time = t
      }
    }
    consider(0)
    if (length > 0) {
      for (const edge of [0, width]) {
        if (dx) consider((edge - x) / dx)
        for (const face of [-leafThickness / 2, leafThickness / 2]) {
          consider(((edge - x) * dx + (face - z) * dz) / length)
        }
      }
    }
    if (dz) {
      consider((-leafThickness / 2 - z) / dz)
      consider((leafThickness / 2 - z) / dz)
    }
    return { time, distance }
  }

  function contact(leaf: typeof leaves[number], position: Vec3, rotation = 0): Point {
    if (!hall) throw new Error('Swing door contact without a room')
    const [x, z] = hall.local(position[0], position[2])
    const angle = turn(leaf) + rotation, cos = Math.cos(angle), sin = Math.sin(angle)
    const across = x - pivot(leaf), depth = z - (hall.leafZ ?? doorwayZ)
    return [across * cos + depth * sin, depth * cos - across * sin]
  }

  function near(position: Vec3) {
    return hall && position[1] >= hall.floor - 0.8 && position[1] < hall.floor + height
      && Math.hypot(position[0] - hall.door[0], position[2] - hall.door[1]) < width + half + contactRadius
  }

  function push(from: Vec3, to: Vec3, clearance: number, avatar?: Vec3) {
    for (const leaf of leaves) {
      const [start, before] = contact(leaf, from)
      const [along, after] = contact(leaf, to)
      const initial = doorDistance(start, before)
      if (initial > clearance + Math.hypot(along - start, after - before)) continue
      const closest = closestStep(start, before, along, after)
      if (closest.distance >= clearance || closest.distance >= initial - 1e-10) continue
      let low = 0, high = closest.time
      for (let i = 0; i < 8; i++) {
        const t = (low + high) / 2
        if (doorDistance(start + (along - start) * t, before + (after - before) * t) <= clearance) high = t
        else low = t
      }
      const direction = -Math.sign(before || after || leaf.angle || leaf.side), lever = clamp(along, 0.25, width)
      const travel = Math.hypot(to[0] - from[0], to[2] - from[2]) * (1 - high)
      const limit = Math.min(swingLimit - direction * leaf.angle, travel / lever)
      const clears = (rotation: number) =>
        closestStep(...contact(leaf, from, rotation * direction), ...contact(leaf, to, rotation * direction)).distance >= clearance
      low = 0
      high = limit
      // Rotate only far enough to resolve this movement step's contact.
      if (clears(high)) {
        for (let i = 0; i < 10; i++) {
          const rotation = (low + high) / 2
          if (clears(rotation)) high = rotation
          else low = rotation
        }
      }
      if (high > 0 && (!avatar || !near(avatar) || doorDistance(...contact(leaf, avatar, high * direction)) >= contactRadius)) {
        leaf.angle += high * direction
        leaf.speed = 0
        leaf.hold = 0.85
        if (!avatar) onPush?.(leaves.indexOf(leaf), leaf.angle)
      }
    }
  }

  function sweepLeafInterval(from: Vec3, to: Vec3, clearance: number, first = 0, last = 1, enteringVertically = false) {
    let fraction = 1
    for (const leaf of leaves) {
      const [start, before] = contact(leaf, from), [end, after] = contact(leaf, to)
      const dx = end - start, dz = after - before
      const along = start + dx * first, normal = before + dz * first
      const startDistance = doorDistance(along, normal)
      if (enteringVertically && startDistance < clearance) {
        fraction = Math.min(fraction, first)
        continue
      }
      const hit = closestStep(along, normal, start + dx * last, before + dz * last)
      if (hit.distance >= Math.min(startDistance, clearance)) continue
      let low = first, high = first + hit.time * (last - first)
      for (let i = 0; i < 8; i++) {
        const t = (low + high) / 2
        if (doorDistance(start + dx * t, before + dz * t) < clearance) high = t
        else low = t
      }
      fraction = Math.min(fraction, low)
    }
    return fraction
  }

  // Visibility probes and movement use the same leaf shape. Only movement pushes a leaf.
  function sweepLeaves(from: Vec3, to: Vec3, clearance: number) {
    if (!hall) return 1
    const reach = half + width + Math.abs(hall.leafZ ?? doorwayZ) + clearance
    const [x, z] = hall.door
    if (
      Math.min(from[0], to[0]) > x + reach || Math.max(from[0], to[0]) < x - reach
      || Math.min(from[2], to[2]) > z + reach || Math.max(from[2], to[2]) < z - reach
    ) return 1

    // Long street-camera sweeps can approach a leaf from above or below.
    const bottom = hall.floor - clearance, top = hall.floor + height + clearance
    if (Math.min(from[1], to[1]) > top || Math.max(from[1], to[1]) < bottom) return 1
    const dy = to[1] - from[1]
    const first = dy ? clamp(((dy > 0 ? bottom : top) - from[1]) / dy, 0, 1) : 0
    const last = dy ? clamp(((dy > 0 ? top : bottom) - from[1]) / dy, 0, 1) : 1
    const enteringVertically = dy > 0 && from[1] <= bottom || dy < 0 && from[1] >= top
    return sweepLeafInterval(from, to, clearance, first, last, enteringVertically)
  }

  return {
    turns: () => leaves.map(turn),
    angle: () => leaves[0].angle,
    receivePush(index: number, angle: number, position: Vec3) {
      const leaf = leaves[index]
      if (near(position) && doorDistance(...contact(leaf, position, angle - leaf.angle)) < contactRadius) return
      leaf.angle = angle
      leaf.speed = 0
      leaf.hold = .85
    },
    opening: (room: SwingDoorRoom) => hall === room ? Math.max(Math.abs(leaves[0].angle), Math.abs(leaves[1]?.angle ?? 0)) : 0,
    update(
      room: SwingDoorRoom | undefined,
      position: Vec3,
      delta: number,
      holdOpen: boolean,
      eye: Vec3,
      eyeRadius: number,
      guests?: ReadonlyMap<number, Player>
    ) {
      if (hall !== room) {
        hall = room
        if (hall) {
          center = hall.local(...hall.door)[0]
          height = hall.doorHeight
          half = hall.doorWidth / 2
          width = leafWidth(hall.doorWidth, count)
        }
        for (const leaf of leaves) {
          leaf.angle = leaf.speed = leaf.hold = 0
          // Reloading on the sill should not leave a closed door inside the saved avatar.
          if (near(position) && doorDistance(...contact(leaf, position)) < contactRadius) {
            const direction = -Math.sign(contact(leaf, position)[1] || leaf.side)
            let low = 0, high = swingLimit
            for (let i = 0; i < 10; i++) {
              const mid = (low + high) / 2
              if (doorDistance(...contact(leaf, position, mid * direction)) < contactRadius) low = mid
              else high = mid
            }
            leaf.angle = direction * high
            leaf.hold = .85
          }
        }
      }
      if (!hall || leaves.every(leaf => !leaf.angle && !leaf.speed)) return
      nearby.length = 0
      if (near(position)) nearby.push(position)
      if (guests) {
        for (const guest of guests.values()) {
          if (near(guest.position)) nearby.push(guest.position)
        }
      }
      for (let remaining = delta; remaining > 1e-6;) {
        const step = Math.min(remaining, 0.01)
        remaining -= step
        for (const leaf of leaves) {
          if (holdOpen) {
            leaf.speed = 0
            continue
          }
          const previous = leaf.angle
          leaf.hold = Math.max(0, leaf.hold - step)
          leaf.speed += (-(leaf.hold > 0 ? 0 : 5) * leaf.angle - 5 * leaf.speed) * step
          leaf.angle = clamp(leaf.angle + leaf.speed * step, -swingLimit, swingLimit)
          if (near(eye) && doorDistance(...contact(leaf, eye)) < eyeRadius) {
            leaf.angle = previous
            leaf.speed = 0
          }
          for (const occupant of nearby) {
            const [along, normal] = contact(leaf, occupant)
            if (doorDistance(along, normal) < contactRadius) {
              leaf.angle = previous
              leaf.speed = 0
              break
            }
          }
        }
      }
    },
    sweepLeaves,
    cameraSweep(from: Vec3, to: Vec3, clearance: number, avatar: Vec3) {
      if (!hall || !near(to)) return 1
      push(from, to, clearance, avatar)
      return sweepLeafInterval(from, to, clearance)
    },
    obstacles(from: Vec3, to: Vec3, canPush = true): DoorObstacle[] {
      if (!hall || !near(from)) return []
      if (canPush) push(from, to, contactRadius + 0.0001)
      const room = hall
      return leaves.map(leaf => {
        const angle = turn(leaf)
        const [x, , z] = room.point(pivot(leaf) + Math.cos(angle) * width / 2, 0, (room.leafZ ?? doorwayZ) + Math.sin(angle) * width / 2)
        return { outer: boxObstacle([x, z], width, leafThickness, angle + Math.atan2(-room.normal[0], room.normal[1])), collisionRadius: radius }
      })
    }
  }
}
