import { placed, type Site } from './layout.ts'
import { buildPhotoWall } from './photo-wall.ts'
import { buildBonfire } from './bonfire-mesh.ts'
import {
  counterZ,
  fireLounge,
  kiosk,
  kioskMenuZ,
  kioskTiles,
  type Lounge,
  menuSize,
  pillars,
  planters,
  rugHalf,
  seatingGroups,
  stoolOffsets,
  stoolZ
} from './courtyard.ts'
import { addBox, addQuad, addTriangle } from './geometry.ts'
import { add, cross, normalize, scale, subtract } from './math.ts'
import { rock, rockSides, rockTop } from './rock.ts'
import type { Vec3, Vertex } from './types.ts'
import { buildWashroom } from './washroom-mesh.ts'
import { washroom } from './washroom.ts'

// Surface codes shared with courtyard.frag
const timber = 1, parquet = 2, fabric = 3, tuft = 4, metal = 5, lit = 6, menu = 7, rug = 8, tile = 9, tabletop = 10, channel = 11
const walnut: Vec3 = [.41, .185, .092], oak: Vec3 = [.48, .253, .147], ebony: Vec3 = [.136, .064, .06], brass: Vec3 = [.92, .56, .224]
const copper: Vec3 = [.42, .189, .098], slate: Vec3 = [.077, .156, .19], ivory: Vec3 = [1, .72, .36], cherry: Vec3 = [.51, .063, .10]
const tau = Math.PI * 2

function builder() {
  const mesh: Vertex[] = [], lights: Vertex[] = []
  function box(x: number, y: number, z: number, w: number, h: number, d: number, color: Vec3, kind = timber) {
    addBox(mesh, x, y, z, w, h, d, color, 0, kind)
  }
  function quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, color: Vec3, kind = timber) {
    addQuad(mesh, a, b, c, d, color, 0, kind)
  }
  function beam(a: Vec3, b: Vec3, width: number, color: Vec3, kind = timber, depth = width) {
    const dir = normalize(subtract(b, a))
    const across = scale(normalize(cross(dir, Math.abs(dir[2]) > .95 ? [0, 1, 0] : [0, 0, 1])), width / 2)
    const side = scale(normalize(cross(across, dir)), depth / 2)
    const ring = [add(across, side), subtract(side, across), scale(add(across, side), -1), subtract(across, side)]
    for (let i = 0; i < 4; i++) {
      const p = ring[i], q = ring[(i + 1) % 4]
      quad(add(a, p), add(a, q), add(b, q), add(b, p), color, kind)
    }
  }
  function round(x: number, y: number, z: number, r: number, h: number, color: Vec3, kind = metal, top = r, steps = 10) {
    function point(i: number, up: boolean): Vec3 {
      const a = i * tau / steps, radius = up ? top : r
      return [x + radius * Math.cos(a), up ? y + h : y, z + radius * Math.sin(a)]
    }
    for (let j = 0; j < steps; j++) {
      quad(point(j, false), point(j + 1, false), point(j + 1, true), point(j, true), color, kind)
      addTriangle(mesh, point(j, true), point(j + 1, true), [x, y + h, z], color, 0, kind)
    }
  }
  function glow(x: number, y: number, z: number, color: Vec3, r: number) {
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) lights.push([x, y, z, ...color, r, 12, u, v, 0])
  }
  function bulb(x: number, y: number, z: number, r: number, fixture = 0) {
    const start = mesh.length, halo = lights.length
    const color = ivory
    round(x, y - r * .68, z, r * .65, r * .74, color, lit, r, 7)
    round(x, y, z, r, r * .79, color, lit, r * .38, 7)
    // Keep each candle halo above the wood even with the camera at table height.
    glow(x, y, z, color, r * (fixture ? 7 : 4.25))
    // The bulb and its halo share the stage fixture ID in the final vertex field.
    if (fixture) {
      for (let i = start; i < mesh.length; i++) mesh[i][10] = fixture
      for (let i = halo; i < lights.length; i++) lights[i][10] = fixture
    }
  }
  return { mesh, lights, box, quad, beam, round, glow, bulb }
}

