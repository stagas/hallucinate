import { ScratchArena } from './scratch-arena.ts'
import type { MeshBounds, Vec3 } from './types.ts'

export type VertexBufferCache = { data: Float32Array; length: number }

type VertexTemplateLayout = { entries: { start: number; template: Float32Array; staticMaterial: boolean }[]; used: number }
export type SurfaceTopology = { indices: Uint32Array; vertexCount: number }
// Section vertex ranges are shared per garment template; every per-pose number lives in GarmentColorPose.values.
export type GarmentSectionPose = { readonly first: number; readonly end: number }
// Per section: transform (center, right, front) 0-8, rise 9-11, then the shape texels 3-8 of garment-position.glsl
// at 12-35 (12 is the mode; zero means a plain affine ring and the rest is unused).
export const garmentSectionStride = 36
export const garmentShapeOffset = 12
export type SkinAnimation = {
  bones: Float64Array
  sectionBones: number[]
  x: number
  y: number
  z: number
  cos: number
  sin: number
}
export type GarmentColorPose = {
  animation?: SkinAnimation
  coordinates: Float64Array
  positionOffsets: Uint32Array
  sections: readonly GarmentSectionPose[]
  values: Float64Array
  // Bumped when values change in place, as when a cached draw is moved without re-posing.
  revision: number
  complete: boolean
  headAspect: number
  headDetails: readonly (readonly [number, number])[]
}

export function writeGarmentSection(
  values: Float64Array,
  section: number,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number,
  fx: number,
  fy: number,
  fz: number,
  rise?: Vec3,
  joint = false
) {
  const at = section * garmentSectionStride
  values[at] = cx
  values[at + 1] = cy
  values[at + 2] = cz
  values[at + 3] = rx
  values[at + 4] = ry
  values[at + 5] = rz
  values[at + 6] = fx
  values[at + 7] = fy
  values[at + 8] = fz
  values[at + 9] = rise ? rise[0] : 0
  values[at + 10] = rise ? rise[1] : 0
  values[at + 11] = rise ? rise[2] : 0
  values[at + garmentShapeOffset] = 0
  // Unread by the shader in mode zero; tells skin capture which rings follow an elbow or knee.
  values[at + garmentShapeOffset + 1] = joint ? 1 : 0
}

// Section value arrays are recycled by length: a pedestrian rebuilds its garments on most frames, and
// allocating fresh typed arrays for each pose dominated the posing cost.
const garmentValuePool = new Map<number, Float64Array[]>()
let pooledGarmentValues = 0
const maxPooledGarmentValues = 8192

// Every section is written before use: writeGarmentSection clears the shape mode, and shapes are read only when it is set.
export function acquireGarmentValues(sections: number) {
  const length = sections * garmentSectionStride
  const free = garmentValuePool.get(length)
  const pooled = free?.pop()
  if (pooled) {
    pooledGarmentValues--
    return pooled
  }
  return new Float64Array(length)
}

// The caller must no longer use any pose that owns these values.
export function releaseGarmentValues(values: Float64Array) {
  if (pooledGarmentValues >= maxPooledGarmentValues) return
  let free = garmentValuePool.get(values.length)
  if (!free) garmentValuePool.set(values.length, free = [])
  free.push(values)
  pooledGarmentValues++
}

const wholeGarmentRanges = new WeakMap<Float64Array, readonly GarmentSectionPose[]>()

// The first section covers the whole garment; callers may pass shared ranges with extra rings and fill them in.
export function rigidGarmentPose(
  coordinates: Float64Array,
  positionOffsets: Uint32Array,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number,
  fx: number,
  fy: number,
  fz: number,
  rise: Vec3,
  headAspect = 0,
  headDetails: GarmentColorPose['headDetails'] = [],
  sections?: readonly GarmentSectionPose[],
  target?: VertexWriter
): GarmentColorPose {
  if (!sections) {
    sections = wholeGarmentRanges.get(coordinates)
    if (!sections) wholeGarmentRanges.set(coordinates, sections = [{ first: 0, end: coordinates.length }])
  }
  const reused = target && reusableGarmentPose(target, coordinates, positionOffsets, sections, headAspect, headDetails)
  const values = reused ? reused.values : acquireGarmentValues(sections.length)
  writeGarmentSection(values, 0, cx, cy, cz, rx, ry, rz, fx, fy, fz, rise)
  return reused || { coordinates, positionOffsets, sections, values, revision: 0, complete: true, headAspect, headDetails }
}

