import {
  type BodyRing as Ring,
  bodySection,
  fittedBodyRing,
  miniThighShadowEnd,
  miniThighStart,
  thighRings,
  torsoHemFloor,
  torsoRings
} from './character-body-profile.ts'
import {
  acquireGarmentValues,
  appendSurfaceSpan,
  baldCrownDetail,
  characterFaceMaterial,
  characterLogoMaterial,
  characterMaterial,
  type GarmentColorPose,
  type GarmentSectionPose,
  garmentSectionStride,
  garmentShapeOffset,
  prepareVertexTemplate,
  reserveFloats,
  reservePackedPose,
  reusableGarmentPose,
  rigidGarmentPose,
  type SurfaceTopology,
  type VertexWriter,
  writeGarmentSection
} from './character-geometry.ts'
import { calfKneeHeight } from './character-parts.ts'
import { accessories, hasLongSleeves, isFittedTop, isLingerieBottom, isTrackJacket, logos, renderedFaces, sockStyles } from './character-style.ts'
import type { GarmentSections } from './crowd-boxes.ts'
import { addTriangle } from './geometry.ts'
import { cross, dot, normalize, scale, smoothstep, subtract } from './math.ts'
import { ScratchArena } from './scratch-arena.ts'
import type { ResolvedPlayerStyle, Vec3, Vertex } from './types.ts'

type Point = [x: number, y: number, z: number, radialY?: number]
type Paint = { color: Vec3; skin?: boolean; logo?: number; panel?: boolean }
type Face = { indices: number[]; paint: Paint; tone: number; tones?: number[]; uv?: number[]; detail?: number; expression?: number; bevel?: boolean }
type Template = { points: Point[]; faces: Face[] }
type LoftOptions = {
  legOpeningSide?: number
  bands?: Paint[]
  tones?: number[]
  front?: Paint
  back?: Paint
  collar?: Paint
  stripes?: number
  head?: { hair: number; expression: number }
  hand?: number
  open?: 'start' | 'end'
}
type Pattern = ReturnType<typeof pattern>
const silver: Vec3 = [0.75, 0.72, 0.74]
const ink: Vec3 = [0.16, 0.146, 0.165]
const cream: Vec3 = [0.82, 0.77, 0.79]
type GarmentDraw = {
  vertices: Float32Array
  positionOffsets: Uint32Array
  headDetails: [offset: number, detail: number][]
  topology?: SurfaceTopology
  packedDetails?: Float32Array
  pointEnds?: Uint32Array
}
type GarmentSection = { y: number; start: number; end: number; radial: boolean; flare: number; waistBlend: number; rear: number; stretch: number }
type GarmentMesh = {
  coordinates: Float64Array
  rigidPattern?: { points: Float64Array; rings: Map<number, GarmentSection> }
  sections: GarmentSection[]
  draw: GarmentDraw
  flatRings: boolean
  down: boolean
  head: boolean
  destinations?: { ends: Uint32Array; floatOffsets: Uint32Array }
}
type GarmentJoint = { center: Vec3; axis: Vec3; across: Vec3; height: number }
const garmentAlong: Vec3 = [0, 0, 0], garmentAxis: Vec3 = [0, 0, 0], garmentRight: Vec3 = [0, 0, 0], garmentForward: Vec3 = [0, 0, 0]
const sectionCenter: Vec3 = [0, 0, 0], sectionRight: Vec3 = [0, 0, 0], sectionForward: Vec3 = [0, 0, 0]
const jointSideScratch: Vec3 = [0, 0, 0], jointForwardScratch: Vec3 = [0, 0, 0]
const waistRightScratch: Vec3 = [0, 0, 0], waistForwardDelta: Vec3 = [0, 0, 0], waistCenterDelta: Vec3 = [0, 0, 0]
const garmentIndexScratch = new ScratchArena(Int32Array, 512 * 1024)
const garmentBuildVertices = new ScratchArena(Float32Array, 512 * 1024)
const garmentBuildOffsets = new ScratchArena(Uint32Array, 128 * 1024)
const garmentPositions = new ScratchArena(Float64Array, 512 * 1024)
const garmentCache = new WeakMap<ResolvedPlayerStyle | Vec3, Map<GarmentPart, Map<number | string, GarmentMesh>>>()

function pattern(shapedTop: boolean, reduced: boolean, squareSection: boolean) {
  const mesh: Template = { points: [], faces: [] }
  function point(p: Point) {
    return mesh.points.push(p) - 1
  }
  function face(points: Point[], paint: Paint, tone = 1, tones?: number[]) {
    mesh.faces.push({ indices: points.map(point), paint, tone, tones })
  }
  // An eight-sided section keeps broad flat fronts and cuts the corners like folded cloth.
  function loft(rings: Ring[], paint: Paint, options: LoftOptions = {}) {
    const extent = squareSection ? 0.475 : 0.40
    const stripe = options.stripes ?? 0
    let xs = [-extent, extent]
    if (stripe) xs = stripe < 0 ? [-extent, 0.06, 0.14, 0.21, 0.29, extent] : [-extent, -0.29, -0.21, -0.14, -0.06, extent]
    else if (options.collar) xs = reduced ? [-extent, -0.14, 0.14, extent] : [-extent, -0.21, 0, 0.21, extent]
    else if (shapedTop && options.front) xs = [-extent, 0, extent]
    const edge = squareSection
      ? [...xs.map(x => [x, extent]), [extent, -extent], [-extent, -extent]]
      : [...xs.map(x => [x, 0.50]), [0.50, 0.34], [0.50, -0.34], [0.4, -0.5], [-0.4, -0.5], [-0.5, -0.34], [-0.5, 0.34]]
    // Keep material breaks and bends in the silhouette at every distance.
    const kept = [0]
    for (let k = 1; k < rings.length - 1; k++) {
      if (options.head && !reduced) {
        kept.push(k)
        continue
      }
      const prev = kept[kept.length - 1], ring = rings[k], next = rings[k + 1]
      const t = (ring[0] - rings[prev][0]) / (next[0] - rings[prev][0])
      const error = (a: number, b: number, c: number) => Math.abs(b - ((1 - t) * a + t * c))
      if (
        options.bands?.[k - 1] !== options.bands?.[k] || (options.collar && k === rings.length - 2) || (shapedTop && ring[0] === 0.65)
        || (options.tones && error(options.tones[prev], options.tones[k], options.tones[k + 1]) > (reduced ? 0.075 : 0.05))
        || [1, 2, 3, 4].some(axis => error(rings[prev][axis] ?? 0, ring[axis] ?? 0, next[axis] ?? 0) > (reduced ? 0.095 : 0.045))
      ) kept.push(k)
    }
    kept.push(rings.length - 1)
    const sections = kept.map(k => rings[k]).map(([h, w, d, x = 0, z = 0]) => edge.map(([sx, sz]) => {
      // Cut the neck opening and the shoulder slope into the last two fabric rings.
      const dip = options.collar ? Math.max(0, 1 - Math.abs(sx / 0.22) ** 2) * (sz > 0 ? 0.10 : 0.035) + Math.max(0, Math.abs(sx) - 0.22) * 0.24 : 0
      const legOpening = options.legOpeningSide && h === 0.21 ? sx * options.legOpeningSide * 0.19 : 0
      return point([x + sx * w, h - legOpening - dip * Math.max(0, Math.min(1, (h - 0.82) / 0.10)), z + sz * d])
    }))
    for (let k = 1; k < sections.length; k++) {
      const lower = sections[k - 1], upper = sections[k]
      for (let i = 0; i < edge.length; i++) {
        const j = (i + 1) % edge.length
        const front = i < xs.length - 1, back = i === xs.length + (squareSection ? 0 : 2)
        let fill = options.bands?.[kept[k - 1]] ?? paint
        if (front) fill = stripe && (i === 1 || i === 3) ? { color: cream } : options.front ?? fill
        if (back) fill = options.back ?? fill
        if (options.collar && k === sections.length - 1 && front && Math.abs((edge[i][0] + edge[j][0]) * 0.5) < 0.21) fill = options.collar
        const tone = front ? 1 : back ? 0.86 : 0.84 + 0.07 * (i % 3)
        const indices = [lower[i], lower[j], upper[j], upper[i]]
        const side = squareSection ? Math.max(0, i - xs.length + 2) : i < xs.length ? 0 : i < xs.length + 2 ? 1 : i < xs.length + 4 ? 2 : 3
        const thumb = front && options.hand
        let uv: number[] | undefined
        if (squareSection || fill.logo || options.head || thumb) {
          uv = []
          for (let corner = 0; corner < 4; corner++) {
            const [x, y, z] = mesh.points[indices[corner]]
            const [sx, sz] = edge[corner === 0 || corner === 3 ? i : j]
            const u = options.head
              ? faceU(x, z, side)
              : thumb
              ? x * thumb
              : squareSection
              ? faceU(sx, sz, side) / (2 * extent)
              : fill.panel
              ? (x - 0.30) / 0.44
              : back
              ? -x
              : front
              ? x
              : sz * Math.sign(sx)
            uv.push(0.5 + u, y)
          }
        }
        const hair = options.head?.hair ?? 0
        const detail = hair > 0 ? 1 + (hair - 1) * 4 + side : hair < 0 ? baldCrownDetail : thumb ? -1 : 0
        // The side material samples the chin shading without the facial features.
        const expression = options.head && (front ? options.head.expression : renderedFaces.length)
        const tones = options.tones && [options.tones[kept[k - 1]], options.tones[kept[k - 1]], options.tones[kept[k]], options.tones[kept[k]]]
        mesh.faces.push({ indices, paint: fill, tone, tones, uv, detail, expression, bevel: squareSection })
      }
    }
    for (const [k, tone] of [[0, 0.74], [kept.length - 1, options.head ? 1 : 0.96]]) {
      if (options.open === (k === 0 ? 'start' : 'end')) continue
      const cap = sections[k]
      const capPaint = options.bands?.[Math.min(kept[k], rings.length - 2)] ?? paint
      if (squareSection) {
        mesh.faces.push({ indices: [cap[0], cap[xs.length - 1], cap[xs.length], cap[xs.length + 1]], paint: capPaint, tone })
        continue
      }
      if (!shapedTop && !options.collar) {
        // A flat octagonal cap needs six triangles, including on fronts divided into stripes.
        const corners = [cap[0], ...cap.slice(xs.length - 1)]
        for (let i = 1; i + 1 < corners.length; i++) mesh.faces.push({ indices: [corners[0], corners[i], corners[i + 1]], paint: capPaint, tone })
        continue
      }
      const [y, , , x = 0, z = 0] = rings[kept[k]]
      const center = point([x, y, z])
      for (let i = 0; i < cap.length; i++) mesh.faces.push({ indices: [center, cap[i], cap[(i + 1) % cap.length]], paint: capPaint, tone })
    }
  }
  return { mesh, loft, face }
}

function faceU(x: number, z: number, side: number) {
  if (side === 0) return x
  if (side === 1) return -z
  if (side === 2) return -x
  return z
}

