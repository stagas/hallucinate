import { type GarmentColorPose, garmentSectionStride, garmentShapeOffset, type VertexWriter } from './character-geometry.ts'

// The mesh contains local coordinates, paint, UVs and a lookup into a batch's
// pose texture. Keep the same vertex and triangle order as the CPU renderer.
const stride = 12
export const garmentVertexBytes = stride * Float32Array.BYTES_PER_ELEMENT
const textureWidth = 256
const rowFloats = textureWidth * 4

function writeMesh(mesh: Float32Array, start: number, pose: GarmentColorPose, material: Float32Array, section: number) {
  const { coordinates, positionOffsets, sections } = pose
  for (let i = 0; i < positionOffsets.length; i++) {
    const point = positionOffsets[i], at = (start + i) * stride
    // An elbow or knee ring overrides the whole-limb range that precedes it.
    let index = sections.length - 1
    while (index > 0 && (point < sections[index].first || point >= sections[index].end)) index--
    mesh[at] = coordinates[point]
    mesh[at + 1] = coordinates[point + 1]
    mesh[at + 2] = coordinates[point + 2]
    for (let k = 3; k < 11; k++) mesh[at + k] = material[i * 11 + k]
    mesh[at + 11] = (section + index + 1) * 2
  }
  for (const [offset, detail] of pose.headDetails) {
    const at = (start + Math.floor(offset / 11)) * stride
    mesh[at + 10] = detail
    mesh[at + 11]++ // This vertex needs the signed head aspect for the hair mask.
  }
}

// Four RGBA texels per section. Keep the low bits of the center separate
// until after the local offsets are summed to prevent cracks at shared rings.
function writeSections(data: Float32Array, start: number, pose: GarmentColorPose, tail: number) {
  const { sections, values } = pose
  for (let i = 0; i < sections.length; i++) {
    const source = i * garmentSectionStride, at = (start + i) * 16
    for (let axis = 0; axis < 3; axis++) {
      const row = at + axis * 4, from = source + axis
      data[row] = values[from]
      data[row + 1] = values[from + 3]
      data[row + 2] = values[from + 6]
      data[row + 3] = values[from + 9]
      data[at + 12 + axis] = values[from] - data[row]
    }
    if (values[source + garmentShapeOffset]) {
      // Only fitted and clipped rings need the six additional shape texels.
      data[at + 15] = tail / 4
      for (let k = garmentShapeOffset; k < garmentSectionStride; k++) data[tail++] = values[source + k]
    } else data[at + 15] = -pose.headAspect
  }
  return tail
}

// Each dance sample owns its texture, so a cached batch or a nudge only
// needs a bind. Accessories and procedurally printed tops retain their exact
// per-frame fields alongside the transforms, without rewriting the mesh.
export function createGarmentStream(gl: WebGL2RenderingContext, buffer: WebGLBuffer) {
  const texture = gl.createTexture()
  if (!texture) throw new Error('Failed to allocate the garment pose texture')
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.vertexAttribPointer(5, 2, gl.FLOAT, false, garmentVertexBytes, 40)
  let mesh = new Float32Array(0), data = new Float32Array(0)
  const poses: (GarmentColorPose | undefined)[] = []
  const materials: (Float32Array | undefined)[] = []

  return (vertices?: VertexWriter, changed = false) => {
    gl.bindTexture(gl.TEXTURE_2D, texture)
    if (!vertices?.length) return
    const spans = vertices.indexedSpans!, size = vertices.length / 11
    let count = 0, dynamic = size
    for (let i = 0; i < spans.length; i++) {
      const { colorPose, material, topology } = spans[i]
      if (poses[i] !== colorPose || materials[i] !== material) changed = true
      poses[i] = colorPose
      materials[i] = material
      if (!colorPose) continue
      count += colorPose.sections.length
      dynamic -= topology.vertexCount
    }
    poses.length = materials.length = spans.length
    // Reserve the worst case once. Only upload used rows: transforms first,
    // then one position per loose vertex, then variable shape and paint records.
    const needed = count * (16 + garmentSectionStride - garmentShapeOffset) + dynamic * 12
    if (data.length < needed) {
      const rows = 2 ** Math.ceil(Math.log2(Math.ceil(needed / rowFloats)))
      data = new Float32Array(rows * rowFloats)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, textureWidth, rows, 0, gl.RGBA, gl.FLOAT, null)
    }
    if (mesh.length < size * stride) mesh = new Float32Array(Math.ceil(size * stride * 1.25))
    let section = 0, first = 0, extra = count * 16, tail = extra + dynamic * 4
    for (let i = 0; i <= spans.length; i++) {
      const span = spans[i], pose = span?.colorPose
      if (span && !pose) continue
      const end = span ? span.start : size
      for (let j = first; j < end; j++) {
        // A rigid accessory only moves. Stream its paint too if a print UV,
        // glow or other field actually differs from the resident attributes.
        const from = j * 11, at = j * stride, source = vertices.data
        data[extra] = source[from]
        data[extra + 1] = source[from + 1]
        data[extra + 2] = source[from + 2]
        data[extra + 3] = 0
        if (changed) {
          mesh[at + 11] = -1 - extra / 4
          for (let k = 3; k < 11; k++) mesh[at + k] = source[from + k]
        } else {
          for (let k = 3; k < 11; k++) {
            if (mesh[at + k] === source[from + k]) continue
            data[extra + 3] = tail / 4
            for (let field = 3; field < 11; field++) data[tail++] = source[from + field]
            break
          }
        }
        extra += 4
      }
      if (!pose) break
      if (changed) writeMesh(mesh, end, pose, span.material!, section)
      tail = writeSections(data, section, pose, tail)
      section += pose.sections.length
      first = end + span.topology.vertexCount
    }
    if (changed) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.STATIC_DRAW, 0, size * stride)
    }
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, textureWidth, Math.ceil(tail / rowFloats), gl.RGBA, gl.FLOAT, data)
  }
}
