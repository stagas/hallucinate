import { expect, test } from 'bun:test'
import { createCameraFollow } from '../src/camera-input.ts'

test('the camera follows sideways movement and settles behind the avatar when released', () => {
  const follow = createCameraFollow()
  const heading = Math.PI / 2
  let yaw = follow(0, heading, true, 0, false, .1)
  expect(yaw).toBeLessThan(0)
  expect(yaw).toBeGreaterThan(-.2)
  for (let i = 0; i < 60; i++) yaw = follow(yaw, heading, false, 0, false, 1 / 60)
  expect(Math.abs(yaw + Math.PI / 2)).toBeLessThan(.01)
})

test('backing up holds the view and manual orbit cancels a pending return', () => {
  const follow = createCameraFollow()
  expect(follow(0, 0, true, -1, false, .1)).toBe(0)
  expect(follow(0, 0, false, 0, true, .1)).toBe(0)
  expect(follow(1, 0, false, 0, false, .1)).toBe(1)
  expect(follow(1, 0, true, 1, true, .1)).toBe(1)
  expect(follow(1, 0, true, 1, false, .1)).toBeGreaterThan(1)
})
