import { clamp, cross, dot, mix, normalize, subtract } from './math.ts'
import type { Vec3 } from './types.ts'

export type CameraSweep = (from: Vec3, to: Vec3, radius: number) => number

export const cameraRadius = 0.18
const detourRadius = cameraRadius + 0.35
const wideOffsets = [3.5, 8]
const tightOffsets = [0.25, 0.5, 0.75, 1, 1.5, 2, 2.5, 4, 7]
const sideDirections = [[-1, 0], [1, 0]]
const aboveDirections = [[0, 1], [-0.7, 0.7], [0.7, 0.7]]
const belowDirections = [[0, -1], [-0.7, -0.7], [0.7, -0.7]]
const curveAlignment = Math.cos(Math.PI / 15)
export const cameraDistance = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
export const cameraBetween = (a: Vec3, b: Vec3, t: number): Vec3 => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)]

export function createCameraFlight(sweep: CameraSweep, routeRadius = detourRadius) {
  let previous: Vec3 | undefined
  let heading: Vec3 | undefined
  let speed = 0
  let route: Vec3[] = []
  let rejoin = 0
  let retry = 0
  const clear = (from: Vec3, to: Vec3, radius = cameraRadius) => sweep(from, to, radius) === 1

  function simplify(points: Vec3[], radius: number) {
    const path = [points[0]]
    const last = points.length - 1
    for (let start = 0; start < last;) {
      let next = last
      while (next > start + 1 && !clear(points[start], points[next], radius)) next--
      path.push(points[next])
      start = next
    }
    return path
  }

  function routeCurve(path: Vec3[], radius: number) {
    const from = path[0], to = path[path.length - 1]
    const first = path[1],
      last = path[path.length - 1 - 1]
    // One curve can replace both bends of a detour while keeping the entry and exit tangents.
    for (const stretch of [1.25, 1.65, 2.1]) {
      const entry = cameraBetween(from, first, stretch), exit = cameraBetween(to, last, stretch)
      const points: Vec3[] = []
      let previous = from
      for (let sample = 1; sample <= 24; sample++) {
        const t = sample / 24
        const middle = cameraBetween(entry, exit, t)
        const a = cameraBetween(cameraBetween(from, entry, t), middle, t)
        const b = cameraBetween(middle, cameraBetween(exit, to, t), t)
        const point = cameraBetween(a, b, t)
        if (!clear(previous, point, radius)) break
        points.push(point)
        previous = point
      }
      if (points.length === 24) return points.slice(0, -1)
    }
  }

  function roundCorner(before: Vec3, corner: Vec3, after: Vec3, radius: number) {
    const incoming = cameraDistance(before, corner), outgoing = cameraDistance(corner, after)
    const room = Math.min(incoming, outgoing)
    if (room <= 0.002) return [corner]
    for (const amount of [0.48, 0.32, 0.16]) {
      const trim = room * amount
      const entry = cameraBetween(corner, before, trim / incoming)
      const exit = cameraBetween(corner, after, trim / outgoing)
      const arc = [entry]
      for (let sample = 1; sample <= 8; sample++) {
        const t = sample / 8
        const point = cameraBetween(cameraBetween(entry, corner, t), cameraBetween(corner, exit, t), t)
        if (!clear(arc[arc.length - 1], point, radius)) break
        arc.push(point)
      }
      if (arc.length === 9) return arc
    }
    return [corner]
  }

  function roundRoute(from: Vec3, corners: Vec3[], to: Vec3, radius: number) {
    const path = simplify([from, ...corners, to], radius)
    const bends = path.slice(1, -1)
    return bends.length ? routeCurve(path, radius) ?? bends.flatMap((corner, index) => roundCorner(path[index], corner, path[index + 2], radius)) : []
  }

  function detour(from: Vec3, to: Vec3, hit: number, radius: number): Vec3[] {
    const contact = cameraBetween(from, to, hit)
    const forward = normalize(subtract(to, from))
    const horizontal: Vec3 = [forward[2], 0, -forward[0]]
    const side: Vec3 = Math.hypot(...horizontal) > 0.001 ? normalize(horizontal) : [1, 0, 0]
    const up = cross(forward, side)
    function search(offsets: number[], directions: number[][]) {
      for (const offset of offsets) {
        let shortest = Infinity
        let best: Vec3[] = []
        for (const [across, rise] of directions) {
          const shift = (point: Vec3) => point.map((value, axis) => value + offset * (across * side[axis] + rise * up[axis])) as Vec3
          const middle = shift(contact)
          const corners = clear(from, middle, radius) && clear(middle, to, radius) ? [middle] : [shift(from), shift(to)]
          const first = corners[0], last = corners[corners.length - 1]
          const length = cameraDistance(from, first) + cameraDistance(first, last) + cameraDistance(last, to)
          if (length < shortest && (corners.length === 1 || clear(from, first, radius) && clear(first, last, radius) && clear(last, to, radius))) {
            shortest = length
            best = corners
          }
        }
        if (best.length) return roundRoute(from, best, to, radius)
      }
    }

    // Try local side routes before changing height or taking a long way around.
    const offsets = radius === detourRadius ? wideOffsets : tightOffsets
    const sideways = search(offsets, sideDirections)
    if (sideways) return sideways
    const canGoBelow = up[1] < 0.001
    const vertical = search(offsets, canGoBelow ? [...aboveDirections, ...belowDirections] : aboveDirections)
    if (vertical) return vertical

    const height = Math.max(from[1], to[1]) + (radius === detourRadius ? 3 : 0)
    const aboveFrom: Vec3 = [from[0], height, from[2]], aboveTo: Vec3 = [to[0], height, to[2]]
    if (clear(from, aboveFrom, radius) && clear(aboveFrom, aboveTo, radius) && clear(aboveTo, to, radius)) {
      return roundRoute(from, [aboveFrom, aboveTo], to, radius)
    }
    return search([18, 45, 100], [...aboveDirections, ...sideDirections]) ?? []
  }

  return {
    reset() {
      previous = undefined
      heading = undefined
      speed = 0
      route = []
      rejoin = 0
      retry = 0
    },
    move(from: Vec3, to: Vec3, desired: Vec3, center: Vec3, delta: number, maxSpeed = Infinity) {
      // Give collision corrections their own speed budget so a newly cleared orbit cannot snap.
      const range = Math.max(cameraDistance(center, from), cameraDistance(center, desired))
      const nominal = previous ? cameraDistance(previous, desired) : Math.min(cameraDistance(from, desired), range * 14 * delta)
      previous = desired
      const distance = cameraDistance(from, to)
      const correction = Math.max(Math.min(distance, 8 * delta), distance * (1 - Math.exp(-6 * delta)))
      let travel = Math.max(nominal, correction)
      const hit = sweep(from, to, cameraRadius)
      retry = Math.max(0, retry - delta)
      rejoin = Math.max(0, rejoin - delta)
      const waypoint = route[0]
      const usable = waypoint && clear(from, waypoint)
      // Keep the arc until the destination is back in line with its tangent.
      if (!usable || hit === 1 && dot(subtract(waypoint, from), subtract(to, from)) >= cameraDistance(from, waypoint) * distance * 0.99) {
        route = []
      }
      if (!route.length && retry === 0) {
        const margin = distance > 5 && routeRadius !== cameraRadius ? sweep(from, to, routeRadius) : hit
        if (hit < 1 || margin < 1) {
          route = detour(from, to, margin, routeRadius)
          if (!route.length && hit < 1 && routeRadius !== cameraRadius) route = detour(from, to, hit, cameraRadius)
          if (!route.length) retry = 0.12
        }
      }

      if (route.length) rejoin = 0.2
      if (rejoin > 0 && heading) {
        const next = route[0] ?? to
        const remaining = cameraDistance(from, next)
        const alignment = remaining > 0 ? clamp(dot(heading, subtract(next, from)) / remaining, 0, 1) : 1
        // Carry momentum through the rejoin and brake before a sharp change of heading.
        const speedLimit = mix(Math.max(3, range * 0.4), speed + Math.max(10, range * 5) * delta, alignment)
        travel = Math.min(travel, speedLimit * delta)
      }
      if (route.length) travel = Math.min(travel, Math.max(8, range * 3) * delta)
      if (maxSpeed < Infinity) {
        // Ease into a capped correction instead of starting at full speed.
        const pacedSpeed = Math.min(maxSpeed, speed + maxSpeed * 8 * delta)
        travel = Math.min(travel, pacedSpeed * delta)
      }

      const finish = (eye: Vec3, arrived = false, blocked = false) => {
        const distance = cameraDistance(from, eye)
        if (delta > 0) speed = distance / delta
        if (distance > 0.00001) heading = normalize(subtract(eye, from))
        return { eye, arrived, blocked }
      }
      let eye = from
      // A frame can cross several samples. Sweep its actual chord as well as the sampled path.
      while (route.length && travel > 0) {
        const next = route[0]
        const remaining = cameraDistance(eye, next)
        const point = remaining > travel ? cameraBetween(eye, next, travel / remaining) : next
        const movement = subtract(point, eye)
        const chord = subtract(eye, from)
        const length = Math.hypot(...chord)
        // Wall recovery can pass several curve samples in one frame if the whole chord is clear.
        if (maxSpeed === Infinity && length > 0.001 && dot(chord, movement) < curveAlignment * length * Math.hypot(...movement)) break
        if (!clear(from, point)) {
          // A newly streamed surface can cut across the remaining arc.
          if (eye === from) route = []
          else return finish(eye)
          break
        }
        eye = point
        if (remaining > travel) break
        route.shift()
        travel -= remaining
      }
      if (route.length) return finish(eye)

      const remaining = cameraDistance(eye, to)
      const fraction = remaining > travel ? travel / remaining : 1
      const point = cameraBetween(eye, to, fraction)
      const advance = sweep(from, point, cameraRadius)
      if (advance === 1) return finish(point, fraction === 1)
      if (eye !== from) return finish(eye)
      return finish(cameraBetween(from, point, advance), false, hit * distance < 0.01)
    }
  }
}
