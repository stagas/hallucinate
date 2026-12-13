import { createPrivateVertexWriter, createVertexWriter, resetVertexWriter, vertexWriterData } from './character-geometry.ts'
import { uploadFloatBuffer } from './character-gpu.ts'
import type { Player } from './types.ts'
import { setupVertexArray } from './vertex-array-setup.ts'

// Ambient dancers have fixed outfits and headings. Dancers on the same
// clip change pose together, so we can retain their full meshes between samples.
export function createDancerBatch() {
  const vertices = createPrivateVertexWriter()
  vertices.indexedSpans = []
  const boxes = createVertexWriter(), hair = createVertexWriter()
  const previous: Player[] = []
  const positions: number[] = []
  let sample: number | undefined
  let clip: Int16Array | undefined
  let revision = 0
  const actors: Player[] = []
  return {
    vertices,
    boxes,
    hair,
    actors,
    get revision() {
      return revision
    },
    // The local avatar and peers can change their motion and appearance every
    // frame, so their batch always rebuilds and has no shared sample timestamp.
    begin(time?: number, animation?: Int16Array) {
      if (
        time !== undefined && sample === time && clip === animation
        && previous.length === actors.length
        && actors.every((a, i) => previous[i] === a && positions[i * 2] === a.position[0] && positions[i * 2 + 1] === a.position[2])
      ) return false
      sample = time
      clip = animation
      previous.length = actors.length
      for (let i = 0; i < actors.length; i++) {
        previous[i] = actors[i]
        positions[i * 2] = actors[i].position[0]
        positions[i * 2 + 1] = actors[i].position[2]
      }
      resetVertexWriter(vertices, true)
      vertices.indexedSpans!.length = 0
      resetVertexWriter(boxes)
      resetVertexWriter(hair)
      revision++
      return true
    }
  }
}

export type DancerBatch = ReturnType<typeof createDancerBatch>

export function createDancerBuffer(gl: WebGL2RenderingContext) {
  const array = gl.createVertexArray(), buffer = gl.createBuffer(), elements = gl.createBuffer()
  setupVertexArray({ gl, array, buffer, stride: 44, usage: gl.STREAM_DRAW })
  gl.bindVertexArray(array)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, elements)
  let revision = -1, count = 0, previousSize = -1
  let indices = new Uint32Array(0)
  const starts: number[] = [], layouts: Uint32Array[] = []

  return (batch: DancerBatch) => {
    gl.bindVertexArray(array)
    if (revision !== batch.revision) {
      revision = batch.revision
      const { vertices } = batch
      uploadFloatBuffer(gl, buffer, vertexWriterData(vertices))
      const size = vertices.length / 11
      const spans = vertices.indexedSpans!
      // Clothing provides reusable indices. Accessories between spans are ordinary triangle lists.
      let changed = size !== previousSize || layouts.length !== spans.length
      let length = size
      for (let i = 0; i < spans.length; i++) {
        const { start, topology } = spans[i]
        length += topology.indices.length - topology.vertexCount
        if (starts[i] !== start || layouts[i] !== topology.indices) changed = true
      }
      if (changed) {
        starts.length = layouts.length = spans.length
        if (indices.length < length) indices = new Uint32Array(Math.ceil(length * 1.25))
        count = 0
        let cursor = 0
        for (let i = 0; i < spans.length; i++) {
          const { start, topology } = spans[i]
          starts[i] = start
          layouts[i] = topology.indices
          while (cursor < start) indices[count++] = cursor++
          for (let j = 0; j < topology.indices.length; ++j) indices[count++] = start + topology.indices[j]
          cursor = start + topology.vertexCount
        }
        while (cursor < size) indices[count++] = cursor++
        previousSize = size
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.DYNAMIC_DRAW, 0, count)
      }
    }
    if (count) gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0)
  }
}