export type Builder = ReturnType<typeof builder>
function plant({ round, quad }: Builder, x: number, z: number, h: number) {
  round(x, 0, z, .32, .72, slate, metal, .43)
  round(x, .68, z, .45, .065, brass)
  round(x, .75, z, .39, .01, ebony)
  for (let i = 0; i < 24; i++) {
    const a = 2.4 * i, t = (i % 7) / 7, width = .095 + t * .064
    const point = (u: number, v: number): Vec3 => {
      const reach = .14 + u * h * (.45 - .34 * t)
      return [
        x + reach * Math.sin(a) + v * Math.cos(a),
        .74 + h * ((.8 + .6 * t) * u - (.66 - .18 * t) * u * u) - Math.abs(v) * .52,
        z + reach * Math.cos(a) - v * Math.sin(a)
      ]
    }
    for (const s of [-1, 1]) {
      const green: Vec3 = [.032 + .06 * t, (.21 + t * .19) * (s < 0 ? .69 : 1), .115 + .09 * t]
      for (let j = 0; j < 4; j++) {
        const a = j / 4, b = a + .25
        quad(point(a, 0), point(a, s * width * Math.sin(a * 3.14)), point(b, s * width * Math.sin(b * 3.14)), point(b, 0), green, 0)
      }
    }
  }
}

