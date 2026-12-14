import type { Frustum } from './camera-matrix.ts'
import {
  appendVertexWriter,
  createPrivateVertexWriter,
  createVertexWriter,
  reserveFloats,
  reservePackedPose,
  resetVertexWriter,
  type VertexWriter,
  vertexWriterData
} from './character-geometry.ts'
import { uploadFloatBuffer } from './character-gpu.ts'
import { createGarmentStream, garmentVertexBytes } from './garment-gpu.ts'
import type { Player, Vec3 } from './types.ts'
import { setupVertexArray } from './vertex-array-setup.ts'

// End offsets in the three packed streams at the time the pose was built.
// Motion is always relative to this origin, including after a network correction.
type DancerRange = {
  x: number
  y: number
  z: number
  indices: number
  boxes: number
  hair: number
  visible: boolean
  dx: number
  dy: number
  dz: number
}

export function createDancerBatch(gpuGarments = false) {
  const vertices = createPrivateVertexWriter()
  vertices.indexedSpans = []
  if (gpuGarments) vertices.garmentColorBudget = { remaining: Infinity }
  const boxes = createVertexWriter(), hair = createVertexWriter()
  const actors: Player[] = [], ranges: DancerRange[] = []
  return {
    vertices,
    boxes,
    hair,
    actors,
    ranges,
    revision: 0,
    partial: false,
    begin() {
      resetVertexWriter(vertices, true)
      vertices.indexedSpans!.length = 0
      resetVertexWriter(boxes)
      resetVertexWriter(hair)
      actors.length = 0
      this.partial = false
      this.revision++
    }
  }
}

export type DancerBatch = ReturnType<typeof createDancerBatch>
type DrawActor = (actor: Player, batch: DancerBatch) => void

function buildPose(batch: DancerBatch, drawActor: DrawActor) {
  const { actors, vertices, ranges } = batch
  const spans = vertices.indexedSpans!
  let extra = 0, span = 0
  for (let i = 0; i < actors.length; i++) {
    const actor = actors[i]
    drawActor(actor, batch)
    // Plain triangles and indexed garments share the same element buffer.
    while (span < spans.length) {
      const { topology } = spans[span++]
      extra += topology.indices.length - topology.vertexCount
    }
    const r = ranges[i] ??= { x: 0, y: 0, z: 0, indices: 0, boxes: 0, hair: 0, visible: true, dx: 0, dy: 0, dz: 0 }
    r.visible = true
    r.dx = r.dy = r.dz = 0
    r.x = actor.position[0]
    r.y = actor.position[1]
    r.z = actor.position[2]
    r.indices = vertices.length / 11 + extra
    r.boxes = batch.boxes.length
    r.hair = batch.hair.length
  }
}

// Boxes and hair already use small instance streams. Translate just the box
// endpoints and hair centers while copying, leaving the cached pose untouched.
function appendInstances(target: VertexWriter, source: VertexWriter, start: number, end: number, stride: 17 | 19, r: DancerRange) {
  if (end === start) return
  reserveFloats(target, end - start)
  const data = target.data
  data.set(source.data.subarray(start, end), target.length)
  const first = target.length + (stride === 19 ? 1 : 0)
  target.length += end - start
  if (r.dx || r.dy || r.dz) {
    for (let i = first; i < target.length; i += stride) {
      data[i] += r.dx
      data[i + 1] += r.dy
      data[i + 2] += r.dz
      if (stride === 17) {
        data[i + 3] += r.dx
        data[i + 4] += r.dy
        data[i + 5] += r.dz
      }
    }
  }
}

function reusePose(batch: DancerBatch, visible: Player[], live: DancerBatch) {
  const { actors, ranges } = batch
  let any = false
  batch.partial = false
  for (let i = 0; i < actors.length; i++) {
    const actor = actors[i], r = ranges[i]
    r.visible = visible.includes(actor)
    any ||= r.visible
    r.dx = actor.position[0] - r.x
    r.dy = actor.position[1] - r.y
    r.dz = actor.position[2] - r.z
    if (!r.visible || r.dx || r.dy || r.dz) batch.partial = true
  }
  if (!any) return false
  if (batch.partial) {
    for (let i = 0; i < actors.length; i++) {
      const r = ranges[i]
      if (!r.visible) continue
      appendInstances(live.boxes, batch.boxes, i ? ranges[i - 1].boxes : 0, r.boxes, 17, r)
      appendInstances(live.hair, batch.hair, i ? ranges[i - 1].hair : 0, r.hair, 19, r)
    }
  }
  return true
}

