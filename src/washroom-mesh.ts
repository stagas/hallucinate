import type { Builder } from './courtyard-mesh.ts'
import { addTriangle } from './geometry.ts'
import { hingeInset, leafThickness, leafWidth } from './swing-doors.ts'
import type { Vec3 } from './types.ts'
import { bowlZ, doorWidth, sink, sinkX, sinkZ, stallFront, stalls, stallWidth, taps, washroom } from './washroom.ts'

const { half, depth, opening, ceiling } = washroom
const metal = 5, lit = 6, tile = 19, enamel = 20, mirror = 21, fluted = 22
const ink: Vec3 = [.044, .052, .09], slate: Vec3 = [.155, .195, .25], teal: Vec3 = [.055, .32, .33]
const porcelain: Vec3 = [.9, .92, .99], silver: Vec3 = [.57, .68, .74], gold: Vec3 = [.92, .57, .24]
const mint: Vec3 = [.11, .96, .77], pink: Vec3 = [.97, .09, .46], cream: Vec3 = [.96, .75, .48]

// Continuous bent neon tubes. Reverse the horizontal axis on opposite walls so both read WC.
function sign({ beam, glow }: Builder, side: -1 | 0 | 1) {
  const point = (u: number, y: number): Vec3 =>
    side
      ? [side * (half + .32), 2.08 + y, 1.48 - side * u]
      : [u, 3.18 + y, depth + 1.38]
  for (const stroke of [
    [[-.81, .3], [-.64, -.3], [-.42, .12], [-.2, -.3], [-.03, .3]],
    [[.8, .19], [.68, .3], [.36, .3], [.22, .17], [.22, -.17], [.36, -.3], [.68, -.3], [.8, -.19]]
  ]) {
    for (let i = 1; i < stroke.length; i++) {
      const [x, y] = stroke[i - 1], [u, v] = stroke[i]
      beam(point(x, y), point(u, v), .076, mint, lit)
      if (i > 1) {
        const joint = point(x, y)
        beam([joint[0], joint[1] - .034, joint[2]], [joint[0], joint[1] + .034, joint[2]], .069, mint, lit)
      }
    }
  }
  for (const s of [-1, 1]) {
    const [x, y, z] = point(s * .45, 0)
    glow(x + side * .06, y, z + (side ? 0 : .06), [.04, .63, .51], 1.1)
  }
}