function pavilion(b: Builder) {
  const { box, beam, round, quad, bulb, glow } = b
  const darkWalnut: Vec3 = [.28, .126, .078]
  const { half, depth, eaves, peak, deck } = kiosk
  const front = -depth, roof = half + .65, pitch = (peak - eaves) / half
  box(0, -deck / 2, -depth / 2, half * 2, deck, depth, darkWalnut)
  quad([-half, .003, front], [half, .003, front], [half, .003, 0], [-half, .003, 0], oak, parquet)
  box(0, -.038, front - .006, 2 * half, .022, .012, ivory, lit)
  box(0, eaves / 2, -.23, half * 2, eaves, .46, darkWalnut)
  for (let i = -38; i <= 38; i++) box(.325 * i, 2.24, -.469, .028, 4.48, .04, ebony)
  // A fan of timber slats closes the rear gable over the shelves.
  for (let i = -34; i <= 34; i++) {
    const u = i * .351, h = peak - eaves - Math.abs(u) * pitch
    box(u, eaves + h * .5, -.32, .337, h, .21, darkWalnut)
  }
  for (const post of pillars) {
    const u = post.x, v = post.z
    box(u, 2.23, v, .39, 4.46, .39, darkWalnut)
    for (const height of [.13, .43, 3.54, 4.22]) box(u, height, v, .46, .085, .46, brass, metal)
    box(u, 2.03, v - .201, .034, 2.94, .014, ivory, lit)
    beam([u, 3.24, v], [u - Math.sign(u) * 1.69, 4.51, v], .19, oak)
    for (const side of [-1, 1]) {
      if (v + side * 2 < 0 && v + side * 2 > front) beam([u, 3.16, v], [u, 4.37, v + side * 1.53], .18, oak)
    }
  }
  for (const side of [-1, 1]) {
    const end = side * roof, h = peak - pitch * roof
    quad([0, peak + .04, front - .65], [end, h + .04, front - .65], [end, h + .04, .65], [0, peak + .04, .65], slate, metal)
    quad([0, peak - .11, front - .65], [end, h - .11, front - .65], [end, h - .11, .65], [0, peak - .11, .65], oak, timber)
    for (let i = 1; i <= 26; i++) box(i * .5 * side, peak - pitch * i * .5 + .062, -depth / 2, .055, .085, depth + 1.3, slate, metal)
    for (let i = 0; i <= 6; i++) {
      const v = front - .64 + i * (depth + 1.26) / 6
      beam([0, peak - .12, v], [end, h - .12, v], .32, darkWalnut, timber, .26)
      if (!i) beam([0, peak - .06, v - .15], [end, h - .06, v - .15], .046, ivory, lit)
    }
    box(end, h - .1, -depth / 2, .22, .33, depth + 1.4, copper, metal)
    box(11.94 * side, 4.41, -depth / 2, .31, .34, depth + 1.1, darkWalnut)
    for (const v of [-.56, -7.3, -13.94]) {
      box(side * 6, 4.49, v, 12.2, .26, .27, darkWalnut)
      beam([0, 4.52, v], [side * 5.8, peak - 1.83, v], .19, oak)
      beam([side * 5.8, peak - 1.83, v], [side * 8.3, 4.52, v], .15, oak)
      box(side * 5.8, 5.48, v, .16, 2, .19, darkWalnut)
    }
    // Side rails, planters and brass sconces.
    for (const v of [-4, -10.65]) {
      box(side * 11.94, 1.04, v, .24, .13, 6.45, oak)
      for (let j = -6; j <= 6; j++) box(side * 11.94, .52, v + j * .47, .065, 1, .065, darkWalnut)
    }

    for (const u of [6.45, 9.24]) {
      box(side * u, 2.38, -.53, .12, 3.93, .16, oak)
      box(side * u, 2.38, -.63, .036, 3.34, .04, ivory, lit)
    }
    // Stringers sag between the trusses.
    for (const u of [3.2, 9.6]) {
      let last: Vec3 | undefined
      for (let i = 0; i <= 24; i++) {
        const point: Vec3 = [side * u, 4.36 - .61 * Math.sin(Math.PI * (i % 12) / 12), front + .6 + i * .558]
        if (last) beam(last, point, .017, ebony, 0)
        if (i % 2) bulb(point[0], point[1] - .064, point[2], .067, (i + 1) / 2 + (u > 5 ? 1 : 0))
        last = point
      }
    }
    let prev: Vec3 | undefined
    for (let i = 0; i <= 22; i++) {
      const p: Vec3 = [side * (.35 + .525 * i), 4.53 - .78 * Math.sin(i * Math.PI / 22), front - .29]
      if (prev) beam(prev, p, .02, ebony, 0)
      if (i % 2) bulb(p[0], p[1] - .079, p[2], .087, (i + 1) / 2)
      prev = p
    }
    for (const u of [5.08, 5.3]) box(u * side, .011, -9.6, .052, .016, 8.48, brass, metal)
  }
  for (const { u, v, h } of planters) plant(b, u, v, h)
  box(0, peak + .06, -depth / 2, .35, .21, depth + 1.46, copper, metal)
  for (const v of [-.56, -7.3, -13.94]) box(0, 6.27, v, .22, 3.44, .2, darkWalnut)
  // Backlit gable lettering facing the club.
  const signZ = front - .38
  box(0, 5.94, signZ, 5.03, 1.94, .17, ebony)
  for (const s of [-1, 1]) {
    box(0, 5.94 + s * .903, signZ - .106, 4.96, .054, .04, brass, metal)
    box(2.42 * s, 5.94, signZ - .106, .054, 1.85, .04, brass, metal)
    for (let j = 0; j < 3; j++) box(s * (3.46 - .11 * j), 5.48 + j * .21, signZ, 1.46 - .22 * j, .064, .11, ivory, lit)
  }
  const glyphs = [
    [[0, 0], [0, 1], [.66, 1], [.91, .84], [.91, .64], [.69, .5], [0, .5], [.69, .5], [.96, .36], [.96, .16], [.73, 0], [0, 0]],
    [[0, 0], [.5, 1], [1, 0]],
    [[.19, .39], [.82, .39]],
    [[0, 0], [0, 1], [.69, 1], [.96, .85], [.96, .64], [.73, .46], [0, .46], [.55, .46], [1, 0]]
  ]
  for (const [i, path] of glyphs.entries()) {
    const origin = [1.93, .50, .50, -.92][i]
    const point = ([a, b]: number[]): Vec3 => [origin - a, 5.32 + b * 1.23, signZ - .141]
    for (let j = 1; j < path.length; j++) {
      const a = point(path[j - 1]), c = point(path[j]), end = scale(normalize(subtract(c, a)), .04)
      beam(subtract(a, end), add(c, end), .116, [1, .69, .32], lit, .06)
    }
    if (i !== 2) glow(origin - .5, 5.94, signZ - .23, [1, .37, .09], 1.26)
  }
  // Dance floor inset and flush brass borders.
  box(0, .006, -9.6, 9.76, .008, 8.46, darkWalnut, tile)
  const v = counterZ
  box(0, .08, -1.37, 10.4, .16, 1.85, darkWalnut)
  box(0, .54, v, 10.36, 1.08, .72, darkWalnut)
  for (let i = -28; i <= 28; i++) box(i * .18, .545, v - .36, .156, .89, .075, i % 2 ? darkWalnut : oak)
  box(0, 1.09, v, 10.6, .12, .85, ebony)
  box(0, 1.088, v - .428, 10.59, .033, .016, brass, metal)
  for (const h of [.11, .968]) box(0, h, v - .404, 10.36, .039, .025, ivory, lit)
  box(0, .24, v - .59, 10.32, .052, .052, brass, metal)
  for (const u of stoolOffsets) {
    const seat = stoolZ
    round(u, 0, seat, .24, .065, brass, metal, .185)
    round(u, .06, seat, .045, .48, brass)
    round(u, .52, seat, .249, .05, brass)
    round(u, .57, seat, .259, .11, cherry, fabric, .24, 16)
  }
  box(0, 2.36, -.49, 10.55, 3.85, .15, ebony)
  for (const { x: px, y: py, index } of kioskTiles) {
    const u = px, h = py - deck, r = menuSize / 2, v = kioskMenuZ
    quad([u - r, h - r, v], [u - r, h + r, v], [u + r, h + r, v], [u + r, h - r, v], [u, h, index], menu)
  }
  for (const h of [1.32, 2.055, 2.795, 3.535, 4.24]) {
    box(0, h, -.69, 10.44, .063, .36, oak)
    box(0, h, -.876, 10.4, .019, .016, ivory, lit)
  }
  const bottles: Vec3[] = [[.085, .46, .29], [.71, .19, .09], [.04, .42, .49], [.67, .43, .12], [.57, .14, .29]]
  for (const level of [1.36, 3.57]) {
    for (let j = -23; j <= 23; j++) {
      const u = j * .213, h = .22 + .11 * Math.cos(7 * j) ** 2, c = bottles[(j + 24) % 5]
      round(u, level, -.68, .074, h, c, 0, .068, 6)
      round(u, level + h, -.68, .059, .13, c, 0, .032, 6)
      box(u, level + .13, -.748, .102, .113, .012, ivory, 0)
    }
  }
  for (const [i, u] of [-4.6, -2.33, 0, 2.33, 4.6].entries()) {
    box(u, 4.18, -2.56, .027, 1.56, .027, ebony)
    round(u, 3.44, -2.56, .296, .238, copper, metal, .084, 16)
    bulb(u, 3.416, -2.56, .126, i + 1)
  }
}

