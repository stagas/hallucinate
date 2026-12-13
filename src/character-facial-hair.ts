import {
  addCharacterQuad,
  appendSurfaceSpan,
  characterHairMaterial,
  prepareVertexTemplate,
  reserveFloats,
  rigidGarmentPose,
  simpleCharacterHairMaterial,
  type SurfaceTopology,
  type VertexWriter
} from './character-geometry.ts'
import { facialHairStyles } from './character-style.ts'
import { mix } from './math.ts'
import type { ResolvedPlayerStyle, Vec3 } from './types.ts'

type Style = (typeof facialHairStyles)[number]
type Mesh = { points: Vec3[]; quads: { corners: number[]; tone: number }[] }

function connect(mesh: Mesh, sections: Vec3[][], tones: number[], reverse = false) {
  const width = sections[0].length
  let row = mesh.points.length
  for (const [i, section] of sections.entries()) {
    mesh.points.push(...section)
    if (i) {
      for (let j = 0; j < width - 1; j++) {
        const corners = [row - width + j, row + j, row + j + 1, row - width + j + 1]
        mesh.quads.push({ corners: reverse ? corners.reverse() : corners, tone: tones[j % tones.length] })
      }
    }
    row += width
  }
}

function mustache(mesh: Mesh, curled: boolean, surface: number) {
  // Sweep each wing from the philtrum across the lip, rolling the ends up for the handlebar.
  const path = [[0, 0.398, 0.012], [0.052, 0.407, 0.026], [0.12, 0.395, 0.032], [0.19, 0.371, 0.027]]
  path.push(
    ...(curled
      ? [[0.25, 0.351, 0.021], [0.30, 0.36, 0.017], [0.333, 0.388, 0.012], [0.336, 0.418, 0.003]]
      : [[0.24, 0.348, 0.016], [0.271, 0.335, 0.002]])
  )
  for (const sign of [-1, 1]) {
    const sections = path.map(([x, y, radius], i): Vec3[] => {
      const base = surface + (curled && i > 4 ? (i - 4) * 0.006 : 0)
      return [
        [sign * x, y - radius, base],
        [sign * x, y - radius * 0.32, base + radius * 1.1],
        [sign * x, y + radius * 0.28, base + radius * 1.27],
        [sign * x, y + radius, base]
      ]
    })
    connect(mesh, sections, [0.76, 1.12, 0.94], sign < 0)
  }
}

