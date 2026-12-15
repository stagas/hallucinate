import fragment from './glsl/stars.frag'
import vertex from './glsl/stars.vert'
import { dot, normalize, scale, seededRandom, smoothstep, subtract } from './math.ts'
import type { Vec3 } from './types.ts'
import { createProgram, programUniformLocation } from './webgl.ts'

// Tilt the Milky Way across the gap above the open-air stage.
export const galacticPole = normalize([.44, -.79, .40])
const colors = [
  [.50, .72, 1], [.38, .95, 1], [.77, .57, 1], [1, .49, .72],
  [1, .77, .42], [1, .92, .78], [.85, .94, 1], [.72, .82, 1]
]
const count = 6000

export function createStars(gl: WebGL2RenderingContext) {
  const random = seededRandom(24233)
  const data = new Float32Array(count * 7)
  for (let i = 0; i < count; i++) {
    // Uniform solid angle over the upper hemisphere, plus fine dust along the galactic plane.
    const dust = i >= 4200
    const longitude = random() * Math.PI * 2
    const y = random()
    const r = Math.sqrt(1 - y * y)
    let ray: Vec3 = [r * Math.cos(longitude), y, r * Math.sin(longitude)]
    if (dust) {
      const offset = dot(ray, galacticPole) * (.97 - random() * .11)
      ray = normalize(subtract(ray, scale(galacticPole, offset)))
      if (ray[1] < 0) ray = scale(ray, -1)
    }
    const fade = smoothstep(.015, .18, ray[1])
    const brightness = dust ? random() * .24 : random() ** 4
    const [red, green, blue] = colors[Math.floor(random() * colors.length)]
    const strength = fade * (dust ? .28 : .42 + .65 * random())
    data.set([ray[0], ray[1], ray[2], brightness, red * strength, green * strength, blue * strength], i * 7)
  }
  const program = createProgram(gl, vertex, fragment)
  const matrix = programUniformLocation(gl, program, 'viewProjection')
  const clock = programUniformLocation(gl, program, 'time')
  const ratio = programUniformLocation(gl, program, 'pixelRatio')
  const array = gl.createVertexArray()
  gl.bindVertexArray(array)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 28, 0)
  gl.enableVertexAttribArray(1)
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 28, 16)

  return (viewProjection: Float32Array, time: number) => {
    gl.useProgram(program)
    gl.uniformMatrix4fv(matrix, false, viewProjection)
    gl.uniform1f(clock, time)
    gl.uniform1f(ratio, Math.max(.85, gl.drawingBufferHeight / innerHeight))
    gl.bindVertexArray(array)
    gl.enable(gl.BLEND)
    gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE)
    gl.drawArrays(gl.POINTS, 0, count)
    gl.disable(gl.BLEND)
  }
}