// A rebuild that only changes the pose rewrites the previous build's section values in place, keeping the
// pose identity the GPU upload already tracks instead of allocating and releasing one per garment.
export function reusableGarmentPose(
  target: VertexWriter,
  coordinates: Float64Array,
  positionOffsets: Uint32Array,
  sections: readonly GarmentSectionPose[],
  headAspect: number,
  headDetails: GarmentColorPose['headDetails']
) {
  const spans = target.indexedSpans
  const pose = spans && target.spanRecords?.[spans.length]?.colorPose
  if (!pose || pose.coordinates !== coordinates || pose.positionOffsets !== positionOffsets || pose.sections !== sections) return undefined
  pose.revision++
  pose.headAspect = headAspect
  pose.headDetails = headDetails
  return pose
}

const garmentSectionBounds = new WeakMap<readonly GarmentSectionPose[], { coordinates: Float64Array; bounds: MeshBounds[] }>()

const garmentLocalMin: Vec3 = [0, 0, 0], garmentLocalMax: Vec3 = [0, 0, 0]
const garmentWorldMin: Vec3 = [0, 0, 0], garmentWorldMax: Vec3 = [0, 0, 0]

// Reconstruct world matrices only for CPU bounds or fallback from a shared animation sample.
export function writeAnimationTransforms(pose: GarmentColorPose) {
  const animation = pose.animation
  if (!animation) return
  const { bones, sectionBones, x, y, z, cos, sin } = animation
  const values = pose.values
  for (let section = 0; section < sectionBones.length; section++) {
    const start = section * garmentSectionStride, source = sectionBones[section] * 12
    for (let i = 0; i < 12; i += 3) {
      const dx = bones[source + i], dz = bones[source + i + 2]
      values[start + i] = cos * dx + sin * dz + (i ? 0 : x)
      values[start + i + 1] = bones[source + i + 1] + (i ? 0 : y)
      values[start + i + 2] = cos * dz - sin * dx + (i ? 0 : z)
    }
  }
}

