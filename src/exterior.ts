import { passes } from './render-passes.ts'
import { ballRadius, ballStarts, type VisibleBall } from './beach-balls.ts'
import { doorX, hall } from './berghain.ts'
import { boundsInFrustum, type CameraMatrix, highestViewRayY } from './camera-matrix.ts'
import { buildFacade, roofHeight, windowSize } from './club-facade.ts'
import facadeFragment from './glsl/facade.frag'
import facadeVertex from './glsl/facade.vert'
import islandFragment from './glsl/island.frag'
import islandVertex from './glsl/island.vert'
import skyFragment from './glsl/sky.frag'
import { createGrass } from './grass.ts'
import { beachWidth, inSea, seaLevel } from './island.ts'
import { backdropVertex } from './marquee.ts'
import { createStars, galacticPole } from './stars.ts'
import type { Vec3 } from './types.ts'
import { setupVertexArray } from './vertex-array-setup.ts'
import { createProgram, programUniformLocation } from './webgl.ts'

export async function createExterior(gl: WebGL2RenderingContext, noise: WebGLTexture, signal: AbortSignal) {
  const sky = createProgram(gl, backdropVertex, skyFragment)
  const facade = createProgram(gl, facadeVertex, facadeFragment)
  const island = createProgram(gl, islandVertex, islandFragment)
  const land = (name: string) => programUniformLocation(gl, island, name)
  gl.useProgram(island)
  gl.uniform1f(land('beachWidth'), beachWidth)
  for (const program of [sky, island]) {
    gl.useProgram(program)
    gl.uniform3f(programUniformLocation(gl, program, 'sunDirection'), -.885, -.082, .458)
  }
  const u = (name: string) => programUniformLocation(gl, sky, name)
  gl.useProgram(sky)
  gl.uniform1f(u('sunRadius'), .027)
  gl.uniform1f(u('moonRadius'), .019)
  gl.uniform3fv(u('galacticPole'), galacticPole)
  gl.uniform1f(u('cityNight'), .63)
  gl.uniform3f(u('skyHorizon'), .46, .45, .57)
  gl.uniform3f(u('skyZenith'), .055, .084, .20)
  gl.uniform3f(u('skyGlow'), .41, .10, .01)
  const data = buildFacade(), array = gl.createVertexArray()
  setupVertexArray({ gl, array, buffer: gl.createBuffer(), data, stride: 44, usage: gl.STATIC_DRAW })
  gl.useProgram(facade)
  const f = (name: string) => programUniformLocation(gl, facade, name)
  gl.uniform1f(f('entrance'), doorX)
  gl.uniform3fv(f('windowSize'), windowSize)
  gl.uniform1i(f('haze'), 0)
  const { grass, mesh } = await createGrass(gl, island, signal)
  const terrain = gl.createVertexArray()
  gl.bindVertexArray(terrain)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW)
  gl.bindVertexArray(null)
  const wakes = new Float32Array(4 * ballStarts.length)
  let stars: ReturnType<typeof createStars> | undefined
  function ground(camera: CameraMatrix, eye: Vec3, time: number, feet: Vec3, balls: readonly VisibleBall[], night: boolean, reduced: boolean) {
    if (passes.grass || passes.ground) grass(camera, eye, time, feet)
    if (passes.ground) {
      gl.useProgram(island)
      gl.uniformMatrix4fv(land('viewProjection'), false, camera.viewProjection)
      gl.uniform1f(land('windTime'), time)
      gl.uniform3fv(land('eye'), eye)
      gl.uniform3f(land('swimmer'), feet[0], feet[2], Number(inSea(feet[0], feet[2])))
      let count = 0
      for (const { position: [x, y, z] } of balls) {
        const h = y - seaLevel
        if (h >= ballRadius || !inSea(x, z)) continue
        const i = count++ * 4
        wakes[i] = x
        wakes[i + 1] = z
        wakes[i + 2] = Math.sqrt(Math.max(0, ballRadius * ballRadius - h * h))
        wakes[i + 3] = Math.min(1, (ballRadius - h) * 5)
      }
      gl.uniform1i(land('wakeCount'), count)
      if (count) gl.uniform4fv(land('wakes[0]'), wakes)
      gl.bindVertexArray(terrain)
      gl.drawElements(gl.TRIANGLES, mesh.indices.length, gl.UNSIGNED_SHORT, 0)
    }
    if (!passes.sky) return
    gl.useProgram(sky)
    const { forward, right, up, focalLength } = camera
    const height = 1 / focalLength, width = height * gl.drawingBufferWidth / gl.drawingBufferHeight
    gl.uniform3fv(u('skyForward'), forward)
    gl.uniform3f(u('skyRight'), right[0] * width, right[1] * width, right[2] * width)
    gl.uniform3f(u('skyUp'), up[0] * height, up[1] * height, up[2] * height)
    if (!night) gl.uniform2f(u('cloudDrift'), time * .004, 0)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, noise)
    gl.bindVertexArray(null)
    // Shade only the pixels left uncovered by the opaque outdoor geometry.
    gl.depthRange(1, 1)
    gl.depthFunc(gl.EQUAL)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    if (night && highestViewRayY(camera, width, height) > 0) {
      stars ??= createStars(gl)
      stars(camera.viewProjection, reduced ? 0 : time)
    }
    gl.depthFunc(gl.LESS)
    gl.depthRange(0, 1)
  }
  function building(camera: CameraMatrix, eye: Vec3, songTime: number, lights?: Float32Array) {
    const half = hall.width / 2 + 1
    if (!boundsInFrustum(camera.frustum, -half, 0, -hall.depth - 1, half, roofHeight, 1)) return
    gl.useProgram(facade)
    gl.uniformMatrix4fv(f('viewProjection'), false, camera.viewProjection)
    gl.uniform3fv(f('eye'), eye)
    gl.uniform1f(f('time'), songTime)
    gl.uniform1i(f('steady'), Number(!lights))
    if (lights) gl.uniform3fv(f('fixtures'), lights)
    gl.bindVertexArray(array)
    gl.drawArrays(gl.TRIANGLES, 0, data.length / 11)
  }
  return { ground, building }
}