export type GarmentPart =
  | 'torso'
  | 'sleeve'
  | 'forearm'
  | 'thigh'
  | 'skirt'
  | 'sling'
  | 'waist-bag'
  | 'shoulder-bag'
  | 'mini-backpack'
  | 'drawstring-bag'
  | 'hand'
  | 'plain-sleeve'
  | 'plain-cuff'
  | 'head'
  | 'sleeping-head'
  | 'headphones'
  | 'neck'
  | 'boot'
  | 'boot-shaft'
  | 'shoe'
  | 'calf'
  | 'bare-arm'

type SkirtEase = {
  width: number
  depth: number
  rearEase: number
  waistAxis: Vec3
  waistAcross: Vec3
  lap?: { axis: Vec3; floor: number; supportedHalfWidth?: number }
}
type LegClip = { hem: Vec3; axis: Vec3; lap?: { floor: number } }
const skirtBandStart = 0.88
const waistProfiles = [torsoRings(false), torsoRings(true)]

function perpendicularSide(across: Vec3, axis: Vec3, out: Vec3): Vec3 {
  const projection = dot(across, axis)
  const x = across[0] - projection * axis[0], y = across[1] - projection * axis[1], z = across[2] - projection * axis[2]
  const length = Math.hypot(x, y, z)
  if (!length) throw new Error('Cannot orient a garment with a parallel side')
  out[0] = x / length
  out[1] = y / length
  out[2] = z / length
  return out
}

function bagColor(style: ResolvedPlayerStyle) {
  if (!style.backpackColor) throw new Error('Bag garment without a bag color')
  return style.backpackColor
}

function crossInto(a: Vec3, b: Vec3, out: Vec3) {
  out[0] = a[1] * b[2] - a[2] * b[1]
  out[1] = a[2] * b[0] - a[0] * b[2]
  out[2] = a[0] * b[1] - a[1] * b[0]
  return out
}

type GarmentDrawStep = { kind: GarmentPart; variant: number; mesh: GarmentMesh }
const outfitDrawPlans = new WeakMap<ResolvedPlayerStyle, Map<number, GarmentDrawStep[]>>()

// Packed garments gather transformed pattern points into a separate pose buffer.
export type FittedGarment = {
  mesh: GarmentMesh
  pose: GarmentColorPose
  kind: GarmentPart
  width: number
  depth: number
  part: number
  start: number
}

export class GarmentPoseBatch {
  capture?: FittedGarment[]
  refit?: FittedGarment
  sections?: GarmentSections
  private writer?: VertexWriter
  private used = 0
  private plan?: GarmentDrawStep[]
  private step = 0
  private spans: { positions: Float64Array<ArrayBuffer>; start: number; draw: GarmentDraw; colorPose?: GarmentColorPose; headAspect: number }[] = []

  get target() {
    if (!this.writer) throw new Error('Garment batch used outside begin()')
    return this.writer
  }

  begin(target: VertexWriter, style?: ResolvedPlayerStyle, layout = 0, sections?: GarmentSections) {
    this.sections = sections
    this.writer = target
    this.used = 0
    this.step = 0
    this.plan = undefined
    if (style) {
      let layouts = outfitDrawPlans.get(style)
      if (!layouts) outfitDrawPlans.set(style, layouts = new Map())
      this.plan = layouts.get(layout)
      if (!this.plan) layouts.set(layout, this.plan = [])
    }
    return this
  }

  mesh(
    kind: GarmentPart,
    style: ResolvedPlayerStyle,
    side: number,
    simple: boolean,
    reduced: boolean | 'keepBevels',
    preview: boolean,
    hair: number
  ) {
    const indexed = !!this.target.indexedSpans
    // Five variant bits per side (-1, 0, +1) and hairstyle, including the bald head.
    const flags = Number(simple) | Number(preview) << 1 | Number(indexed) << 2 | Number(reduced === true) << 3 | Number(reduced === 'keepBevels') << 4
    const variant = ((hair + 1) * 3 + side + 1) * 32 + flags
    const step = this.plan?.[this.step]
    if (step?.kind === kind && step.variant === variant) {
      this.step++
      return step.mesh
    }
    const mesh = garmentMesh(kind, style, side, simple, reduced, preview, hair, indexed, variant, flags)
    // Conditional parts can shift the order. Resolve the rest of this layout as it is emitted.
    if (this.plan) this.plan[this.step++] = { kind, variant, mesh }
    return mesh
  }

  reserve(mesh: GarmentMesh, headAspect: number, colorPose?: GarmentColorPose) {
    const index = this.used++
    const size = mesh.coordinates.length
    const span = this.spans[index] ??= { positions: garmentPositions.acquire(size), start: 0, draw: mesh.draw, headAspect, colorPose: undefined }
    if (span.positions.length < size) {
      garmentPositions.release(span.positions)
      span.positions = garmentPositions.acquire(size)
    }
    span.start = this.target.length
    span.draw = mesh.draw
    span.headAspect = headAspect
    span.colorPose = colorPose
    return span.positions
  }

  finish() {
    this.sections?.finish()
    this.sections = undefined
    if (this.plan) this.plan.length = this.step
    this.plan = undefined
    let last = this.used - 1
    while (last >= 0 && this.spans[last].colorPose?.complete) last--
    if (last >= 0) this.finishPackedPoses(last)
    this.writer = undefined
  }

  private finishPackedPoses(last: number) {
    const target = this.target
    const tail = this.spans[last]
    const pose = reservePackedPose(target, (tail.start / 11 + tail.draw.positionOffsets.length) * 4)
    for (let i = 0; i <= last; i++) {
      const { positions, start, draw, colorPose, headAspect } = this.spans[i]
      if (colorPose?.complete) continue
      const { positionOffsets: offsets, packedDetails } = draw
      if (!packedDetails) throw new Error('Packed garment without packed details')
      const first = start / 11 * 4
      for (let corner = 0, at = first; corner < offsets.length; corner++, at += 4) {
        const source = offsets[corner]
        pose[at] = positions[source]
        pose[at + 1] = positions[source + 1]
        pose[at + 2] = positions[source + 2]
        pose[at + 3] = packedDetails[corner]
      }
      const headDetails = draw.headDetails
      for (let i = 0; i < headDetails.length; i++) {
        const offset = headDetails[i][0], detail = headDetails[i][1]
        pose[first + Math.floor(offset / 11) * 4 + 3] = detail + (detail < 0 ? -headAspect : headAspect)
      }
    }
  }
}

const singleGarment = new GarmentPoseBatch()

function garmentMesh(
  kind: GarmentPart,
  style: ResolvedPlayerStyle,
  side: number,
  simple: boolean,
  reduced: boolean | 'keepBevels',
  preview: boolean,
  hair: number,
  indexed: boolean,
  variant: number,
  flags: number
) {
  const head = kind === 'head' || kind === 'sleeping-head'
  // Common pieces depend on one palette entry and a cut. Share their unposed
  // mesh across outfits, keeping the side in the key only for asymmetric cuts.
  let owner: ResolvedPlayerStyle | Vec3 = style
  let key: number | string = variant
  if (kind === 'neck' || kind === 'bare-arm' || kind === 'hand') {
    owner = style.skin
    if (kind === 'hand') key = `${variant}:${style.topMode}`
  } else if (kind === 'boot' || kind === 'shoe' || kind === 'boot-shaft') {
    owner = style.shoe
    key = kind === 'boot-shaft' ? `${flags}:${style.boots}:${style.socks}` : `${flags}:${style.footwearIndex}`
  } else if (kind === 'calf') {
    // Capri trousers use both skin and fabric, so they stay outfit-specific.
    if (style.pantsLength !== 'capri') owner = style.pantsLength === 'long' ? style.pants : style.skin
    key = `${flags}:${style.bottomMode}:${style.pantsLength}`
  } else if (kind === 'thigh' && style.bottomMode === 'pants' && !style.bottomCut) {
    if (style.pantsLength === 'long' || style.pantsLength === 'capri') owner = style.pants
    key = flags
  } else if (kind === 'plain-cuff') key = flags
  let templates = garmentCache.get(owner)
  if (!templates) garmentCache.set(owner, templates = new Map())
  let variants = templates.get(kind)
  if (!variants) templates.set(kind, variants = new Map())
  let template = variants.get(key)
  if (!template) {
    const shapedTop = kind === 'torso' && style.female && style.topMode !== 'skin' && style.topMode !== 'chest' && !isFittedTop(style.topMode)
    const skirtLeg = style.bottomMode === 'skirt' && (kind === 'thigh' || kind === 'calf')
    // The face artwork, fitted skirt clearance and shoe contact plane use the beveled outline.
    const beveled = head || kind === 'headphones' || kind === 'waist-bag' || kind === 'mini-backpack' || kind === 'drawstring-bag' || skirtLeg
      || kind === 'shoe' || kind === 'boot'
    const squareSection = kind !== 'torso' && (!beveled || reduced === true)
    const p = pattern(shapedTop, !!reduced, squareSection)
    cutGarment(p, kind, style, side, preview, hair, !!reduced)
    if (shapedTop) {
      const loose = style.topMode === 'pullover' || style.topMode === 'hoodie' || style.topMode === 'muscle-tee' || style.topMode === 'chore-jacket'
      const female = torsoRings(true), male = torsoRings(false)
      for (const point of p.mesh.points) {
        const [x, y, z] = point
        const fit = bodySection(female, y).width / bodySection(male, y).width
        const chest = Math.max(0, 1 - Math.abs(y - 0.65) / 0.25)
        const front = Math.min(1, Math.max(0, (z - 0.15) / 0.30))
        point[0] = x * (1 - (1 - fit) * (loose ? 0.55 : 1))
        point[2] = z + chest * front * (loose ? 0.08 : 0.14) * Math.max(0, 1 - (x / 0.54) ** 2)
      }
    }
    const down = kind === 'sleeve' || kind === 'forearm' || kind === 'hand' || kind === 'plain-cuff' || kind === 'plain-sleeve'
      || kind === 'thigh' || kind === 'calf' || kind === 'boot-shaft' || kind === 'bare-arm'
    template = prepareGarmentMesh(p.mesh, simple, indexed, down, head)
    variants.set(key, template)
  }
  return template
}

function garmentDestinations(template: GarmentMesh) {
  if (template.destinations) return template.destinations
  const { positionOffsets } = template.draw
  const ends = new Uint32Array(template.coordinates.length / 3)
  for (const offset of positionOffsets) ends[offset / 3]++
  let total = 0
  for (let point = 0; point < ends.length; point++) {
    const count = ends[point]
    ends[point] = total
    total += count
  }
  const floatOffsets = new Uint32Array(total)
  for (let corner = 0; corner < positionOffsets.length; corner++) {
    floatOffsets[ends[positionOffsets[corner] / 3]++] = corner * 11
  }
  return template.destinations = { ends, floatOffsets }
}

