import { createBeachBalls, hitBeachBalls, seededBallGrid, stepBeachBalls } from './ball-physics.ts'
import { ballRadius, encodeBalls, readBalls, separateBall } from './beach-balls.ts'
import { characterHeight } from './character-data.ts'
import { multiplyQuats, normalizeQuat, quatAxisAngle } from './math.ts'
import type { Vec3 } from './types.ts'
import { ballRepair, createBallChecks } from './world-sync.ts'

export function createLocalBalls(world = seededBallGrid()) {
  const balls = createBeachBalls().map((ball, i) => ({
    ...ball,
    rotation: quatAxisAngle([.8, 0, .6], [.75, -1.1, 1.65][i])
  }))
  const checks = createBallChecks(balls)
  const singles = balls.map(ball => [ball])
  const previous = new Float64Array(6)
  let touching = 0, elapsed = 0, ready = false
  return {
    balls,
    checks,
    reset() {
      checks.reset(7)
      ready = false
      touching = elapsed = 0
    },
    receive(packet: DataView) {
      const mask = packet.getUint8(1) & (packet.getUint8(0) === ballRepair ? checks.requested() : 7)
      readBalls(packet, (i, state) => {
        if (mask & (1 << i)) Object.assign(balls[i], state)
      })
      checks.reset(mask)
      ready = true
    },
    update(dt: number, player?: Vec3, height = characterHeight) {
      if (!ready) return
      let contacts = 0
      for (let i = 0; i < balls.length; i++) {
        const { position: p } = balls[i]
        previous[2 * i] = p[0]
        previous[2 * i + 1] = p[2]
        if (!player) continue
        const hit = touching & (1 << i)
          ? separateBall(p, ...player, height)
          : hitBeachBalls(singles[i], ...player, height)
        if (hit) contacts |= 1 << i
      }
      const impacts = contacts & ~touching
      touching = contacts
      if (impacts) checks.reset(impacts, true)
      const packet = impacts ? encodeBalls(balls, impacts) : undefined
      elapsed += dt
      const steps = Math.floor(elapsed * 60)
      elapsed -= steps / 60
      if (balls.some(b => b.active)) {
        for (let i = 0; i < steps; i++) {
          stepBeachBalls(balls, 1, world)
          checks.step()
        }
      }
      for (let i = 0; i < balls.length; i++) {
        const ball = balls[i]
        const dx = ball.position[0] - previous[2 * i], dz = ball.position[2] - previous[2 * i + 1]
        if (!dx && !dz) continue
        const d = Math.hypot(dx, dz)
        const roll = quatAxisAngle([dz / d, 0, -dx / d], d / ballRadius)
        ball.rotation = normalizeQuat(multiplyQuats(roll, ball.rotation))
      }
      return packet
    }
  }
}