export function includeGarmentBounds(target: MeshBounds, pose: GarmentColorPose) {
  writeAnimationTransforms(pose)
  const { coordinates, sections, values } = pose
  let cached = garmentSectionBounds.get(sections)
  if (cached?.coordinates !== coordinates) {
    const bounds = sections.map(({ first, end }) => {
      const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity]
      for (let at = first; at < end; at += 3) {
        for (let axis = 0; axis < 3; axis++) {
          const value = Math.fround(coordinates[at + axis])
          min[axis] = Math.min(min[axis], value)
          max[axis] = Math.max(max[axis], value)
        }
      }
      return { min, max }
    })
    cached = { coordinates, bounds }
    garmentSectionBounds.set(sections, cached)
  }
  for (let section = 0; section < sections.length; section++) {
    const row = section * garmentSectionStride
    if (sections[section].first === sections[section].end) continue
    const { min, max } = cached.bounds[section]
    const shape = row + garmentShapeOffset
    const mode = values[shape]
    for (let axis = 0; axis < 3; axis++) {
      garmentLocalMin[axis] = min[axis]
      garmentLocalMax[axis] = max[axis]
    }
    if (mode & 1) {
      // The clamp is monotonic. Bound rear ease independently of front depth.
      for (let axis = 0; axis < 2; axis++) {
        const scale = Math.fround(values[shape + 1 + axis])
        const limit = Math.fround(values[shape + 4 + axis])
        const a = min[axis] * scale, b = max[axis] * scale
        garmentLocalMin[axis] = Math.max(-limit, Math.min(limit, Math.min(a, b)))
        garmentLocalMax[axis] = Math.max(-limit, Math.min(limit, Math.max(a, b)))
      }
      const rear = Math.fround(values[shape + 3])
      garmentLocalMin[1] -= Math.max(0, rear)
      garmentLocalMax[1] -= Math.min(0, rear)
    }
    for (let axis = 0; axis < 3; axis++) {
      let low = Math.fround(values[row + axis]), high = low
      for (let local = 0; local < 3; local++) {
        const scale = Math.fround(values[row + axis + (local + 1) * 3])
        low += scale * (scale < 0 ? garmentLocalMax[local] : garmentLocalMin[local])
        high += scale * (scale < 0 ? garmentLocalMin[local] : garmentLocalMax[local])
      }
      garmentWorldMin[axis] = low
      garmentWorldMax[axis] = high
    }
    if (mode & 1) {
      const width = Math.abs(Math.fround(values[shape + 8]))
      const furthest = Math.max(Math.abs(garmentLocalMin[0]), Math.abs(garmentLocalMax[0]))
      const drop = Math.fround(values[shape + 6]) * Math.max(0, furthest * width - Math.fround(values[shape + 7]))
      const floor = Math.fround(values[shape + 9])
      garmentWorldMin[1] = Math.max(floor, garmentWorldMin[1] - Math.max(0, drop))
      garmentWorldMax[1] = Math.max(floor, garmentWorldMax[1] - Math.min(0, drop))
    }
    if (mode & 2) {
      let excess = 0.002
      for (let axis = 0; axis < 3; axis++) {
        const normal = Math.fround(values[shape + 16 + axis])
        const edge = normal < 0 ? garmentWorldMin[axis] : garmentWorldMax[axis]
        excess += (edge - Math.fround(values[shape + 12 + axis])) * normal
      }
      for (let axis = 0; axis < 3; axis++) {
        const shift = Math.max(0, excess) * Math.fround(values[shape + 20 + axis])
        garmentWorldMin[axis] -= Math.max(0, shift)
        garmentWorldMax[axis] -= Math.min(0, shift)
      }
    }
    for (let axis = 0; axis < 3; axis++) {
      target.min[axis] = Math.min(target.min[axis], garmentWorldMin[axis])
      target.max[axis] = Math.max(target.max[axis], garmentWorldMax[axis])
    }
  }
}

export type SurfaceSpan = { start: number; topology: SurfaceTopology; material?: Float32Array; packedPose?: boolean; colorPose?: GarmentColorPose }
export type CharacterSurfaceActor = {
  key: object
  shadowPosition?: Vec3
  first: number
  source: VertexWriter
  sourceStart: number
  count: number
  spans: readonly SurfaceSpan[]
  materialTemplates?: VertexTemplateLayout
  changed: boolean
  materialsChanged: boolean
  hasColorPose: boolean
  cacheIndices: boolean
}
export type VertexWriter = VertexBufferCache & {
  view?: Float32Array
  viewSource?: Float32Array
  templates?: VertexTemplateLayout
  indexedSpans?: SurfaceSpan[]
  spanRecords?: SurfaceSpan[]
  packGarmentPose?: boolean
  garmentColorBudget?: { remaining: number }
  garmentPose?: Float32Array<ArrayBuffer>
  pooled?: boolean
  pooledData?: Float32Array<ArrayBuffer>
}

const privateVertices = new ScratchArena(Float32Array, 8 * 1024 * 1024)
const garmentPoses = new ScratchArena(Float32Array, 4 * 1024 * 1024)
const emptyVertexData = new Float32Array(0)

export function createVertexWriter(data = emptyVertexData, pooled = false): VertexWriter {
  return {
    data,
    length: 0,
    view: undefined,
    viewSource: undefined,
    templates: undefined,
    indexedSpans: undefined,
    spanRecords: undefined,
    packGarmentPose: false,
    garmentColorBudget: undefined,
    garmentPose: undefined,
    pooled,
    pooledData: undefined
  }
}

export function createPrivateVertexWriter(): VertexWriter {
  return createVertexWriter(emptyVertexData, true)
}

