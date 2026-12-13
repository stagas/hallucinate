import { hall } from './berghain.ts'
import { addBox, addQuad } from './geometry.ts'
import fragment from './glsl/berghain-doors.frag'
import vertex from './glsl/berghain-doors.vert'
import { doorwayZ, hingeInset, leafThickness, leafWidth } from './swing-doors.ts'
import type { Vec3, Vertex } from './types.ts'
import { createProgram, programUniformLocation } from './webgl.ts'

export function createBerghainDoors(gl: WebGL2RenderingContext) {
  const program = createProgram(gl, vertex, fragment)
  const projection = programUniformLocation(gl, program, 'viewProjection')
  const hinge = programUniformLocation(gl, program, 'hinge')
  const right = programUniformLocation(gl, program, 'hallRight')
  const swing = programUniformLocation(gl, program, 'swing')
  const light = programUniformLocation(gl, program, 'light')
  const glow = programUniformLocation(gl, program, 'glow')
  const buffer = gl.createBuffer(), array = gl.createVertexArray()
  gl.bindVertexArray(array)
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  for (const [slot, offset] of [[0, 0], [1, 12]]) {
    gl.enableVertexAttribArray(slot)
    gl.vertexAttribPointer(slot, 3, gl.FLOAT, false, 24, offset)
  }
  gl.bindVertexArray(null)
  const center = hall.door[0], half = hall.doorWidth / 2
  const height = hall.doorHeight, width = leafWidth(hall.doorWidth, 2)
  const metal: Vec3 = [.20, .21, .23], trim: Vec3 = [.45, .46, .49]
  const vertices: Vertex[] = []
  addBox(vertices, width / 2, height / 2, 0, width, height - 0.06, leafThickness, metal, 0)
  addBox(vertices, width - 0.10, height / 2, 0, 0.045, 0.32, 0.16, trim, 0)
  const count = vertices.length
  addBox(vertices, 0, 3.59, 0.49, 0.64, 0.22, 0.36, trim, 0)
  addBox(vertices, 0, 3.48, 0.57, 0.52, 0.07, 0.27, [0.95, 0.97, 1], 0)
  const fixtureCount = vertices.length - count
  const edge = half + .1, depth = doorwayZ - leafThickness / 2 - .06
  addQuad(vertices, [-edge, -.1, depth], [edge, -.1, depth], [edge, height + .1, depth], [-edge, height + .1, depth], [0, 0, 0], 0)
  const glowFirst = vertices.length
  vertices.push([0, 3.48, 0.72, 0.95, 0.97, 1, 0, 0, 0, 0, 0])
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices.flatMap(v => v.slice(0, 6))), gl.STATIC_DRAW)
  return (matrix: Float32Array, turns: number[], eye: Vec3, night: number, backdrop: boolean) => {
    gl.useProgram(program)
    gl.uniformMatrix4fv(projection, false, matrix)
    gl.uniform2f(right, hall.normal[1], -hall.normal[0])
    gl.uniform1f(light, 0.85 - 0.15 * night)
    gl.uniform1f(glow, 0)
    gl.bindVertexArray(array)
    for (const [index, turn] of turns.entries()) {
      const side = index * 2 - 1
      gl.uniform3fv(hinge, hall.point(center + side * (half - hingeInset), 0, doorwayZ))
      gl.uniform2f(swing, Math.cos(turn), Math.sin(turn))
      gl.drawArrays(gl.TRIANGLES, 0, count)
    }
    gl.uniform3fv(hinge, hall.point(center, 0, 0))
    gl.uniform2f(swing, 1, 0)
    gl.uniform1f(light, 0.72 + 0.28 * night)
    gl.drawArrays(gl.TRIANGLES, count, fixtureCount + (backdrop ? 6 : 0))
    if (night > 0 && eye[2] > 0.65) {
      gl.uniform1f(glow, night)
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE)
      gl.depthMask(false)
      gl.drawArrays(gl.POINTS, glowFirst, 1)
      gl.depthMask(true)
      gl.disable(gl.BLEND)
    }
  }
}