function beard(mesh: Mesh, name: Style, square: boolean) {
  const stubble = name === 'Stubble', goatee = name === 'Goatee'
  const full = name === 'Full beard', plaited = name === 'Braided beard' || name === 'Twin braids'
  const length = full ? 0.15 : goatee || plaited ? 0.065 : stubble ? -0.024 : 0.018
  const volume = stubble ? 0.003 : full || plaited ? 0.066 : 0.032
  const extent = goatee ? 0.19 : 0.88
  const folds = goatee ? 3 : square || stubble ? 6 : 9
  const face = square ? 0.475 : 0.5
  const corner = square ? face : 0.4
  const cheek = square ? face : 0.59
  // Keep a column at each bevel edge. A chord across either corner sinks into the head.
  function jaw(s: number, y: number, lift: number): Vec3 {
    const sign = Math.sign(s), a = Math.abs(s)
    if (a < corner) return [s * (1 + lift / face), y, face + lift]
    if (a >= cheek) return [sign * (face + lift), y, (square ? face : 0.34) * (1 + lift / face) - (a - cheek)]
    const t = (a - corner) / (cheek - corner)
    return [sign * mix(corner, face, t) * (1 + lift / face), y, mix(face, 0.34, t) * (1 + lift / face)]
  }
  function outline(t: number) {
    const upper = goatee ? 0.262 - 0.12 * t ** 2 : 0.223 + 0.30 * Math.sin(Math.min(1, t) * Math.PI / 2) ** 2
    const lower = -length + (goatee ? 0.18 : full ? 0.23 : 0.13) * t ** 1.55 + (goatee ? 0 : 0.26 * t ** 5)
    return { upper, lower }
  }
  const half = new Set(Array.from({ length: 2 * folds + 1 }, (_, i) => extent * i / (2 * folds)))
  if (!goatee) {
    half.add(corner)
    half.add(cheek)
  }
  const sides = [...half].sort((a, b) => a - b)
  const sections: Vec3[][] = []
  for (const s of [...sides.slice(1).reverse().map(s => -s), ...sides]) {
    const a = Math.abs(s), t = a / extent
    const edge = Math.min(1, (1 - t) * 8)
    const crest = stubble ? 0 : (1 - Math.cos(t * folds * 2 * Math.PI)) / 2
    const { upper, lower } = outline(t)
    const hem = lower - 0.014 * crest * edge
    const lift = volume * edge * (0.46 + 0.54 * crest)
    // Sweep each lock toward the chin within its own face of the jaw.
    const clearance = Math.min(a, Math.abs(corner - a), Math.abs(cheek - a))
    const down = s - Math.sign(s) * Math.min(clearance * 0.54, 0.052 * t) * edge
    sections.push([
      jaw(down, Math.max(0.009, hem), -0.05 * edge),
      jaw(down, hem, lift * 0.55 + 0.004),
      jaw(mix(down, s, 0.36), mix(hem, upper, 0.38 + 0.15 * crest), lift + 0.004),
      jaw(s, upper - 0.008 * crest * edge, 0.004)
    ])
  }
  connect(mesh, sections, stubble ? [0.94, 0.99, 1] : [0.69, 0.92, 1.04])
  if (stubble && !square) {
    // Space the short whiskers in staggered rows against the skin-tinted shadow.
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 33; col++) {
        const s = extent * ((col + 0.5 + 0.42 * Math.sin(row * 2.2 + col * 3.7)) / 33 * 2 - 1)
        const { upper, lower } = outline(Math.abs(s) / extent)
        const y = mix(lower, upper, (row + 0.45 + 0.22 * Math.sin(col * 5 + row)) / 4)
        const lean = 0.006 * Math.sign(s)
        connect(
          mesh,
          [[jaw(s - 0.003, y, 0.009), jaw(s + 0.003, y, 0.009)], [jaw(s + lean - 0.002, y + 0.013, 0.009), jaw(s + lean + 0.002, y + 0.013, 0.009)]],
          [0.82],
          true
        )
      }
    }
  }
}

function braid(mesh: Mesh, rootX: number, width: number, length: number, square: boolean) {
  // Three locks cross the center in turn. The double-frequency depth wave puts alternate crossings in front.
  const steps = square ? 9 : 18
  for (let strand = 0; strand < 3; strand++) {
    const sections: Vec3[][] = []
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, phase = t * Math.PI * 2.8 + strand * 2 * Math.PI / 3
      const taper = (1 - 0.38 * t) * Math.min(1, (1.025 - t) * 6)
      const radius = width * taper
      const x = rootX * (1 - 0.12 * t) + radius * 0.54 * Math.sin(phase)
      const y = 0.073 - length * t
      const z = (square ? 0.475 : 0.5) + 0.037 + 0.032 * Math.sin(Math.PI * t) - 0.044 * t + radius * 0.26 * Math.sin(2 * phase)
      sections.push([
        [x - radius * 0.52, y, z],
        [x, y, z + radius * 0.42],
        [x + radius * 0.52, y, z],
        [x, y, z - radius * 0.42],
        [x - radius * 0.52, y, z]
      ])
    }
    const tone = [1.12, 0.87, 0.99][strand]
    connect(mesh, sections, [tone, tone * 0.84, tone * 0.70, tone * 0.76])
  }
}

function facialHairMesh(name: Style, square: boolean) {
  const mesh: Mesh = { points: [], quads: [] }
  if (name === 'None') return mesh
  const lipOnly = name === 'Mustache' || name === 'Handlebar'
  if (name !== 'Stubble' && name !== 'Goatee') mustache(mesh, name === 'Handlebar', square ? 0.476 : 0.501)
  if (!lipOnly) beard(mesh, name, square)
  if (name === 'Braided beard') braid(mesh, 0, 0.124, 0.43, square)
  if (name === 'Twin braids') { for (const sign of [-1, 1]) braid(mesh, sign * 0.154, 0.087, 0.36, square) }
  return mesh
}