export function drawGarment(
  output: VertexWriter | GarmentPoseBatch,
  kind: GarmentPart,
  a: Vec3,
  b: Vec3,
  across: Vec3,
  width: number,
  depth: number,
  style: ResolvedPlayerStyle,
  side: number,
  simple: boolean,
  reduced: boolean | 'keepBevels' = simple,
  preview = false,
  hair = 0,
  hemEase?: SkirtEase,
  legClip?: LegClip,
  thighStretch?: Vec3,
  joint?: GarmentJoint
) {
  const batch = output instanceof GarmentPoseBatch ? output : singleGarment.begin(output)
  drawBatchedGarment(batch, kind, a, b, across, width, depth, style, side, simple, reduced, preview, hair, hemEase, legClip, thighStretch, joint)
  if (batch === singleGarment) batch.finish()
}

function poseRigidSection(
  positions: Float64Array,
  coordinates: Float64Array,
  start: number,
  end: number,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number,
  fx: number,
  fy: number,
  fz: number
) {
  for (let i = start; i < end; i += 3) {
    const x = coordinates[i], z = coordinates[i + 1]
    positions[i] = cx + rx * x + fx * z
    positions[i + 1] = cy + ry * x + fy * z
    positions[i + 2] = cz + rz * x + fz * z
  }
}

function scatterRigidSection(
  buffer: Float32Array,
  coordinates: Float64Array,
  ends: Uint32Array,
  floatOffsets: Uint32Array,
  base: number,
  start: number,
  end: number,
  corner: number,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number,
  fx: number,
  fy: number,
  fz: number
) {
  for (let i = start, point = start / 3; i < end; i += 3, point++) {
    const stop = ends[point]
    if (corner === stop) continue
    const across = coordinates[i], depth = coordinates[i + 1]
    const x = cx + rx * across + fx * depth, y = cy + ry * across + fy * depth, z = cz + rz * across + fz * depth
    for (; corner < stop; corner++) {
      const at = base + floatOffsets[corner]
      buffer[at] = x
      buffer[at + 1] = y
      buffer[at + 2] = z
    }
  }
  return corner
}

function writePackedGarment(
  target: VertexWriter,
  template: GarmentMesh,
  a: Vec3,
  width: number,
  depth: number,
  headAspect: number,
  torsoFloor: number,
  joint: GarmentJoint | undefined,
  jointSide: Vec3 | undefined,
  jointForward: Vec3 | undefined,
  thighStretch: Vec3 | undefined
) {
  const { coordinates, sections, draw } = template
  const { pointEnds: ends, packedDetails: details } = draw
  if (!details || !ends) throw new Error('Packed garment without indexed points')
  const first = target.length / 11 * 4
  const pose = reservePackedPose(target, first + details.length * 4)
  const [rightX, rightY, rightZ] = garmentRight, [frontX, frontY, frontZ] = garmentForward
  const [alongX, alongY, alongZ] = garmentAlong
  const [originX, originY, originZ] = a
  let corner = 0
  // Sequential writes avoid a second lookup and random stores for every corner.
  for (const section of sections) {
    const { y, start, end } = section
    const atJoint = joint && jointSide && jointForward && y === joint.height
    const height = Math.max(y, torsoFloor)
    let cx = originX + alongX * height, cy = originY + alongY * height, cz = originZ + alongZ * height
    let rx = rightX, ry = rightY, rz = rightZ, fx = frontX, fy = frontY, fz = frontZ
    if (atJoint) {
      cx = joint.center[0]
      cy = joint.center[1]
      cz = joint.center[2]
      rx = jointSide[0] * width
      ry = jointSide[1] * width
      rz = jointSide[2] * width
      fx = jointForward[0] * depth
      fy = jointForward[1] * depth
      fz = jointForward[2] * depth
    } else if (thighStretch && section.stretch) {
      cx += thighStretch[0] * section.stretch
      cy += thighStretch[1] * section.stretch
      cz += thighStretch[2] * section.stretch
    }
    for (let i = start, point = start / 3; i < end; i += 3, point++) {
      const stop = ends[point]
      if (corner === stop) continue
      const across = coordinates[i], depth = coordinates[i + 1]
      const x = cx + rx * across + fx * depth, y = cy + ry * across + fy * depth, z = cz + rz * across + fz * depth
      do {
        const at = first + corner * 4
        pose[at] = x
        pose[at + 1] = y
        pose[at + 2] = z
        pose[at + 3] = details[corner]
      } while (++corner < stop)
    }
  }
  const headDetails = draw.headDetails
  for (let i = 0; i < headDetails.length; i++) {
    const offset = headDetails[i][0], detail = headDetails[i][1]
    pose[first + Math.floor(offset / 11) * 4 + 3] = detail + (detail < 0 ? -headAspect : headAspect)
  }
}

function rigidGarmentPattern(template: GarmentMesh) {
  if (template.rigidPattern) return template.rigidPattern
  const points = template.coordinates.slice()
  const rings = new Map<number, GarmentSection>()
  for (const section of template.sections) {
    rings.set(section.y, section)
    for (let at = section.start + 2; at < section.end; at += 3) points[at] = section.y
  }
  return template.rigidPattern = { points, rings }
}

export function drawBatchedGarment(
  batch: GarmentPoseBatch,
  kind: GarmentPart,
  a: Vec3,
  b: Vec3,
  across: Vec3,
  width: number,
  depth: number,
  style: ResolvedPlayerStyle,
  side: number,
  simple: boolean,
  reduced: boolean | 'keepBevels' = simple,
  preview = false,
  hair = 0,
  hemEase?: SkirtEase,
  legClip?: LegClip,
  thighStretch?: Vec3,
  joint?: GarmentJoint
) {
  const along = garmentAlong
  for (let i = 0; i < 3; i++) along[i] = b[i] - a[i]
  const length = Math.sqrt(dot(along, along))
  if (length === 0 || !Number.isFinite(length)) return
  const target = batch.target
  const template = batch.refit?.mesh ?? batch.mesh(kind, style, side, simple, reduced, preview, hair)
  const lap = hemEase?.lap
  const axis = lap?.axis ?? garmentAxis
  if (!lap) {
    const inverseLength = 1 / length
    for (let i = 0; i < 3; i++) axis[i] = along[i] * inverseLength
  }
  const right = perpendicularSide(across, axis, garmentRight)
  // Arms and thighs run shoulder-to-hand and hip-to-knee. Their fronts still face the chest direction.
  const forward = garmentForward, signedDepth = template.down ? -depth : depth
  forward[0] = (right[1] * axis[2] - right[2] * axis[1]) * signedDepth
  forward[1] = (right[2] * axis[0] - right[0] * axis[2]) * signedDepth
  forward[2] = (right[0] * axis[1] - right[1] * axis[0]) * signedDepth
  for (let i = 0; i < 3; i++) right[i] *= width
  const jointSide = joint && perpendicularSide(joint.across, joint.axis, jointSideScratch)
  const jointForward = joint && jointSide && crossInto(joint.axis, jointSide, jointForwardScratch)
  const waistRightDelta = hemEase && perpendicularSide(hemEase.waistAcross, hemEase.waistAxis, waistRightScratch)
  if (hemEase && waistRightDelta) {
    crossInto(waistRightDelta, hemEase.waistAxis, waistForwardDelta)
    for (let i = 0; i < 3; i++) {
      waistRightDelta[i] = waistRightDelta[i] * width - right[i]
      waistForwardDelta[i] = waistForwardDelta[i] * depth - forward[i]
      waistCenterDelta[i] = along[i] - hemEase.waistAxis[i] * length
    }
  }
  const headAspect = template.head ? length / width : 0
  const skirt = style.bottomMode === 'skirt'
  // Long shirt hems intersect the skirt as its hem swings with the legs.
  const tuckTorso = kind === 'torso' && !preview && (skirt || !style.untucked)
  const torsoFloor = tuckTorso ? torsoHemFloor(length, skirt) : -Infinity
  const waistSection = tuckTorso && skirt ? bodySection(waistProfiles[Number(style.female)], torsoFloor) : undefined
  const { coordinates, sections, draw } = template
  if (batch.refit) {
    writeFittedGarment(
      batch,
      target.data,
      0,
      template,
      a,
      width,
      depth,
      headAspect,
      torsoFloor,
      waistSection,
      axis,
      true,
      joint,
      jointSide,
      jointForward,
      thighStretch,
      hemEase,
      legClip,
      batch.refit.pose
    )
    return
  }
  const packed = !!draw.topology && !!target.packGarmentPose
  const budget = target.garmentColorBudget
  if (draw.topology && packed && budget && budget.remaining > 0 && template.flatRings && !thighStretch && !legClip && !hemEase && !tuckTorso) {
    const { points, rings } = rigidGarmentPattern(template)
    const jointRing = joint && rings.get(joint.height)
    if (!jointRing || budget.remaining >= 2 && sections.length > 1) {
      const jointed = jointRing && joint && jointSide && jointForward ? jointRing : undefined
      const pose = rigidGarmentPose(
        points,
        draw.positionOffsets,
        a[0],
        a[1],
        a[2],
        right[0],
        right[1],
        right[2],
        forward[0],
        forward[1],
        forward[2],
        along,
        headAspect,
        draw.headDetails,
        jointed && jointedRigidRanges(template, points, jointed),
        target
      )
      if (jointed && joint && jointSide && jointForward) {
        // The elbow or knee ring uses the joint plane. All other rings follow the limb basis.
        writeGarmentSection(
          pose.values,
          1,
          joint.center[0],
          joint.center[1],
          joint.center[2],
          jointSide[0] * width,
          jointSide[1] * width,
          jointSide[2] * width,
          jointForward[0] * depth,
          jointForward[1] * depth,
          jointForward[2] * depth,
          undefined,
          true
        )
      }
      appendSurfaceSpan(target, draw.topology, draw.vertices, true, pose)
      budget.remaining -= pose.sections.length
      reserveFloats(target, draw.vertices.length)
      target.length += draw.vertices.length
      return
    }
  }
  // Fitted cloth and hem clipping are evaluated per vertex on the GPU from each section's shape texels.
  const ranges = packed && budget && budget.remaining >= sections.length ? fittedSectionRanges(template) : undefined
  const colorPose: GarmentColorPose | undefined = ranges
    && (reusableGarmentPose(target, coordinates, draw.positionOffsets, ranges, headAspect, draw.headDetails)
      ?? {
        coordinates,
        positionOffsets: draw.positionOffsets,
        sections: ranges,
        values: acquireGarmentValues(sections.length),
        revision: 0,
        complete: true,
        headAspect,
        headDetails: draw.headDetails
      })
  if (colorPose && batch.capture && (hemEase || legClip || waistSection)) {
    batch.capture.push({ mesh: template, pose: colorPose, kind, width, depth, part: -1, start: target.length / 11 })
  }
  if (colorPose && budget) budget.remaining -= sections.length
  if (draw.topology) appendSurfaceSpan(target, draw.topology, draw.vertices, packed, colorPose)
  if (packed) reserveFloats(target, draw.vertices.length)
  else prepareVertexTemplate(target, draw.vertices, !draw.topology)
  if (packed && template.flatRings && !colorPose && !hemEase && !legClip && !waistSection) {
    writePackedGarment(target, template, a, width, depth, headAspect, torsoFloor, joint, jointSide, jointForward, thighStretch)
    target.length += draw.vertices.length
    return
  }
  writeFittedGarment(
    batch,
    target.data,
    target.length,
    template,
    a,
    width,
    depth,
    headAspect,
    torsoFloor,
    waistSection,
    axis,
    packed,
    joint,
    jointSide,
    jointForward,
    thighStretch,
    hemEase,
    legClip,
    colorPose
  )
  target.length += draw.vertices.length
}