// A rounded upholstered section swept through a series of inset rings.
function sofa(b: Builder, style: Lounge['style'], color: Vec3) {
  const { mesh, box, quad, beam } = b
  const vintage = style === 'rococo', rolled = style === 'chesterfield', modern = style === 'modular'
  const velvet = style === 'velvet'
  const frame = vintage || velvet ? brass : walnut
  function pillow(x: number, y: number, z: number, w: number, h: number, d: number, back: boolean, tint: Vec3, kind = fabric) {
    const steps = 12
    let ring: Vec3[] = []
    for (const [a, f] of [[-1, .91], [-.62, 1], [.62, 1], [.95, .915], [1.02, 0]]) {
      const last = ring
      ring = []
      for (let j = 0; j < steps; j++) {
        const angle = tau * j / steps
        const curve = (t: number) => Math.sign(t) * Math.abs(t) ** .34
        const u = f * curve(Math.cos(angle)), v = f * curve(Math.sin(angle))
        ring.push([x + w * .5 * u, y + h * .5 * (back ? v : a), z + d * .5 * (back ? a : v) - (back ? .044 * v : 0)])
      }
      if (last.length) {
        for (let j = 0; j < steps; j++) {
          const k = (j + 1) % steps
          if (!f) addTriangle(mesh, last[j], last[k], ring[k], tint, 0, kind)
          else quad(last[j], last[k], ring[k], ring[j], tint, kind)
        }
      }
    }
  }
  box(0, .248, 0, 2.83, .24, .962, scale(color, .64), fabric)
  box(0, .162, 0, 2.84, .077, .975, frame, metal)
  box(0, .33, .495, 2.76, .018, .023, frame, metal)
  for (const s of [-1, 1]) {
    for (const v of [-.365, .355]) {
      beam([s * 1.336, 0, v * 1.12], [s * 1.252, .249, v], .103, frame, metal)
      box(s * 1.33, .034, v * 1.12, .121, .043, .115, brass, metal)
    }
    box(s * 1.314, .49, .032, .278, .52, .9, color, fabric)
    pillow(s * 1.313, .755, .033, rolled ? .372 : .326, .22, .975, false, color)
    if (velvet) {
      // Contrast bolsters sit outside the three occupied places.
      pillow(s * 1.114, .724, -.046, .252, .448, .34, true, [.72, .315, .064])
      box(s * 1.322, .66, .493, .164, .029, .028, brass, metal)
    }
    if (vintage || rolled) {
      // Carved scrolls curl into the ends of the padded arms.
      let prev: Vec3 | undefined
      for (let j = 0; j <= 16; j++) {
        const a = j * .526, r = .147 * (1 - j / 19)
        const p: Vec3 = [s * (1.315 + Math.sin(a) * r), .705 + Math.cos(a) * r, .542]
        if (prev) beam(prev, p, .038, frame, metal)
        prev = p
      }
      beam([s * 1.235, .16, .51], [s * 1.325, .617, .522], .065, frame, metal)
    }
  }
  for (const u of [-.78, 0, .78]) {
    pillow(u, .427, .094, .779, .182, .844, false, color)
    if (modern) pillow(u, .789, -.333, .78, .624, .37, true, color)
  }
  if (modern) box(0, .66, -.47, 2.861, .785, .107, scale(color, .72), fabric)
  else {
    // The gilded crest and the padded back share the same scalloped profile.
    function profile(t: number) {
      return (vintage ? 1.066 + .315 * Math.exp(-t * t * 6) + .105 * Math.sin(Math.PI * t * 2) ** 2 : rolled ? 1.08 : 1.215) - .11 * Math.abs(t) ** 8
    }
    const n = vintage ? 36 : 20
    const kind = rolled || vintage ? tuft : channel
    for (let i = 0; i < n; i++) {
      const a = i * 2 / n - 1, c = a + 2 / n
      const u = 1.42 * a, v = 1.42 * c, h = profile(a), k = profile(c)
      quad([u, .3, -.24], [v, .3, -.24], [v, k, -.315], [u, h, -.315], color, kind)
      quad([u, .3, -.508], [v, .3, -.508], [v, k, -.507], [u, h, -.507], scale(color, .7), fabric)
      quad([u, h, -.315], [v, k, -.315], [v, k, -.507], [u, h, -.507], color, fabric)
      if (velvet) {
        beam([u, h, -.318], [v, k, -.318], .028, brass, metal)
        beam([u, h, -.504], [v, k, -.504], .028, brass, metal)
      }
      if (vintage) {
        beam([u, h, -.318], [v, k, -.318], .071, brass, metal, .079)
        beam([u, h - .066, -.30], [v, k - .066, -.30], .018, brass, metal)
      }
      if (i === 0 || i === n - 1) {
        const edge = i === 0 ? u : v, top = profile(1)
        quad([edge, .27, -.51], [edge, .27, -.237], [edge, top, -.315], [edge, top, -.51], color, fabric)
      }
    }
    if (velvet) {
      box(0, .325, -.515, 2.82, .026, .021, brass, metal)
      for (const side of [-1, 1]) {
        for (const slope of [-1, 1]) {
          beam([0, slope*.143+.735, -.519], [side*.18,.735,-.519], .022, brass, metal)
        }
        beam([side*.18,.735,-.519],[side*1.29,.735,-.519],.019, brass, metal)
      }
    }
    if (vintage) {
      for (const s of [-1, 1]) {
        beam([0, 1.52, -.30], [s * .153, 1.387, -.3], .047, brass, metal)
        beam([0, 1.399, -.298], [s * .28, 1.46, -.30], .035, brass, metal)
      }
    }
  }
}

