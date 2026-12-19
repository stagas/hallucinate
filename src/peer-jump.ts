import { fallPoseEnd, gravity, jumpApex, jumpDuration, jumpEndSpeed, jumpOffset } from './character-jump.ts'
import { mix } from './math.ts'
import { playerFloor } from './player-motion.ts'
import type { Vec3 } from './types.ts'

export type PeerJump = { sample: number; startedAt?: number; takeoff?: number }

export function receiveJump(jump: PeerJump | undefined, time: number | undefined, height: number): PeerJump | undefined {
  if (time === undefined) return
  // Only a rising sample identifies a jump. Stepping off a ledge starts at the apex.
  if (!jump || time < jump.sample) {
    return { sample: time, takeoff: time < jumpApex ? height - jumpOffset(time) : undefined }
  }
  // A ceiling can cut the ascent short. Allow for wire rounding and the
  // clamped pose time during the last part of the descent.
  if (jump.takeoff !== undefined && time >= jumpApex && time < fallPoseEnd - .01 && height < jump.takeoff + jumpOffset(time) - .08) {
    return { sample: time }
  }
  jump.sample = time
  return jump
}

export function updatePeerHeight(peer: { position: Vec3; goal: Vec3; jump?: PeerJump }, now: number, blend: number) {
  const { position, goal, jump } = peer
  if (jump?.takeoff === undefined) position[1] = mix(position[1], goal[1], blend)
  if (!jump) return

  // Anchor once. Later packets must not step the clip or rewind a completed jump.
  jump.startedAt ??= now - jump.sample
  const elapsed = now - jump.startedAt
  if (jump.takeoff !== undefined) {
    const fall = elapsed - jumpDuration
    position[1] = fall <= 0
      ? jump.takeoff + jumpOffset(elapsed)
      : jump.takeoff - (jumpEndSpeed + gravity * fall / 2) * fall
    if (elapsed >= jumpApex) {
      const floor = playerFloor(goal[0], goal[2])
      if (position[1] <= floor + 1e-6) {
        position[1] = floor
        return
      }
    }
  }
  return Math.min(elapsed, fallPoseEnd)
}