export function appendSurfaceSpan(
  writer: VertexWriter,
  topology: SurfaceTopology,
  material?: Float32Array,
  packedPose = false,
  colorPose?: GarmentColorPose
) {
  const spans = writer.indexedSpans
  if (!spans) throw new Error('Surface spans need an indexed vertex writer')
  const start = writer.length / 11
  const records = writer.pooled ? writer.spanRecords ??= [] : undefined
  const index = spans.length
  let span = records?.[index]
  if (span) {
    if (span.colorPose && span.colorPose !== colorPose) releaseGarmentValues(span.colorPose.values)
    span.start = start
    span.topology = topology
    span.material = material
    span.packedPose = packedPose
    span.colorPose = colorPose
  } else {
    span = { start, topology, material, packedPose, colorPose }
    if (records) records[index] = span
  }
  spans.push(span)
}

export const picnicBlanketMaterial = -0.75
export const characterSurfaceMaterial = -1
export const characterHairMaterial = -1.5
export const simpleCharacterSurfaceMaterial = -2
export const simpleCharacterHairMaterial = -2.5
export const characterSkinMaterial = -3
export const simpleCharacterSkinMaterial = -4
export const baldCrownDetail = -2
export const characterFaceMaterial = -5
export const characterSpeechDetailStep = 1024
export const characterSpeechMouthSteps = 16
export const characterJetpackMaterial = -15
export const characterLogoMaterial = -16
export const boxVerticalThreshold = 0.82

type BoxArtwork = { front?: number; back?: number }
export type PackArtworkBox = (
  target: VertexWriter,
  start: Vec3,
  end: Vec3,
  sx: number,
  sy: number,
  sz: number,
  ux: number,
  uy: number,
  uz: number,
  color: Vec3,
  glow: number,
  marker: number,
  positiveFront: boolean,
  startTop: number,
  artwork: BoxArtwork
) => void

const lightPoint: Vec3 = [0, 0, 0]
const lightNormal: Vec3 = [0, 1, 0]
const boxA0: Vec3 = [0, 0, 0]
const boxA1: Vec3 = [0, 0, 0]
const boxA2: Vec3 = [0, 0, 0]
const boxA3: Vec3 = [0, 0, 0]
const boxB0: Vec3 = [0, 0, 0]
const boxB1: Vec3 = [0, 0, 0]
const boxB2: Vec3 = [0, 0, 0]
const boxB3: Vec3 = [0, 0, 0]
const shadeA: Vec3 = [0, 0, 0]
const shadeB: Vec3 = [0, 0, 0]

export function characterMaterial(skin: boolean, simple: boolean) {
  if (skin) return simple ? simpleCharacterSkinMaterial : characterSkinMaterial
  return simple ? simpleCharacterSurfaceMaterial : characterSurfaceMaterial
}

export function resetVertexWriter(writer: VertexWriter, reuseTemplates = false) {
  writer.length = 0
  if (reuseTemplates) {
    const layout = writer.templates ??= { entries: [], used: 0 }
    layout.entries.length = layout.used
    layout.used = 0
  } else if (writer.templates) writer.templates = undefined
}

export function vertexWriterData(writer: VertexWriter) {
  const { data, length, view } = writer
  if (data.length === length) return data
  if (view && view.length === length && writer.viewSource === data) return view
  writer.viewSource = data
  return writer.view = data.subarray(0, length)
}

export function appendVertexWriter(target: VertexWriter, source: VertexWriter) {
  if (source.length > 0) {
    reserveFloats(target, source.length)
    target.data.set(vertexWriterData(source), target.length)
    target.length += source.length
  }
}

function reserveVertices(writer: VertexWriter, vertices: number) {
  resizeVertexBuffer(writer, writer.length + vertices * 11)
}

function replaceVertexData(cache: VertexWriter, capacity: number) {
  const data = capacity === 0 ? emptyVertexData : cache.pooled ? privateVertices.acquire(capacity) : new Float32Array(capacity)
  if (cache.length) data.set(cache.data.subarray(0, cache.length))
  if (cache.pooled) {
    data.fill(0, cache.length)
    if (cache.pooledData) privateVertices.release(cache.pooledData)
    cache.pooledData = capacity ? data : undefined
  }
  cache.data = data
  cache.view = cache.viewSource = undefined
}

