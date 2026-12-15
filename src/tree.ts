import { placed, preview } from './layout.ts'
import { boundsInFrustum, type CameraMatrix } from './camera-matrix.ts'
import fragment from './glsl/tree.frag'
import vertex from './glsl/tree.vert'
import { seededRandom } from './math.ts'
import type { growTree } from './tree-geometry.ts'
import { tree, uplights } from './tree-site.ts'
import { anchors } from './tree-swing.ts'
import { createProgram, programUniformLocation } from './webgl.ts'

// Paint a compound spray once. The texture follows the bend of each twig
// and is visible from both sides of the crown.
function leaves() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 512
  const ctx = canvas.getContext('2d')!
  const random = seededRandom(829)
  function leaf(x: number, y: number, angle: number) {
    const size = 48 + random() * 34
    const width = size * (.18 + random() * .13)
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(angle)
    const value = 100 + random() * 140
    for (const side of [-1, 1]) {
      ctx.beginPath()
      ctx.moveTo(0, 0)
      for (let j = 1; j <= 20; j++) {
        const t = j / 20
        const reach = Math.sin(Math.PI * t) * width * (j % 2 ? 1 : .86) * (1.12 - .26 * t)
        ctx.lineTo(size * t, reach * side + 5 * t * t)
      }
      ctx.quadraticCurveTo(size * .5, 0, 0, 0)
      ctx.fillStyle = 'rgb(' + (value * (side === 1 ? .7 : 1)) + ',0,0)'
      ctx.fill()
    }
    ctx.lineWidth = 1.5
    ctx.strokeStyle = 'rgba(255,0,0,.7)'
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.quadraticCurveTo(size * .5, 0, size, 5)
    ctx.stroke()
    ctx.restore()
  }
  ctx.strokeStyle = '#650000'
  function twig(x: number, y: number, dx: number, dy: number, n: number) {
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + dx, y + dy)
    ctx.stroke()
    for (let i = 1; i <= n; i++) {
      const t = i / n
      leaf(x + dx * t, y + dy * t, Math.atan2(dy, dx) + (i === n ? 0 : (i % 2 ? -1 : 1) * (.48 + random() * .82)))
    }
  }
  twig(256, 0, 0, 438, 13)
  for (let i = 0; i < 12; i++) {
    const t = i / 12
    twig(256, 25 + t * 384, (i % 2 ? -1 : 1) * (151 + random() * 35) * (1 - .55 * t * t), 71 + random() * 30, 10)
  }
  return canvas
}

export function treeUniforms(gl: WebGL2RenderingContext, program: WebGLProgram, site = placed.tree) {
  gl.uniform1f(programUniformLocation(gl, program, 'treeScale'), tree.scale)
  gl.uniform2f(programUniformLocation(gl, program, 'treeOrigin'), site.x, site.z)
  gl.uniform2fv(programUniformLocation(gl, program, 'uplights'), uplights.flatMap(([x, z]) =>
    [tree.scale * (site.c * x + site.s * z), tree.scale * (site.c * z - site.s * x)]))
}

export function createTree(gl: WebGL2RenderingContext, signal: AbortSignal) {
  const worker = new Worker(new URL('./tree-worker.ts', import.meta.url), { type: 'module' })
  const mesh = new Promise<ReturnType<typeof growTree>>((resolve, reject) => {
    worker.onmessage = event => resolve(event.data)
    worker.onerror = event => reject(new Error(event.message))
    signal.addEventListener('abort', () => worker.terminate(), { once: true })
  }).finally(() => worker.terminate())
  const program = createProgram(gl, vertex, fragment)
  gl.useProgram(program)
  const matrix = programUniformLocation(gl, program, 'viewProjection')
  treeUniforms(gl, program)
  const rotation = programUniformLocation(gl, program, 'swingRotation')
  gl.uniform3fv(programUniformLocation(gl, program, 'swingPivot'), anchors.flatMap(a => [a.x, a.pivot, a.z]))
  gl.uniform2fv(programUniformLocation(gl, program, 'swingForward'), anchors.flatMap(a => [a.sin, a.cos]))
  const rotations = new Float32Array(anchors.length * 2)
  gl.uniform1i(programUniformLocation(gl, program, 'foliage'), 1)
  const blades = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, blades)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, leaves())
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.generateMipmap(gl.TEXTURE_2D)
  const array = gl.createVertexArray()
  const ready = mesh.then(({ vertices, indices }) => {
    gl.bindVertexArray(array)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW)
    for (const [index, size, offset] of [[0, 3, 0], [1, 3, 3], [2, 4, 6]]) {
      gl.enableVertexAttribArray(index)
      gl.vertexAttribPointer(index, size, gl.FLOAT, false, 40, offset * 4)
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW)
    gl.bindVertexArray(null)
    const count = indices.length
    const moved = new Float32Array(16)
    return (camera: CameraMatrix, swings: readonly { angle: number }[]) => {
      const { x, z, turn } = preview.tree
      const r = 18 * tree.scale
      if (!boundsInFrustum(camera.frustum, x - r, 0, z - r, x + r, 22 * tree.scale, z + r)) return
      gl.useProgram(program)
      for (let i = 0; i < swings.length; i++) {
        rotations[i * 2] = Math.cos(swings[i].angle)
        rotations[i * 2 + 1] = Math.sin(swings[i].angle)
      }
      gl.uniform2fv(rotation, rotations)
      // Leaves, lamps and moving swings share a world-space mesh. Compose
      // the draft transform once per draw without regenerating the tree.
      const vp = camera.viewProjection
      if (preview.tree !== placed.tree) {
        const c = Math.cos(turn - tree.yaw), s = Math.sin(turn - tree.yaw)
        for (let i = 0; i < 4; i++) {
          moved[i] = vp[i] * c - vp[i + 8] * s
          moved[i + 4] = vp[i + 4]
          moved[i + 8] = vp[i] * s + vp[i + 8] * c
          moved[i + 12] = vp[i + 12] + vp[i] * x + vp[i + 8] * z - moved[i] * tree.x - moved[i + 8] * tree.z
        }
      }
      gl.uniformMatrix4fv(matrix, false, preview.tree === placed.tree ? vp : moved)
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, blades)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindVertexArray(array)
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0)
    }
  })
  return ready
}
