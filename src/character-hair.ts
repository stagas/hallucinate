import { boundsInFrustum, type Frustum } from './camera-matrix.ts'
import { uploadFloatBuffer } from './character-gpu.ts'
import type { HairMesh, HairRenderMesh, Vec3 } from './types.ts'
import { indexVertexStream } from './vertex-indices.ts'
import { scheduleGpuUpload, trackStartupUpload, uploadStaticBuffer } from './webgl.ts'

export type HairRenderSource = HairMesh & { indices?: Uint16Array | Uint32Array }

function createHairArrays(context: WebGL2RenderingContext, mesh: HairRenderSource): HairRenderMesh {
  const array = context.createVertexArray()
  const shadowArray = context.createVertexArray()
  const vertexBuffer = context.createBuffer()
  const instanceBuffer = context.createBuffer()
  const shadowIndexBuffer = context.createBuffer()

  if (!array || !shadowArray || !vertexBuffer || !instanceBuffer || !shadowIndexBuffer) {
    context.deleteVertexArray(array)
    context.deleteVertexArray(shadowArray)
    context.deleteBuffer(vertexBuffer)
    context.deleteBuffer(instanceBuffer)
    context.deleteBuffer(shadowIndexBuffer)
    throw new Error('Failed to create hair render mesh')
  }

  context.bindVertexArray(array)
  context.bindBuffer(context.ARRAY_BUFFER, vertexBuffer)
  context.enableVertexAttribArray(6)
  context.vertexAttribPointer(6, 4, context.FLOAT, false, 0, mesh.localTriangles.byteLength)
  context.enableVertexAttribArray(0)
  context.vertexAttribPointer(0, 3, context.FLOAT, false, 0, 0)
  const indexBuffer = mesh.indices ? shadowIndexBuffer : undefined
  if (indexBuffer) context.bindBuffer(context.ELEMENT_ARRAY_BUFFER, indexBuffer)

  context.bindBuffer(context.ARRAY_BUFFER, instanceBuffer)

  for (let i = 0; i < 5; i++) {
    const location = i + 1

    context.enableVertexAttribArray(location)
    context.vertexAttribPointer(location, 3, context.FLOAT, false, 18 * Float32Array.BYTES_PER_ELEMENT, i * 3 * Float32Array.BYTES_PER_ELEMENT)
    context.vertexAttribDivisor(location, 1)
  }

  context.enableVertexAttribArray(7)
  context.vertexAttribPointer(7, 3, context.FLOAT, false, 18 * Float32Array.BYTES_PER_ELEMENT, 5 * 3 * Float32Array.BYTES_PER_ELEMENT)
  context.vertexAttribDivisor(7, 1)

  context.bindVertexArray(shadowArray)
  context.bindBuffer(context.ELEMENT_ARRAY_BUFFER, shadowIndexBuffer)
  context.bindBuffer(context.ARRAY_BUFFER, vertexBuffer)
  context.enableVertexAttribArray(0)
  context.vertexAttribPointer(0, 3, context.FLOAT, false, 0, 0)
  context.bindBuffer(context.ARRAY_BUFFER, instanceBuffer)
  for (let location = 1; location <= 4; location++) {
    context.enableVertexAttribArray(location)
    context.vertexAttribDivisor(location, 1)
    context.vertexAttribPointer(location, 3, context.FLOAT, false, 72, (location - 1) * 12)
  }
  context.bindVertexArray(null)
  const localExtent: Vec3 = [0, 0, 0]
  for (let i = 0; i < mesh.localTriangles.length; i += 3) {
    for (let axis = 0; axis < 3; axis++) localExtent[axis] = Math.max(localExtent[axis], Math.abs(mesh.localTriangles[i + axis]))
  }
  return {
    array,
    first: 0,
    surfaceOffset: mesh.localTriangles.byteLength,
    shadowArray,
    shadowIndexBuffer,
    shadowFirst: 0,
    localExtent,
    shadowBounds: new Float32Array(0),
    vertexBuffer,
    instanceBuffer,
    indexBuffer,
    indexType: mesh.indices instanceof Uint16Array ? context.UNSIGNED_SHORT : context.UNSIGNED_INT,
    count: mesh.indices?.length ?? mesh.localTriangles.length / 3,
    instanceCount: 0,
    instances: { capacity: undefined, underusedSince: undefined, data: new Float32Array(0), length: 0, dirtyStart: Infinity, dirtyEnd: 0 }
  }
}

function hairShadowIndices(mesh: HairRenderSource) {
  if (mesh.indices) return mesh.indices
  // Strand shading can split a vertex for color. Only its position enters the depth shader.
  const indices = new Uint32Array(mesh.localTriangles.length / 3)
  indexVertexStream(mesh.localTriangles, 3, indices)
  return indices
}

