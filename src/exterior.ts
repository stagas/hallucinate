import { doorX, hall } from './berghain.ts'
import type { CameraMatrix } from './camera-matrix.ts'
import { buildFacade, windowSize } from './club-facade.ts'
import facadeFragment from './glsl/facade.frag'
import facadeVertex from './glsl/facade.vert'
import skyFragment from './glsl/sky.frag'
import { backdropVertex } from './marquee.ts'
import { treeUniforms } from './tree.ts'
import type { Vec3 } from './types.ts'
import { setupVertexArray } from './vertex-array-setup.ts'
import { createProgram, programUniformLocation } from './webgl.ts'

export function createExterior(gl: WebGL2RenderingContext, noise: WebGLTexture) {
  const sky = createProgram(gl, backdropVertex, skyFragment)
  const facade = createProgram(gl, facadeVertex, facadeFragment)
  const u = (name: string) => programUniformLocation(gl, sky, name)
  gl.useProgram(sky)
  treeUniforms(gl, sky)
  gl.uniform1f(u('sunRadius'), .027)
  gl.uniform1f(u('moonRadius'), .019)
  gl.uniform1f(u('cityNight'), .63)
  gl.uniform3f(u('sunDirection'), -.885, -.082, .458)
  gl.uniform3f(u('moonDirection'), .409, .424, -.808)
  gl.uniform3f(u('skyHorizon'), .46, .45, .57)
  gl.uniform3f(u('skyZenith'), .055, .084, .20)
  gl.uniform3f(u('skyGlow'), .41, .10, .01)
  gl.uniform1f(u('entrance'), doorX)
  gl.uniform2f(u('footprint'), hall.width / 2, hall.depth / 2)
  const data = buildFacade(), array = gl.createVertexArray()
  setupVertexArray({ gl, array, buffer: gl.createBuffer(), data, stride: 44, usage: gl.STATIC_DRAW })
  gl.useProgram(facade)
  const f = (name: string) => programUniformLocation(gl, facade, name)
  gl.uniform1f(f('entrance'), doorX)
  gl.uniform3fv(f('windowSize'), windowSize)
  gl.uniform1i(f('haze'), 0)
  return (camera: CameraMatrix, eye: Vec3, time: number, outside: boolean, songTime: number, lights?: Float32Array) => {
    gl.useProgram(sky)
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
    gl.disable(gl.DEPTH_TEST)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.enable(gl.DEPTH_TEST)
    if (!outside) return
    gl.useProgram(facade)
    gl.uniformMatrix4fv(f('viewProjection'), false, camera.viewProjection)
    gl.uniform3fv(f('eye'), eye)
    gl.uniform1f(f('time'), songTime)
    gl.uniform1i(f('steady'), Number(!lights))
    if (lights) gl.uniform3fv(f('fixtures'), lights)
    gl.bindVertexArray(array)
    gl.drawArrays(gl.TRIANGLES, 0, data.length / 11)
  }
}