const detailed = facialHairStyles.map(name => facialHairMesh(name, false))
const reduced = facialHairStyles.map(name => facialHairMesh(name, true))
const posed: Vec3[] = Array.from(
  { length: Math.max(...detailed.map(mesh => mesh.points.length), ...reduced.map(mesh => mesh.points.length)) },
  () => [0, 0, 0]
)
const shade: Vec3 = [0, 0, 0]
const flatTemplates = new WeakMap<ResolvedPlayerStyle, Map<Mesh, Float32Array[]>>()
const headMeshes = new WeakMap<Mesh, { topology: SurfaceTopology; coordinates: Float64Array; positionOffsets: Uint32Array }>()

function indexedHeadMesh(mesh: Mesh) {
  const cached = headMeshes.get(mesh)
  if (cached) return cached
  const vertexCount = mesh.quads.length * 4
  const indices = new Uint32Array(mesh.quads.length * 6)
  const positionOffsets = new Uint32Array(vertexCount)
  const coordinates = new Float64Array(mesh.points.length * 3)
  // The garment shader stores across, front, and vertical coordinates in that order.
  for (let i = 0; i < mesh.points.length; i++) {
    const [x, y, z] = mesh.points[i]
    coordinates[i * 3] = x
    coordinates[i * 3 + 1] = z
    coordinates[i * 3 + 2] = y
  }
  for (let q = 0; q < mesh.quads.length; q++) {
    const first = q * 4
    indices.set([first, first + 1, first + 2, first, first + 2, first + 3], q * 6)
    for (let i = 0; i < 4; i++) positionOffsets[first + i] = mesh.quads[q].corners[i] * 3
  }
  const layout = { topology: { indices, vertexCount }, coordinates, positionOffsets }
  headMeshes.set(mesh, layout)
  return layout
}

const meshOffsets = new WeakMap<Mesh, { ends: Uint32Array; offsets: Uint32Array }>()
function vertexOffsets(mesh: Mesh) {
  const cached = meshOffsets.get(mesh)
  if (cached) return cached
  const ends = new Uint32Array(mesh.points.length)
  for (const { corners: [a, b, c, d] } of mesh.quads) {
    ends[a] += 2
    ends[b]++
    ends[c] += 2
    ends[d]++
  }
  let total = 0
  for (let point = 0; point < ends.length; point++) {
    const count = ends[point]
    ends[point] = total
    total += count
  }
  const offsets = new Uint32Array(total)
  let at = 0
  for (const { corners: [a, b, c, d] } of mesh.quads) {
    offsets[ends[a]++] = at
    offsets[ends[b]++] = at + 11
    offsets[ends[c]++] = at + 22
    offsets[ends[a]++] = at + 33
    offsets[ends[c]++] = at + 44
    offsets[ends[d]++] = at + 55
    at += 66
  }
  const layout = { ends, offsets }
  meshOffsets.set(mesh, layout)
  return layout
}

function facialHairColor(style: ResolvedPlayerStyle) {
  return facialHairStyles[style.facialHairIndex] === 'Stubble' ? stubbleColor(style.skin, style.hairColor) : style.hairColor
}

function flatTemplate(style: ResolvedPlayerStyle, mesh: Mesh, simple: boolean, material: number, indexed = false) {
  let meshes = flatTemplates.get(style)
  if (!meshes) flatTemplates.set(style, meshes = new Map())
  let variants = meshes.get(mesh)
  if (!variants) meshes.set(mesh, variants = [])
  const variant = Number(simple) + 2 * Number(indexed)
  let template = variants[variant]
  if (template) return template
  const color = facialHairColor(style)
  const corners = indexed ? 4 : 6
  template = new Float32Array(mesh.quads.length * corners * 11)
  let at = 0
  for (const { tone } of mesh.quads) {
    const red = color[0] * tone, green = color[1] * tone, blue = color[2] * tone
    for (let i = 0; i < corners; i++, at += 11) {
      template[at + 3] = red
      template[at + 4] = green
      template[at + 5] = blue
      template[at + 6] = 0.02
      template[at + 7] = material
    }
  }
  variants[variant] = template
  return template
}

