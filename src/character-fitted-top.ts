import { bodySection, torsoHemFloor, torsoRings } from './character-body-profile.ts'
import { drawGarment, GarmentPoseBatch } from './character-garment-mesh.ts'
import {
  addCharacterQuad,
  appendSurfaceSpan,
  characterLogoMaterial,
  characterMaterial,
  prepareVertexTemplate,
  type VertexWriter
} from './character-geometry.ts'
import { cross, dot, mix, normalize, scale, subtract } from './math.ts'
import type { FittedTopMode, ResolvedPlayerStyle, Vec3 } from './types.ts'

// Each profile runs from the center of the torso to the outer edge.
const cuts: Record<
  FittedTopMode,
  {
    widths: number[]
    shoulder?: number[]
    front: number[]
    back: number[]
    hem: number[]
    backHem: number
    bust: { height: number[]; depth: number[] }
  }
> = {
  tank: {
    widths: [0, 0.14, 0.25, 0.40, 0.5],
    front: [0.70, 0.74, 0.83, 0.79, 0.66],
    back: [0.77, 0.80, 0.84, 0.80, 0.66],
    hem: [-0.065, -0.065, -0.065, -0.065, -0.065],
    backHem: -0.065,
    bust: { height: [0.60, 0.63, 0.65, 0.64, 0.62], depth: [0.60, 0.64, 0.66, 0.58, 0.36] }
  },
  'crop-top': {
    widths: [0, 0.14, 0.25, 0.40, 0.5],
    front: [0.77, 0.80, 0.87, 0.81, 0.66],
    back: [0.80, 0.82, 0.87, 0.81, 0.66],
    hem: [0.30, 0.30, 0.30, 0.31, 0.32],
    backHem: 0.32,
    bust: { height: [0.60, 0.63, 0.65, 0.64, 0.59], depth: [0.60, 0.64, 0.66, 0.58, 0.36] }
  },
  bra: {
    widths: [0, 0.13, 0.24, 0.40, 0.5],
    front: [0.74, 0.79, 0.83, 0.78, 0.68],
    back: [0.69, 0.70, 0.73, 0.71, 0.68],
    hem: [0.51, 0.51, 0.51, 0.52, 0.55],
    backHem: 0.55,
    bust: { height: [0.64, 0.65, 0.65, 0.64, 0.615], depth: [0.605, 0.645, 0.65, 0.58, 0.36] }
  },
  bikini: {
    widths: [0, 0.12, 0.23, 0.40, 0.5],
    shoulder: [0, 0.105, 0.165, 0.24, 0.5],
    front: [0.64, 0.75, 0.84, 0.73, 0.65],
    back: [0.65, 0.65, 0.67, 0.66, 0.65],
    hem: [0.575, 0.55, 0.54, 0.55, 0.58],
    backHem: 0.58,
    bust: { height: [0.608, 0.635, 0.655, 0.63, 0.615], depth: [0.55, 0.625, 0.68, 0.585, 0.36] }
  }
}
// Sample the neckline center, both edges of each strap, and the underarms.
const columns = [-4, -3, -2, 0, 2, 3, 4]
const perimeter = [...columns.map(column => ({ column, back: false })), ...columns.slice().reverse().map(column => ({ column, back: true }))]
const edge = columns.length - 1

type FabricPoint = {
  height: number
  x: number
  z: number
  widthFactor: number
  depthFactor: number
  frontDepth: number
  position: Vec3
  u: number
  v: number
  inset?: number
}
type FabricPanel = { corners: FabricPoint[]; shade: number; logoSide: number }
const patterns = new Map<string, ReturnType<typeof cutFittedTop>>()
const quadCorners = [0, 1, 2, 0, 2, 3]

