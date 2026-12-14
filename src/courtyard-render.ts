import { boundsInFrustum, type CameraMatrix } from './camera-matrix.ts'
import type { buildCourtyard } from './courtyard-mesh.ts'
import { menuSize } from './courtyard.ts'
import fragment from './glsl/courtyard.frag'
import vertex from './glsl/courtyard.vert'
import type { Vec3 } from './types.ts'
import { setupVertexArray } from './vertex-array-setup.ts'
import type { WaterRuns } from './washroom-actions.ts'
import type { createStallDoors } from './washroom-doors.ts'
import { createProgram, programUniformLocation } from './webgl.ts'
import { bonfire } from './yard-obstacles.ts'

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
  const { data, batches, waterFirst } = await loading
  const array = gl.createVertexArray()
  setupVertexArray({ gl, array, buffer: gl.createBuffer(), data, stride: 44, usage: gl.STATIC_DRAW })
  const visible: typeof batches = []
  const origin = u('origin'), rotation = u('rotation')
  const stallState = u('stallState[0]'), elapsed = u('elapsed')
  let distant = false
  return (
    camera: CameraMatrix,
    eye: Vec3,
    time: number,
    steady: boolean,
    fireLamp: Float32Array,
    doors: ReturnType<typeof createStallDoors>,
    water: WaterRuns,
    enclosed: boolean
  ) => {
    visible.length = 0
    gl.useProgram(program)
    gl.uniformMatrix4fv(u('viewProjection'), false, camera.viewProjection)
    gl.uniform3fv(u('eye'), eye)
    gl.uniform3fv(u('right'), camera.right)
    gl.uniform3fv(u('up'), camera.up)
    gl.uniform1i(u('steady'), Number(steady))
    gl.uniform1f(u('time'), time)
    gl.uniform3fv(u('fireLamp'), fireLamp)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, menu)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, grain)
    gl.bindVertexArray(array)
    // Keep only one level in both passes. Hysteresis avoids swapping on every step.
    const distanceSq = (eye[0] - bonfire.x) ** 2 + eye[1] ** 2 + (eye[2] - bonfire.z) ** 2
    distant = distanceSq > (distant ? 32 : 36) ** 2
    for (const batch of batches) {
      const room = batch.detail === 'washroom' || batch.detail === 'fixtures'
      if (enclosed && !room) continue
      if (!room && batch.detail && (batch.detail === 'far') !== distant) continue
      const { center: [x, , z], radius: r, first, count } = batch
      if (!boundsInFrustum(camera.frustum, x - r, 0, z - r, x + r, r > 4 ? 9 : 2, z + r)) continue
      if (batch.detail === 'fixtures' && (eye[0] - x) ** 2 + (eye[2] - z) ** 2 > 32 ** 2) continue
      if (batch.detail === 'washroom') gl.uniform3fv(stallState, doors.state())
      if (batch.halos) visible.push(batch)
      gl.uniform2fv(rotation, batch.rotation)
      gl.uniform3fv(origin, batch.center)
      gl.drawArrays(gl.TRIANGLES, first, count)
    }
    for (const [fixture, run] of water) {
      const [x, y, z] = fixture.outlet
      if (!boundsInFrustum(camera.frustum, x - .2, y - .01, z - .25, x + .2, y + .26, z + .25)) continue
      gl.uniform2f(rotation, 1, 0)
      gl.uniform3fv(origin, fixture.outlet)
      gl.uniform1f(elapsed, run.elapsed)
      gl.drawArrays(gl.TRIANGLE_STRIP, waterFirst + (fixture.kind === 'tap' ? 66 : 0), 66)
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
