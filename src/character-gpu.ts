import { boundsInFrustum, type Frustum } from './camera-matrix.ts'
import type { HairRenderMesh, MeshBounds } from './types.ts'
export type NumberBufferCache = { capacity?: number; underusedSince?: number; data: Float32Array }

export function uploadFloatBuffer(
  gl: WebGL2RenderingContext,
  buffer: WebGLBuffer,
  data: Float32Array,
  cache?: NumberBufferCache,
  length = data.length,
  retained?: readonly number[]
) {
  const bytes = length * Float32Array.BYTES_PER_ELEMENT
  if (length && !retained?.length) {
    // Replace a full frame's store while previous draws can still read the old one.
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW, 0, length)
    if (cache) {
      cache.capacity = bytes
      cache.underusedSince = undefined
    }
    return
  }
  if (!bytes && !cache) return

  const capacity = cache?.capacity ?? 0
  let resize = !cache || capacity < bytes
  if (cache) {
    if (capacity >= 64 * 1024 && bytes <= capacity / 4) {
      const now = performance.now()
      cache.underusedSince ??= now
      resize ||= now - cache.underusedSince >= 5_000
    } else cache.underusedSince = undefined
  }
  if (!bytes && !resize) return

  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  if (resize) {
    // Leave room for another dancer entering view before replacing the entire surface buffer.
    const newCapacity = retained && bytes > capacity ? Math.ceil(bytes * 1.125 / 65536) * 65536 : bytes
    gl.bufferData(gl.ARRAY_BUFFER, newCapacity, gl.DYNAMIC_DRAW)
    if (cache) {
      cache.capacity = newCapacity
      cache.underusedSince = undefined
    }
  }
  if (!resize && retained?.length) {
    // Upload through small unchanged gaps to bound the number of WebGL calls in a mixed crowd.
    let minGap = 2048
    if (retained.length > 32) {
      let gaps: number
      do {
        gaps = 0
        for (let i = 0; i < retained.length; i += 2) if (retained[i + 1] - retained[i] >= minGap) gaps++
        if (gaps > 16) minGap *= 2
      } while (gaps > 16)
    }
    let start = 0
    for (let i = 0; i < retained.length; i += 2) {
      const from = retained[i], to = retained[i + 1]
      if (to - from < minGap && from !== 0 && to !== length) continue
      if (from > start) gl.bufferSubData(gl.ARRAY_BUFFER, start * Float32Array.BYTES_PER_ELEMENT, data, start, from - start)
      start = to
    }
    if (start < length) gl.bufferSubData(gl.ARRAY_BUFFER, start * Float32Array.BYTES_PER_ELEMENT, data, start, length - start)
  } else if (length) gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, length)
}

export function drawCharacterBoxes(gl: WebGL2RenderingContext, array: WebGLVertexArrayObject, vertices: number, count: number, offset: number) {
  gl.bindVertexArray(array)
  gl.drawElementsInstanced(gl.TRIANGLES, vertices, gl.UNSIGNED_SHORT, offset, count)
}

export function drawHairInstances(gl: WebGL2RenderingContext, mesh: HairRenderMesh, count: number, first = 0) {
  gl.bindVertexArray(mesh.array)
  if (mesh.first !== first) {
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.instanceBuffer)
    for (let i = 0; i < 6; i++) gl.vertexAttribPointer(i < 5 ? i + 1 : 7, 3, gl.FLOAT, false, 72, first * 72 + i * 12)
    mesh.first = first
  }
  if (mesh.indexBuffer) gl.drawElementsInstanced(gl.TRIANGLES, mesh.count, gl.UNSIGNED_INT, 0, count)
  else gl.drawArraysInstanced(gl.TRIANGLES, 0, mesh.count, count)
}

const hairOcclusionBounds: MeshBounds = { min: [0, 0, 0], max: [0, 0, 0] }

function hairBatchHidden(mesh: HairRenderMesh, first: number, hiddenByWall: (bounds: MeshBounds) => boolean) {
  const { shadowBounds, instanceCount } = mesh
  if (shadowBounds.length < instanceCount * 6) return false
  const { min, max } = hairOcclusionBounds
  for (let at = first * 6; at < instanceCount * 6; at += 6) {
    for (let axis = 0; axis < 3; axis++) {
      min[axis] = shadowBounds[at + axis] - 0.02
      max[axis] = shadowBounds[at + axis + 3] + 0.02
    }
    if (!hiddenByWall(hairOcclusionBounds)) return false
  }
  return true
}

export function drawCharacterHair(
  gl: WebGL2RenderingContext,
  meshes: HairRenderMesh[],
  frustum?: Frustum,
  skipFirstOf?: HairRenderMesh,
  hiddenByWall?: (bounds: MeshBounds) => boolean
) {
  for (const mesh of meshes) {
    // The local avatar is always the first instance of its hairstyle.
    let first = mesh === skipFirstOf ? 1 : 0
    if (mesh.instanceCount <= first) continue
    if (!frustum) {
      if (hiddenByWall && hairBatchHidden(mesh, first, hiddenByWall)) continue
      drawHairInstances(gl, mesh, mesh.instanceCount - first, first)
      continue
    }
    const bounds = mesh.shadowBounds
    for (let i = first; i <= mesh.instanceCount; i++) {
      const at = i * 6
      if (
        i < mesh.instanceCount && boundsInFrustum(frustum, bounds[at], bounds[at + 1], bounds[at + 2], bounds[at + 3], bounds[at + 4], bounds[at + 5])
      ) continue
      if (i > first) {
        gl.bindVertexArray(mesh.shadowArray)
        if (mesh.shadowFirst !== first) {
          gl.bindBuffer(gl.ARRAY_BUFFER, mesh.instanceBuffer)
          for (let location = 1; location <= 4; location++) gl.vertexAttribPointer(location, 3, gl.FLOAT, false, 72, first * 72 + (location - 1) * 12)
          mesh.shadowFirst = first
        }
        gl.drawElementsInstanced(gl.TRIANGLES, mesh.count, gl.UNSIGNED_INT, 0, i - first)
      }
      first = i + 1
    }
  }
}
