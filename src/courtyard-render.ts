import { boundsInFrustum, type CameraMatrix } from './camera-matrix.ts'
import type { buildCourtyard } from './courtyard-mesh.ts'
import { menuSize } from './courtyard.ts'
import fragment from './glsl/courtyard.frag'
import vertex from './glsl/courtyard.vert'
import type { Vec3 } from './types.ts'
import { setupVertexArray } from './vertex-array-setup.ts'
import { createProgram, programUniformLocation } from './webgl.ts'

export async function createCourtyard(gl: WebGL2RenderingContext, menu: WebGLTexture | null, grain: WebGLTexture | null, signal: AbortSignal) {
  const worker = new Worker(new URL('./courtyard-worker.ts', import.meta.url), { type: 'module' })
  const loading = new Promise<ReturnType<typeof buildCourtyard>>((resolve, reject) => {
    worker.onmessage = e => resolve(e.data)
    worker.onerror = e => reject(new Error(e.message))
    signal.addEventListener('abort', () => worker.terminate(), { once: true })
  }).finally(() => worker.terminate())
  const program = createProgram(gl, vertex, fragment)
  const u = (name: string) => programUniformLocation(gl, program, name)
  gl.useProgram(program)
  gl.uniform1i(u('menu'), 1)
  gl.uniform1f(u('menuSize'), menuSize)
  const { data, batches } = await loading
  const array = gl.createVertexArray()
  setupVertexArray({ gl, array, buffer: gl.createBuffer(), data, stride: 44, usage: gl.STATIC_DRAW })
  const visible: typeof batches = []
  const origin = u('origin'), rotation = u('rotation')
  return (camera: CameraMatrix, eye: Vec3, time: number, steady: boolean) => {
    visible.length = 0
    gl.useProgram(program)
    gl.uniformMatrix4fv(u('viewProjection'), false, camera.viewProjection)
    gl.uniform3fv(u('eye'), eye)
    gl.uniform3fv(u('right'), camera.right)
    gl.uniform3fv(u('up'), camera.up)
    gl.uniform1i(u('steady'), Number(steady))
    gl.uniform1f(u('time'), time)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, menu)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, grain)
    gl.bindVertexArray(array)
    for (const batch of batches) {
      const { center: [x, , z], radius: r, first, count } = batch
      if (!boundsInFrustum(camera.frustum, x - r, 0, z - r, x + r, r > 4 ? 9 : 2, z + r)) continue
      visible.push(batch)
      gl.uniform2fv(rotation, batch.rotation)
      gl.uniform3fv(origin, batch.center)
      gl.drawArrays(gl.TRIANGLES, first, count)
    }
    gl.enable(gl.BLEND)
    gl.depthMask(false)
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    for (const { center, rotation: frame, first, count, halos } of visible) {
      gl.uniform2fv(rotation, frame)
      gl.uniform3fv(origin, center)
      gl.drawArrays(gl.TRIANGLES, first + count, halos)
    }
    gl.depthMask(true)
    gl.disable(gl.BLEND)
  }
}