function writeFittedGarment(
  batch: GarmentPoseBatch,
  buffer: Float32Array,
  base: number,
  template: GarmentMesh,
  a: Vec3,
  width: number,
  depth: number,
  headAspect: number,
  torsoFloor: number,
  waistSection: ReturnType<typeof bodySection> | undefined,
  axis: Vec3,
  packed: boolean,
  joint: GarmentJoint | undefined,
  jointSide: Vec3 | undefined,
  jointForward: Vec3 | undefined,
  thighStretch: Vec3 | undefined,
  hemEase: SkirtEase | undefined,
  legClip: LegClip | undefined,
  colorPose: GarmentColorPose | undefined
) {
  const { coordinates, sections, draw } = template
  const along = garmentAlong, right = garmentRight, forward = garmentForward
  const lap = hemEase?.lap
  const waistRightDelta = hemEase ? waistRightScratch : undefined
  const destinations = packed ? undefined : garmentDestinations(template)
  // A color pose sends every ring to the GPU, so only CPU-posed packed garments need positions.
  const positions = packed && !colorPose ? batch.reserve(template, headAspect, colorPose) : undefined
  const clipNormal = legClip?.axis, clipHem = legClip?.hem
  const clipDirection = clipNormal && (legClip?.lap ? scale(axis, 1 / dot(axis, clipNormal)) : clipNormal)
  const lapFloor = lap?.floor ?? -Infinity
  const supportedHalfWidth = lap?.supportedHalfWidth
  const clipped = !!(colorPose && clipHem && clipNormal && clipDirection)
  const values = colorPose?.values
  let sectionIndex = -1
  let corner = 0
  function writePoint(index: number, x: number, y: number, z: number) {
    if (!destinations) {
      if (!positions) throw new Error('GPU-posed garment points have no CPU destination')
      positions[index] = x
      positions[index + 1] = y
      positions[index + 2] = z
      return
    }
    if (clipHem && clipNormal && clipDirection) {
      const excess = 0.002 + (x - clipHem[0]) * clipNormal[0] + (y - clipHem[1]) * clipNormal[1] + (z - clipHem[2]) * clipNormal[2]
      if (excess > 0) {
        x -= excess * clipDirection[0]
        y -= excess * clipDirection[1]
        z -= excess * clipDirection[2]
      }
    }
    const end = destinations.ends[index / 3]
    for (; corner < end; corner++) {
      const out = base + destinations.floatOffsets[corner]
      buffer[out] = x
      buffer[out + 1] = y
      buffer[out + 2] = z
    }
  }
  const [rightX, rightY, rightZ] = right, [frontX, frontY, frontZ] = forward
  let radialRise: Vec3 | undefined
  // Each cross-section shares its joint, waist and stretch transform for this pose.
  for (const section of sections) {
    sectionIndex++
    const { y, start, end } = section
    const atJoint = joint && jointSide && jointForward && y === joint.height
    const height = Math.max(y, torsoFloor)
    const tucked = waistSection && y <= torsoFloor ? waistSection : undefined
    if (!hemEase && !tucked && (atJoint || !section.radial || colorPose && !lap)) {
      let cx = a[0] + along[0] * height, cy = a[1] + along[1] * height, cz = a[2] + along[2] * height
      let rx = rightX, ry = rightY, rz = rightZ, fx = frontX, fy = frontY, fz = frontZ
      if (atJoint) {
        cx = joint.center[0]
        cy = joint.center[1]
        cz = joint.center[2]
        rx = jointSide[0] * width
        ry = jointSide[1] * width
        rz = jointSide[2] * width
        fx = jointForward[0] * depth
        fy = jointForward[1] * depth
        fz = jointForward[2] * depth
      } else if (thighStretch && section.stretch) {
        cx += thighStretch[0] * section.stretch
        cy += thighStretch[1] * section.stretch
        cz += thighStretch[2] * section.stretch
      }
      if (values) {
        writeGarmentSection(
          values,
          sectionIndex,
          cx,
          cy,
          cz,
          rx,
          ry,
          rz,
          fx,
          fy,
          fz,
          section.radial && !atJoint ? (radialRise ??= scale(axis, width)) : undefined,
          !!atJoint
        )
        if (clipped) {
          writeGarmentShape(
            values,
            sectionIndex,
            garmentClipMode,
            1,
            1,
            0,
            unboundedGarmentShape,
            unboundedGarmentShape,
            0,
            0,
            0,
            -unboundedGarmentShape,
            clipHem,
            clipNormal,
            clipDirection
          )
        }
        continue
      }
      if (positions) {
        // Small rings cost less to pose directly than to marshal through the Wasm batch.
        if (batch.sections && !legClip && end - start > 48) {
          batch.sections.section(coordinates, start, end, positions, cx, cy, cz, rx, ry, rz, fx, fy, fz)
        } else poseRigidSection(positions, coordinates, start, end, cx, cy, cz, rx, ry, rz, fx, fy, fz)
      } else if (destinations && !legClip) {
        corner = scatterRigidSection(
          buffer,
          coordinates,
          destinations.ends,
          destinations.floatOffsets,
          base,
          start,
          end,
          corner,
          cx,
          cy,
          cz,
          rx,
          ry,
          rz,
          fx,
          fy,
          fz
        )
      } else {
        for (let i = start; i < end; i += 3) {
          const x = coordinates[i], z = coordinates[i + 1]
          writePoint(i, cx + rx * x + fx * z, cy + ry * x + fy * z, cz + rz * x + fz * z)
        }
      }
      continue
    }
    // Stretch the seated cloth from the lap opening to the base of the fitted waistband.
    const waist = lap ? Math.min(1, y / skirtBandStart) : hemEase ? section.waistBlend : 0
    const waistCenter = waist * (1 - (lap ? Math.max(y, skirtBandStart) : y))
    const stretch = thighStretch ? section.stretch : 0
    for (let i = 0; i < 3; i++) {
      if (atJoint) {
        sectionCenter[i] = joint.center[i]
        sectionRight[i] = jointSide[i] * width
        sectionForward[i] = jointForward[i] * depth
      } else {
        sectionCenter[i] = a[i] + along[i] * height + waistCenter * (hemEase ? waistCenterDelta[i] : 0) + stretch * (thighStretch?.[i] ?? 0)
        sectionRight[i] = right[i] + waist * (waistRightDelta?.[i] ?? 0)
        sectionForward[i] = forward[i] + waist * (hemEase ? waistForwardDelta[i] : 0)
      }
    }
    const [cx, cy, cz] = sectionCenter, [rx, ry, rz] = sectionRight, [fx, fy, fz] = sectionForward
    const flare = lap ? 1 - waist : section.flare
    const widthScale = hemEase ? 1 + hemEase.width * flare : 1
    const depthScale = hemEase ? 1 + hemEase.depth * flare : 1
    const rear = hemEase ? hemEase.rearEase * section.rear / depth : 0
    const tuckedHalfWidth = tucked ? tucked.width * 0.43 : 0, tuckedHalfDepth = tucked ? tucked.depth * 0.43 : 0
    if (values) {
      // Same shaping as the CPU loop below: hem ease scales with open clamps, tucking clamps at unit scale.
      writeGarmentSection(values, sectionIndex, cx, cy, cz, rx, ry, rz, fx, fy, fz, atJoint ? undefined : (radialRise ??= scale(axis, width)))
      writeGarmentShape(
        values,
        sectionIndex,
        garmentFittedMode | (clipped ? garmentClipMode : 0),
        widthScale,
        depthScale,
        rear,
        !hemEase && tucked ? tuckedHalfWidth : unboundedGarmentShape,
        !hemEase && tucked ? tuckedHalfDepth : unboundedGarmentShape,
        supportedHalfWidth === undefined ? 0 : flare,
        supportedHalfWidth ?? 0,
        width,
        lapFloor === -Infinity ? -unboundedGarmentShape : lapFloor,
        clipped ? clipHem : undefined,
        clipNormal,
        clipDirection
      )
      continue
    }
    const axisX = axis[0], axisY = axis[1], axisZ = axis[2]
    for (let i = start; i < end; i += 3) {
      let x = coordinates[i], z = coordinates[i + 1]
      if (hemEase) {
        x *= widthScale
        z = z * depthScale - (z < 0 ? rear * Math.min(1, -z / 0.35) : 0)
      } else if (tucked) {
        x = Math.sign(x) * Math.min(Math.abs(x), tuckedHalfWidth)
        z = Math.sign(z) * Math.min(Math.abs(z), tuckedHalfDepth)
      }
      // Beyond the thighs the loose sides hang down, tapering back to the fixed waistband.
      const drop = supportedHalfWidth === undefined ? 0 : flare * Math.max(0, Math.abs(x * width) - supportedHalfWidth)
      const rise = atJoint ? 0 : coordinates[i + 2] * width
      writePoint(
        i,
        cx + rx * x + fx * z + axisX * rise,
        Math.max(lapFloor, cy + ry * x + fy * z + axisY * rise - drop),
        cz + rz * x + fz * z + axisZ * rise
      )
    }
  }
  if (clipHem && clipNormal && positions && clipDirection) {
    const direction = clipDirection
    for (let i = 0; i < coordinates.length; i += 3) {
      const excess = 0.002 + (positions[i] - clipHem[0]) * clipNormal[0] + (positions[i + 1] - clipHem[1]) * clipNormal[1]
        + (positions[i + 2] - clipHem[2]) * clipNormal[2]
      if (excess > 0) {
        positions[i] -= excess * direction[0]
        positions[i + 1] -= excess * direction[1]
        positions[i + 2] -= excess * direction[2]
      }
    }
  }
  if (!packed) {
    const headDetails = draw.headDetails
    for (let i = 0; i < headDetails.length; i++) {
      const offset = headDetails[i][0], detail = headDetails[i][1]
      buffer[base + offset] = detail + (detail < 0 ? -headAspect : headAspect)
    }
  }
}

