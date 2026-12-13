import type { CharacterBoxGeometry } from './types.ts'
import { indexVertexStream } from './vertex-indices.ts'

export type CityBufferUpload = (buffer: WebGLBuffer, data: Float32Array | Uint32Array | Uint16Array) => void

export function setupVertexArray(
  options: {
    array: WebGLVertexArrayObject
    buffer: WebGLBuffer
    data?: AllowSharedBufferSource | number
    gl: WebGL2RenderingContext
    stride: number
    vertexOffset?: number
    normalOffset?: number
    facadeWeatherOffset?: number
    skylineFacadeOffset?: number
    normalizedColor?: boolean
    usage: number
  }
) {
  const gl = options.gl
  const offset = options.vertexOffset ?? 0

  gl.bindVertexArray(options.array)
  gl.bindBuffer(gl.ARRAY_BUFFER, options.buffer)
  if (typeof options.data === 'number') {
    gl.bufferData(gl.ARRAY_BUFFER, options.data, options.usage)
  } else if (options.data !== undefined) {
    gl.bufferData(gl.ARRAY_BUFFER, options.data, options.usage)
  }
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, options.stride, offset)
  const colorOffset = 3 * Float32Array.BYTES_PER_ELEMENT
  const afterColor = colorOffset + (options.normalizedColor ? 4 : 3 * Float32Array.BYTES_PER_ELEMENT)
  gl.enableVertexAttribArray(1)
  gl.vertexAttribPointer(1, 3, options.normalizedColor ? gl.UNSIGNED_BYTE : gl.FLOAT, !!options.normalizedColor, options.stride, offset + colorOffset)
  gl.enableVertexAttribArray(2)
  gl.vertexAttribPointer(2, 1, gl.FLOAT, false, options.stride, offset + afterColor)
  gl.enableVertexAttribArray(3)
  gl.vertexAttribPointer(3, 1, gl.FLOAT, false, options.stride, offset + afterColor + Float32Array.BYTES_PER_ELEMENT)
  gl.enableVertexAttribArray(4)
  gl.vertexAttribPointer(4, 2, gl.FLOAT, false, options.stride, offset + afterColor + 2 * Float32Array.BYTES_PER_ELEMENT)
  gl.enableVertexAttribArray(5)
  gl.vertexAttribPointer(5, 1, gl.FLOAT, false, options.stride, offset + afterColor + 4 * Float32Array.BYTES_PER_ELEMENT)
  if (options.normalOffset !== undefined) {
    gl.enableVertexAttribArray(6)
    gl.vertexAttribPointer(6, 3, gl.FLOAT, false, options.stride, offset + options.normalOffset)
  }
  if (options.facadeWeatherOffset !== undefined) {
    gl.enableVertexAttribArray(8)
    gl.vertexAttribPointer(8, 4, gl.SHORT, false, options.stride, offset + options.facadeWeatherOffset)
  }
  gl.bindVertexArray(null)
}

export function createCharacterBoxIndices({ data, count }: CharacterBoxGeometry) {
  const indices = new Uint16Array(count * 2)
  // Color needs each face's shade. Depth can share the eight corners across faces.
  indexVertexStream(data, 4, indices.subarray(0, count))
  indexVertexStream(data, 4, indices.subarray(count), [0, 1, 2])
  return indices
}

export function setupCharacterBoxArray(
  options: {
    array: WebGLVertexArrayObject
    geometry?: CharacterBoxGeometry
    geometryBuffer: WebGLBuffer
    indexBuffer: WebGLBuffer
    gl: WebGL2RenderingContext
    instanceBuffer: WebGLBuffer
    instanceStride: number
  }
) {
  const gl = options.gl

  gl.bindVertexArray(options.array)
  gl.bindBuffer(gl.ARRAY_BUFFER, options.geometryBuffer)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, options.indexBuffer)
  if (options.geometry) {
    gl.bufferData(gl.ARRAY_BUFFER, options.geometry.data, gl.STATIC_DRAW)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, createCharacterBoxIndices(options.geometry), gl.STATIC_DRAW)
  }
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 4 * Float32Array.BYTES_PER_ELEMENT, 0)
  gl.enableVertexAttribArray(1)
  gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 4 * Float32Array.BYTES_PER_ELEMENT, 3 * Float32Array.BYTES_PER_ELEMENT)
  bindCharacterBoxInstances(gl, options.instanceBuffer, options.instanceStride)
  gl.bindVertexArray(null)
}

export function bindCharacterBoxInstances(gl: WebGL2RenderingContext, buffer: WebGLBuffer, stride: number, first = 0, setup = true) {
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  const offset = first * stride

  for (let i = 0; i < 5; i++) {
    const location = 2 + i

    if (setup) gl.enableVertexAttribArray(location)
    gl.vertexAttribPointer(location, 3, gl.FLOAT, false, stride, offset + i * 3 * Float32Array.BYTES_PER_ELEMENT)
    if (setup) gl.vertexAttribDivisor(location, 1)
  }

  if (setup) gl.enableVertexAttribArray(7)
  gl.vertexAttribPointer(7, 1, gl.FLOAT, false, stride, offset + 15 * Float32Array.BYTES_PER_ELEMENT)
  if (setup) gl.vertexAttribDivisor(7, 1)
  if (setup) gl.enableVertexAttribArray(8)
  gl.vertexAttribPointer(8, 1, gl.FLOAT, false, stride, offset + 16 * Float32Array.BYTES_PER_ELEMENT)
  if (setup) gl.vertexAttribDivisor(8, 1)
}