function hairVertexData(mesh: HairRenderSource) {
  const { localTriangles, crownShading } = mesh
  const length = localTriangles.length + crownShading.length
  if (
    localTriangles.buffer === crownShading.buffer
    && localTriangles.byteOffset + localTriangles.byteLength === crownShading.byteOffset
  ) {
    return new Float32Array(localTriangles.buffer, localTriangles.byteOffset, length)
  }
  const packed = new Float32Array(length)
  packed.set(localTriangles)
  packed.set(crownShading, localTriangles.length)
  return packed
}

function uploadHairBuffer(gl: WebGL2RenderingContext, buffer: WebGLBuffer, data: Float32Array | Uint16Array | Uint32Array) {
  gl.bindBuffer(gl.COPY_WRITE_BUFFER, buffer)
  gl.bufferData(gl.COPY_WRITE_BUFFER, data, gl.STATIC_DRAW)
  gl.bindBuffer(gl.COPY_WRITE_BUFFER, null)
}

export function createHairRenderMesh(gl: WebGL2RenderingContext, mesh: HairRenderSource) {
  const result = createHairArrays(gl, mesh)
  try {
    uploadHairBuffer(gl, result.vertexBuffer, hairVertexData(mesh))
    uploadHairBuffer(gl, result.shadowIndexBuffer, hairShadowIndices(mesh))
    return result
  } catch (error) {
    releaseHairRenderMesh(gl, result)
    throw error
  }
}

export async function uploadHairRenderMesh(gl: WebGL2RenderingContext, signal: AbortSignal, mesh: HairRenderSource) {
  signal.throwIfAborted()
  const chunkBytes = 512 * 1024
  const { indices } = mesh
  const bytes = mesh.localTriangles.byteLength + mesh.crownShading.byteLength + (indices?.byteLength ?? mesh.localTriangles.byteLength / 3)
  if (bytes <= chunkBytes) {
    const result = await trackStartupUpload(gl, bytes, scheduleGpuUpload(gl, signal, () => createHairRenderMesh(gl, mesh), 0, 'hair mesh'))
    if (signal.aborted) {
      releaseHairRenderMesh(gl, result)
      signal.throwIfAborted()
    }
    return result
  }
  const result = await scheduleGpuUpload(gl, signal, () => createHairArrays(gl, mesh), 0)
  try {
    // Wait for both transfers before publishing the mesh or releasing its buffers.
    const uploads = await Promise.allSettled([
      uploadStaticBuffer(gl, signal, result.vertexBuffer, hairVertexData(mesh), 0, chunkBytes),
      uploadStaticBuffer(gl, signal, result.shadowIndexBuffer, hairShadowIndices(mesh), 0, chunkBytes)
    ])
    for (const upload of uploads) if (upload.status === 'rejected') throw upload.reason
    signal.throwIfAborted()
    return result
  } catch (error) {
    releaseHairRenderMesh(gl, result)
    throw error
  }
}

export function releaseHairRenderMesh(gl: WebGL2RenderingContext, mesh: HairRenderMesh) {
  gl.deleteVertexArray(mesh.array)
  if (mesh.inspectionArray) gl.deleteVertexArray(mesh.inspectionArray)
  gl.deleteVertexArray(mesh.shadowArray)
  gl.deleteBuffer(mesh.vertexBuffer)
  gl.deleteBuffer(mesh.instanceBuffer)
  gl.deleteBuffer(mesh.shadowIndexBuffer)
}

export function createHairMeshSet(gl: WebGL2RenderingContext, signal: AbortSignal) {
  const sources = new Map<number, HairRenderSource>()
  const pending = new Map<number, Promise<void>>()
  const retryAt = new Map<number, number>()
  const byIndex = new Map<number, HairRenderMesh>()
  const meshes: HairRenderMesh[] = []

  function load(index: number) {
    const source = sources.get(index)
    if (!source) return pending.get(index)
    if (performance.now() < (retryAt.get(index) ?? 0)) return
    sources.delete(index)
    const upload = uploadHairRenderMesh(gl, signal, source).then(mesh => {
      byIndex.set(index, mesh)
      meshes.push(mesh)
      retryAt.delete(index)
    }).finally(() => pending.delete(index))
    pending.set(index, upload)
    void upload.catch(error => {
      if (!signal.aborted) {
        sources.set(index, source)
        retryAt.set(index, performance.now() + 1000)
        console.error(`[characters] Could not upload hair mesh ${index}`, error)
      }
    })
    return upload
  }

  return {
    meshes,
    load,
    get idle() {
      return !pending.size
    },
    prepare(supplied: HairRenderSource[]) {
      for (const mesh of supplied) sources.set(mesh.index, mesh)
      supplied.length = 0
    },
    async loadAll() {
      for (const index of sources.keys()) load(index)
      await Promise.all(pending.values())
    },
    forInstance(index: number) {
      const mesh = byIndex.get(index)
      if (!mesh && !pending.has(index)) load(index)
      return mesh
    },
    close() {
      sources.clear()
      retryAt.clear()
      byIndex.clear()
      for (const mesh of meshes) releaseHairRenderMesh(gl, mesh)
      meshes.length = 0
    }
  }
}