export function trimVertexWriter(cache: VertexWriter) {
  if (cache.data.length > Math.max(256, cache.length * 4)) replaceVertexData(cache, cache.length)
  if (cache.spanRecords) cache.spanRecords.length = cache.indexedSpans?.length ?? 0
  if (cache.garmentPose && !cache.indexedSpans?.some(span => span.packedPose)) {
    garmentPoses.release(cache.garmentPose)
    cache.garmentPose = undefined
  }
}

function resizeVertexBuffer(cache: VertexWriter, size: number) {
  if (cache.data.length < size) {
    replaceVertexData(cache, 2 ** Math.ceil(Math.log2(Math.max(size, cache.data.length * 2, 1024))))
    if (cache.templates) cache.templates.entries.length = cache.templates.used
  }

  return cache.data
}

export function reserveFloats(writer: VertexWriter, count: number) {
  resizeVertexBuffer(writer, writer.length + count)
}

export function reservePackedPose(target: VertexWriter, needed: number) {
  const pose = target.garmentPose
  if (pose && pose.length >= needed) return pose
  const next = garmentPoses.acquire(needed)
  if (pose) {
    next.set(pose)
    garmentPoses.release(pose)
  }
  // Packed spans write every field before upload. Gaps come from the interleaved writer.
  return target.garmentPose = next
}

export function prepareVertexTemplate(writer: VertexWriter, template: Float32Array, staticMaterial = false) {
  reserveFloats(writer, template.length)
  const layout = writer.templates
  if (layout) {
    // A private actor buffer retains paint and UVs when the same garment occupies the same span.
    const index = layout.used++
    const previous = layout.entries[index]
    if (previous) {
      previous.staticMaterial = staticMaterial
      if (previous.template === template && previous.start === writer.length) return
      previous.start = writer.length
      previous.template = template
    } else layout.entries[index] = { start: writer.length, template, staticMaterial }
  }
  writer.data.set(template, writer.length)
}

export function triangleAreaSquared(a: Vec3, b: Vec3, c: Vec3) {
  const ux = c[0] - a[0]
  const uy = c[1] - a[1]
  const uz = c[2] - a[2]
  const vx = b[0] - a[0]
  const vy = b[1] - a[1]
  const vz = b[2] - a[2]
  const x = uy * vz - uz * vy
  const y = uz * vx - ux * vz
  const z = ux * vy - uy * vx

  return x * x + y * y + z * z
}

export function characterBoxBottom(a: Vec3, b: Vec3, depth: number) {
  const height = Math.abs(b[1] - a[1])
  const horizontal = Math.hypot(b[0] - a[0], b[2] - a[2])
  const length = Math.hypot(horizontal, height)
  const verticalRadius = height / length > boxVerticalThreshold ? 0 : horizontal / length * depth * 0.5

  return Math.min(a[1], b[1]) - verticalRadius
}

