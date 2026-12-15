import { placed } from './layout.ts'
import { partyDancers } from './actors.ts'
import { ballInterval, ballRadius as r, type BallState as Ball, initialBallPositions, separateBall } from './beach-balls.ts'
import { hall } from './berghain.ts'
import { characterHeight } from './character-data.ts'
import { kiosk, seatingGroups, yardSolids } from './courtyard.ts'
import { beachHeight, beachWidth, inSea, seaLevel, shoreDistance, swimLimit } from './island.ts'
import { clamp } from './math.ts'
import { stageBoxes, stageFrame, stagePoint } from './open-air.ts'
import { rock } from './rock.ts'
import { anchors } from './tree-swing.ts'
import type { Player, Point } from './types.ts'
import { indoors } from './venue.ts'
import { washroom } from './washroom.ts'
import { roundProps } from './yard-obstacles.ts'

export function createBeachBalls(): Ball[] {
  return initialBallPositions().map(position => ({ position, velocity: [0, 0, 0], active: false }))
}

// Inflate the cell coverage by one radius so a ball
// needs just one lookup, including along the edges of rotated furniture.
type Box = { x: number; z: number; top: number; w: number; d: number; c?: number; s?: number; bottom?: number }
type Cylinder = { x: number; z: number; top: number; radius: number; dancer?: number }
type Grid = Map<number, (Box | Cylinder)[]>
const scenery: Grid = new Map()
const cell = (x: number) => Math.floor(x / 6)
function add(shape: Box | Cylinder, grid = scenery, remove = false) {
  const { x, z } = shape
  const c = 'w' in shape ? Math.abs(shape.c ?? 1) : 1, s = 'w' in shape ? Math.abs(shape.s ?? 0) : 0
  const w = r + ('w' in shape ? shape.w * c + shape.d * s : shape.radius)
  const d = r + ('w' in shape ? shape.d * c + shape.w * s : shape.radius)
  for (let i = cell(x - w); i <= cell(x + w); i++) {
    for (let j = cell(z - d); j <= cell(z + d); j++) {
      const key = i + 64 * j
      const bucket = grid.get(key)
      if (remove) {
        const at = bucket?.indexOf(shape) ?? -1
        if (at >= 0) bucket?.splice(at, 1)
      } else if (!bucket) grid.set(key, [shape])
      else if ('dancer' in shape && shape.dancer !== undefined) {
        // Keep simultaneous impacts deterministic even after different nudge histories.
        let at = bucket.length
        while (at > 0) {
          const prior = bucket[at - 1]
          if (!('dancer' in prior) || prior.dancer === undefined || prior.dancer < shape.dancer) break
          at--
        }
        bucket.splice(at, 0, shape)
      } else bucket.push(shape)
    }
  }
}

// Keep the balls outside the two buildings, even while the doors are swinging.
add({ x: 0, z: -hall.depth / 2, w: hall.width / 2 + .13, d: hall.depth / 2 + .13, top: hall.height })
add({ ...placed.wc, w: washroom.half, d: washroom.depth, top: washroom.ceiling + .3 })
for (const shape of yardSolids) add(shape)
add({ ...placed.bar, w: kiosk.half, d: kiosk.depth / 2, bottom: kiosk.eaves, top: kiosk.peak })
for (const group of seatingGroups) for (const piece of group.furniture) add(piece)
for (const { u, v, w, d, top } of stageBoxes) {
  const [x, , z] = stagePoint(u, 0, v)
  add({ x, z, w, d, top, c: stageFrame[2], s: stageFrame[3] })
}
for (const { x, z, radius, height } of [...roundProps, rock]) add({ x, z, radius, top: height })
for (const a of anchors) add({ x: a.x, z: a.z, w: a.halfWidth, d: .14, c: a.cos, s: a.sin, top: a.pivot })

// Each room owns only its moving colliders. Don't rebuild the scenery on a nudge.
export function createBallGrid(dancers: readonly Player[]) {
  const grid: Grid = new Map()
  for (const [key, shapes] of scenery) grid.set(key, shapes.slice())
  const bodies = dancers.map(({ position: [x, y, z], crowdDancer }, dancer) => {
    if (!crowdDancer || indoors(x, z)) return
    const body = { x, z, radius: .32, top: y + 1.65, dancer }
    add(body, grid)
    return body
  })
  return {
    grid,
    move(index: number, [x, y, z] = dancers[index].position) {
      const body = bodies[index]
      if (indoors(x, z)) {
        if (body) add(body, grid, true)
        bodies[index] = undefined
        return
      }
      if (!body) {
        if (dancers[index]?.crowdDancer) {
          bodies[index] = { x, z, radius: .32, top: y + 1.65, dancer: index }
          add(bodies[index], grid)
        }
        return
      }
      if (body.x === x && body.z === z && body.top === y + 1.65) return
      const pad = r + body.radius
      const changed = cell(body.x - pad) !== cell(x - pad) || cell(body.x + pad) !== cell(x + pad)
        || cell(body.z - pad) !== cell(z - pad) || cell(body.z + pad) !== cell(z + pad)
      if (changed) add(body, grid, true)
      body.x = x
      body.z = z
      body.top = y + 1.65
      if (changed) add(body, grid)
    }
  }
}