// Section shape texels 3-8 for garment-position.glsl. Large finite bounds stand in for "no limit".
const garmentFittedMode = 1, garmentClipMode = 2
const unboundedGarmentShape = 3e38
function writeGarmentShape(
  values: Float64Array,
  section: number,
  mode: number,
  widthScale: number,
  depthScale: number,
  rear: number,
  clampX: number,
  clampZ: number,
  flare: number,
  supportedHalfWidth: number,
  width: number,
  floor: number,
  hem: Vec3 | undefined,
  normal: Vec3 | undefined,
  direction: Vec3 | undefined
) {
  const at = section * garmentSectionStride + garmentShapeOffset
  values[at] = mode
  values[at + 1] = widthScale
  values[at + 2] = depthScale
  values[at + 3] = rear
  values[at + 4] = clampX
  values[at + 5] = clampZ
  values[at + 6] = flare
  values[at + 7] = supportedHalfWidth
  values[at + 8] = width
  values[at + 9] = floor
  values[at + 10] = 0
  values[at + 11] = 0
  for (let axis = 0; axis < 3; axis++) {
    values[at + 12 + axis] = hem ? hem[axis] : 0
    values[at + 16 + axis] = hem && normal ? normal[axis] : 0
    values[at + 20 + axis] = hem && direction ? direction[axis] : 0
  }
  values[at + 15] = values[at + 19] = values[at + 23] = 0
}

// Section ranges are fixed per template, so poses share them instead of rebuilding them each frame.
const fittedRanges = new WeakMap<GarmentMesh, readonly GarmentSectionPose[]>()
const jointedRanges = new WeakMap<GarmentMesh, Map<number, readonly GarmentSectionPose[]>>()

function fittedSectionRanges(template: GarmentMesh) {
  let ranges = fittedRanges.get(template)
  if (!ranges) fittedRanges.set(template, ranges = template.sections.map(({ start, end }) => ({ first: start, end })))
  return ranges
}

function jointedRigidRanges(template: GarmentMesh, points: Float64Array, ring: GarmentSection) {
  let byRing = jointedRanges.get(template)
  if (!byRing) jointedRanges.set(template, byRing = new Map())
  let ranges = byRing.get(ring.start)
  if (!ranges) byRing.set(ring.start, ranges = [{ first: 0, end: points.length }, { first: ring.start, end: ring.end }])
  return ranges
}

const quadOrder = [0, 1, 2, 0, 2, 3], quadCorners = [0, 1, 2, 3], triOrder = [0, 1, 2]

function indexGarmentDraw(draw: GarmentDraw, faces: Face[], points: number, corners: number, indexCount: number) {
  const indices = new Uint32Array(indexCount)
  const first = garmentIndexScratch.acquire(points)
  const next = garmentIndexScratch.acquire(corners)
  const originals = garmentIndexScratch.acquire(corners)
  let vertexCount = 0
  try {
    first.fill(-1, 0, points)
    const details = draw.headDetails.length ? new Map(draw.headDetails) : undefined
    const headDetails: GarmentDraw['headDetails'] = []
    let corner = 0, out = 0
    for (const face of faces) {
      const count = face.indices.length === 4 ? 4 : 3
      for (let i = 0; i < count; i++, corner++) {
        const point = draw.positionOffsets[corner] / 3, at = corner * 11
        let index = first[point]
        // Positions can be shared across panels only where all paint, UV and face attributes agree.
        while (index >= 0) {
          const other = originals[index] * 11
          let attr = 3
          while (attr < 11 && draw.vertices[at + attr] === draw.vertices[other + attr]) attr++
          if (attr === 11 && (!details || details.get(at + 10) === details.get(other + 10))) break
          index = next[index]
        }
        if (index < 0) {
          index = vertexCount++
          originals[index] = corner
          next[index] = first[point]
          first[point] = index
        }
        indices[out + i] = index
      }
      // Emit the same two triangles without preparing either shared corner twice.
      if (count === 4) {
        indices[out + 5] = indices[out + 3]
        indices[out + 4] = indices[out + 2]
        indices[out + 3] = indices[out]
        out += 6
      } else out += 3
    }
    const vertices = new Float32Array(vertexCount * 11), positionOffsets = new Uint32Array(vertexCount)
    const packedDetails = new Float32Array(vertexCount)
    // Keep every copy of a point together (UV seams, paint and face shading).
    // Reuse the linked list as the old-to-new remap once each point is consumed.
    const pointEnds = new Uint32Array(points)
    let slot = 0
    for (let point = 0; point < points; point++) {
      let index = first[point]
      while (index >= 0) {
        const original = originals[index], at = original * 11
        const detail = details?.get(at + 10)
        if (detail !== undefined) headDetails.push([slot * 11 + 10, detail])
        for (let j = 3; j < 11; j++) vertices[slot * 11 + j] = draw.vertices[at + j]
        positionOffsets[slot] = point * 3
        packedDetails[slot] = vertices[slot * 11 + 10]
        const following = next[index]
        next[index] = slot++
        index = following
      }
      pointEnds[point] = slot
    }
    for (let i = 0; i < indexCount; i++) indices[i] = next[indices[i]]
    return { vertices, positionOffsets, headDetails, topology: { indices, vertexCount }, packedDetails, pointEnds }
  } finally {
    garmentIndexScratch.release(originals)
    garmentIndexScratch.release(next)
    garmentIndexScratch.release(first)
  }
}

function prepareGarmentMesh({ points, faces }: Template, simple: boolean, indexed: boolean, down: boolean, head: boolean): GarmentMesh {
  // Adjacent pleats and chest panels reference the same pattern points.
  const rings = new Map<number, Point[]>()
  const unique = new Set(points)
  for (const point of unique) {
    let ring = rings.get(point[1])
    if (!ring) rings.set(point[1], ring = [])
    ring.push(point)
  }
  const coordinates = new Float64Array(unique.size * 3)
  const offsets = new Map<Point, number>()
  const sections: GarmentSection[] = []
  const atPosition = new Map<string, number>()
  let end = 0, flatRings = true
  for (const [y, ring] of rings) {
    const start = end
    let radial = false
    // Faces with different materials can still share the same posed point.
    // Small rings fit in a short numeric scan, avoiding coordinate strings.
    const lookup = ring.length > 24 ? atPosition : undefined
    lookup?.clear()
    for (const point of ring) {
      const x = point[0], z = point[2], rise = point[3] ?? 0
      let existing = end
      if (lookup) {
        const key = `${x}:${z}:${rise}`
        existing = lookup.get(key) ?? end
        if (existing === end) lookup.set(key, end)
      } else {
        for (let at = start; at < end; at += 3) {
          if (coordinates[at] !== x || coordinates[at + 1] !== z || coordinates[at + 2] !== rise) continue
          existing = at
          break
        }
      }
      offsets.set(point, existing)
      if (existing !== end) continue
      coordinates[end++] = x
      coordinates[end++] = z
      coordinates[end++] = rise
      radial ||= !!rise
    }
    flatRings &&= !radial
    sections.push({
      start,
      end,
      y,
      radial,
      flare: Math.sqrt(Math.max(0, 1 - y / skirtBandStart)),
      waistBlend: smoothstep(0.40, 0.73, y),
      rear: Math.min(y / 0.45, (1 - y) / 0.27),
      stretch: 1 - smoothstep(0, 0.35, y)
    })
  }
  // Paint, materials and UVs are shared by every pose using this garment.
  let indexCount = 0, corners = 0
  for (const face of faces) {
    const quad = face.indices.length === 4
    indexCount += quad ? 6 : 3
    corners += quad && indexed ? 4 : quad ? 6 : 3
  }
  const vertices = indexed ? garmentBuildVertices.acquire(corners * 11) : new Float32Array(corners * 11)
  const positionOffsets = indexed ? garmentBuildOffsets.acquire(corners) : new Uint32Array(corners)
  const pointOffsets = garmentBuildOffsets.acquire(points.length)
  const headDetails: GarmentDraw['headDetails'] = []
  let vertex = 0
  try {
    for (let i = 0; i < points.length; i++) {
      const offset = offsets.get(points[i])
      if (offset === undefined) throw new Error('Garment point has no vertex offset')
      pointOffsets[i] = offset
    }
    for (const { indices, paint, tone, tones, uv, detail, expression, bevel } of faces) {
      const marker = expression !== undefined && !simple
        ? characterFaceMaterial - expression
        : paint.logo && uv && !simple
        ? characterLogoMaterial + 1 - paint.logo
        : characterMaterial(!!paint.skin, simple)
      const [r, g, blue] = paint.color
      const headDetail = detail && detail > 0 ? bevel ? -8 - 4 * detail : 4 * detail : 0
      const baseDetail = headDetail ? 0 : bevel ? -8 - (detail ?? 0) : detail ?? 0
      const order = indices.length === 4 ? indexed ? quadCorners : quadOrder : triOrder
      for (let corner = 0; corner < order.length; corner++) {
        const i = order[corner]
        positionOffsets[vertex] = pointOffsets[indices[i]]
        const at = vertex++ * 11
        const shade = tone * (tones?.[i] ?? 1)
        vertices[at + 3] = r * shade
        vertices[at + 4] = g * shade
        vertices[at + 5] = blue * shade
        vertices[at + 6] = 0.02
        vertices[at + 7] = marker
        vertices[at + 8] = uv?.[i * 2] ?? 0
        vertices[at + 9] = uv?.[i * 2 + 1] ?? 0
        vertices[at + 10] = baseDetail
        if (headDetail) headDetails.push([at + 10, headDetail])
      }
    }
    const original = { vertices, positionOffsets, headDetails }
    const draw = indexed ? indexGarmentDraw(original, faces, end / 3, corners, indexCount) : original
    return { coordinates: coordinates.subarray(0, end), rigidPattern: undefined, sections, draw, flatRings, down, head, destinations: undefined }
  } finally {
    garmentBuildOffsets.release(pointOffsets)
    if (indexed) {
      garmentBuildVertices.release(vertices)
      garmentBuildOffsets.release(positionOffsets)
    }
  }
}

function calfKneeRing(style: ResolvedPlayerStyle): Ring {
  const covered = style.pantsLength === 'long' || style.pantsLength === 'capri'
  return [calfKneeHeight, covered ? 1.30 : 1.01, covered ? 1.23 : 1]
}

// Sweep a five-sided cord along its path so it has thickness from either shoulder.
function bagCord(p: Pattern, path: Vec3[], radius: number, across: Vec3, paint: Paint) {
  const rings = path.map((center, i) => {
    const tangent = normalize(subtract(path[Math.min(i + 1, path.length - 1)], path[Math.max(0, i - 1)]))
    const normal = normalize(cross(tangent, across)), side = cross(normal, tangent)
    return Array.from({ length: 5 }, (_, k): Point => {
      const angle = 2 * Math.PI * k / 5
      const x = radius * Math.cos(angle), y = radius * Math.sin(angle)
      return [center[0] + side[0] * x + normal[0] * y, center[1] + side[1] * x + normal[1] * y, center[2] + side[2] * x + normal[2] * y]
    })
  })
  for (let i = 1; i < rings.length; i++) {
    for (let k = 0; k < 5; k++) {
      const next = (k + 1) % 5
      p.face([rings[i - 1][k], rings[i - 1][next], rings[i][next], rings[i][k]], paint, 0.82 + 0.045 * k)
    }
  }
}