export function addCharacterBox(
  target: VertexWriter,
  instances: VertexWriter,
  a: Vec3,
  b: Vec3,
  width: number,
  depth: number,
  color: Vec3,
  glow: number,
  turn: number,
  localReflection: boolean,
  light: (color: Vec3, point: Vec3, normal: Vec3) => Vec3,
  marker = characterSurfaceMaterial,
  turnSin = Math.sin(turn),
  turnCos = Math.cos(turn),
  basis?: { side: Vec3; front?: Vec3 },
  artwork?: BoxArtwork,
  packArtwork?: PackArtworkBox
) {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const dz = b[2] - a[2]
  const length = Math.sqrt(dx * dx + dy * dy + dz * dz)
  const ny = dy / length
  let sideX = 0
  let sideY = 0
  let sideZ = 0
  let upX = 0
  let upY = 0
  let upZ = 0
  let reverse = false

  if (basis) {
    const nx = dx / length, nz = dz / length
    const dot = basis.side[0] * nx + basis.side[1] * ny + basis.side[2] * nz

    sideX = basis.side[0] - nx * dot
    sideY = basis.side[1] - ny * dot
    sideZ = basis.side[2] - nz * dot
    const sideLength = Math.sqrt(sideX * sideX + sideY * sideY + sideZ * sideZ)

    if (sideLength === 0) {
      throw new Error('Cannot orient box with parallel side')
    }

    sideX /= sideLength
    sideY /= sideLength
    sideZ /= sideLength
    upX = ny * sideZ - nz * sideY
    upY = nz * sideX - nx * sideZ
    upZ = nx * sideY - ny * sideX
  } else if (Math.abs(ny) > boxVerticalThreshold) {
    reverse = ny > 0
    sideX = turnCos
    sideZ = -turnSin
    upX = turnSin
    upZ = turnCos
  } else {
    const nx = dx / length, nz = dz / length
    const sideLength = Math.sqrt(nz * nz + nx * nx)
    reverse = sideLength > 0

    sideX = -nz / sideLength
    sideZ = nx / sideLength
    // The cross product of these perpendicular unit vectors already has unit length.
    upX = -sideZ * ny
    upY = sideZ * nx - sideX * nz
    upZ = sideX * ny
  }

  // The explicit basis uses axis × side and already matches the box winding.
  const start = reverse ? b : a
  const end = reverse ? a : b

  sideX *= width * 0.5
  sideY *= width * 0.5
  sideZ *= width * 0.5
  upX *= depth * 0.5
  upY *= depth * 0.5
  upZ *= depth * 0.5

  if (!localReflection && !artwork) {
    addCharacterBoxInstance(instances, start, end, sideX, sideY, sideZ, upX, upY, upZ, color, glow, marker)
    return
  }

  const front = basis?.front
  const positiveFront = front ? upX * front[0] + upY * front[1] + upZ * front[2] > 0 : upX * turnSin + upZ * turnCos > 0
  const startTop = Number(front ? start === b : start[1] > end[1])
  if (packArtwork && artwork && !localReflection) {
    packArtwork(target, start, end, sideX, sideY, sideZ, upX, upY, upZ, color, glow, marker, positiveFront, startTop, artwork)
    return
  }

  setBoxPoint(boxA0, start, -sideX - upX, -sideY - upY, -sideZ - upZ)
  setBoxPoint(boxA1, start, sideX - upX, sideY - upY, sideZ - upZ)
  setBoxPoint(boxA2, start, sideX + upX, sideY + upY, sideZ + upZ)
  setBoxPoint(boxA3, start, -sideX + upX, -sideY + upY, -sideZ + upZ)
  setBoxPoint(boxB0, end, -sideX - upX, -sideY - upY, -sideZ - upZ)
  setBoxPoint(boxB1, end, sideX - upX, sideY - upY, sideZ - upZ)
  setBoxPoint(boxB2, end, sideX + upX, sideY + upY, sideZ + upZ)
  setBoxPoint(boxB3, end, -sideX + upX, -sideY + upY, -sideZ + upZ)
  setBoxShade(shadeA, color, 0.83, -0.035)
  setBoxShade(shadeB, color, 0.99, 0.027)

  const positiveArtwork = positiveFront ? artwork?.front : artwork?.back
  const negativeArtwork = positiveFront ? artwork?.back : artwork?.front
  const head = marker === characterSkinMaterial && artwork?.front !== undefined
  if (head) setBoxShade(positiveFront ? shadeB : shadeA, color, 1.06, 0.018)
  paintBoxFace(
    target,
    boxA0,
    boxA1,
    boxB1,
    boxB0,
    shadeA,
    negativeArtwork,
    !positiveFront,
    positiveFront,
    startTop,
    glow,
    localReflection,
    light,
    marker
  )
  addCharacterQuad(target, boxA1, boxA2, boxB2, boxB1, color, glow, localReflection, light, marker)
  paintBoxFace(
    target,
    boxA2,
    boxA3,
    boxB3,
    boxB2,
    shadeB,
    positiveArtwork,
    positiveFront,
    positiveFront,
    startTop,
    glow,
    localReflection,
    light,
    marker
  )
  if (head && !positiveFront) setBoxShade(shadeA, color, 0.83, -0.035)
  addCharacterQuad(target, boxA3, boxA0, boxB0, boxB3, shadeA, glow, localReflection, light, marker)
  setBoxShade(shadeA, color, startTop ? (head ? 0.83 : 1.10) : 0.70, 0)
  setBoxShade(shadeB, color, startTop ? 0.70 : (head ? 0.83 : 1.10), 0)
  addCharacterQuad(target, boxA3, boxA2, boxA1, boxA0, shadeA, glow, localReflection, light, marker)
  addCharacterQuad(target, boxB0, boxB1, boxB2, boxB3, shadeB, glow, localReflection, light, marker)
}