let initialGrid: ReturnType<typeof createBallGrid>
export function seededBallGrid() {
  return initialGrid ??= createBallGrid(partyDancers())
}

export function hitBeachBall(ball: Ball, x: number, y: number, z: number, height = characterHeight) {
  const { position: p, velocity: v } = ball
  if (!separateBall(p, x, y, z, height)) return false
  const dx = p[0] - x, dz = p[2] - z, d = Math.hypot(dx, dz)
  const nx = d ? dx / d : 0, nz = d ? dz / d : 1
  // A runner can catch up with a rising ball. Carry it ahead without
  // re-launching it every tick or adding the player's speed to the impulse.
  v[0] = nx * 5.6
  v[2] = nz * 5.6
  if (v[1] < 2) v[1] = 7
  ball.active = true
  return true
}

export function hitBeachBalls(balls: Ball[], x: number, y: number, z: number, height = characterHeight) {
  let hit = false
  for (const ball of balls) if (hitBeachBall(ball, x, y, z, height)) hit = true
  return hit
}

function reflect(ball: Ball, nx: number, ny: number, nz: number, overlap: number, water = false) {
  const { position: p, velocity: v } = ball
  p[0] += overlap * nx
  p[1] += overlap * ny
  p[2] += overlap * nz
  const speed = v[0] * nx + v[1] * ny + v[2] * nz
  if (speed >= 0) return
  const rolling = ny > .6 && speed > -.48
  const impulse = -speed * (rolling ? 1 : water ? 1.42 : ny > .6 ? 1.7 : 1.84)
  v[0] += impulse * nx
  v[1] += impulse * ny
  v[2] += impulse * nz
  if (rolling && !water) {
    const drag = .961
    v[0] *= drag
    v[2] *= drag
    // Let the breeze carry a stranded ball off high speakers and rooftops.
    if (p[1] > r + 1.5) {
      v[0] += .035
      v[2] += .014
    } else if (v[0] ** 2 + v[1] ** 2 + v[2] ** 2 < .04 ** 2) {
      v.fill(0)
      ball.active = false
    }
  }
}

function obstacles(ball: Ball, grid: Grid) {
  const p = ball.position
  const shapes = grid.get(cell(p[0]) + 64 * cell(p[2]))
  if (!shapes) return
  for (const shape of shapes) {
    if (p[1] >= shape.top + r) continue
    const dx = p[0] - shape.x, dz = p[2] - shape.z
    let x: number, y = Math.max(0, p[1] - shape.top), z: number
    if ('radius' in shape) {
      const d2 = dx * dx + dz * dz
      if (d2 >= (r + shape.radius) ** 2) continue
      if (shape.dancer !== undefined) {
        const dy = Math.max(0, p[1] - shape.top + shape.radius)
        const d = Math.sqrt(d2 + dy * dy)
        if (d < r + shape.radius) reflect(ball, d ? dx / d : 1, d ? dy / d : 0, d ? dz / d : 0, r + shape.radius - d)
        continue
      }
      const d = Math.sqrt(d2)
      if (d <= shape.radius && !y) {
        reflect(ball, d ? dx / d : 1, 0, d ? dz / d : 0, r + shape.radius - d)
        continue
      }
      const scale = d > shape.radius ? 1 - shape.radius / d : 0
      x = dx * scale
      z = dz * scale
    } else {
      const { w, d, c = 1, s = 0, bottom = 0 } = shape
      const u = c * dx - s * dz, v = s * dx + c * dz
      if (Math.abs(u) >= w + r || Math.abs(v) >= d + r || p[1] <= bottom - r) continue
      y = p[1] - clamp(p[1], bottom, shape.top)
      const du = u - clamp(u, -w, w), dv = v - clamp(v, -d, d)
      // A player can push the centre into a thin obstacle.
      if (!du && !dv && !y) {
        const a = w - Math.abs(u), b = d - Math.abs(v)
        if (shape.top - p[1] < Math.min(a, b)) reflect(ball, 0, 1, 0, shape.top - p[1] + r)
        else if (a < b) reflect(ball, c * Math.sign(u || 1), 0, -s * Math.sign(u || 1), a + r)
        else reflect(ball, s * Math.sign(v || 1), 0, c * Math.sign(v || 1), b + r)
        continue
      }
      x = c * du + s * dv
      z = -s * du + c * dv
    }
    const distanceSq = x * x + y * y + z * z
    if (distanceSq >= r * r) continue
    const distance = Math.sqrt(distanceSq)
    reflect(ball, x / distance, y / distance, z / distance, r - distance)
  }
}