function coffeeTable(b: Builder) {
  const { box, round, bulb } = b
  box(0, .377, 0, 1.34, .079, .83, walnut, tabletop)
  box(0, .331, 0, 1.32, .026, .81, brass, metal)
  for (const s of [-1, 1]) box(s * .52, .169, 0, .088, .32, .613, ebony)
  for (const [x, z, height] of [[-.19, .041, .134], [.09, -.086, .241], [.224, .075, .169]]) {
    round(x, .422, z, .065, height, ivory, 0)
    bulb(x, .445 + height, z, .036)
  }
}

function distantSofa({ box }: Builder, color: Vec3) {
  box(0, .34, 0, 2.85, .36, 1, color, fabric)
  box(0, .18, 0, 2.86, .06, 1.01, brass, metal)
  box(0, .82, -.37, 2.84, .71, .28, color, channel)
  box(0, 1.18, -.37, 2.84, .026, .28, brass, metal)
  for (const s of [-1, 1]) {
    box(s * 1.31, .62, 0, .31, .46, .96, color, fabric)
    box(s * 1.1, .71, -.046, .25, .44, .34, [.72, .315, .064], fabric)
  }
}

export function buildCourtyard() {
  const data: number[] = []
  type Detail = 'near' | 'far' | 'washroom' | 'fixtures'
  const batches: { id: Site; center: Vec3; rotation: [number, number]; radius: number; first: number; count: number; halos: number; detail?: Detail }[] = []
  function batch(id: Site, { mesh, lights }: Builder, center: Vec3, radius: number, detail?: Detail) {
    const { c, s } = placed[id]
    batches.push({ id, center, rotation: [c, s], radius, first: data.length / 11, count: mesh.length, halos: lights.length, detail })
    for (const v of mesh) data.push(...v)
    for (const v of lights) data.push(...v)
  }
  const main = builder()
  pavilion(main)
  batch('bar', main, [kiosk.x, kiosk.deck, kiosk.z], 21)
  function loungeBatch(lounge: Lounge, detail?: Detail) {
    const b = builder()
    const { x, y, z, style, color, turns, sofaRadius } = lounge
    if (lounge === fireLounge) {
      buildBonfire(b, detail === 'far')
      buildPhotoWall(b, detail === 'far')
    } else {
      b.quad([-rugHalf, .017, -rugHalf], [-rugHalf, .017, rugHalf], [rugHalf, .017, rugHalf], [rugHalf, .017, -rugHalf], color, rug)
      coffeeTable(b)
    }
    const template = builder()
    if (detail === 'far') distantSofa(template, color)
    else sofa(template, style, color)
    for (const turn of turns) {
      const c = Math.cos(turn - turns[0]), s = Math.sin(turn - turns[0])
      for (const [u, h, v, r, g, blue, glow, kind] of template.mesh) {
        b.mesh.push([u * c + (v - sofaRadius) * s, h, (v - sofaRadius) * c - u * s, r, g, blue, glow, kind, u, h, 0])
      }
    }
    batch(lounge.id, b, [x, y, z], lounge === fireLounge ? 8 : rugHalf * Math.SQRT2, detail)
  }
  for (const lounge of seatingGroups) {
    if (lounge === fireLounge) {
      loungeBatch(lounge, 'near')
      loungeBatch(lounge, 'far')
    } else loungeBatch(lounge)
  }
  const stone = builder()
  for (const [a, b, c] of [...rockSides, ...rockTop]) addTriangle(stone.mesh, a, b, c, [.23, .24, .28], 0, 26)
  batch('rock', stone, [rock.x, 0, rock.z], 2)
  const shell = builder(), details = builder()
  buildWashroom(shell, details, plant)
  const center: Vec3 = [washroom.x, washroom.floor, washroom.z]
  batch('wc', shell, center, 8, 'washroom')
  batch('wc', details, center, 8, 'fixtures')
  // Berlin's two 32-segment strips. Only the outlet and elapsed time vary.
  const waterFirst = data.length / 11
  for (const tap of [false, true]) {
    for (let i = 0; i <= 32; i++) {
      const a = i * Math.PI / 16
      for (const edge of [0, 1]) {
        const r = tap ? .018 - edge * .007 : .145 * edge
        const d = tap ? r : .207 * edge
        data.push(r * Math.cos(a), tap ? .25 * edge : 0, d * Math.sin(a), 0, 0, 0, 0, tap ? 23 : 24, a, edge, 0)
      }
    }
  }
  return { data: new Float32Array(data), batches, waterFirst }
}
