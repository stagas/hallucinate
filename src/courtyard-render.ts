import type { PhotoGallery } from './photo-gallery.ts'
import { passes } from './render-passes.ts'
import { boundsInFrustum, type CameraMatrix } from './camera-matrix.ts'
import type { buildCourtyard } from './courtyard-mesh.ts'
import { kiosk, menuSize, onDeck } from './courtyard.ts'
import fragment from './glsl/courtyard.frag'
import vertex from './glsl/courtyard.vert'
import { seededRandom } from './math.ts'
import type { Vec3 } from './types.ts'
import { setupVertexArray } from './vertex-array-setup.ts'
import type { WaterRuns } from './washroom-actions.ts'
import type { createStallDoors } from './washroom-doors.ts'
import { createProgram, programUniformLocation } from './webgl.ts'
import { local, placed, preview, world } from './layout.ts'

export async function createCourtyard(gl: WebGL2RenderingContext, menu: WebGLTexture | null, grain: WebGLTexture | null, signal: AbortSignal, gallery: PhotoGallery) {
  const worker = new Worker(new URL('./courtyard-worker.ts', import.meta.url), { type: 'module' })
  const loading = new Promise<ReturnType<typeof buildCourtyard>>((resolve, reject) => {
    worker.onmessage = e => resolve(e.data)
    worker.onerror = e => reject(new Error(e.message))
    signal.addEventListener('abort', () => worker.terminate(), { once: true })
  }).finally(() => worker.terminate())
  const program = createProgram(gl, vertex, fragment)
  const u = (name: string) => programUniformLocation(gl, program, name)
  gl.useProgram(program)
  // One small mipmapped volume keeps the stone grain continuous across facets.
  const rockNoise = gl.createTexture()
  const random = seededRandom(4817)
  const noise = new Uint8Array(32 ** 3 * 4)
  for (let i = 0; i < noise.length; i++) noise[i] = random() * 256
  gl.activeTexture(gl.TEXTURE2)
  gl.bindTexture(gl.TEXTURE_3D, rockNoise)
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, 32, 32, 32, 0, gl.RGBA, gl.UNSIGNED_BYTE, noise)
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
  gl.generateMipmap(gl.TEXTURE_3D)
  gl.activeTexture(gl.TEXTURE0)
  gl.uniform1i(u('rockNoise'), 2)
  signal.addEventListener('abort', () => gl.deleteTexture(rockNoise), { once: true })
  const cards = gl.createTexture()
  gl.activeTexture(gl.TEXTURE3)
  gl.bindTexture(gl.TEXTURE_2D, cards)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
  gl.uniform1i(u('cards'), 3)
  gl.activeTexture(gl.TEXTURE0)
  signal.addEventListener('abort', () => gl.deleteTexture(cards), { once: true })
  gl.uniform1i(u('menu'), 1)
  gl.uniform1f(u('menuSize'), menuSize)
  const { data, batches, waterFirst } = await loading
  const array = gl.createVertexArray()
  setupVertexArray({ gl, array, buffer: gl.createBuffer(), data, stride: 44, usage: gl.STATIC_DRAW })
  const visible: typeof batches = []
  const origin = u('origin'), rotation = u('rotation')
  const stallState = u('stallState[0]'), elapsed = u('elapsed')
  let drawn = placed, distant = false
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
    if (drawn !== preview) {
      for (const { id, center, rotation } of batches) {
        const site = preview[id]
        center[0] = site.x
        center[2] = site.z
        if (id === 'bar') [center[0], center[2]] = world(site, 0, kiosk.depth / 2)
        if (id.endsWith('Lounge') && id !== 'fireLounge') center[1] = onDeck(preview.bar, site.x, site.z) ? kiosk.deck : 0
        rotation[0] = site.c
        rotation[1] = site.s
      }
      drawn = preview
    }
    const bonfire = preview.fireLounge
    visible.length = 0
    gl.useProgram(program)
    gl.uniformMatrix4fv(u('viewProjection'), false, camera.viewProjection)
    gl.uniform3fv(u('eye'), eye)
    gl.uniform3fv(u('right'), camera.right)
    gl.uniform3fv(u('up'), camera.up)
    gl.uniform1i(u('steady'), Number(steady))
    gl.uniform1f(u('time'), time)
    gl.uniform3fv(u('fireLamp'), fireLamp)
    gl.activeTexture(gl.TEXTURE3)
    gl.bindTexture(gl.TEXTURE_2D, cards)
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
      if (passes.yardHalos && batch.halos) visible.push(batch)
      if (!passes.yard) continue
      if (batch.id === 'fireLounge' && distanceSq < 55 ** 2) {
        const surface = gallery.paint()
        if (surface) {
          gl.activeTexture(gl.TEXTURE3)
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, surface)
          gl.generateMipmap(gl.TEXTURE_2D)
          gl.activeTexture(gl.TEXTURE0)
        }
      }
      gl.uniform2fv(rotation, batch.rotation)
      gl.uniform3fv(origin, batch.center)
      gl.drawArrays(gl.TRIANGLES, first, count)
    }
    if (passes.water) for (const [fixture, run] of water) {
      const y = fixture.outlet[1]
      const [x, z] = world(preview.wc, ...local(placed.wc, fixture.outlet[0], fixture.outlet[2]))
      if (!boundsInFrustum(camera.frustum, x - .2, y - .01, z - .25, x + .2, y + .26, z + .25)) continue
      gl.uniform2f(rotation, preview.wc.c, preview.wc.s)
      gl.uniform3f(origin, x, y, z)
      gl.uniform1f(elapsed, run.elapsed)
      gl.drawArrays(gl.TRIANGLE_STRIP, waterFirst + (fixture.kind === 'tap' ? 66 : 0), 66)
    }
    if (!visible.length) return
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
