import { tree } from './tree-site.ts'
import { anchors } from './tree-swing.ts'
import type { Vec3 } from './types.ts'

// Positions are in the swing's frame, with the origin on the suspension axis.
// Bake the red and violet highlights into the ropes, fittings and timber.
export function addTreeSwing(vertices: number[], indices: number[]) {
  for (const [index, site] of anchors.entries()) addSeat(vertices, indices, site, index)
}

function addSeat(vertices: number[], indices: number[], swing: typeof anchors[number], index: number) {
  const tau = Math.PI * 2
  const rope: Vec3 = [.87, .58, .35], brass: Vec3 = [1, .68, .26], iron: Vec3 = [.28, .21, .23]
  const wood: Vec3 = [.86, .40, .16]
  const y = -swing.length
  // Keep the clamps aligned with the wood while the hinges face the stage.
  const c = Math.cos(swing.mountingAngle), s = Math.sin(swing.mountingAngle)
  function vertex(x: number, h: number, z: number, color: Vec3, light: number, u = 0, v = 0, kind = 7, moving = true) {
    if (!moving && h > .055) [x, z] = [c * x + s * z, c * z - s * x]
    vertices.push(x, h, z, color[0] * light, color[1] * light * .87, (color[2] + .16) * light, u, v, Number(moving), kind + index * 10)
  }
  function connect(i: number, stride: number) {
    indices.push(i - stride - 1, i - stride, i, i - stride - 1, i, i - 1)
  }

  for (const sign of [-1, 1]) {
    const x = swing.halfWidth * sign
    const center = .518 * tree.scale + swing.slope * x, radius = .309 * tree.scale - .035 * x * Math.sign(swing.slope)
    for (let j = 0; j <= 32; j++) {
      const t = tau * j / 32
      for (const edge of [-1, 1]) {
        const d = edge * .052
        vertex(x + d, center + swing.slope * d + radius * Math.cos(t), radius * Math.sin(t), rope, .64 + .24 * Math.sin(t), 0, 0, 7, false)
      }
      if (j) connect(vertices.length / 10 - 1, 2)
    }
    function cylinder(low: number, high: number, r: number, color: Vec3, moving = true, kind = 7) {
      for (let j = 0; j <= 12; j++) {
        const t = tau * j / 12
        const light = .76 + .28 * Math.cos(t - .4) + (color === brass ? .5 * Math.max(0, Math.sin(t * 3)) ** 4 : 0)
        for (const h of [low, high]) vertex(x + r * Math.cos(t), h, r * Math.sin(t), color, light, j / 12, h, kind, moving)
        if (j) connect(vertices.length / 10 - 1, 2)
      }
    }
    cylinder(0, center - radius + .06, .034, iron, false)
    cylinder(-.048, .052, .054, brass, false)
    cylinder(y - .14, 0, .026, rope, true, 8)
    for (const h of [y + .01, -.14]) {
      cylinder(h, h + .083, .032, iron)
      for (const offset of [0, .068]) cylinder(h + offset, h + offset + .015, .035, brass)
    }
    for (let i = 0; i < 4; i++) cylinder(y - .161 + i * .023, y - .138 + i * .023, .052 - .004 * Math.abs(2 - i), rope, true, 8)
    cylinder(y - .19, y - .164, .024, rope, true, 8)
  }
  // Bevel the long edges and cap both ends of a solid oak plank.
  const profile = [
    [-.21, -.019, .65],
    [-.19, 0, 1.08],
    [.19, 0, 1.08],
    [.21, -.019, .9],
    [.21, -.066, .74],
    [.19, -.085, .47],
    [-.19, -.085, .47],
    [-.21, -.066, .62]
  ]
  const start = vertices.length / 10
  for (let j = 0; j <= profile.length; j++) {
    const [z, h, light] = profile[j % profile.length]
    for (const x of [-.47, .47]) vertex(x, y + h, z, wood, light, x, z + h, 9)
    if (j) connect(vertices.length / 10 - 1, 2)
  }
  for (const side of [0, 1]) {
    for (let j = 2; j < profile.length; j++) indices.push(start + side, start + side + 2 * j - 2, start + side + 2 * j)
  }
}
