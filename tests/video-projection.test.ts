import { expect, test } from 'bun:test'
import { projectVideoScreen } from '../src/berghain-video.ts'
import type { Vec3 } from '../src/types.ts'

const matrix = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
const rect = () => ({ left: 0, top: 0, width: 1280, height: 720 } as DOMRectReadOnly)

function wall(left: number, right: number, halfHeight = .5, near = 0, far = 0): [Vec3, Vec3, Vec3, Vec3] {
  return [[left, -halfHeight, near], [right, -halfHeight, far], [right, halfHeight, far], [left, halfHeight, near]]
}

test('a visible video wall needs only a transform even when it extends beyond the viewport', () => {
  expect(projectVideoScreen(matrix, wall(-.5, .5), rect)).toEqual({
    clip: '',
    transform: 'matrix3d(1,0,0,0,0,1,0,0,0,0,1,0,320,180,0,1)'
  })
  expect(projectVideoScreen(matrix, wall(0, 2), rect)?.clip).toBe('')
  expect(projectVideoScreen(matrix, wall(-2, 2, 2), rect)?.clip).toBe('')
})

test('a video wall crossing either depth plane keeps its CSS clip, including a single clipped corner', () => {
  for (const z of [-2, 2]) {
    const projection = projectVideoScreen(matrix, wall(-.5, .5, .5, z, 0), rect)
    expect(projection?.clip).toBe('polygon(50% 0%,100% 0%,100% 100%,50% 100%)')
  }
  const tilted: [Vec3, Vec3, Vec3, Vec3] = [[-.5, -.5, .5], [.5, -.5, 1.5], [.5, .5, .5], [-.5, .5, -.5]]
  expect(projectVideoScreen(matrix, tilted, rect)?.clip).toContain('100% 50%')
})

test('a hidden video wall never reads layout', () => {
  function unexpectedRead(): never {
    throw new Error('Read the canvas rectangle for an invisible video')
  }
  expect(projectVideoScreen(matrix, wall(1.1, 2), unexpectedRead)).toBeUndefined()
  expect(projectVideoScreen(matrix, wall(-.5, .5, .5, -2, -2), unexpectedRead)).toBeUndefined()
})
