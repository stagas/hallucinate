import type { Builder } from './courtyard-mesh.ts'
import { addTriangle } from './geometry.ts'
import { add, cross, normalize, scale, seededRandom, subtract } from './math.ts'
import type { Point, Vec3, Vertex } from './types.ts'
import { bonfire } from './yard-obstacles.ts'

// Surface codes in courtyard.vert and courtyard.frag.
const iron = 13, stone = 14, bark = 15, coal = 16, flame = 17, spark = 18
const steel: Vec3 = [.13, .14, .17], bronze: Vec3 = [.57, .31, .135], slate: Vec3 = [.28, .265, .29]
const tau = 2 * Math.PI
function polar(angle: number, radius: number, height: number): Vec3 {
  return [Math.sin(angle) * radius, height, Math.cos(angle) * radius]
}

function hearth({ mesh, quad, beam, round }: Builder) {
  // Overlap the paving courses slightly below their bevels so no grass shows in the joints.
  const { step, paving, radius, height } = bonfire
  const segments = 40
  function ring(a: Point, b: Point, tint: Vec3, kind = iron) {
    for (let i = 0; i < segments; i++) {
      const t = i * tau / segments, u = (i + 1) * tau / segments
      quad(polar(t, ...a), polar(u, ...a), polar(u, ...b), polar(t, ...b), tint, kind)
    }
  }
  round(0, 0, 0, paving, step - .016, scale(slate, .43), stone, paving, segments)
  for (const [inner, outer, count] of [[.28, 1.04, 10], [1.04, 1.73, 20], [1.73, paving, 40]]) {
    for (let i = 0; i < count; i++) {
      const angle = (i + (count === 20 ? .5 : 0)) * tau / count
      const end = angle + tau / count
      const tint = scale(slate, .84 + .16 * Math.cos(i * 42.7 + count))
      const face = (d: number, h: number) => [
        polar(angle + d / inner, inner + d, h), polar(end - d / inner, inner + d, h),
        polar(end - d / outer, outer - d, h), polar(angle + d / outer, outer - d, h)
      ]
      const top = face(.016, step), base = face(.003, step - .017)
      quad(top[0], top[1], top[2], top[3], tint, stone)
      for (let j = 0; j < 4; j++) {
        const k = (j + 1) % 4
        quad(top[j], top[k], base[k], base[j], scale(tint, .69), stone)
      }
    }
  }

  // Spun steel shell, a folded lip, a narrow bronze inlay and a dark inner lining.
  const profile: Point[] = [
    [.27, .23], [.51, .275], [.74, .36], [.90, .48], [.98, .59],
    [1, .64], [1.01, .67], [1.015, .70], [radius, .715], [radius, height - .01],
    [radius - .02, height], [.96, height], [.94, .71], [.86, .535], [.63, .415]
  ]
  for (let i = 1; i < profile.length; i++) {
    ring(profile[i - 1], profile[i], i === 6 || i === 10 ? bronze : steel)
  }
  for (let i = 0; i < 4; i++) {
    const t = i * tau / 4
    const foot = polar(t, .84, step)
    beam(foot, polar(t, .56, .38), .12, steel, iron, .14)
    round(foot[0], step, foot[2], .135, .048, steel, iron, .116, 8)
    round(foot[0], step + .048, foot[2], .108, .018, bronze, iron, .104, 8)
  }
  for (let i = 0; i < 16; i++) {
    const [x, y, z] = polar(i * tau / 16, .955, .54)
    round(x, y, z, .043, .048, bronze, iron, .037, 6)
  }
  round(0, .41, 0, .63, .19, [.72, .092, .012], coal, .88, segments)
  // Low-sided logs with separate end grain. Keep UVs in the log's own frame.
  function log(a: Vec3, b: Vec3, r: number) {
    const dir = normalize(subtract(b, a))
    const across = normalize(cross(dir, [0, 1, 0])), up = cross(across, dir)
    const point = (p: Vec3, i: number) => add(p, add(scale(across, r * Math.cos(i * tau / 8)), scale(up, r * Math.sin(i * tau / 8))))
    for (let i = 0; i < 8; i++) {
      const p = point(a, i), q = point(a, i + 1), u = point(b, i), v = point(b, i + 1)
      const tint: Vec3 = [.155, .063, .032]
      addTriangle(mesh, a, p, q, [.305, .12, .044], 0, bark)
      addTriangle(mesh, b, v, u, [.305, .12, .044], 0, bark)
      const side = (p: Vec3, t: number, h: number): Vertex => [...p, ...tint, 0, bark, t, h / 8, 0]
      mesh.push(side(p, 0, i), side(q, 0, i + 1), side(v, 1, i + 1), side(p, 0, i), side(v, 1, i + 1), side(u, 1, i))
    }
  }
  const random = seededRandom(2215)
  for (let i = 0; i < 50; i++) {
    const [x, , z] = polar(i * 2.4, .81 * Math.sqrt(random()), 0)
    const r = .065 + random() * .082
    round(x, .575, z, r, r * .93, scale([1, .23, .017], .33 + random() * .8), coal, r * .63, 5)
  }
  // Scale the stack around the centre of the coal bed.
  const logScale = .85
  for (let i = 0; i < 7; i++) {
    const t = i * tau / 7
    log(
      polar(t, .84 * logScale, .6 + (.14 + .04 * random()) * logScale),
      polar(t + 2.86, .35 * logScale, .6 + (.37 + .18 * random()) * logScale),
      (.102 + random() * .045) * logScale
    )
  }
}

// Integrate a small volume in the additive pass. Each slice depth-tests
// against the real logs and bowl, including when looking down from above.
function flames({ lights, glow }: Builder, distant: boolean) {
  const random = seededRandom(853)
  const slices = distant ? 5 : 11
  for (let i = 0; i < slices; i++) {
    const depth = (2 * i + 1) / slices - 1
    const radius = Math.sqrt(1 - depth * depth)
    const point = (angle: number): Vertex => [
      0, 1.15, 0, 11 / slices, 0, 0, radius, flame, Math.sin(angle), Math.cos(angle), depth
    ]
    for (let j = 1; j < 8 - 1; j++) lights.push(point(0), point(j * tau / 8), point((j + 1) * tau / 8))
  }
  glow(0, .96, 0, [1.1, .31, .035], 1.37)
  glow(0, 1.24, 0, [.66, .128, .02], 2.08)
  if (distant) return
  for (let i = 0; i < 21; i++) {
    const p = polar(i * 2.4, random() * .54, .82)
    const params: Vec3 = [random(), .38 + .29 * random(), .92 + 1.44 * random()]
    const size = .009 + .012 * random()
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
      lights.push([...p, ...params, size, spark, u, v, 0])
    }
  }
}

export function buildBonfire(b: Builder, distant: boolean) {
  if (distant) {
    const { step, paving, radius, height } = bonfire
    b.round(0, 0, 0, paving, step, slate, stone, paving, 16)
    b.round(0, step, 0, .45, .23, steel, iron)
    b.round(0, .27, 0, .55, height - .32, steel, iron, radius, 12)
    b.round(0, height - .05, 0, radius, .05, bronze, iron, radius, 12)
    b.round(0, height, 0, .92, .025, [1, .32, .03], coal, .92, 12)
  } else hearth(b)
  flames(b, distant)
}