function stubbleColor(skin: Vec3, hair: Vec3): Vec3 {
  const color: Vec3 = [mix(skin[0], hair[0], 0.38), mix(skin[1], hair[1], 0.38), mix(skin[2], hair[2], 0.38)]
  const luminance = ([r, g, b]: Vec3) => 0.2126 * r + 0.7152 * g + 0.0722 * b
  const scale = Math.min(1, 0.77 * luminance(skin) / Math.max(luminance(color), 1e-6))
  return [color[0] * scale, color[1] * scale, color[2] * scale]
}

export function addFacialHair(
  target: VertexWriter,
  start: Vec3,
  end: Vec3,
  basis: { side: Vec3; front: Vec3 },
  width: number,
  depth: number,
  style: ResolvedPlayerStyle,
  simple: boolean,
  local: boolean,
  light: Parameters<typeof addCharacterQuad>[8],
  squareHead = simple
) {
  const index = style.facialHairIndex
  const mesh = (squareHead ? reduced : detailed)[index]
  if (!mesh.quads.length) return
  const material = simple ? simpleCharacterHairMaterial : characterHairMaterial
  const dx = end[0] - start[0], dy = end[1] - start[1], dz = end[2] - start[2]
  const [sx, sy, sz] = basis.side, [fx, fy, fz] = basis.front
  if (!local) {
    const budget = target.garmentColorBudget
    if (target.packGarmentPose && budget && budget.remaining > 0) {
      const { topology, coordinates, positionOffsets } = indexedHeadMesh(mesh)
      const template = flatTemplate(style, mesh, simple, material, true)
      const pose = rigidGarmentPose(
        coordinates,
        positionOffsets,
        start[0],
        start[1],
        start[2],
        sx * width,
        sy * width,
        sz * width,
        fx * depth,
        fy * depth,
        fz * depth,
        [dx, dy, dz],
        0,
        [],
        undefined,
        target
      )
      appendSurfaceSpan(target, topology, template, true, pose)
      budget.remaining--
      reserveFloats(target, template.length)
      target.length += template.length
      return
    }
    const { ends, offsets } = vertexOffsets(mesh)
    prepareVertexTemplate(target, flatTemplate(style, mesh, simple, material), true)
    const vertices = target.data, startOffset = target.length, points = mesh.points
    const ox = start[0], oy = start[1], oz = start[2]
    let corner = 0
    for (let i = 0, count = ends.length; i < count; i++) {
      const point = points[i]
      const x = point[0] * width, up = point[1], z = point[2] * depth
      const px = ox + dx * up + x * sx + z * fx
      const py = oy + dy * up + x * sy + z * fy
      const pz = oz + dz * up + x * sz + z * fz
      for (const stop = ends[i]; corner < stop; corner++) {
        const at = startOffset + offsets[corner]
        vertices[at] = px
        vertices[at + 1] = py
        vertices[at + 2] = pz
      }
    }
    target.length += offsets.length * 11
    return
  }
  for (let i = 0; i < mesh.points.length; i++) {
    const point = mesh.points[i], vertex = posed[i]
    const x = point[0] * width, up = point[1], z = point[2] * depth
    vertex[0] = start[0] + dx * up + x * sx + z * fx
    vertex[1] = start[1] + dy * up + x * sy + z * fy
    vertex[2] = start[2] + dz * up + x * sz + z * fz
  }
  const color = facialHairColor(style)
  for (const { corners: [a, b, c, d], tone } of mesh.quads) {
    shade[0] = color[0] * tone
    shade[1] = color[1] * tone
    shade[2] = color[2] * tone
    addCharacterQuad(target, posed[a], posed[b], posed[c], posed[d], shade, 0.02, local, light, material)
  }
}
