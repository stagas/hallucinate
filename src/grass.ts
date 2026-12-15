import { passes } from './render-passes.ts'
import { boundsInFrustum, type CameraMatrix, sameFrustum } from './camera-matrix.ts'
import fragment from './glsl/grass.frag'
import vertex from './glsl/grass.vert'
import type { buildGrassField } from './grass-field.ts'
import type { buildIsland } from './island-mesh.ts'
import { beachWidth, shoreDistance } from './island.ts'
import { placed, preview } from './layout.ts'
import { seededRandom } from './math.ts'
import type { Point, Vec3 } from './types.ts'
import { createProgram, programUniformLocation } from './webgl.ts'

const patchSize = 2
export const patchStride = 5
// Shared by all three blade densities. Evaluate a patch's shoreline tangent
// only once, when it first enters the frustum.
const coast = new Map<number, { distance: number; nx: number; nz: number }>()
const outward: Point = [0, 0]
function patchCoast(u: number, v: number) {
  const key = u + v * 512
  let patch = coast.get(key)
  if (!patch) {
    const distance = shoreDistance(u + patchSize / 2, v + patchSize / 2, outward) + beachWidth
    patch = { distance, nx: outward[0], nz: outward[1] }
    coast.set(key, patch)
  }
  return patch
}

// Each layer adds tufts between the previous layer's blades. The per-blade
// fade finishes before its patch can leave the draw list.
export const grassLayers = [
  { cells: 4, reach: 15 },
  { cells: 7, reach: 9.5 },
  { cells: 10, reach: 6 }
]

function bladePatch(cells: number) {
  const random = seededRandom(137 * cells)
  // Three diverging blades per tuft, one opaque triangle per blade.
  const data = new Float32Array(cells * cells * 3 * 3 * 8)
  let offset = 0
  for (let i = 0; i < cells * cells; i++) {
    const x = (i % cells + random()) / cells
    const z = (Math.floor(i / cells) + random()) / cells
    const angle = random() * Math.PI * 2, size = .147 + random() * .166
    for (let blade = 0; blade < 3; blade++) {
      const a = angle + blade * 2.094 + random() * .68
      const length = size * (.64 + random() * .5), lean = length * (.14 + random() * .65)
      const width = .026 + random() * .027, tint = random()
      const dx = Math.cos(a) * lean, dz = Math.sin(a) * lean
      for (let side = -1; side <= 1; side++) {
        data.set([x, z, length, tint, dx, dz, width, side], offset)
        offset += 8
      }
    }
  }
  return data
}

export function visiblePatches(camera: CameraMatrix, eye: Vec3, reach: number, offsets: Float32Array) {
  const [x, y, z] = eye
  if (y >= reach) return 0
  const range = reach * reach - y * y
  let count = 0
  for (let v = Math.floor((z - reach) / patchSize) * patchSize; v < z + reach; v += patchSize) {
    const dz = Math.max(0, v - z, z - v - patchSize)
    for (let u = Math.floor((x - reach) / patchSize) * patchSize; u < x + reach; u += patchSize) {
      const dx = Math.max(0, u - x, x - u - patchSize)
      if (dx * dx + dz * dz >= range) continue
      if (!boundsInFrustum(camera.frustum, u - .8, 0, v - .8, u + patchSize + .8, .5, v + patchSize + .8)) continue
      const { distance, nx, nz } = patchCoast(u, v)
      if (distance > patchSize) continue
      offsets[count++] = u
      offsets[count++] = v
      offsets[count++] = nx
      offsets[count++] = nz
      offsets[count++] = distance
    }
  }
  return count / patchStride
}