// One cylinder bounds a clip sample at every dancer heading. Keep the wide
// player bounds for live avatars with gear, jumps and blended animations.
export function cullDancers(actors: Player[], planes: Frustum, pose: Vec3[]) {
  let reachSq = 0, bottom = Infinity, top = -Infinity
  for (const [x, y, z] of pose) {
    reachSq = Math.max(reachSq, x * x + z * z)
    bottom = Math.min(bottom, y)
    top = Math.max(top, y)
  }
  // Clothing, hair and accessories protrude beyond the outermost joints.
  const padding = .6
  const radiusSq = (Math.sqrt(reachSq) + padding) ** 2
  bottom -= padding
  top += padding
  let count = 0
  nextActor: for (const actor of actors) {
    const [x, y, z] = actor.position
    for (let i = 0; i < planes.length; i += 4) {
      const nx = planes[i], ny = planes[i + 1], nz = planes[i + 2]
      const distance = nx * x + ny * (y + (ny > 0 ? top : bottom)) + nz * z + planes[i + 3] + .1
      if (distance < 0 && distance * distance > radiusSq * (nx * nx + nz * nz)) continue nextActor
    }
    actors[count++] = actor
  }
  actors.length = count
}

// Most samples need a single draw. If the camera reveals new dancers between
// samples, give just those entrants a second buffer until the next pose tick.
export function createDancerClip(gpuGarments = false) {
  const actors: Player[] = [], cached: Player[] = []
  const batches: DancerBatch[] = []
  let sample: number | undefined, clip: Int16Array | undefined, used = 0
  return {
    actors,
    prepare(time: number, animation: Int16Array | undefined, drawActor: DrawActor, live: DancerBatch, active: DancerBatch[]) {
      if (sample !== time || clip !== animation) {
        sample = time
        clip = animation
        used = cached.length = 0
      }
      let fresh: DancerBatch | undefined
      for (const actor of actors) {
        if (cached.includes(actor)) continue
        if (!fresh) {
          fresh = batches[used] ??= createDancerBatch(gpuGarments)
          fresh.begin()
          used++
        }
        fresh.actors.push(actor)
        cached.push(actor)
      }
      for (let i = 0; i < used; i++) {
        const batch = batches[i]
        if (batch === fresh) buildPose(batch, drawActor)
        else if (!reusePose(batch, actors, live)) continue
        if (!batch.partial) {
          appendVertexWriter(live.boxes, batch.boxes)
          appendVertexWriter(live.hair, batch.hair)
        }
        active.push(batch)
      }
    }
  }
}

