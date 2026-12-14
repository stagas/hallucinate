import { createBallGrid } from './ball-physics.ts'
import type { BallState } from './beach-balls.ts'
import { crowdHeight } from './crowd-motion.ts'
import type { Player, Vec3 } from './types.ts'

export const crowdPacket = 14
export const crowdSnapshot = 22
export const worldCheck = 23
export const repairRequest = 24
export const ballRepair = 25
export const crowdBit = 8
export const checkInterval = 5000

// A batch of absolute positions. Use 16-bit indices for the 286 dancers.
// Keep the full coordinate precision used by the local collision solver.
const stride = 18
export function encodeNudges(actors: Player[], indices: ReadonlySet<number>, snapshot = false) {
  const bytes = new Uint8Array(1 + stride * indices.size)
  const view = new DataView(bytes.buffer)
  bytes[0] = snapshot ? crowdSnapshot : crowdPacket
  let offset = 1
  for (const index of indices) {
    const [x, , z] = actors[index].position
    view.setUint16(offset, index)
    view.setFloat64(offset + 2, x)
    view.setFloat64(offset + 10, z)
    offset += stride
  }
  return bytes
}

export function readNudges(view: DataView, apply: (index: number, x: number, z: number) => void) {
  if ((view.byteLength - 1) % stride) throw new Error('Invalid crowd update')
  for (let offset = 1; offset < view.byteLength; offset += stride) {
    const x = view.getFloat64(offset + 2), z = view.getFloat64(offset + 10)
    if (!Number.isFinite(x) || !Number.isFinite(z)) throw new Error('Invalid dancer position')
    apply(view.getUint16(offset), x, z)
  }
}

export function createSharedCrowd(actors: Player[]) {
  const origins = actors.map(a => a.crowdDancer ? [...a.position] as Vec3 : undefined)
  const displaced = new Set<number>()
  const world = createBallGrid(actors)

  function set(index: number, x: number, z: number) {
    const origin = origins[index]
    if (!origin) return
    const p = actors[index].position
    p[0] = x
    p[2] = z
    if (origin[0] === x && origin[2] === z) {
      p[1] = origin[1]
      displaced.delete(index)
    } else {
      p[1] = crowdHeight(x, z)
      displaced.add(index)
    }
    world.move(index)
  }

  return {
    world,
    set,
    snapshot: () => encodeNudges(actors, displaced, true),
    receive(view: DataView, pending?: Set<number>) {
      if (view.getUint8(0) === crowdSnapshot) {
        for (let i = 0; i < origins.length; i++) {
          const p = origins[i]
          if (p && !pending?.has(i)) set(i, p[0], p[2])
        }
      }
      readNudges(view, (i, x, z) => {
        if (!pending?.has(i)) set(i, x, z)
      })
    }
  }
}

function mix(hash: number, n: number) {
  return Math.imul(hash ^ Math.round(n * 1000), 16777619) >>> 0
}

export function crowdHash(actors: Player[]) {
  let hash = 2166136261
  for (const actor of actors) {
    if (!actor.crowdDancer) continue
    const [x, y, z] = actor.position
    hash = mix(mix(mix(hash, x), y), z)
  }
  return hash
}

export function ballHash(ball: BallState) {
  let hash = ball.active ? 1 : 0
  for (let i = 0; i < 3; i++) {
    hash = mix(hash, ball.position[i])
    hash = mix(hash, ball.velocity[i])
  }
  return mix(hash, ball.wave ?? 0)
}

export function encodeWorldCheck(actors: Player[], balls: BallState[]) {
  const bytes = new Uint8Array(5 + balls.length * 4)
  const view = new DataView(bytes.buffer)
  bytes[0] = worldCheck
  view.setUint32(1, crowdHash(actors))
  balls.forEach((ball, i) => view.setUint32(5 + 4 * i, ballHash(ball)))
  return bytes
}

// A contact reaches peers at different times. Accept any matching physics
// step half a second either side of the check, without rewinding the player.
export function createBallChecks(balls: BallState[]) {
  const history = balls.map(() => new Uint32Array(30))
  const expected = new Uint32Array(balls.length)
  let cursor = 0, missing = 0, remaining = 0, requested = 0
  const protectUntil = new Float64Array(balls.length)
  let clock = 0
  function reset(mask: number, local = false) {
    requested &= ~mask
    missing &= ~mask
    for (let i = 0; i < balls.length; i++) {
      if (mask & (1 << i)) {
        history[i].fill(ballHash(balls[i]))
        protectUntil[i] = local ? clock + 30 : 0
      }
    }
  }
  reset(7)
  return {
    reset,
    // A hit after the request takes priority over an older repair in flight.
    requested: () => requested,
    receive(view: DataView) {
      missing = 0
      remaining = 30
      for (let i = 0; i < balls.length; i++) {
        if (clock < protectUntil[i]) continue
        const hash = expected[i] = view.getUint32(5 + 4 * i)
        // An idle ball has no clock skew. Its last flight can be arbitrarily old.
        if (hash !== ballHash(balls[i]) && (!balls[i].active || !history[i].includes(hash))) missing |= 1 << i
      }
    },
    step() {
      for (let i = 0; i < balls.length; i++) {
        const hash = history[i][cursor] = ballHash(balls[i])
        if (hash === expected[i]) missing &= ~(1 << i)
      }
      cursor = (cursor + 1) % 30
    },
    repair(steps: number) {
      clock += steps
      if (!missing) return 0
      remaining -= steps
      if (remaining > 0) return 0
      const mask = missing
      requested |= mask
      missing = 0
      return mask
    }
  }
}