export async function createGrass(gl: WebGL2RenderingContext, ground: WebGLProgram, signal: AbortSignal) {
  const createWorker = () => new Worker(new URL('./grass-worker.ts', import.meta.url), { type: 'module' })
  const worker = createWorker()
  worker.postMessage(null)
  const terrain = new Promise<{ field: ReturnType<typeof buildGrassField>; mesh: ReturnType<typeof buildIsland> }>((resolve, reject) => {
    worker.onmessage = event => resolve(event.data)
    worker.onerror = event => reject(new Error(event.message))
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  }).finally(() => worker.terminate())
  const program = createProgram(gl, vertex, fragment)
  const u = (name: string) => programUniformLocation(gl, program, name)
  gl.useProgram(program)
  gl.uniform1f(u('patchSize'), patchSize)
  const batches = grassLayers.map(({ cells, reach }) => {
    const vao = gl.createVertexArray()
    gl.bindVertexArray(vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    const patch = bladePatch(cells)
    gl.bufferData(gl.ARRAY_BUFFER, patch, gl.STATIC_DRAW)
    for (const slot of [0, 1]) {
      gl.enableVertexAttribArray(slot)
      gl.vertexAttribPointer(slot, 4, gl.FLOAT, false, 32, slot * 16)
    }
    const instances = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, instances)
    const offsets = new Float32Array(patchStride * (Math.ceil(reach * 2 / patchSize) + 1) ** 2)
    gl.bufferData(gl.ARRAY_BUFFER, offsets.byteLength, gl.DYNAMIC_DRAW)
    gl.enableVertexAttribArray(2)
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, patchStride * 4, 0)
    gl.vertexAttribDivisor(2, 1)
    gl.enableVertexAttribArray(3)
    gl.vertexAttribPointer(3, 3, gl.FLOAT, false, patchStride * 4, 8)
    gl.vertexAttribDivisor(3, 1)
    return { vao, instances, offsets, reach, count: patch.length / 8, patches: 0 }
  })
  gl.bindVertexArray(null)
  const { field: { tile, size, map, width, height, texelsPerMeter }, mesh } = await terrain
  for (const shader of [ground, program]) {
    gl.useProgram(shader)
    const location = (name: string) => programUniformLocation(gl, shader, name)
    gl.uniform1i(location('meadow'), 1)
    gl.uniform1i(location('yardLight'), 2)
    gl.uniform2f(location('yardScale'), texelsPerMeter / width, texelsPerMeter / height)
  }
  const surface = gl.createTexture(), lighting = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, surface)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, tile)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
  gl.generateMipmap(gl.TEXTURE_2D)
  gl.bindTexture(gl.TEXTURE_2D, lighting)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, map)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)

  // Repaint shadows and worn paths off-thread after a drag settles. Ignore
  // stale replies and restore the original texture immediately when the draft is cleared.
  let shown = placed, pending: Uint8Array | undefined
  let bake: Worker | undefined, timer = 0
  function cancelBake() {
    clearTimeout(timer)
    bake?.terminate()
    bake = undefined
  }
  signal.addEventListener('abort', cancelBake, { once: true })
  function updateLighting() {
    const sites = shown = preview
    cancelBake()
    pending = undefined
    if (sites === placed) pending = map
    else timer = window.setTimeout(() => {
      bake = createWorker()
      bake.onmessage = event => {
        if (shown === sites) {
          pending = event.data
          cancelBake()
        }
      }
      bake.postMessage({ tile, sites })
    }, 140)
  }

  // Only the eye and frustum choose the visible tiles. Wind and trampling
  // remain live in the shader, even with no instance uploads.
  const lastPlanes = new Float64Array(24)
  let lastX = NaN, lastY = NaN, lastZ = NaN
  function grass(camera: CameraMatrix, eye: Vec3, time: number, feet: Vec3) {
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D, lighting)
    if (preview !== shown) updateLighting()
    if (pending) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pending)
      pending = undefined
    }
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, surface)
    gl.activeTexture(gl.TEXTURE0)
    // The terrain also samples the two textures bound above.
    if (!passes.grass || eye[1] >= grassLayers[0].reach) return
    gl.useProgram(program)
    gl.uniform1f(u('windTime'), time)
    gl.uniform3fv(u('feet'), feet)
    gl.uniform3fv(u('eye'), eye)
    gl.uniform2f(u('right'), camera.right[0], camera.right[2])
    gl.uniformMatrix4fv(u('viewProjection'), false, camera.viewProjection)
    const changed = eye[0] !== lastX || eye[1] !== lastY || eye[2] !== lastZ || !sameFrustum(lastPlanes, camera.frustum)
    if (changed) {
      lastPlanes.set(camera.frustum)
      lastX = eye[0]
      lastY = eye[1]
      lastZ = eye[2]
    }
    for (const batch of batches) {
      const { vao, instances, offsets, reach, count } = batch
      if (changed) batch.patches = visiblePatches(camera, eye, reach, offsets)
      if (!batch.patches) continue
      gl.uniform1f(u('reach'), reach)
      gl.bindVertexArray(vao)
      if (changed) {
        gl.bindBuffer(gl.ARRAY_BUFFER, instances)
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, offsets, 0, batch.patches * patchStride)
      }
      gl.drawArraysInstanced(gl.TRIANGLES, 0, count, batch.patches)
    }
  }
  return { grass, mesh }
}