export function buildWashroom(shell: Builder, details: Builder, plant: (b: Builder, x: number, z: number, h: number) => void) {
  const { box, glow } = shell
  const w = half * 2 + .4
  box(0, -.06, .54, w, .12, depth * 2 + 1.48, slate, tile)
  box(0, ceiling / 2, -depth - .1, w, ceiling, .2, teal, tile)
  box(0, ceiling + .16, .425, w + .56, .32, depth * 2 + 1.81, ink, metal)
  box(0, ceiling + .32, .425, w + .62, .05, depth * 2 + 1.87, slate, metal)
  box(0, 2.89, depth + .1, opening * 2, .48, .2, ink, metal)
  for (const s of [-1, 1]) {
    const cx = s * (half + opening) / 2
    box(s * (half + .1), ceiling / 2, 0, .2, ceiling, depth * 2, teal, tile)
    box(cx, ceiling / 2, depth + .1, half - opening, ceiling, .2, teal, tile)
    // Recessed clerestories, bronze mullions and ribbed cladding.
    box(cx, 1.55, depth + .225, half - opening, 3.1, .05, [.27, .16, .17], fluted)
    box(s * (half + .225), 1.55, 0, .05, 3.1, depth * 2, [.22, .14, .16], fluted)
    box(s * (half + .25), 2.8, 0, .03, .24, depth * 2 - .32, [.025, .31, .33], lit)
    for (let j = -4; j <= 4; j++) box(s * (half + .27), 2.8, j * .78, .04, .28, .064, gold, metal)
    box(cx, 2.55, depth + .265, 2.68, .45, .05, ink, metal)
    box(cx, 2.55, depth + .301, 2.56, .34, .03, [.025, .51, .49], lit)
    for (let j = -2; j <= 2; j++) box(cx + j * .42, 2.55, depth + .33, .045, .37, .04, gold, metal)
    for (const u of [opening + .04, half - .03]) {
      box(s * u, 1.55, depth + .31, .145, 3.1, .21, ink, metal)
      box(s * u, 1.53, depth + .423, .038, 2.85, .022, u < 2 ? mint : pink, lit)
    }
    box(s * 3.36, 3.21, depth + 1.34, 4.12, .042, .03, pink, lit)
    box(s * 3.32, .018, depth + 1.25, 3.68, .024, .044, mint, lit)
    box(s * (half + 2 * stallWidth) / 2, ceiling / 2, (stallFront - depth) / 2, half - 2 * stallWidth, ceiling, 3.15, teal, tile)
    box(s * 4.71, 1.55, stallFront + .03, .048, 2.82, .04, pink, lit)
    plant(details, s * 2.65, depth + .69, 1.44)
    glow(s * 2.66, 1.13, depth + .59, [.05, .34, .26], .88)
  }
  box(0, 3.18, depth + 1.28, 2.7, .99, .15, ink, metal)
  for (const s of [-1, 1]) box(0, 3.18 + .47 * s, depth + 1.37, 2.67, .024, .025, gold, metal)
  for (const side of [-1, 0, 1] as const) sign(shell, side)
  // Keep the partitions and hinged leaves in the distant silhouette.
  for (let i = -2; i <= 2; i++) {
    const u = i * stallWidth, v = (stallFront - depth) / 2
    box(u, 1.14, v, .066, 2.2, 3.15, teal, enamel)
    box(u, 2.26, v, .078, .065, 3.15, gold, metal)
  }
  for (const { index, u, doorU: dx } of stalls) {
    const pivot = dx + doorWidth / 2 - hingeInset
    for (const side of [-1, 1]) {
      const a = u + side * stallWidth / 2, b = dx + side * doorWidth / 2
      box((a + b) / 2, 1.14, stallFront, Math.abs(b - a), 2.2, .08, ink, metal)
      box(b, 1.14, stallFront + .05, .026, 2.2, .019, gold, metal)
    }
    const start = shell.mesh.length
    const width = leafWidth(doorWidth, 1)
    box(pivot - width / 2, 1.12, stallFront, width, 2, leafThickness, [.07, .27, .31], fluted)
    for (const side of [-1, 1]) {
      box(dx, 1.12 + side * .91, stallFront, width - .12, .024, .11, gold, metal)
      box(dx - .53, 1.01, stallFront + side * .105, .044, .31, .042, gold, metal)
      for (const y of [.88, 1.14]) box(dx - .53, y, stallFront + side * .07, .04, .04, .062, gold, metal)
    }
    // A row of one to four small brass stars distinguishes the doors.
    for (let j = 0; j <= index; j++) {
      const x = dx + .155 * (j - index / 2)
      box(x, 1.57, stallFront + .06, .03, .136, .02, cream, lit)
      box(x, 1.57, stallFront + .06, .092, .03, .018, cream, lit)
    }
    for (let i = start; i < shell.mesh.length; i++) {
      const v = shell.mesh[i]
      v[8] = pivot
      v[9] = stallFront
      v[10] = -1 - index
    }
    const lamp = shell.mesh.length
    box(u - .83, 1.75, stallFront + .05, .21, .075, .035, mint, 25)
    for (let i = lamp; i < shell.mesh.length; i++) shell.mesh[i][10] = index
    box(u, 2.28, stallFront, stallWidth, .075, .12, gold, metal)
    box(u, 2.75, -depth + .035, 1.72, .042, .08, mint, lit)
    box(u, ceiling - .025, -2.45, .82, .05, .28, cream, lit)
    toilet(details, u)
  }
  for (const u of [-3.6, -1.2, 1.2, 3.6]) {
    box(u, ceiling - .034, 1.55, .085, .06, 3.38, cream, lit)
    box(u, 2.76, stallFront, 2.05, .048, .05, pink, lit)
    glow(u, 2.76, stallFront + .03, [.58, .053, .24], .74)
  }
  // Opposite the mirrors, a geometric illuminated mosaic.
  for (let i = -2; i <= 2; i++) {
    const v = sinkZ + i * .72
    for (const s of [-1, 1]) {
      shell.beam([-half + .03, 1.42, v + s * .32], [-half + .03, 2.28, v], .044, mint, lit)
      shell.beam([-half + .03, 1.42, v + s * .32], [-half + .03, .56, v], .044, pink, lit)
    }
  }
  vanity(details)
}

