import { expect, test } from 'bun:test'
import { createCameraFollow } from '../src/camera-input.ts'
import { createMovementFilter } from '../src/input.ts'

test('a sideways turn eases into a bounded return and settles behind the avatar', () => {
  for (const fps of [30, 60, 120]) {
    const follow = createCameraFollow()
    const heading = Math.PI / 2
    let yaw = 0
    for (let i = 0; i < fps / 10; i++) yaw = follow(yaw, heading, true, 0, false, 1 / fps)
    expect(yaw).toBeLessThan(0)
    expect(yaw).toBeGreaterThan(-.1)
    let peak = 0
    for (let i = 0; i < fps * 2; i++) {
      const next = follow(yaw, heading, false, 0, false, 1 / fps)
      peak = Math.max(peak, Math.abs(next - yaw) * fps)
      yaw = next
      if (i === Math.floor(fps / 4)) expect(yaw).toBeGreaterThan(-.7)
    }
    expect(peak).toBeLessThan(2.2)
    expect(Math.abs(yaw + Math.PI / 2)).toBeLessThan(.01)
  }
})

test('backing up holds the view and manual orbit cancels a pending return', () => {
  const follow = createCameraFollow()
  expect(follow(0, 0, true, -1, false, .1)).toBe(0)
  expect(follow(0, 0, false, 0, true, .1)).toBe(0)
  expect(follow(1, 0, false, 0, false, .1)).toBe(1)
  expect(follow(1, 0, true, 1, true, .1)).toBe(1)
  expect(follow(1, 0, true, 1, false, .1)).toBeGreaterThan(1)
})

test('movement eases into turns, brakes within a short step and resets immediately on interaction', () => {
  for (const fps of [30, 60, 120]) {
    const input = createMovementFilter()
    input.update(1, 0, 1 / fps)
    expect(input.x).toBeGreaterThan(0)
    expect(input.x).toBeLessThan(.5)
    for (let i = 0; i < fps / 2; i++) input.update(1, 0, 1 / fps)
    expect(input.x).toBeCloseTo(1, 3)
    input.update(0, -1, 1 / fps)
    expect(input.x).toBeGreaterThan(.5)
    expect(input.z).toBeLessThan(0)
    let distance = 0
    for (let i = 0; i < fps / 5; i++) {
      input.update(0, 0, 1 / fps)
      distance += Math.hypot(input.x, input.z) * 5 / fps
    }
    expect(distance).toBeGreaterThan(0)
    expect(distance).toBeLessThan(.18)
    expect([input.x, input.z]).toEqual([0, 0])
    input.update(0, .5, .15)
    input.reset()
    expect([input.x, input.z]).toEqual([0, 0])
  }
})