// Module-level helpers keep addCharacterBox free of per-call closures and context allocation.
function setBoxShade(out: Vec3, color: Vec3, tone: number, warmth: number) {
  out[0] = color[0] * (tone + warmth)
  out[1] = color[1] * tone
  out[2] = color[2] * (tone - warmth)
}

function paintBoxFace(
  target: VertexWriter,
  a: Vec3,
  b: Vec3,
  c: Vec3,
  d: Vec3,
  shade: Vec3,
  art: number | undefined,
  front: boolean,
  positiveFront: boolean,
  startTop: number,
  glow: number,
  localReflection: boolean,
  light: (color: Vec3, point: Vec3, normal: Vec3) => Vec3,
  marker: number
) {
  if (art === undefined) addCharacterQuad(target, a, b, c, d, shade, glow, localReflection, light, marker)
  else {
    const u = Number(positiveFront)
    const shift = front ? 0 : 0.18
    const startV = startTop + shift
    const endV = 1 - startTop + shift
    // Keep the fringe and chin slightly darker on the head, and the hem darker on printed tops.
    const topShade = marker === characterSkinMaterial ? 0.92 : 1.07
    const bottomShade = marker === characterSkinMaterial ? 0.97 : 0.84
    const startShade = startTop ? topShade : bottomShade
    const endShade = startTop ? bottomShade : topShade
    reserveVertices(target, 6)
    addFlatVertex(target, a, shade, glow, art, u, startV, startShade)
    addFlatVertex(target, b, shade, glow, art, 1 - u, startV, startShade)
    addFlatVertex(target, c, shade, glow, art, 1 - u, endV, endShade)
    addFlatVertex(target, a, shade, glow, art, u, startV, startShade)
    addFlatVertex(target, c, shade, glow, art, 1 - u, endV, endShade)
    addFlatVertex(target, d, shade, glow, art, u, endV, endShade)
  }
}

function setBoxPoint(target: Vec3, origin: Vec3, x: number, y: number, z: number) {
  target[0] = origin[0] + x
  target[1] = origin[1] + y
  target[2] = origin[2] + z
}

export function addCharacterQuad(
  target: VertexWriter,
  a: Vec3,
  b: Vec3,
  c: Vec3,
  d: Vec3,
  color: Vec3,
  glow: number,
  localReflection: boolean,
  light: (color: Vec3, point: Vec3, normal: Vec3) => Vec3,
  marker = characterSurfaceMaterial
) {
  if (localReflection) {
    addLitQuad(target, a, b, c, d, color, glow, light, marker)
  } else {
    addFlatQuad(target, a, b, c, d, color, glow, marker)
  }
}