const outward: Point = [0, 0]
function terrain(ball: Ball) {
  const [x, y, z] = ball.position
  const d = shoreDistance(x, z, outward)
  if (d <= -beachWidth) {
    if (y < r) reflect(ball, 0, 1, 0, r - y)
    return
  }
  const nx = outward[0], nz = outward[1]
  if (d >= 0) {
    if (d > swimLimit - r) reflect(ball, -nx, 0, -nz, d - swimLimit + r)
    const depth = Math.min(1, d / 1.5)
    const phase = ball.wave = (ball.wave ?? d) + 2.15 * dt
    const swell = Math.sin(phase)
    const level = seaLevel + r - depth * (.42 - .06 * swell)
    if (y < level) {
      reflect(ball, 0, 1, 0, level - y, true)
      // Let the first splash rebound, then carry the ball with the swell.
      // Keep a little shoreward momentum through the last shallow metre.
      const v = ball.velocity
      if (v[1] < .3) {
        const current = .42 + .19 * swell
        v[0] += (-nx * current - v[0]) * .08
        v[2] += (-nz * current - v[2]) * .08
        ball.active = true
      }
    }
    return
  }
  // Normal of the same cubic profile as the sand mesh.
  const t = 1 + d / beachWidth
  const slope = -seaLevel * 6 * t * (1 - t) / beachWidth
  const ny = 1 / Math.sqrt(1 + slope * slope)
  const overlap = r - (y - beachHeight(d)) * ny
  if (overlap > 0) reflect(ball, nx * slope * ny, ny, nz * slope * ny, overlap)
}

function collide(a: Ball, b: Ball) {
  const x = b.position[0] - a.position[0], y = b.position[1] - a.position[1], z = b.position[2] - a.position[2]
  const d2 = x * x + y * y + z * z
  if (d2 >= 4 * r * r - 1e-8) return false
  const d = Math.sqrt(d2)
  const nx = d ? x / d : 1, ny = d ? y / d : 0, nz = d ? z / d : 0
  const va = a.velocity, vb = b.velocity
  const closing = (va[0] - vb[0]) * nx + (va[1] - vb[1]) * ny + (va[2] - vb[2]) * nz
  const impulse = .92 * Math.max(0, closing)
  const shift = r - d / 2
  a.position[0] -= shift * nx
  a.position[1] -= shift * ny
  a.position[2] -= shift * nz
  b.position[0] += shift * nx
  b.position[1] += shift * ny
  b.position[2] += shift * nz
  va[0] -= impulse * nx
  va[1] -= impulse * ny
  va[2] -= impulse * nz
  vb[0] += impulse * nx
  vb[1] += impulse * ny
  vb[2] += impulse * nz
  a.active = true
  b.active = true
  return true
}

const dt = ballInterval / 1000 / 3
export function stepBeachBalls(balls: Ball[], steps = 3, world = seededBallGrid()) {
  let changed = 0
  for (let step = 0; step < steps; step++) {
    for (let i = 0; i < balls.length; i++) {
      const ball = balls[i]
      if (!ball.active) continue
      changed |= 1 << i
      const { position, velocity } = ball
      velocity[1] -= 5.8 * dt
      velocity[0] *= .995
      velocity[2] *= .995
      const [x, y, z] = position
      for (let j = 0; j < 3; j++) position[j] += velocity[j] * dt
      const freeY = position[1]
      obstacles(ball, world.grid)
      terrain(ball)
      // Several sloped contacts can balance the ball between dancers even
      // though no individual normal is flat enough to count as a floor.
      if (
        position[1] > freeY && y < r + 1.5 && !inSea(x, z)
        && Math.abs(position[0] - x) + Math.abs(position[1] - y) + Math.abs(position[2] - z) < .0008
        && Math.abs(velocity[0]) + Math.abs(velocity[1]) + Math.abs(velocity[2]) < .23
      ) {
        velocity.fill(0)
        ball.active = false
      }
    }
    for (let i = 0; i < balls.length; i++) {
      for (let j = i + 1; j < balls.length; j++) {
        if ((balls[i].active || balls[j].active) && collide(balls[i], balls[j])) changed |= (1 << i) | (1 << j)
      }
    }
  }
  return changed
}