function toilet({ box, quad, mesh, round }: Builder, x: number) {
  const z = bowlZ
  const profile = [
    [.165, .20, .006],
    [.18, .23, .32],
    [.24, .32, .43],
    [.24, .32, .46],
    [.23, .31, .49],
    [.19, .265, .49],
    [.14, .2, .36],
    [.065, .085, .24]
  ]
  function ring([rx, rz, h]: number[], a: number): Vec3 {
    return [x + rx * Math.cos(a), h, z + rz * Math.sin(a)]
  }
  for (let j = 0; j < 20; j++) {
    const a = j * Math.PI / 10, b = (j + 1) * Math.PI / 10
    for (let i = 1; i < profile.length; i++) {
      const p = profile[i - 1], q = profile[i]
      quad(ring(p, a), ring(p, b), ring(q, b), ring(q, a), i > 5 ? silver : porcelain, enamel)
    }
    const water = [.155, .215, .383]
    addTriangle(mesh, [x, .383, z], ring(water, a), ring(water, b), [.14, .39, .46], 0, enamel)
  }
  box(x, .48, -depth + .105, .52, .78, .21, porcelain, enamel)
  box(x, .875, -depth + .11, .55, .047, .23, porcelain, enamel)
  round(x, .9, -depth + .12, .054, .014, gold, metal)
  box(x, .57, z - .305, .38, .13, .046, porcelain, enamel)
  // Raised oval lid, offset from the cistern.
  for (let i = 0; i < 16; i++) {
    const edge = (n: number): Vec3 => [x + .233 * Math.cos(n * Math.PI / 8), .81 + .31 * Math.sin(n * Math.PI / 8), z - .285]
    addTriangle(mesh, [x, .81, z - .285], edge(i), edge(i + 1), porcelain, 0, enamel)
  }
  box(x + .97, .86, z + .72, .18, .37, .32, ink, metal)
  box(x + .87, .85, z + .72, .04, .24, .23, porcelain, enamel)
  box(x + .87, .676, z + .72, .027, .18, .16, porcelain, enamel)
  box(x, 1.55, -depth + .035, .34, .19, .06, gold, metal)
  box(x, 1.55, -depth + .07, .19, .088, .02, ink, metal)
}

function vanity({ box, round, glow, quad }: Builder) {
  const x = half, z = sinkZ
  box(x - .38, .69, z, .68, .41, 3.18, teal, fluted)
  box(x - .39, .49, z, .69, .04, 3.19, mint, lit)
  box(x - .38, .87, z, .76, .09, 3.22, porcelain, enamel)
  const lip = .105, rimY = sink.rim - lip / 2
  box(x - .73, rimY, z, .06, lip, 3.22, porcelain, enamel)
  box(x - .13, rimY, z, .26, lip, 3.22, porcelain, enamel)
  for (const s of [-1, 1]) box(x - .38, rimY, z + s * 1.58, .76, lip, .06, porcelain, enamel)
  for (const { v } of taps) {
    // Tall round-ended mirrors with a continuous backlit rim.
    for (const [radius, offset, material] of [[.45, .045, lit], [.413, .054, mirror]]) {
      const edge = (i: number, side: number): Vec3 => {
        const a = i * Math.PI / 14
        return [x - offset, 1.93 + side * (.24 + radius * Math.sin(a)), v + radius * Math.cos(a)]
      }
      quad(edge(0, -1), edge(0, 1), edge(14, 1), edge(14, -1), mint, material)
      for (const s of [-1, 1]) {
        for (let i = 0; i < 14; i++) {
          const a = edge(i, s), b = edge(i + 1, s)
          quad(a, b, [a[0], 1.93 + s * .24, b[2]], [a[0], 1.93 + s * .24, a[2]], mint, material)
        }
      }
    }
    glow(x - .08, 2.52, v, [.07, .38, .34], .54)
    round(x - .18, 1.005, v, .043, .235, gold)
    box(x - .355, 1.24, v, .41, .062, .066, gold, metal)
    round(sinkX, sink.spout, v, .035, .08, gold)
    round(sinkX, .915, v, .062, .004, ink)
    round(x - .155, 1.01, v + .31, .063, .16, pink, enamel, .043)
    round(x - .155, 1.17, v + .31, .017, .05, gold)
    box(x - .18, 1.22, v + .31, .088, .021, .034, gold, metal)
  }
  for (const v of [z - 1, z + 1]) {
    round(x - .33, .18, v, .06, .36, silver)
    box(x - .19, .18, v, .38, .1, .1, silver, metal)
  }
}
