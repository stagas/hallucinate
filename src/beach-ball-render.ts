import { ballRadius, ballStarts, type VisibleBall } from './beach-balls.ts'
import { boundsInFrustum, type CameraMatrix } from './camera-matrix.ts'
import fragment from './glsl/beach-ball.frag'
import vertex from './glsl/beach-ball.vert'
import type { Vec3 } from './types.ts'
import { createProgram, programUniformLocation } from './webgl.ts'

export function createBallRenderer(gl: WebGL2RenderingContext) {
  const program = createProgram(gl, vertex, fragment)
  const uniform = (name: string) => programUniformLocation(gl, program, name)
  const vp = uniform('viewProjection'), viewer = uniform('eye')
  const locations = uniform('centres[0]'), rotations = uniform('spins[0]')
  const centres = new Float32Array(4 * ballStarts.length), spins = new Float32Array(centres.length)
  const vao = gl.createVertexArray()
  const columns = 40, rows = 20, vertices = [], indices = []
  // Duplicate the last meridian so panel coordinates interpolate across
  // triangles without a per-fragment atan or a seam across the last panel.
  for (let j = 0; j <= rows; j++) {
    const pitch = j * Math.PI / rows
    for (let i = 0; i <= columns; i++) {
      const yaw = i * 2 * Math.PI / columns
      vertices.push(Math.cos(yaw) * Math.sin(pitch), Math.cos(pitch), Math.sin(yaw) * Math.sin(pitch), i * 8 / columns)
      if (j === rows || i === columns) continue
      const a = i + j * (columns + 1), b = a + columns + 1
      if (j) indices.push(a, a + 1, b)
      if (j < rows - 1) indices.push(b, a + 1, b + 1)
    }
  }
  gl.bindVertexArray(vao)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW)
  gl.bindVertexArray(null)
  gl.useProgram(program)
  gl.uniform1f(uniform('radius'), ballRadius)
  const count = indices.length

  return (camera: CameraMatrix, eye: Vec3, balls: readonly VisibleBall[]) => {
    let n = 0
    const r = ballRadius
    for (let i = 0; i < balls.length; i++) {
      const { position, rotation } = balls[i]
      const [x, y, z] = position
      if (!boundsInFrustum(camera.frustum, x - r, y - r, z - r, x + r, y + r, z + r)) continue
      centres.set(position, 4 * n)
      centres[4 * n + 3] = i
      spins.set(rotation, 4 * n)
      n++
    }
    if (!n) return
    gl.useProgram(program)
    gl.uniformMatrix4fv(vp, false, camera.viewProjection)
    gl.uniform3fv(viewer, eye)
    gl.uniform4fv(locations, centres)
    gl.uniform4fv(rotations, spins)
    gl.bindVertexArray(vao)
    gl.enable(gl.CULL_FACE)
    gl.drawElementsInstanced(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0, n)
    gl.disable(gl.CULL_FACE)
  }
}