function addLitQuad(
  target: VertexWriter,
  a: Vec3,
  b: Vec3,
  c: Vec3,
  d: Vec3,
  color: Vec3,
  glow: number,
  light: (color: Vec3, point: Vec3, normal: Vec3) => Vec3,
  marker: number
) {
  const ux = b[0] - a[0]
  const uy = b[1] - a[1]
  const uz = b[2] - a[2]
  const vx = c[0] - a[0]
  const vy = c[1] - a[1]
  const vz = c[2] - a[2]
  const nx = uy * vz - uz * vy
  const ny = uz * vx - ux * vz
  const nz = ux * vy - uy * vx
  const length = Math.sqrt(nx * nx + ny * ny + nz * nz)
  if (length === 0) {
    throw new Error('Cannot normalize zero vector')
  }

  lightPoint[0] = (a[0] + b[0] + c[0] + d[0]) * 0.25
  lightPoint[1] = (a[1] + b[1] + c[1] + d[1]) * 0.25
  lightPoint[2] = (a[2] + b[2] + c[2] + d[2]) * 0.25
  lightNormal[0] = nx / length
  lightNormal[1] = ny / length
  lightNormal[2] = nz / length

  addFlatQuad(target, a, b, c, d, light(color, lightPoint, lightNormal), glow, marker)
}

export function addFlatTriangle(
  target: VertexWriter,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number,
  color: Vec3,
  glow: number,
  marker = 0
) {
  reserveVertices(target, 3)
  const { data, length } = target
  const [r, g, b] = color
  writeFlatVertex(data, length, ax, ay, az, r, g, b, glow, marker)
  writeFlatVertex(data, length + 11, bx, by, bz, r, g, b, glow, marker)
  writeFlatVertex(data, length + 22, cx, cy, cz, r, g, b, glow, marker)
  target.length = length + 33
}

function addFlatQuad(target: VertexWriter, a: Vec3, b: Vec3, c: Vec3, d: Vec3, color: Vec3, glow: number, marker = 0) {
  reserveVertices(target, 6)
  const { data, length } = target
  const r = color[0],
    g = color[1],
    blue = color[2]
  // Both triangles share face attributes and two corners.
  for (let at = length; at < length + 66; at += 11) {
    data[at + 3] = r
    data[at + 4] = g
    data[at + 5] = blue
    data[at + 6] = glow
    data[at + 7] = marker
    data[at + 8] = 0
    data[at + 9] = 0
    data[at + 10] = 0
  }
  for (let axis = 0; axis < 3; axis++) {
    const at = length + axis
    data[at] = data[at + 33] = a[axis]
    data[at + 11] = b[axis]
    data[at + 22] = data[at + 44] = c[axis]
    data[at + 55] = d[axis]
  }
  target.length = length + 66
}

function addFlatVertex(target: VertexWriter, point: Vec3, color: Vec3, glow: number, marker: number, u: number, v: number, tone: number) {
  writeFlatVertex(target.data, target.length, point[0], point[1], point[2], color[0] * tone, color[1] * tone, color[2] * tone, glow, marker, u, v)
  target.length += 11
}

function writeFlatVertex(
  data: Float32Array,
  offset: number,
  x: number,
  y: number,
  z: number,
  r: number,
  g: number,
  b: number,
  glow: number,
  marker: number,
  u = 0,
  v = 0
) {
  data[offset] = x
  data[offset + 1] = y
  data[offset + 2] = z
  data[offset + 3] = r
  data[offset + 4] = g
  data[offset + 5] = b
  data[offset + 6] = glow
  data[offset + 7] = marker
  data[offset + 8] = u
  data[offset + 9] = v
  data[offset + 10] = 0
}

function addCharacterBoxInstance(
  instances: VertexWriter,
  a: Vec3,
  b: Vec3,
  sideX: number,
  sideY: number,
  sideZ: number,
  upX: number,
  upY: number,
  upZ: number,
  color: Vec3,
  glow: number,
  marker: number
) {
  reserveFloats(instances, 17)

  const data = instances.data
  let offset = instances.length

  data[offset++] = a[0]
  data[offset++] = a[1]
  data[offset++] = a[2]
  data[offset++] = b[0]
  data[offset++] = b[1]
  data[offset++] = b[2]
  data[offset++] = sideX
  data[offset++] = sideY
  data[offset++] = sideZ
  data[offset++] = upX
  data[offset++] = upY
  data[offset++] = upZ
  data[offset++] = color[0]
  data[offset++] = color[1]
  data[offset++] = color[2]
  data[offset++] = glow
  data[offset++] = marker
  instances.length = offset
}
