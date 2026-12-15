import { expect, test } from 'bun:test'
import { createPlayer, spawnOnRock } from '../src/actors.ts'
import { createBeachBalls, stepBeachBalls } from '../src/ball-physics.ts'
import { ballRadius } from '../src/beach-balls.ts'
import { characterRunSpeed, characterSoleHeight } from '../src/character-data.ts'
import { streetLooks } from '../src/character-style.ts'
import { openAirPlacement } from '../src/open-air.ts'
import { createPlayerMotion } from '../src/player-motion.ts'
import { rock, rockTop } from '../src/rock.ts'
import type { Vec3 } from '../src/types.ts'
import { floorAt, walkable } from '../src/venue.ts'

test('new arrivals stand on separate rock facets facing the outdoor screen', () => {
  const player = createPlayer(streetLooks[0].style, [0, 0, 0], 1)
  spawnOnRock(player)
  expect(player.position[0]).toBe(rock.x)
  expect(player.position[2]).toBe(rock.z)
  const occupied: Vec3[] = []
  for (let i = 0; i < 7; i++) {
    spawnOnRock(player, (x, z) => occupied.every(([px, , pz]) => Math.hypot(px - x, pz - z) >= .75))
    const [x, y, z] = player.position
    expect(occupied).not.toContainEqual(player.position)
    expect(y).toBeGreaterThan(1)
    expect(y).toBeCloseTo(floorAt(x, z, .19) + characterSoleHeight)
    expect(player.turn).toBeCloseTo(Math.atan2(openAirPlacement.x - x, openAirPlacement.z - z))
    occupied.push([...player.position])
  }
})

test('the landing height follows each rendered rock facet', () => {
  for (const [a, b, c] of rockTop) {
    const x = rock.x + (a[0] + b[0] + c[0]) / 3
    const z = rock.z + (a[2] + b[2] + c[2]) / 3
    expect(walkable(x, z)).toBeTrue()
    expect(floorAt(x, z, .19)).toBeCloseTo((a[1] + b[1] + c[1]) / 3, 6)
  }
})

test('the rock blocks running, supports a jump and starts a fall when leaving the rim', () => {
  for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    const p: Vec3 = [rock.x - 3 * dx, characterSoleHeight, rock.z - 3 * dz]
    const motion = createPlayerMotion(p)
    const run = (time: number) => motion.move(time, dx * characterRunSpeed, dz * characterRunSpeed)
    run(.36)
    expect(Math.hypot(p[0] - rock.x, p[2] - rock.z)).toBeGreaterThan(1.4)
    expect(p[1]).toBe(characterSoleHeight)
    motion.jump()
    run(.44)
    motion.move(.4, 0, 0)
    expect(motion.airTime).toBeUndefined()
    expect(p[1]).toBeGreaterThan(1.3)
    expect(p[1]).toBeCloseTo(floorAt(p[0], p[2]) + characterSoleHeight)
    run(.48)
    expect(motion.airTime).toBeDefined()
    motion.move(.6, 0, 0)
    expect(p[1]).toBe(characterSoleHeight)
  }
})

test('beach balls spawn clear of the rock and rebound from its side', () => {
  const balls = createBeachBalls()
  for (const { position: [x, , z] } of balls) {
    expect(Math.hypot(x - rock.x, z - rock.z)).toBeGreaterThan(rock.radius + ballRadius)
  }
  const ball = balls[2]
  ball.position = [rock.x, ballRadius, rock.z - rock.radius - ballRadius]
  ball.velocity[2] = 3
  ball.active = true
  stepBeachBalls(balls)
  expect(ball.velocity[2]).toBeLessThan(0)
})
