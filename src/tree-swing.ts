import { characterSoleHeight } from './character-data.ts'
import { branch, rotateTree, tree } from './tree-site.ts'
import type { Player, Vec3 } from './types.ts'

// Each axle follows the segment between joints three and four of a low bough.
function anchor(x: number, z: number, height: number, branchTurn: number, slope: number, seatTurn = branchTurn) {
  const [dx, dz] = rotateTree(x, z)
  const pivot = height * tree.scale
  const turn = tree.yaw + seatTurn
  const mountingAngle = tree.yaw + branchTurn - turn
  const sin = Math.sin(turn), cos = Math.cos(turn)
  const step = dx * cos - dz * sin > 0 ? .86 : -.86
  const beside = { x: tree.x + dx + step * cos, z: tree.z + dz - step * sin }
  return { x: tree.x + dx, z: tree.z + dz, turn, pivot, length: pivot - .65, halfWidth: .365, sin, cos, slope, mountingAngle, beside }
}

export const swing = anchor(branch.x, branch.z, 5.84, branch.turn, .205)
// Both seats keep their original, stage-facing mount angles relative to the trunk.
const oppositeSeatTurn = 1.591484016726982
export const anchors = [swing, anchor(-3.2255, 4.698, 5.229, Math.atan2(1.392, .803), -.142, oppositeSeatTurn)]
export const besideSwing = swing.beside
const amplitude = .49

export function nearestSwing(x: number, z: number) {
  const [a, b] = anchors
  return (x - a.x) ** 2 + (z - a.z) ** 2 < (x - b.x) ** 2 + (z - b.z) ** 2 ? a : b
}

export function swingAngle(x: number, y: number, z: number, site = nearestSwing(x, z)) {
  return Math.atan2((x - site.x) * site.sin + (z - site.z) * site.cos, site.pivot - y)
}

export function swingPosition(p: Vec3, angle: number, site = swing) {
  const offset = site.length * Math.sin(angle)
  p[0] = site.x + site.sin * offset
  p[1] = site.pivot - site.length * Math.cos(angle)
  p[2] = site.z + site.cos * offset
}

export function onSwingArc(x: number, y: number, z: number) {
  const site = nearestSwing(x, z)
  const angle = swingAngle(x, y, z, site)
  const p: Vec3 = [0, 0, 0]
  swingPosition(p, angle, site)
  return Math.abs(angle) < amplitude + .03 && Math.hypot(p[0] - x, p[1] - y, p[2] - z) < .03
}

function leaveSwing(player: Player, site: typeof swing) {
  const p = player.position
  // Step clear of the ropes, on the side away from the trunk.
  p[0] += site.beside.x - site.x
  p[2] += site.beside.z - site.z
  p[1] = characterSoleHeight
  player.seated = false
  player.seatPose = undefined
}

export function createTreeSwing(site = swing) {
  const gravity = 9.81 / site.length
  const maxSpeed = Math.sqrt(2 * gravity * (1 - Math.cos(amplitude)))
  const seat: Vec3 = [0, 0, 0]
  swingPosition(seat, 0, site)
  let angle = 0, speed = 0
  let rider: Player | undefined
  let remoteTarget: number | undefined
  function place() {
    swingPosition(seat, angle, site)
    if (!rider) return
    const p = rider.position
    p[0] = seat[0]
    p[1] = seat[1]
    p[2] = seat[2]
    rider.turn = site.turn
    rider.seated = true
    rider.seatPose = 'swing'
  }
  return {
    site,
    get rider() {
      return rider
    },
    get angle() {
      return angle
    },
    near(p: Vec3) {
      return Math.hypot(p[0] - seat[0], p[2] - seat[2]) < 1.55 || (!!rider && Math.hypot(p[0] - site.x, p[2] - site.z) < 1.55)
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
      leaveSwing(player, site)
    },
    receive(player: Player, x: number, y: number, z: number) {
      // The server awards simultaneous attempts to the first arrival.
      remoteTarget = swingAngle(x, y, z, site)
      if (rider !== player) {
        if (rider) leaveSwing(rider, site)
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
        speed = Math.max(-maxSpeed, Math.min(maxSpeed, speed))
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
