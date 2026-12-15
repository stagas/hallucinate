import { preview } from './layout.ts'
import meshUrl from './assets/buddha.json.gz?url'
import textureUrl from './assets/buddha.webp?url'
import { readBinaryResponse } from './binary-response.ts'
import { buddha } from './buddha.ts'
import { boundsInFrustum, type CameraMatrix } from './camera-matrix.ts'
import fragment from './glsl/buddha.frag'
import vertex from './glsl/buddha.vert'
import { createProgram, programUniformLocation } from './webgl.ts'

async function loadMesh(signal: AbortSignal) {
  const response = await fetch(meshUrl, { signal })
  if (!response.ok) throw new Error(`Buddha mesh download failed: ${response.status}`)
  const bytes = await readBinaryResponse(response)
  const { vertices, indices } = JSON.parse(new TextDecoder().decode(bytes))
  return { vertices: new Int16Array(vertices), indices: new Uint16Array(indices) }
}

export async function createBuddha(gl: WebGL2RenderingContext, signal: AbortSignal) {
  const image = new Image()
  image.src = textureUrl
  const mesh = loadMesh(signal)
  const program = createProgram(gl, vertex, fragment)
  const vp = programUniformLocation(gl, program, 'viewProjection')
  const { height, radius } = buddha
  gl.useProgram(program)
  const frame = programUniformLocation(gl, program, 'frame')
  gl.uniform1f(programUniformLocation(gl, program, 'height'), height)
  const [{ vertices, indices }] = await Promise.all([mesh, image.decode()])
  signal.throwIfAborted()

  const array = gl.createVertexArray()
  gl.bindVertexArray(array)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW)
  for (let i = 0; i < 3; i++) {
    gl.enableVertexAttribArray(i)
    gl.vertexAttribPointer(i, i === 2 ? 2 : 3, gl.SHORT, true, 16, i * 6)
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW)
  gl.bindVertexArray(null)
  const count = indices.length
  const texture = gl.createTexture()
  gl.activeTexture(gl.TEXTURE0)
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
  gl.generateMipmap(gl.TEXTURE_2D)

  return ({ viewProjection, frustum }: CameraMatrix) => {
    const { x, z, c, s } = preview.statue
    if (!boundsInFrustum(frustum, x - radius, 0, z - radius, x + radius, height, z + radius)) return
    gl.useProgram(program)
    gl.uniform4f(frame, x, z, c, s)
    gl.uniformMatrix4fv(vp, false, viewProjection)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.bindVertexArray(array)
    gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0)
  }
}
