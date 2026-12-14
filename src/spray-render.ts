import { passes } from './render-passes.ts'
import type { CameraMatrix } from './camera-matrix.ts'
import fragment from './glsl/spray.frag'
import vertex from './glsl/spray.vert'
import { sprayStride, type Sprays } from './sprays.ts'
import { createProgram, programUniformLocation } from './webgl.ts'

export function createSprayRenderer(gl: WebGL2RenderingContext) {
  const program = createProgram(gl, vertex, fragment)
  const uniform = (name: string) => programUniformLocation(gl, program, name)
  const vp = uniform('viewProjection'), projection = uniform('projection')
  const clock = uniform('time'), foam = uniform('foam')
  function batch() {
    const vao = gl.createVertexArray(), buffer = gl.createBuffer()
    gl.bindVertexArray(vao)
    for (let i = 0; i < 3; i++) {
      gl.enableVertexAttribArray(i)
      gl.vertexAttribDivisor(i, 1)
    }
    gl.bindVertexArray(null)
    let first = -1
    return (pool: Sprays['foam']) => {
      if (!pool.end) return
      gl.bindVertexArray(vao)
      if (first !== pool.first || pool.dirty < pool.end) {
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
        if (first < 0) gl.bufferData(gl.ARRAY_BUFFER, pool.data.byteLength, gl.DYNAMIC_DRAW)
        if (first !== pool.first) {
          first = pool.first
          for (let i = 0; i < 3; i++) gl.vertexAttribPointer(i, 4, gl.FLOAT, false, sprayStride * 4, first * 4 + i * 16)
        }
        if (pool.dirty < pool.end) {
          gl.bufferSubData(gl.ARRAY_BUFFER, pool.dirty * 4, pool.data, pool.dirty, pool.end - pool.dirty)
          pool.dirty = pool.end
        }
      }
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, (pool.end - pool.first) / sprayStride)
    }
  }
  const drawFoam = batch(), drawBubbles = batch()
  return (camera: CameraMatrix, sprays: Sprays) => {
    if (!sprays.bubbles.end && !sprays.foam.end) return
    gl.useProgram(program)
    gl.uniformMatrix4fv(vp, false, camera.viewProjection)
    gl.uniform2f(projection, camera.focalLength * gl.drawingBufferHeight / gl.drawingBufferWidth, camera.focalLength)
    gl.uniform1f(clock, sprays.time)
    if (passes.foam && sprays.foam.end) {
      gl.uniform1i(foam, 1)
      drawFoam(sprays.foam)
    }
    if (passes.bubbles && sprays.bubbles.end) {
      gl.uniform1i(foam, 0)
      gl.enable(gl.BLEND)
      gl.depthMask(false)
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      drawBubbles(sprays.bubbles)
      gl.depthMask(true)
      gl.disable(gl.BLEND)
    }
  }
}