function cutFittedTop(mode: FittedTopMode, female: boolean, indexed: boolean) {
  const cut = cuts[mode]
  const body = torsoRings(female)
  const panels: FabricPanel[] = []
  const tank = mode === 'tank'
  const fittedBodice = mode === 'bra' || mode === 'crop-top'
  const hem = ring((i, back) => back ? cut.backHem : cut.hem[i])
  const neckline = ring((i, back) => (back ? cut.back : cut.front)[i])
  const profile = cut.bust
  const bust = ring(
    (i, back) => back ? (tank ? profile.height[i] : mix(cut.backHem, cut.back[i], 0.5)) : profile.height[i],
    cut.widths,
    female ? profile.depth : undefined
  )
  const shoulders = ring(() => 1.008, cut.shoulder)
  const strapBends = fittedBodice
    ? [ring((i, back) => Math.max(0.82, mix((back ? cut.back : cut.front)[i], 0.95, 0.15)))]
    : []
  // Follow the torso's shoulder bend so the straps clear the skin below the shoulder cap.
  strapBends.push(ring(() => 0.95, cut.shoulder))
  for (let i = 0; i < perimeter.length; i++) {
    const shade = i < edge ? 0 : i === edge || i === perimeter.length - 1 ? 1 : 2
    panel(hem, bust, i, shade)
    panel(bust, neckline, i, shade)
    if (strap(i % columns.length)) {
      let lower = neckline
      for (const bend of strapBends) {
        panel(lower, bend, i, shade)
        lower = bend
      }
      panel(lower, shoulders, i, shade)
    }
  }
  for (let i = 0; i < edge; i++) {
    const back = perimeter.length - 1 - i
    if (strap(i)) panels.push({ corners: [shoulders[i], shoulders[i + 1], shoulders[back - 1], shoulders[back]], shade: 3, logoSide: 0 })
  }
  if (tank) {
    // The underside between the two beveled corners is a single flat rectangle.
    const last = perimeter.length - 1
    for (const [left, right] of [[0, 1], [1, edge - 1], [edge - 1, edge]]) {
      panels.push({ corners: [hem[right], hem[left], hem[last - left], hem[last - right]], shade: 3, logoSide: 0 })
    }
  }
  if (fittedBodice) {
    // Turn exposed edges into the torso so the fabric has a visible rim at grazing angles.
    const open = new Map<FabricPoint, Set<FabricPoint>>()
    for (const { corners } of panels) {
      for (let i = 0; i < corners.length; i++) {
        const from = corners[i], to = corners[(i + 1) % corners.length]
        if (open.get(to)?.delete(from)) continue
        let ends = open.get(from)
        if (!ends) open.set(from, ends = new Set())
        ends.add(to)
      }
    }
    const inner = new Map<FabricPoint, FabricPoint>()
    for (const [from, ends] of open) {
      for (const to of ends) {
        panels.push({ corners: [to, from, insetPoint(from), insetPoint(to)], shade: 3, logoSide: 0 })
      }
    }

    function insetPoint(point: FabricPoint): FabricPoint {
      let inset = inner.get(point)
      if (!inset) inner.set(point, inset = { ...point, position: [0, 0, 0], inset: 0.9 })
      return inset
    }
  }
  const corners: FabricPoint[] = [], panelEnds: number[] = []
  const indices = indexed ? new Uint32Array(panels.length * 6) : undefined
  const paintedPoints = new Map<number, Map<FabricPoint, number>>()
  for (const [panelIndex, panel] of panels.entries()) {
    if (indices) {
      const paint = panel.shade * 3 + panel.logoSide
      let vertices = paintedPoints.get(paint)
      if (!vertices) paintedPoints.set(paint, vertices = new Map())
      for (let i = 0; i < quadCorners.length; i++) {
        const point = panel.corners[quadCorners[i]]
        let index = vertices.get(point)
        if (index === undefined) vertices.set(point, index = corners.push(point) - 1)
        indices[panelIndex * 6 + i] = index
      }
    } else for (const i of quadCorners) corners.push(panel.corners[i])
    panelEnds.push(corners.length)
  }
  const points = [...new Set(corners)]
  const templates = [new WeakMap<ResolvedPlayerStyle, Float32Array>(), new WeakMap<ResolvedPlayerStyle, Float32Array>()]
  return { body, points, panels, panelEnds, corners, templates, topology: indices && { indices, vertexCount: corners.length } }

  function ring(height: (column: number, back: boolean) => number, widths = cut.widths, frontDepth?: number[]): FabricPoint[] {
    return perimeter.map(({ column, back }) => {
      const i = Math.abs(column), y = height(i, back)
      const section = bodySection(body, y)
      const widthFactor = Math.sign(column) * widths[i]
      const depthFactor = i === 4 ? 0.34 : 0.5
      const shell = section.depth * depthFactor + 0.021
      const minimum = back ? 0 : frontDepth?.[i] ?? 0
      return {
        height: y,
        x: widthFactor * (section.width + 0.04),
        z: back ? -shell : Math.max(shell, minimum),
        widthFactor,
        depthFactor,
        frontDepth: minimum,
        position: [0, 0, 0],
        u: 0,
        v: 0
      }
    })
  }

  function strap(panel: number) {
    return columns[panel] === -3 || columns[panel] === 2
  }

  function panel(lower: FabricPoint[], upper: FabricPoint[], i: number, shade: number) {
    const next = (i + 1) % perimeter.length
    panels.push({
      corners: [lower[i], lower[next], upper[next], upper[i]],
      shade,
      logoSide: i < edge ? 1 : i > edge && i < perimeter.length - 1 ? -1 : 0
    })
  }
}

