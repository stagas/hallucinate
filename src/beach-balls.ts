import { characterHeight } from './character-data.ts'
import type { Point, Quat, Vec3 } from './types.ts'

export const ballRadius = .9
export const ballStarts: Point[] = [[-3.6, 12.5], [1.8, 8.6], [6.3, 14.6]]
export const ballPacket = 21
export const ballInterval = 50

// The same upright capsule bounds a stride, a server hit and an incoming
// interpolated ball. At head and foot height there is room to pass over/under.
const playerRadius = .46
const reach = ballRadius + playerRadius
export function ballClearanceSq(ballY: number, feetY: number, height: number) {
  const dy = Math.max(0, ballY - (feetY + height - playerRadius), feetY + playerRadius - ballY)
  return reach * reach - dy * dy
}

export function separateBall(p: Vec3, x: number, y: number, z: number, height = characterHeight) {
  const dx = p[0] - x, dz = p[2] - z, d2 = dx * dx + dz * dz
  // A small margin lets a player stopped exactly at contact trigger a hit
  // even after rounding their position to centimetres for the wire.
  const clearance = ballClearanceSq(p[1], y, height)
  if (d2 > clearance + .045) return false
  if (d2 < clearance) {
    const above = p[1] - (y + height - playerRadius)
    if (above > 0) {
      const scale = reach / Math.sqrt(d2 + above * above)
      p[0] = x + dx * scale
      p[1] += above * (scale - 1)
      p[2] = z + dz * scale
    } else {
      const scale = d2 ? Math.sqrt(clearance / d2) : 0
      p[0] = x + dx * scale
      p[2] = z + (d2 ? dz * scale : Math.sqrt(clearance))
    }
  }
  return true
}

export function initialBallPositions(): Vec3[] {
  return ballStarts.map(([x, z]) => [x, ballRadius, z])
}

export type VisibleBall = { position: Vec3; rotation: Quat }
export type BallState = { position: Vec3; velocity: Vec3; active: boolean; wave?: number }

// Full precision matters for glancing collisions. Only sent on join or impact.
const stride = 56
export function encodeBalls(balls: BallState[], mask = 7) {
  const bytes = new Uint8Array(3 + stride * balls.length)
  const view = new DataView(bytes.buffer)
  bytes[0] = ballPacket
  bytes[1] = mask
  let offset = 3
  for (let i = 0; i < balls.length; i++) {
    if (!(mask & (1 << i))) continue
    const ball = balls[i]
    if (ball.active) bytes[2] |= 1 << i
    for (const n of [...ball.position, ...ball.velocity, ball.wave ?? 0]) {
      view.setFloat64(offset, n)
      offset += 8
    }
  }
  return bytes.subarray(0, offset)
}

export function readBalls(view: DataView, apply: (i: number, ball: BallState) => void) {
  const mask = view.getUint8(1)
  if (!mask || mask > 7) throw new Error('Invalid ball mask')
  let offset = 3
  function read() {
    const n = view.getFloat64(offset)
    if (!Number.isFinite(n)) throw new Error('Invalid ball state')
    offset += 8
    return n
  }
  for (let i = 0; i < ballStarts.length; i++) {
    if (mask & (1 << i)) {
      apply(i, {
        position: [read(), read(), read()],
        velocity: [read(), read(), read()],
        wave: read() || undefined,
        active: !!(view.getUint8(2) & (1 << i))
      })
    }
  }
  if (offset !== view.byteLength) throw new Error('Invalid ball packet')
}