function cutZipBackpack(p: Pattern, canvas: Paint, panel: Paint, trim: Paint) {
  const metal = { color: silver }
  p.loft([[0, 0.73, 0.42], [0.08, 0.93, 0.52], [0.49, 1.00, 0.55], [0.76, 0.86, 0.49], [0.92, 0.63, 0.39], [0.98, 0.38, 0.28]], canvas, {
    back: panel
  })
  p.loft([[0.035, 0.68, 0.17, 0, -0.24], [0.12, 0.84, 0.22, 0, -0.27], [0.48, 0.76, 0.19, 0, -0.26]], trim)
  p.face([[-0.29, 0.32, -0.378], [-0.29, 0.339, -0.378], [0.27, 0.444, -0.368], [0.27, 0.425, -0.368]], metal)
  p.loft([[0.313, 0.031, 0.023, 0.23, -0.386], [0.43, 0.045, 0.027, 0.24, -0.379]], metal)
}

export function zipBackpackProp(color: Vec3) {
  const p = pattern(false, false, false)
  const canvas = { color }, trim = { color: scale(color, 0.72) }, strap = { color: scale(color, 0.83) }
  cutZipBackpack(p, canvas, canvas, trim)
  for (const side of [-1, 1]) {
    bagCord(
      p,
      [
        [side * 0.13, 0.88, 0.17],
        [side * 0.19, 0.81, 0.28],
        [side * 0.23, 0.63, 0.39],
        [side * 0.30, 0.32, 0.38],
        [side * 0.30, 0.12, 0.30],
        [side * 0.27, 0.08, 0.21]
      ],
      0.032,
      [1, 0, 0],
      strap
    )
  }
  bagCord(
    p,
    [[-0.13, 0.94, 0.035], [-0.12, 1.03, 0.035], [-0.07, 1.075, 0.035], [0.07, 1.075, 0.035], [0.12, 1.03, 0.035], [0.13, 0.94, 0.035]],
    0.021,
    [0, 0, 1],
    strap
  )

  const vertices: Vertex[] = []
  const points = p.mesh.points.map(([x, y, z]): Vec3 => [-x * 0.58, y * 0.62, -z * 0.58])
  for (const { indices, paint, tone } of p.mesh.faces) {
    const tint = scale(paint.color, tone)
    for (let i = 1; i + 1 < indices.length; i++) {
      addTriangle(vertices, points[indices[0]], points[indices[i]], points[indices[i + 1]], tint, 0)
    }
  }
  return new Float32Array(vertices.flat())
}

