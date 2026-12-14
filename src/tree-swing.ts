import { characterSoleHeight } from './character-data.ts'
import { rotateTree, tree } from './tree-site.ts'
import type { Player, Vec3 } from './types.ts'

// Between the third and fourth joints on the low branch growing towards -Z.
// The axle runs along the branch, facing the rider out towards the stage.
const pivot = 5.84
const [dx, dz] = rotateTree(-.05, -5.71)
export const swing = {
  x: tree.x + dx,
  z: tree.z + dz,
  turn: tree.yaw + Math.atan2(1.72, .30),
  pivot,
  length: pivot - .65,
  halfWidth: .365
}
const sin = Math.sin(swing.turn), cos = Math.cos(swing.turn)
const gravity = 9.81 / swing.length
const amplitude = .49

export function swingAngle(x: number, y: number, z: number) {
  return Math.atan2((x - swing.x) * sin + (z - swing.z) * cos, swing.pivot - y)
}

export function swingPosition(p: Vec3, angle: number) {
  const offset = swing.length * Math.sin(angle)
  p[0] = swing.x + sin * offset
  p[1] = swing.pivot - swing.length * Math.cos(angle)
  p[2] = swing.z + cos * offset
}

export function onSwingArc(x: number, y: number, z: number) {
  const angle = swingAngle(x, y, z)
  const p: Vec3 = [0, 0, 0]
  swingPosition(p, angle)
  return Math.abs(angle) < amplitude + .03 && Math.hypot(p[0] - x, p[1] - y, p[2] - z) < .03
}

export const besideSwing = { x: swing.x + .86 * cos, z: swing.z - .86 * sin }

function leaveSwing(player: Player) {
  const p = player.position
  // Step clear of the ropes, on the side away from the trunk.
  p[0] += besideSwing.x - swing.x
  p[2] += besideSwing.z - swing.z
  p[1] = characterSoleHeight
  player.seated = false
  player.seatPose = undefined
}

export function createTreeSwing() {
  const seat: Vec3 = [0, 0, 0]
  swingPosition(seat, 0)
  let angle = 0, speed = 0
  let rider: Player | undefined
  let remoteTarget: number | undefined
  function place() {
    swingPosition(seat, angle)
    if (!rider) return
    const p = rider.position
    p[0] = seat[0]
    p[1] = seat[1]
    p[2] = seat[2]
    rider.turn = swing.turn
    rider.seated = true
    rider.seatPose = 'swing'
  }
  return {
    get rider() {
      return rider
    },
    get angle() {
      return angle
    },
    near(p: Vec3) {
      return Math.hypot(p[0] - seat[0], p[2] - seat[2]) < 1.55 || (!!rider && Math.hypot(p[0] - swing.x, p[2] - swing.z) < 1.55)
    },
    sit(player: Player) {
      if (rider) return
      rider = player
      // An interpolated remote velocity after a network stall can overshoot.
      const limit = Math.sqrt(Math.max(0, 2 * gravity * (Math.cos(angle) - Math.cos(amplitude))))
      speed = Math.max(-limit, Math.min(limit, speed))
      if (Math.abs(speed) < .26 && Math.abs(angle) < .15) speed = .32
      place()
    },
    release(player: Player) {
      if (rider !== player) return
      rider = undefined
      remoteTarget = undefined
      leaveSwing(player)
    },
    receive(player: Player, x: number, y: number, z: number) {
      // The server awards simultaneous attempts to the first arrival.
      remoteTarget = swingAngle(x, y, z)
      if (rider !== player) {
        if (rider) leaveSwing(rider)
        rider = player
        angle = remoteTarget
        speed = 0
        place()
      }
    },
    update(dt: number) {
      if (remoteTarget !== undefined) {
        // Interpolate the angle, never the chord through the pendulum arc.
        const delta = (remoteTarget - angle) * (1 - Math.exp(-16 * dt))
        if (dt > 0) speed += (delta / dt - speed) * (1 - Math.exp(-8 * dt))
        speed = Math.max(-.67, Math.min(.67, speed))
        angle += delta
      } else if (rider || angle || speed) {
        // Pump in proportion to the missing energy. An empty swing coasts to rest.
        for (let left = dt; left > 0; left -= 1 / 120) {
          const step = Math.min(left, 1 / 120)
          const energy = .5 * speed * speed + gravity * (1 - Math.cos(angle))
          const drive = rider ? 4 * (gravity * (1 - Math.cos(amplitude)) - energy) : -1.35
          speed += (drive * speed - gravity * Math.sin(angle)) * step
          angle += speed * step
        }
        if (!rider && Math.abs(angle) + Math.abs(speed) < .002) angle = speed = 0
      } else return
      place()
    }
  }
}
