import { type CameraMatrix, cameraRay, updateCameraMatrix } from './camera-matrix.ts'
import type { Builder } from './courtyard-mesh.ts'
import { local, preview, world } from './layout.ts'
import type { Vec3, Vertex } from './types.ts'

// All offsets are in the fire lounge's local frame. +Z runs to the right as seen from the fire.
export const wallOffset = 7, wallHalf = 1.94, wallHeight = 3.64
const plane = wallOffset - .026, width = 1.08, height = .81
const cord = (row: number, z: number) => 2.98 - row * .96 + .023 * z * z
export const slots = [-4, 2, -2, 3, -3, 4, -2, 3, -4].map((degrees, i) => {
  const z = (i % 3 - 1) * 1.21, y = cord(Math.floor(i / 3), z) - height / 2 + .03
  const angle = degrees * Math.PI / 180, c = Math.cos(angle), s = Math.sin(angle)
  const point = (u: number, v: number): Vec3 => [plane, y - s * u - c * v, z + c * u - s * v]
  return { z, y, c, s, point }
})

export function buildPhotoWall({ mesh, box, beam, bulb, glow }: Builder, far: boolean) {
  const oak: Vec3 = [.58, .34, .18], brass: Vec3 = [.84, .51, .21], rope: Vec3 = [.78, .54, .33]
  const x = wallOffset
  for (const z of [-wallHalf, wallHalf]) {
    box(x, wallHeight / 2, z, .15, wallHeight, .15, oak)
    if (!far) {
      box(x, .12, z, .26, .24, .26, brass, 5)
      for (const h of [.28, 3.55]) box(x, h, z, .166, .04, .166, brass, 5)
    }
  }
  for (let row = -1; row < 3; row++) {
    const y = (z: number) => row < 0 ? 3.33 + .047 * z * z : cord(row, z)
    const n = far ? 4 : 14
    for (let i = 0; i < n; i++) {
      const z = wallHalf * (i * 2 / n - 1), end = z + 2 * wallHalf / n
      if (far) box(x, y((z + end) / 2), (end + z) / 2, .024, .024, end - z, rope)
      else beam([x, y(z), z], [x, y(end), end], .014, rope)
      if (row === -1) {
        const mid = (z + end) / 2
        if (far) glow(x, y(mid), mid, [1, .6, .19], .28)
        else {
          box(x, y(mid) - .032, mid, .036, .064, .036, brass, 5)
          bulb(x, y(mid) - .085, mid, .049)
        }
      }
    }
  }
  slots.forEach(({ point, z }, i) => {
    const row = Math.floor(i / 3), col = i % 3
    function vertex(u: number, v: number): Vertex {
      return [...point((u - .5) * width, (v - .5) * height), 1, 1, 1, 0, 27, (col + u) / 3, (row + v) / 3, 0]
    }
    const a = vertex(0, 0), b = vertex(1, 0), c = vertex(1, 1), d = vertex(0, 1)
    mesh.push(a, b, c, a, c, d)
    if (far) return
    const y = cord(row, z)
    box(plane - .019, y, z, .034, .145, .045, [.89, .64, .37])
    box(plane - .02, y, z, .04, .013, .05, brass, 5)
  })
}

export function nearPhotoWall(position: Vec3) {
  const [u, v] = local(preview.fireLounge, position[0], position[2])
  return u > 4 && u < wallOffset && Math.abs(v) < wallHalf + .6
}

// Frame the whole display from behind the couch, including on portrait phones.
export function framePhotoWall(camera: CameraMatrix, eye: Vec3, target: Vec3, canvas: HTMLCanvasElement) {
  const site = preview.fireLounge
  eye[0] = site.x + 4.1 * site.c
  eye[1] = 1.87
  eye[2] = site.z - 4.1 * site.s
  target[0] = eye[0] + site.c
  target[1] = eye[1]
  target[2] = eye[2] - site.s
  updateCameraMatrix(camera, eye, target, canvas.width, canvas.height, Math.min(.76, canvas.width / canvas.height * .78))
}

// Intersect the actual tilted card plane, including spaces between cards for scrolling.
export function hitWall(camera: CameraMatrix, eye: Vec3, x: number, y: number) {
  const site = preview.fireLounge
  const [u, v] = local(site, eye[0], eye[2])
  if (u >= plane || u < plane - 20 || Math.abs(v) > 20) return
  const ray = cameraRay(camera, x * 2 / innerWidth - 1, 1 - y * 2 / innerHeight, innerWidth / innerHeight)
  const depth = ray[0] * site.c - ray[2] * site.s
  if (depth <= 0) return
  const t = (plane - u) / depth
  const z = v + t * (ray[0] * site.s + ray[2] * site.c), h = eye[1] + t * ray[1]
  if (t > 20 || Math.abs(z) > wallHalf || h < .2 || h > wallHeight) return
  return slots.findIndex(slot => {
    const dx = z - slot.z, dy = slot.y - h
    return Math.abs(dx * slot.c + dy * slot.s) <= width / 2 && Math.abs(dy * slot.c - dx * slot.s) <= height / 2
  })
}

export function projectSlot(matrix: Float32Array, slot: number) {
  const { point } = slots[slot]
  function project(dx: number, dy: number) {
    const [u, y, v] = point(dx, dy), [x, z] = world(preview.fireLounge, u, v)
    const clip = (i: number) => x * matrix[i] + y * matrix[i + 4] + z * matrix[i + 8] + matrix[i + 12]
    const w = Math.max(.01, clip(3))
    return { x: (1 + clip(0) / w) * innerWidth / 2, y: (1 - clip(1) / w) * innerHeight / 2 }
  }
  const center = project(0, 0), edge = project(width / 2, 0), bottom = project(0, height / 2)
  return {
    ...center,
    width: 2 * Math.hypot(edge.x - center.x, edge.y - center.y),
    height: 2 * Math.hypot(bottom.x - center.x, bottom.y - center.y),
    angle: Math.atan2(edge.y - center.y, edge.x - center.x)
  }
}