// The crowd's packed garments already write xyz and the head detail into
// a four-float pose stream. Keep paint, fabric and UVs resident across poses.
function createDancerStreams(gl: WebGL2RenderingContext, poseBuffer: WebGLBuffer) {
  const paintBuffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, poseBuffer)
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0)
  gl.vertexAttribPointer(5, 1, gl.FLOAT, false, 16, 12)
  gl.bindBuffer(gl.ARRAY_BUFFER, paintBuffer)
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 28, 0)
  gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 28, 12)
  gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 28, 16)
  gl.vertexAttribPointer(4, 2, gl.FLOAT, false, 28, 20)

  const templates: (Float32Array | undefined)[] = []
  let paint = new Float32Array(0)
  return (vertices: VertexWriter, layoutChanged: boolean) => {
    const { data } = vertices, spans = vertices.indexedSpans!
    const size = vertices.length / 11
    const pose = reservePackedPose(vertices, size * 4)
    if (paint.length < size * 7) paint = new Float32Array(Math.ceil(size * 7 * 1.25))
    let first = 0, dirty = layoutChanged
    for (let i = 0; i <= spans.length; i++) {
      const span = spans[i]
      if (span && !span.packedPose) {
        templates[i] = undefined
        continue
      }
      // Unpacked accessories and fitted prints can change their UVs in motion.
      const end = span ? span.start : size
      for (let j = first; j < end; j++) {
        const a = j * 11, b = j * 4
        pose[b] = data[a]
        pose[b + 1] = data[a + 1]
        pose[b + 2] = data[a + 2]
        pose[b + 3] = data[a + 10]
        for (let k = 0; k < 7; k++) {
          const value = data[a + 3 + k]
          if (paint[j * 7 + k] !== value) dirty = true
          paint[j * 7 + k] = value
        }
      }
      if (!span) break
      first = end + span.topology.vertexCount
      const material = span.material!
      if (!layoutChanged && templates[i] === material) continue
      templates[i] = material
      dirty = true
      for (let j = end, src = 3; j < first; j++, src += 11) {
        for (let k = 0; k < 7; k++) paint[j * 7 + k] = material[src + k]
      }
    }
    templates.length = spans.length
    if (dirty) uploadFloatBuffer(gl, paintBuffer, paint, undefined, size * 7)
    uploadFloatBuffer(gl, poseBuffer, pose, undefined, size * 4)
  }
}

export function createDancerBuffer(gl: WebGL2RenderingContext, offset: WebGLUniformLocation | null, gpuGarments = false) {
  const array = gl.createVertexArray(), buffer = gl.createBuffer(), elements = gl.createBuffer()
  setupVertexArray({ gl, array, buffer, stride: gpuGarments ? garmentVertexBytes : 44, usage: gl.STREAM_DRAW })
  gl.bindVertexArray(array)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, elements)
  const garments = gpuGarments ? createGarmentStream(gl, buffer) : undefined
  let streams: ReturnType<typeof createDancerStreams> | undefined
  let revision = -1, count = 0, previousSize = -1
  let indices: Uint16Array | Uint32Array = new Uint16Array(0)
  let indexType: number = gl.UNSIGNED_SHORT
  const starts: number[] = [], layouts: Uint32Array[] = []

  return (batch: DancerBatch) => {
    gl.bindVertexArray(array)
    if (revision !== batch.revision) {
      revision = batch.revision
      const { vertices } = batch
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
      if (garments) garments(vertices, changed)
      else if (batch.actors.length) {
        streams ??= createDancerStreams(gl, buffer)
        streams(vertices, changed)
      } else uploadFloatBuffer(gl, buffer, vertexWriterData(vertices))
      if (changed) {
        starts.length = layouts.length = spans.length
        // The all-ones index is reserved for primitive restart in WebGL 2.
        const narrow = size <= 0xffff
        if (indices.length < length || narrow !== (indices instanceof Uint16Array)) {
          const capacity = Math.ceil(length * 1.25)
          indices = narrow ? new Uint16Array(capacity) : new Uint32Array(capacity)
          indexType = narrow ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT
        }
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
    } else garments?.()
    if (!batch.partial) {
      if (count) gl.drawElements(gl.TRIANGLES, count, indexType, 0)
      return
    }
    // Keep adjacent stationary dancers in one draw. Only displaced actors
    // need a translation, and hidden ranges have no draw at all.
    let first = 0, end = 0
    for (let i = 0; i < batch.actors.length; i++) {
      const r = batch.ranges[i]
      if (!r.visible || r.dx || r.dy || r.dz) {
        if (end > first) gl.drawElements(gl.TRIANGLES, end - first, indexType, first * indices.BYTES_PER_ELEMENT)
        if (r.visible) {
          gl.uniform3f(offset, r.dx, r.dy, r.dz)
          gl.drawElements(gl.TRIANGLES, r.indices - end, indexType, end * indices.BYTES_PER_ELEMENT)
          gl.uniform3f(offset, 0, 0, 0)
        }
        first = r.indices
      }
      end = r.indices
    }
    if (count > first) gl.drawElements(gl.TRIANGLES, count - first, indexType, first * indices.BYTES_PER_ELEMENT)
  }
}
