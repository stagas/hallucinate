import fragment from './glsl/trip.frag'
import { backdropVertex } from './marquee.ts'
import type { Player } from './types.ts'
import { createWashroomTrip } from './washroom-actions.ts'
import { createProgram, programUniformLocation } from './webgl.ts'

export function createTripRenderer(gl: WebGL2RenderingContext, signal: AbortSignal) {
  const update = createWashroomTrip()
  let scene: WebGLTexture | null = null, history: WebGLTexture | null = null
  let width = 0, height = 0, last = 0
  let program: WebGLProgram | undefined

  function release() {
    gl.deleteTexture(scene)
    gl.deleteTexture(history)
    scene = history = null
  }
  signal.addEventListener('abort', release, { once: true })

  function texture() {
    const image = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, image)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return image
  }

  return (player: Player, time: number, disabled: boolean) => {
    const trip = update(player, time)
    if (!trip || disabled) {
      if (scene) release()
      return
    }

    program ??= createProgram(gl, backdropVertex, fragment)
    const trails = trip.kind === 0
    if (width !== gl.drawingBufferWidth || height !== gl.drawingBufferHeight || trails !== !!history) {
      release()
      width = gl.drawingBufferWidth
      height = gl.drawingBufferHeight
    }
    gl.activeTexture(gl.TEXTURE0)
    if (!scene) {
      scene = texture()
      if (trails) history = texture()
      last = time
    }
    gl.bindTexture(gl.TEXTURE_2D, scene)
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, width, height)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, history ?? scene)
    gl.useProgram(program)
    gl.uniform1i(programUniformLocation(gl, program, 'history'), 1)
    gl.uniform1i(programUniformLocation(gl, program, 'kind'), trip.kind)
    gl.uniform1f(programUniformLocation(gl, program, 'age'), trip.age)
    gl.uniform1f(programUniformLocation(gl, program, 'strength'), trip.strength)
    gl.uniform1f(programUniformLocation(gl, program, 'delta'), time - last)
    last = time
    gl.bindVertexArray(null)
    gl.disable(gl.DEPTH_TEST)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.enable(gl.DEPTH_TEST)
    // Only the long exposure carries the finished image into the next frame.
    if (history) gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, width, height)
    gl.activeTexture(gl.TEXTURE0)
  }
}
