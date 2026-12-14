import { doorX, hall } from './berghain.ts'
import { boundsInFrustum, type CameraMatrix } from './camera-matrix.ts'
import { buildFacade, roofHeight, windowSize } from './club-facade.ts'
import facadeFragment from './glsl/facade.frag'
import facadeVertex from './glsl/facade.vert'
import skyFragment from './glsl/sky.frag'
import { createGrass } from './grass.ts'
import { backdropVertex } from './marquee.ts'
import type { Vec3 } from './types.ts'
import { setupVertexArray } from './vertex-array-setup.ts'
import { createProgram, programUniformLocation } from './webgl.ts'

export async function createExterior(gl: WebGL2RenderingContext, noise: WebGLTexture, signal: AbortSignal) {
  const sky = createProgram(gl, backdropVertex, skyFragment)
  const facade = createProgram(gl, facadeVertex, facadeFragment)
  const u = (name: string) => programUniformLocation(gl, sky, name)
  gl.useProgram(sky)
  gl.uniform1f(u('sunRadius'), .027)
  gl.uniform1f(u('moonRadius'), .019)
  gl.uniform1f(u('cityNight'), .63)
  gl.uniform3f(u('sunDirection'), -.885, -.082, .458)
  // Above the gap between the tree and stage, seen from the courtyard.
  gl.uniform3f(u('moonDirection'), .53828, .34978, .76675)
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
  const grass = await createGrass(gl, sky, signal)
  function ground(camera: CameraMatrix, eye: Vec3, time: number, feet: Vec3) {
    grass(camera, eye, time, feet)
    gl.useProgram(sky)
    gl.uniform1f(u('windTime'), time)
    const { forward, right, up, focalLength } = camera
    const height = 1 / focalLength, width = height * gl.drawingBufferWidth / gl.drawingBufferHeight
    gl.uniform3fv(u('skyForward'), forward)
    gl.uniform3f(u('skyRight'), right[0] * width, right[1] * width, right[2] * width)
    gl.uniform3f(u('skyUp'), up[0] * height, up[1] * height, up[2] * height)
    gl.uniform3fv(u('groundEye'), eye)
    gl.uniform2f(u('cloudDrift'), time * .004, 0)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, noise)
    gl.bindVertexArray(null)
    // Shade only the pixels left uncovered by the opaque outdoor geometry.
    gl.depthRange(1, 1)
    gl.depthFunc(gl.EQUAL)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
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