function drawFittedFabric(
  target: VertexWriter,
  pattern: ReturnType<typeof cutFittedTop>,
  style: ResolvedPlayerStyle,
  simple: boolean,
  dynamicFabric: boolean
) {
  const templates = pattern.templates[Number(simple)]
  let template = templates.get(style)
  if (!template) {
    template = new Float32Array(pattern.corners.length * 11)
    const tones = [1, 0.84, 0.90, 0.82]
    let offset = 0
    for (const [panel, { shade, logoSide }] of pattern.panels.entries()) {
      const logo = simple ? 0 : logoSide > 0 ? style.frontPrint : logoSide < 0 ? style.backPrint : shade === 1 ? style.fabricPrint : 0
      const marker = logo ? characterLogoMaterial + 1 - logo : characterMaterial(false, simple)
      const color = scale(style.shirtLight, tones[shade])
      for (const end = pattern.panelEnds[panel] * 11; offset < end; offset += 11) {
        template.set(color, offset + 3)
        template[offset + 6] = 0.02
        template[offset + 7] = marker
      }
    }
    templates.set(style, template)
  }
  const posePrint = !simple && (style.frontPrint || style.backPrint)
  prepareVertexTemplate(target, template, !pattern.topology && !posePrint && !dynamicFabric)
  // Pose-dependent print UVs and cabin glow must come from the live vertex data.
  if (pattern.topology) appendSurfaceSpan(target, pattern.topology, posePrint || dynamicFabric ? undefined : template)
  const buffer = target.data
  let at = target.length
  const corners = pattern.corners
  for (let i = 0, count = corners.length; i < count; i++) {
    const position = corners[i].position
    buffer[at] = position[0]
    buffer[at + 1] = position[1]
    buffer[at + 2] = position[2]
    at += 11
  }
  if (posePrint) {
    let start = 0
    for (let panel = 0; panel < pattern.panels.length; panel++) {
      const side = pattern.panels[panel].logoSide, end = pattern.panelEnds[panel]
      if (side > 0 && style.frontPrint || side < 0 && style.backPrint || style.fabricPrint && pattern.panels[panel].shade === 1) {
        for (let i = start; i < end; i++) {
          const uv = target.length + i * 11 + 8
          const point = pattern.corners[i]
          buffer[uv] = 0.5 + (side ? point.u * side : point.z * Math.sign(point.x))
          buffer[uv + 1] = pattern.corners[i].v
        }
      }
      start = end
    }
  }
  target.length = at
}

export function addFittedTop(
  output: VertexWriter | GarmentPoseBatch,
  start: Vec3,
  end: Vec3,
  across: Vec3,
  width: number,
  depth: number,
  style: ResolvedPlayerStyle,
  mode: FittedTopMode,
  preview: boolean,
  simple: boolean,
  local: boolean,
  light: Parameters<typeof addCharacterQuad>[8],
  reduced = simple,
  dynamicFabric = false
) {
  const target = output instanceof GarmentPoseBatch ? output.target : output
  if (!preview) drawGarment(output, 'torso', start, end, across, width, depth, style, 0, simple, reduced)
  const indexed = !!target.indexedSpans && !local
  const key = mode + Number(style.female) + Number(indexed)
  let pattern = patterns.get(key)
  if (!pattern) patterns.set(key, pattern = cutFittedTop(mode, style.female, indexed))
  const along = subtract(end, start), axis = normalize(along)
  const side = normalize(subtract(across, scale(axis, dot(across, axis))))
  const [fx, fy, fz] = scale(cross(side, axis), depth)
  const [rx, ry, rz] = scale(side, width)
  const floor = preview ? -Infinity : torsoHemFloor(Math.hypot(...along), style.bottomMode === 'skirt')
  let hemSection: ReturnType<typeof bodySection> | undefined
  const ox = start[0], oy = start[1], oz = start[2], ax = along[0], ay = along[1], az = along[2]
  const points = pattern.points
  for (let i = 0, count = points.length; i < count; i++) {
    const point = points[i]
    let x = point.x, z = point.z, height = point.height
    if (height < floor) {
      // The waistband moves with the pose. Only points below it need fitting again.
      hemSection ??= bodySection(pattern.body, floor)
      height = floor
      x = point.widthFactor * (hemSection.width + 0.04)
      const shell = hemSection.depth * point.depthFactor + 0.021
      z = z < 0 ? -shell : Math.max(shell, point.frontDepth)
    }
    if (point.inset !== undefined) {
      x *= point.inset
      z *= point.inset
    }
    point.u = x
    point.v = height
    const position = point.position
    position[0] = ox + ax * height + x * rx + z * fx
    position[1] = oy + ay * height + x * ry + z * fy
    position[2] = oz + az * height + x * rz + z * fz
  }
  if (!local) return drawFittedFabric(target, pattern, style, simple, dynamicFabric)
  let at = target.length
  const fabric = characterMaterial(false, simple)
  const colors = [style.shirtLight, scale(style.shirtLight, 0.84), scale(style.shirtLight, 0.90), scale(style.shirtLight, 0.82)]
  for (const { corners, shade, logoSide } of pattern.panels) {
    addCharacterQuad(
      target,
      corners[0].position,
      corners[1].position,
      corners[2].position,
      corners[3].position,
      colors[shade],
      0.02,
      true,
      light,
      fabric
    )
    const logo = logoSide > 0 ? style.frontPrint : logoSide < 0 ? style.backPrint : shade === 1 ? style.fabricPrint : 0
    if (logo && !simple) {
      let offset = at
      for (const corner of quadCorners) {
        target.data[offset + 7] = characterLogoMaterial + 1 - logo
        const point = corners[corner]
        target.data[offset + 8] = 0.5 + (logoSide ? point.u * logoSide : point.z * Math.sign(point.x))
        target.data[offset + 9] = corners[corner].v
        offset += 11
      }
    }
    at += 6 * 11
  }
}
