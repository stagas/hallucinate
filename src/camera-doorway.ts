import type { CameraSweep } from './camera-flight.ts'
import { cameraBetween, cameraDistance, cameraRadius, createCameraFlight } from './camera-flight.ts'
import { clamp, smoothstep } from './math.ts'
import type { Point, Vec3 } from './types.ts'

export type CameraDoorway = { point: Vec3; normal: Point; swing?: { clearance: number; open: () => boolean } }

export function createDoorwayCamera(sweep: CameraSweep) {
  const flight = createCameraFlight(sweep)
  let doorway: CameraDoorway | undefined
  let through = false, holding = false, shoulder = 1

  function reset() {
    doorway = undefined
    flight.reset()
  }

  return {
    get active() {
      return !!doorway
    },
    get crossing() {
      return holding ? doorway?.point : undefined
    },
    reset,
    start(crossing: CameraDoorway, eye: Vec3) {
      doorway = crossing
      const { point, normal: [nx, nz] } = crossing
      const dx = eye[0] - point[0], dz = eye[2] - point[2]
      through = dx * nx + dz * nz >= (crossing.swing?.clearance ?? 0.4) && sweep(point, eye, cameraRadius) === 1
      shoulder = dx * nz - dz * nx < 0 ? -1 : 1
      holding = true
      flight.reset()
    },
    move(eye: Vec3, center: Vec3, orbit: Vec3, delta: number, sameSide: (eye: Vec3) => Vec3, doorSweep?: CameraSweep) {
      if (!doorway) return
      const { point, normal: [nx, nz] } = doorway
      const depth = (p: Vec3) => (p[0] - point[0]) * nx + (p[2] - point[2]) * nz
      // Use the player's crossing point under the lintel even if they have already turned a corner.
      const gate = (d: number): Vec3 => [point[0] + nx * d, point[1], point[2] + nz * d]
      const clearance = doorway.swing?.clearance ?? 0.4
      let goal: Vec3
      if (!through) {
        const approach = gate(-0.75)
        // Trail the avatar through the gap they pushed open, including when they pause on the sill.
        const travel = Math.hypot(center[0] - point[0], center[2] - point[2])
        const followDepth = Math.max(-0.75, travel - 0.75, depth(eye))
        goal = gate(Math.min(clearance + cameraRadius, followDepth))
        if (depth(eye) < 0 && sweep(eye, goal, cameraRadius) < 1 && cameraDistance(eye, approach) > 0.12) goal = approach
      } else {
        const across = (center[0] - point[0]) * nz - (center[2] - point[2]) * nx
        const nearby = 1 - smoothstep(4, 8, Math.abs(across))
        // Pull in at the threshold and ease back to the player's chosen orbit as they walk away.
        const range = cameraDistance(center, orbit)
        const close = Math.min(1, 1.5 / Math.max(cameraRadius, range))
        const restore = smoothstep(1.5, Math.max(4, range + clearance), cameraDistance(center, point))
        const wantedOrbit = cameraBetween(center, orbit, close + (1 - close) * restore)
        const push = Math.max(0, clearance + cameraRadius - depth(wantedOrbit)) * nearby
        const tangent = (wantedOrbit[0] - center[0]) * nz - (wantedOrbit[2] - center[2]) * nx
        const side = (shoulder * 1.5 - tangent) * smoothstep(0, 1.5, push)
        // A shoulder offset keeps the player framed when the trailing orbit points back through the door.
        const wanted: Vec3 = [wantedOrbit[0] + nx * push + nz * side, wantedOrbit[1], wantedOrbit[2] + nz * push - nx * side]
        const bounded = sameSide(wanted)
        goal = cameraBetween(center, bounded, sweep(center, bounded, cameraRadius))
        const swing = doorway.swing
        const avatarClear = depth(center) >= clearance || Math.abs(across) > clearance * 2
        if (!swing || avatarClear && depth(eye) >= clearance) holding = false
        if (!holding && ((restore === 1 && push === 0) || (swing && !swing.open()))) {
          reset()
          return eye
        }
      }
      const speed = clamp(cameraDistance(eye, goal) * 2.5, 6, 24)
      const step = flight.move(eye, goal, goal, center, delta, speed)
      // Animated leaves respond to contact. Only push them along the actual frame movement.
      let next = step.eye
      if (doorSweep) {
        const steps = Math.ceil(cameraDistance(eye, next) / cameraRadius)
        let last = eye
        for (let i = 1; i <= steps; i++) {
          const to = cameraBetween(eye, next, i / steps)
          const clear = doorSweep(last, to, cameraRadius)
          if (clear < 1) {
            next = cameraBetween(last, to, clear)
            break
          }
          last = to
        }
      }
      if (!through && depth(next) >= clearance && cameraDistance(next, goal) < cameraRadius * 2) through = true
      return next
    }
  }
}