function cutGarment(p: Pattern, part: GarmentPart, s: ResolvedPlayerStyle, side: number, preview: boolean, hair: number, reduced: boolean) {
  const { loft, face } = p
  const cloth = { color: s.shirtLight, logo: s.fabricPrint }, dark = { color: s.shirt, logo: s.fabricPrint }, rib = { color: scale(s.shirt, 0.81) }
  const skin = { color: s.skin, skin: true }, shadow = { color: scale(s.skin, 0.78), skin: true }
  const pants = { color: s.pants }, black = { color: ink }, metal = { color: silver }
  const jacket = isTrackJacket(s.topMode), hoodie = s.topMode === 'pullover'
  const armElbow: Ring = [1, 0.055 / 0.07, 0.05 / 0.065]
  const sleeveElbow: Ring = [1, 1.05, 1.02]
  const shapedElbow: Ring = [1, 1.24, 1.13]
  const front = { ...cloth, logo: s.frontPrint }, back = { ...cloth, logo: s.backPrint }
  function bellyButton(depth: number) {
    face([[-0.014, 0.124, depth - 0.001], [-0.023, 0.150, depth + 0.002], [-0.004, 0.175, depth], [0.013, 0.141, depth]], {
      color: scale(s.skin, 0.60),
      skin: true
    })
  }
  switch (part) {
    case 'torso':
      if (s.topMode === 'zip-track-jacket') {
        loft([[-0.04, 1.03, 1.02], [0.08, 1.13, 1.10], [0.70, 1.12, 1.08], [0.94, 1.07, 1.04], [1.02, 0.87, 0.90]], cloth, {
          front,
          back,
          collar: rib
        })
        loft([[-0.045, 1.055, 1.045], [0.06, 1.14, 1.12]], rib)
        face([[-0.013, 0.05, 0.568], [0.013, 0.05, 0.568], [0.013, 0.94, 0.536], [-0.013, 0.94, 0.536]], metal)
      } else if (jacket) {
        if (!preview) {
          loft([[-0.06, 0.94, 0.84], [0.17, 0.89, 0.87], [0.28, 0.91, 0.88]], skin, { tones: [0.98, 1, 0.74] })
          bellyButton(0.45)
        }
        loft([[0.257, 0.91, 0.90], [0.64, 0.98, 0.93], [0.89, 0.79, 0.84]], black)
        // The lining spans the back. The two raised fronts leave the crop top and waist exposed.
        loft([[0.16, 1.06, 0.72, 0, -0.20], [0.83, 1.10, 0.81, 0, -0.17], [0.99, 0.91, 0.72, 0, -0.15]], dark, { back })
        const logo = logos[s.frontPrint % logos.length]
        const panel = logo !== 'None' && logo !== 'Chest label' && logo !== 'Chest star'
        for (const sign of [-1, 1]) {
          loft(
            [
              [0.145, 0.445, 0.57, sign * 0.307, 0.275],
              [0.73, 0.449, 0.58, sign * 0.303, 0.28],
              [0.96, 0.420, 0.52, sign * 0.282, 0.24],
              [1.035, 0.38, 0.50, sign * 0.259, 0.22]
            ],
            cloth,
            { front: sign === 1 ? { ...front, panel } : cloth }
          )
          face([[sign * 0.090, 0.15, 0.499], [sign * 0.104, 0.15, 0.520], [sign * 0.095, 0.85, 0.535], [sign * 0.083, 0.85, 0.507]], {
            color: scale(s.shirtLight, 1.24)
          })
        }
      } else if (s.topMode === 'chore-jacket' || s.topMode === 'rugby') {
        const workwear = s.topMode === 'chore-jacket'
        const trim = workwear ? rib : { color: cream }
        const hem = s.untucked ? -0.24 : workwear ? -0.15 : -0.06
        loft([[hem, s.untucked ? 1.22 : 1.10, s.untucked ? 1.23 : 1.06], [0.63, 1.09, 1.06], [0.91, 1.07, 1.02], [1.0, 0.94, 0.92]], cloth, {
          front,
          back,
          collar: trim
        })
        const placketEnd = workwear ? hem : 0.74
        face([[-0.023, placketEnd, 0.537], [0.023, placketEnd, 0.537], [0.023, 0.94, 0.518], [-0.023, 0.94, 0.518]], trim)
        for (const sign of [-1, 1]) {
          face([[sign * 0.04, 0.89, 0.533], [sign * 0.15, 0.79, 0.546], [sign * 0.32, 0.955, 0.493], [sign * 0.20, 1.004, 0.448]], trim)
          if (workwear) {
            loft(
              [
                [0.02, 0.25, 0.055, sign * 0.30, 0.534],
                [0.07, 0.32, 0.075, sign * 0.30, 0.536],
                [0.33, 0.32, 0.09, sign * 0.30, 0.54],
                [0.36, 0.33, 0.095, sign * 0.30, 0.54]
              ],
              rib,
              { bands: [rib, rib, dark] }
            )
          }
        }
      } else if (hoodie || s.topMode === 'muscle-tee') {
        const hem = hoodie ? -0.13 : -0.12
        const chest: Ring[] = s.female ? [[0.65, 1.085, 1.08]] : []
        loft([[hem, 1.09, 1.05], [hem + 0.09, 1.12, 1.09], [0.44, 1.12, 1.11], ...chest, [0.91, 1.04, 1.04], [0.995, 0.92, 0.94]], cloth, {
          front,
          back,
          collar: hoodie ? undefined : rib,
          tones: [0.82, 0.96, 1.04, ...chest.map(() => 1.02), 1, 0.80]
        })
        if (hoodie) {
          loft([[0.87, 0.85, 0.90, 0, -0.075], [0.96, 1.06, 1.19, 0, -0.037], [1.087, 0.94, 1.06, 0, -0.055]], rib)
          for (const sign of [-1, 1]) {
            face([[0, 0.885, 0.46], [sign * 0.40, 0.942, 0.56], [sign * 0.36, 1.003, 0.54], [sign * 0.08, 0.953, 0.563]], {
              color: scale(s.shirt, 0.88)
            })
          }
          loft([[0.015, 0.85, 0.135, 0, 0.55], [0.12, 0.84, 0.17, 0, 0.57], [0.37, 0.60, 0.10, 0, 0.56]], dark, { bands: [rib, dark] })
          for (const sign of [-1, 1]) {
            face([[sign * 0.413, 0.09, 0.651], [sign * 0.275, 0.37, 0.613], [sign * 0.250, 0.37, 0.614], [sign * 0.379, 0.09, 0.653]], {
              color: scale(s.shirt, 1.48)
            })
            const cordX = sign * 0.19, endX = sign * 0.175
            const tip = 0.67 + sign * 0.028, join = 0.72 + sign * 0.028
            face([[cordX - 0.016, tip, 0.611], [cordX + 0.016, tip, 0.611], [cordX + 0.016, join, 0.610], [cordX - 0.016, join, 0.610]], metal)
            face([[cordX - 0.016, join, 0.610], [cordX + 0.016, join, 0.610], [endX + 0.012, 0.95, 0.559], [endX - 0.012, 0.95, 0.559]], {
              color: [0.44, 0.42, 0.45]
            })
          }
        }
      } else {
        const fitted = isFittedTop(s.topMode)
        const bare = s.topMode === 'skin' || s.topMode === 'chest'
        const skinBody = bare || fitted
        const hem = s.untucked ? -0.24 : skinBody ? -0.035 : -0.065
        const base = skinBody ? skin : cloth
        const rings: Ring[] = skinBody
          ? torsoRings(s.female, hem)
          : [[hem, s.untucked ? 1.20 : 0.98, s.untucked ? 1.21 : 0.97], [0.65, 1.027, 1.002], [0.92, 1.04, 1], [1, 0.91, 0.88]]
        const tones = skinBody ? [0.83, 0.97, 1, 1, 0.98, 0.92] : [0.94, 1, 1, 0.92]
        const tank = s.topMode === 'tank'
        if (tank) {
          // The tank encloses the waist on every side. Start the skin inside the fabric below the armholes.
          rings.splice(0, 3, fittedBodyRing(rings, 0.52))
          tones.splice(0, 3, 1)
        }
        loft(rings, base, {
          front: skinBody ? undefined : front,
          back: skinBody ? undefined : back,
          collar: skinBody ? undefined : rib,
          tones,
          open: tank ? 'start' : undefined
        })
        if (bare || (fitted && s.topMode !== 'tank')) bellyButton(0.50)
        if (bare) {
          const shaped = s.topMode === 'chest'
          const segments = reduced ? 6 : 8
          for (const x of [-0.214, 0.214]) {
            const y = 0.64
            function ring(radius: number, z: number): Point[] {
              return Array.from({ length: segments }, (_, i) => {
                const angle = i * 2 * Math.PI / segments
                // Use torso width for both radii so pose-dependent torso length cannot stretch the circle.
                return [x + Math.cos(angle) * radius, y, z, Math.sin(angle) * radius]
              })
            }
            const rim = shaped ? [ring(0.196, 0.455), ring(0.145, 0.668)] : []
            const shade = ring(0.037, shaped ? 0.737 : 0.505)
            const center: Point = [x, y, shaped ? 0.75 : 0.505]
            // Bury the outer rim inside the torso so the domes meet the skin without an open edge.
            const rings = [...rim, shade]
            const inner = rings[rings.length - 1]
            for (let i = 0; i < segments; i++) {
              const next = (i + 1) % segments
              for (let j = 1; j < rings.length; j++) {
                const outer = rings[j - 1], inner = rings[j]
                face([outer[i], outer[next], inner[next], inner[i]], skin)
              }
              face([inner[i], inner[next], center], skin, 1, [1, 1, 0.76])
            }
          }
        }
      }
      break
    case 'bare-arm':
      loft([[-0.035, 0.91, 0.94, -side * 0.38], [0.18, 1.10, 1.02, -side * 0.19], [0.76, 0.95, 0.93], armElbow], skin, {
        tones: [0.76, 0.95, 1, 0.97],
        open: 'end'
      })
      break
    case 'sleeve':
      loft([[-0.065, 0.90, 0.91, -side * 0.23], [0.26, 1.16, 1.11], shapedElbow], dark, {
        stripes: jacket ? -side : 0,
        open: preview ? undefined : 'end'
      })
      break
    case 'forearm':
      loft([[0, shapedElbow[1], shapedElbow[2]], [0.58, 1.36, 1.25], [0.75, 1.08, 0.99], [0.84, 1.03, 0.95]], dark, {
        bands: [dark, dark, rib],
        stripes: jacket ? -side : 0,
        open: preview ? undefined : 'start'
      })
      break
    case 'calf': {
      const long = s.pantsLength === 'long', capri = s.pantsLength === 'capri'
      const knee = calfKneeRing(s)
      const open: 'start' | undefined = preview ? undefined : 'start'
      if (long) {
        loft([knee, [0.34, 1.34, 1.26], [0.92, 1.26, 1.23], [1.035, 1.21, 1.17]], pants, { open, tones: [1, 1, 0.94, 0.82] })
        break
      }
      if (capri) loft([knee, [0.33, 1.28, 1.22]], pants, { open })
      if (!preview) {
        loft([capri ? [0.32, 1.02, 1.01] : knee, [capri ? 0.39 : 0.34, 0.98, 0.97], [0.87, 0.84, 0.89], [1.06, 0.84, 0.88]], skin, {
          open: capri ? undefined : 'start',
          bands: capri ? [shadow, skin, skin] : undefined
        })
      }
      break
    }
    case 'boot-shaft': {
      const boot = { color: s.shoe }
      const sock = sockStyles[s.socks]
      const end = s.boots ? 0.68 : 1.06
      if (sock.start < end && sock.bands.length) {
        const rings: Ring[] = [[sock.start, 1.045, 1.06]]
        const bands: Paint[] = []
        for (const [i, color] of sock.bands.entries()) {
          const edge = Math.min(end, sock.start + (1.06 - sock.start) * (i + 1) / sock.bands.length)
          rings.push([edge, 1.045, 1.06])
          bands.push({ color })
          if (edge === end) break
        }
        loft(rings, bands[0], { bands })
      }
      if (s.boots) loft([[end, 1.24, 1.24], [1.08, 1.20, 1.21]], boot)
      break
    }
    case 'shoe': {
      if (s.swimwear) {
        loft([[-.09, .89, 1.25, 0, -.125], [.29, .96, 1.12, 0, -.06], [.79, 1, .74, 0, .13], [1, .88, .6, 0, .2]], skin)
        break
      }
      const upper = { color: s.shoe }
      if (s.footwearIndex === 2 || s.footwearIndex === 3) {
        const loafer = s.footwearIndex === 3
        const sole = loafer ? black : { color: cream }
        // Foot Z increases toward the ground. Each outsole ends on the same contact plane.
        loft([[-0.12, 1.00, 0.22, 0, 0.39], [0.30, 1.20, 0.22, 0, 0.39], [0.87, 1.18, 0.22, 0, 0.39], [1.06, 0.92, 0.20, 0, 0.40]], sole)
        loft([
          [-0.11, 0.97, 1.10, 0, -0.24],
          [0.30, 1.14, loafer ? 1.10 : 1.36, 0, loafer ? -0.24 : -0.37],
          [0.81, 1.12, 0.78, 0, -0.08],
          [1.04, 0.88, 0.60]
        ], upper)
        if (loafer) {
          loft([[0.43, 1.16, 1.06, 0, -0.24], [0.55, 1.16, 0.99, 0, -0.20]], { color: scale(s.shoe, 0.72) })
        } else {
          for (const y of [0.39, 0.52, 0.65]) {
            const z = -1.06 + (y - 0.30) * 1.18
            face([[-0.30, y, z], [0.30, y, z], [0.27, y + 0.035, z + 0.041], [-0.27, y + 0.035, z + 0.041]], sole)
          }
        }
      } else {
        loft([[-0.12, 0.98, 1.38, 0, -0.19], [0.23, 1.12, 1.62, 0, -0.31], [0.73, 1.16, 1.18, 0, -0.09], [1, 1.07, 0.90, 0, 0.05]], upper, {
          tones: [0.82, 1, 1, 0.93]
        })
      }
      break
    }
    case 'boot':
      // Z points down on a foot. Each section shares the original contact plane at +0.5.
      loft([
        [-0.13, 1.03, 2.26, 0, -0.63],
        [0.26, 1.16, 2.30, 0, -0.65],
        [0.56, 1.20, 1.48, 0, -0.24],
        [0.94, 1.18, 1.38, 0, -0.19],
        [1.0, 1.11, 1.27, 0, -0.135]
      ], { color: s.shoe })
      break
    case 'head':
    case 'sleeping-head':
      loft([[0, 1, 1], [1, 1, 1]], skin, { head: { hair, expression: part === 'sleeping-head' ? renderedFaces.indexOf('Sleeping') : s.faceIndex } })
      break
    case 'headphones': {
      const headset = s.headphoneIndex === 1
      const crown = s.hatIndex || s.hoodUp ? 1.34 : 1.11
      for (const sign of [-1, 1]) {
        if (headset) {
          loft(
            [[0.30, 0.14, 0.23, sign * 0.60], [0.38, 0.23, 0.38, sign * 0.60], [0.62, 0.23, 0.38, sign * 0.60], [0.69, 0.15, 0.25, sign * 0.60]],
            black
          )
          loft([[0.38, 0.05, 0.20, sign * 0.709], [0.59, 0.05, 0.24, sign * 0.709]], metal)
          // Sections sweep from the ear cup up to the middle of the padded band.
          const arch = [
            [0.61, 0.65, 0.045, 0],
            [0.63, crown - 0.23, 0.043, 0.018],
            [0.47, crown - 0.04, 0.023, 0.038],
            [0.23, crown, 0.005, 0.045],
            [0, crown, 0, 0.045]
          ]
          const sections = arch.map(([x, y, dx, dy]): Point[] => [
            [sign * x, y, 0.075],
            [sign * (x + dx), y + dy, 0.075],
            [sign * (x + dx), y + dy, -0.075],
            [sign * x, y, -0.075]
          ])
          for (let i = 1; i < sections.length; i++) {
            const lower = sections[i - 1], upper = sections[i]
            for (let j = 0; j < 4; j++) {
              const next = (j + 1) % 4
              face([lower[j], lower[next], upper[next], upper[j]], black)
            }
          }
        } else {
          loft([
            [0.29, 0.043, 0.052, sign * 0.555, 0.10],
            [0.43, 0.055, 0.066, sign * 0.555, 0.10],
            [0.46, 0.11, 0.15, sign * 0.54, 0.10],
            [0.51, 0.10, 0.13, sign * 0.54, 0.10]
          ], { color: cream })
        }
      }
      break
    }
    case 'neck':
      loft([[0, 1.03, 1.02], [0.35, 1, 1], [1, 0.94, 0.95]], skin, { tones: [0.85, 0.91, 0.66] })
      break
    case 'plain-sleeve': {
      const short = s.topMode === 'shirt'
      const hem = short ? 0.60 : 1
      loft([[-0.055, 0.91, 0.91, -side * 0.30], [0.12, 1.07, 1.04, -side * 0.10], short ? [hem, 1.04, 1.01] : sleeveElbow], cloth, {
        tones: [0.96, 1, short ? 0.86 : 1],
        open: !short && !preview ? 'end' : undefined
      })
      if (short && !preview) loft([[hem, 0.86, 0.90], [hem + 0.07, 0.87, 0.91], armElbow], skin, { bands: [shadow, skin], open: 'end' })
      break
    }
    case 'plain-cuff':
      loft([[0, sleeveElbow[1], sleeveElbow[2]], [0.72, 0.96, 0.98], [0.8, 0.94, 0.96]], cloth, {
        bands: [cloth, dark],
        open: preview ? undefined : 'start'
      })
      break
    case 'hand': {
      const covered = hasLongSleeves(s.topMode)
      const wrist = covered ? hoodie || jacket ? 0.83 : 0.8 : 0
      loft([[wrist, 1, 1], [covered ? wrist + 0.05 : 0.70, 1, 1], [0.977, 1, 1], [1, 0.94, 0.94]], skin, {
        hand: side,
        open: covered ? undefined : 'start',
        bands: covered ? [shadow, skin, skin] : undefined
      })
      break
    }
    case 'thigh': {
      const cargo = s.bottomCut === 'cargo'
      const body = thighRings()
      const [, kneeWidth, kneeDepth] = calfKneeRing(s)
      // Thigh and calf use different base dimensions but share the same physical knee section.
      const knee: Ring = [1, kneeWidth * 0.8, kneeDepth * (0.07 / 0.085)]
      if (s.bottomMode === 'skirt') {
        if (!preview) {
          body[body.length - 1] = knee
          if (s.bottomCut === 'pleated') {
            // Start inside the skirt, above the hem, so a bent thigh cannot expose its hip end.
            body.splice(2, 0, fittedBodyRing(body, miniThighShadowEnd))
            body[0] = fittedBodyRing(body, miniThighStart)
            loft(body, skin, { bands: [shadow, shadow, skin], open: 'end' })
          } else {
            body.splice(2, 0, fittedBodyRing(body, 0.96))
            loft(body, skin, { bands: [shadow, shadow, skin], open: 'end' })
          }
        }
        break
      }
      if (isLingerieBottom(s.bottomCut)) {
        const hem = fittedBodyRing(body, 0.21, 0.10, 0.10)
        const legOpeningSide = side
        loft([fittedBodyRing(body, 0, 0.23, 0.22), fittedBodyRing(body, 0.055, 0.23, 0.22), hem], pants, {
          bands: [{ color: s.pantsDark }, pants],
          legOpeningSide
        })
        if (!preview) loft([hem, fittedBodyRing(body, 0.54), knee], skin, { open: 'end', legOpeningSide })
        if (s.bottomCut === 'garter') {
          loft([fittedBodyRing(body, 0.49, 0.055, 0.055), fittedBodyRing(body, 0.55, 0.055, 0.055)], pants)
          const x = side * 0.21
          face([[x - 0.025, 0.18, 0.514], [x + 0.025, 0.18, 0.514], [x + 0.025, 0.52, 0.485], [x - 0.025, 0.52, 0.485]], pants)
        }
        break
      }
      const fullLeg = s.pantsLength === 'long' || s.pantsLength === 'capri'
      const hem = fullLeg ? 1 : cargo ? 0.90 : s.bottomCut === 'boxy' ? 0.58 : s.pantsLength === 'very-short' ? 0.42 : 0.81
      loft(
        [
          fittedBodyRing(body, 0, 0.23, 0.22),
          fittedBodyRing(body, 0.20, cargo ? 0.56 : 0.26, cargo ? 0.52 : 0.26),
          fittedBodyRing(body, hem - (fullLeg ? 0.17 : 0.10), cargo ? 0.73 : 0.30, cargo ? 0.62 : 0.26),
          fullLeg ? knee : fittedBodyRing(body, hem, cargo ? 0.53 : 0.29, cargo ? 0.44 : 0.24)
        ],
        pants,
        { open: fullLeg && !preview ? 'end' : undefined, bands: s.swimwear ? [pants, pants, { color: s.shirt }] : undefined }
      )
      if (cargo) {
        loft([[0.83, 0.53, 0.38, side * 0.47, 0.62], [0.53, 0.64, 0.43, side * 0.47, 0.65], [0.34, 0.67, 0.39, side * 0.47, 0.66]], {
          color: s.pantsLight
        })
        loft([[0.32, 0.72, 0.18, side * 0.47, 0.82], [0.46, 0.72, 0.23, side * 0.47, 0.83]], { color: scale(s.pants, 1.13) })
      }
      if (!preview && !fullLeg) {
        loft([fittedBodyRing(body, hem - 0.01), fittedBodyRing(body, hem + (cargo ? 0.045 : 0.07)), knee], skin, {
          bands: [shadow, skin],
          open: 'end'
        })
      }
      break
    }
    case 'skirt': {
      // Alternating ridges share vertices along each fold so no pleat lies on another face.
      const pleated = s.bottomCut === 'pleated'
      const count = pleated ? (reduced ? 12 : 16) : 8
      const waist = Math.sqrt(torsoRings(s.female)[0][1] / torsoRings(false)[0][1])
      const rings = [[0, 0.60, 0.61], [0.45, 0.55, 0.56], [0.73, 0.52, 0.55], [skirtBandStart, 0.52 * waist, 0.545], [1, 0.51 * waist, 0.535]].map((
        [h, width, depth]
      ) => Array.from({ length: count }, (_, i): Point => {
        const a = i * Math.PI * 2 / count + 0.10, x = Math.sin(a), z = Math.cos(a)
        const radius = (pleated && h < skirtBandStart ? (i % 2 ? 0.96 : 1.035) : 1) / (x ** 6 + z ** 6) ** (1 / 6)
        return [x * radius * width, h, z * radius * depth]
      }))
      for (let i = 0; i < count; i++) {
        const j = (i + 1) % count
        const tone = pleated ? (i % 2 ? 1.03 : 0.77) : 0.93 + 0.07 * Math.cos(i * 2 * Math.PI / count)
        const band = rings.length - 2
        for (let k = 0; k < band; k++) face([rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i]], pants, tone)
        face([rings[band][i], rings[band][j], rings[band + 1][j], rings[band + 1][i]], { color: s.pantsDark })
        face([[0, 0, 0], rings[0][j], rings[0][i]], { color: s.pantsDark })
        face([[0, 1, 0], rings[band + 1][i], rings[band + 1][j]], pants)
      }
      if (s.accessories & accessories.Belt) {
        const outer = [[-0.090, 0.865], [0.090, 0.865], [0.090, 1.005], [-0.090, 1.005]]
        for (let i = 0; i < 4; i++) {
          const [x, y] = outer[i], [u, v] = outer[(i + 1) % 4]
          face([[x, y, 0.527], [u, v, 0.527], [u * 0.68, 0.935 + (v - 0.935) * 0.64, 0.527], [x * 0.68, 0.935 + (y - 0.935) * 0.64, 0.527]], metal)
        }
      }
      break
    }
    case 'mini-backpack':
    case 'drawstring-bag': {
      const gathered = part === 'drawstring-bag'
      const canvas = { color: bagColor(s), logo: s.bagPrint - s.bagPrint % logos.length }
      const panel = { ...canvas, logo: s.bagPrint }
      const trim = { color: scale(canvas.color, 0.72) }
      const cord = { color: gathered ? ink : scale(canvas.color, 0.86) }
      // Cut in panel coordinates to keep prints upright as the body tapers.
      if (gathered) {
        loft([[0.015, 0.88, 0.34], [0.09, 1.09, 0.48], [0.28, 1.07, 0.54], [0.66, 0.90, 0.46], [0.88, 0.59, 0.29]], canvas, { back: panel })
        loft([[0.86, 0.59, 0.29], [0.91, 0.53, 0.25], [0.985, 0.62, 0.32]], trim)
        for (const x of [-0.22, -0.11, 0, 0.11, 0.22]) {
          face([[x * 1.18, 0.75, -0.19], [x - 0.027, 0.91, -0.139], [x * 1.12, 0.99, -0.163], [x + 0.017, 0.91, -0.139]], trim)
        }
      } else cutZipBackpack(p, canvas, panel, trim)
      for (const point of p.mesh.points) {
        point[0] *= gathered ? 0.56 : 0.52
        point[1] = 0.20 + point[1] * 0.54
        point[2] = -0.71 + point[2] * 0.68
      }
      for (const sign of [-1, 1]) {
        bagCord(
          p,
          [
            [sign * 0.13, 0.69, -0.71],
            [sign * 0.29, 0.86, -0.58],
            [sign * 0.38, 1.015, -0.40],
            [sign * 0.38, 1.035, 0.30],
            [sign * 0.39, 0.93, 0.52],
            [sign * 0.44, 0.58, 0.55],
            [sign * 0.54, 0.39, 0.36],
            [sign * 0.55, 0.32, -0.30],
            [sign * 0.39, 0.26, -0.59],
            [sign * 0.23, 0.24, -0.73]
          ],
          gathered ? 0.012 : 0.018,
          [1, 0, 0],
          cord
        )
      }
      if (!gathered) {
        bagCord(
          p,
          [[-0.09, 0.71, -0.72], [-0.078, 0.78, -0.73], [-0.045, 0.81, -0.73], [0.045, 0.81, -0.73], [0.078, 0.78, -0.73], [0.09, 0.71, -0.72]],
          0.013,
          [0, 0, 1],
          cord
        )
      }
      break
    }
    case 'shoulder-bag': {
      const canvas = { color: bagColor(s) }
      const binding = { color: scale(canvas.color, 0.72) }
      const printed = { ...canvas, logo: s.bagPrint }
      // Cut the panel in its own UV space, then hang it beside the hip.
      loft([[0, 0.91, 0.30], [0.07, 1.02, 0.34], [0.94, 1.02, 0.31], [1, 0.99, 0.29]], canvas, { front: printed, back: printed })
      loft([[0.94, 1.04, 0.33], [1.005, 1.015, 0.32]], binding)
      for (const point of p.mesh.points) {
        const [x, y, z] = point
        point[0] = 0.67 + 0.22 * x + 0.58 * z
        point[1] = -0.34 + y * 0.51
        point[2] = 0.12 - 0.98 * x + 0.28 * z
      }
      const strap: Point[] = [
        [0.58, 0.15, 0.56],
        [0.49, 0.65, 0.55],
        [0.39, 0.97, 0.44],
        [0.39, 1.035, 0.25],
        [0.39, 1.035, -0.30],
        [0.42, 0.95, -0.50],
        [0.74, 0.15, -0.31]
      ]
      for (let i = 1; i < strap.length; i++) {
        const [x, y, z] = strap[i - 1], [u, v, w] = strap[i]
        face([[x - 0.042, y, z], [x + 0.042, y, z], [u + 0.042, v, w], [u - 0.042, v, w]], binding)
      }
      break
    }
    case 'waist-bag': {
      const canvas = { color: bagColor(s) }
      const webbing = { color: scale(bagColor(s), 0.62) }
      loft([[0.09, 1.14, 1.15], [0.17, 1.14, 1.15]], webbing)
      loft(
        [[-0.018, 0.46, 0.20, 0.12, 0.57], [0.065, 0.72, 0.34, 0.11, 0.59], [0.215, 0.76, 0.28, 0.10, 0.57], [0.25, 0.66, 0.20, 0.10, 0.56]],
        canvas
      )
      face([[-0.16, 0.158, 0.745], [0.37, 0.186, 0.736], [0.37, 0.20, 0.732], [-0.16, 0.172, 0.742]], webbing)
      face([[0.28, 0.183, 0.749], [0.302, 0.184, 0.749], [0.295, 0.122, 0.758], [0.272, 0.122, 0.758]], metal)
      break
    }
    case 'sling': {
      const strap = { color: scale(bagColor(s), 1.30) }
      const ribbon = [
        [-0.42, 0.035, 0.62],
        [-0.03, 0.48, 0.64],
        [0.34, 0.94, 0.61],
        [0.37, 1.02, 0.37],
        [0.37, 1.02, -0.38],
        [0.34, 0.94, -0.60],
        [-0.42, 0.04, -0.56]
      ]
        .map(([x, y, z]): [Point, Point] => [[x - 0.07, y, z], [x + 0.07, y, z]])
      for (let i = 1; i < ribbon.length; i++) {
        const [a, b] = ribbon[i - 1], [d, c] = ribbon[i]
        face([a, b, c, d], strap)
      }
      loft([[-0.04, 0.17, 0.24, -0.40, 0.62], [0.04, 0.29, 0.35, -0.38, 0.65], [0.31, 0.30, 0.38, -0.17, 0.66], [0.40, 0.20, 0.27, -0.14, 0.64]], {
        color: bagColor(s)
      })
      for (const [x, y, z] of [[-0.27, 0.17, 0.86], [-0.026, 0.49, 0.65]]) {
        const frame = [[-0.070, 0.003], [0.021, 0.054], [0.070, -0.003], [-0.021, -0.054]]
        for (let i = 0; i < 4; i++) {
          const [u, v] = frame[i], [w, h] = frame[(i + 1) % 4]
          face([[x + u, y + v, z], [x + w, y + h, z], [x + w * 0.66, y + h * 0.66, z], [x + u * 0.66, y + v * 0.66, z]], metal)
        }
      }
      break
    }
  }
}