export type HairInstanceDraw = { mesh: HairRenderMesh; first: number }

// The whole avatar needs a wide culling margin for arms and legs, but hair
// is a rigid mesh. Project its local box through the actual head transform.
function hairRadius(data: Float32Array, axis: number, extent: Vec3) {
  return Math.abs(data[axis + 3]) * extent[0] + Math.abs(data[axis + 6]) * extent[1] + Math.abs(data[axis + 9]) * extent[2]
}

export function updateHairInstances(
  context: WebGL2RenderingContext,
  meshes: HairRenderMesh[],
  hairInstances: Float32Array,
  meshAt?: (index: number) => HairRenderMesh | undefined,
  activeMeshes?: HairRenderMesh[],
  inspectionSlots?: Map<number, HairInstanceDraw | undefined>,
  frustum?: Frustum
) {
  let ready = true
  if (activeMeshes) activeMeshes.length = 0
  for (const { instances } of meshes) {
    instances.length = 0
    instances.dirtyStart = Infinity
    instances.dirtyEnd = 0
  }
  // Neighbouring instances usually share a hairstyle; reuse the last lookup.
  let lastIndex = NaN
  let lastMesh: HairRenderMesh | undefined
  for (let i = 0, total = hairInstances.length; i < total; i += 19) {
    const meshIndex = hairInstances[i]
    let mesh: HairRenderMesh | undefined
    if (meshIndex === lastIndex) mesh = lastMesh
    else {
      mesh = meshAt ? meshAt(meshIndex) : meshes[meshIndex]
      lastIndex = meshIndex
      lastMesh = mesh
    }
    if (!mesh) {
      ready = false
      continue
    }
    if (frustum) {
      const x = hairInstances[i + 1], y = hairInstances[i + 2], z = hairInstances[i + 3]
      const dx = hairRadius(hairInstances, i + 1, mesh.localExtent)
      const dy = hairRadius(hairInstances, i + 2, mesh.localExtent)
      const dz = hairRadius(hairInstances, i + 3, mesh.localExtent)
      if (!boundsInFrustum(frustum, x - dx, y - dy, z - dz, x + dx, y + dy, z + dz)) continue
    }
    const instances = mesh.instances
    const offset = instances.length
    if (inspectionSlots?.has(i)) inspectionSlots.set(i, { mesh, first: offset / 18 })
    const length = offset + 18
    instances.length = length
    let data = instances.data
    if (length > data.length) {
      const grown = new Float32Array(Math.max(length, data.length * 2))
      grown.set(data)
      instances.data = data = grown
    }
    // The packed values include the head transform, both hair colors and scalp shading.
    let changed = false
    for (let j = 0, from = i + 1, to = offset; j < 18; j++, from++, to++) {
      const value = hairInstances[from]
      if (data[to] !== value) {
        data[to] = value
        changed = true
      }
    }
    if (changed) {
      if (offset < instances.dirtyStart) instances.dirtyStart = offset
      instances.dirtyEnd = length
    }
  }
  for (const mesh of meshes) {
    const { instances } = mesh
    const count = instances.length / 18
    const previous = mesh.instanceCount * 18
    mesh.instanceCount = count
    if (count) activeMeshes?.push(mesh)
    if (count && instances.length > previous) {
      instances.dirtyStart = Math.min(instances.dirtyStart, previous)
      instances.dirtyEnd = instances.length
    }
    if (count && !instances.dirtyEnd && instances.length === previous) continue
    if (count) {
      // Bounds only change with instance data, so refresh the dirty span unless the array was replaced.
      let first = Math.min(instances.dirtyStart, instances.length), last = instances.dirtyEnd
      if (mesh.shadowBounds.length < count * 6) {
        mesh.shadowBounds = new Float32Array(Math.max(count * 6, mesh.shadowBounds.length * 2))
        first = 0
        last = instances.length
      }
      const { shadowBounds, localExtent } = mesh
      const data = instances.data
      for (let i = first, out = first / 18 * 6; i < last; i += 18, out += 6) {
        for (let axis = 0; axis < 3; axis++) {
          const center = data[i + axis]
          const radius = hairRadius(data, i + axis, localExtent)
          shadowBounds[out + axis] = center - radius
          shadowBounds[out + 3 + axis] = center + radius
        }
      }
    }
    if (!count && !instances.capacity) continue
    const retained: number[] = []
    if (count && instances.dirtyStart > 0) retained.push(0, Math.min(instances.dirtyStart, instances.length))
    if (instances.dirtyEnd > 0 && instances.dirtyEnd < instances.length) retained.push(instances.dirtyEnd, instances.length)
    uploadFloatBuffer(context, mesh.instanceBuffer, instances.data, instances, instances.length, retained)
    if (instances.data.byteLength >= 64 * 1024 && instances.data.byteLength > (instances.capacity ?? 0) * 4) {
      instances.data = instances.data.slice(0, instances.length)
    }
  }
  return ready
}
