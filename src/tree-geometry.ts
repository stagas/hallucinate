import { add, cross, normalize, scale, seededRandom, smoothstep, subtract } from './math.ts'
import { tree, treeCos, treeSin, uplights } from './tree-site.ts'
import { addTreeSwing } from './tree-swing-mesh.ts'
import type { Vec3 } from './types.ts'

const tau = Math.PI * 2
const up: Vec3 = [0, 1, 0]
function perpendicular(axis: Vec3) {
  return normalize(cross(axis, Math.abs(axis[1]) < .9 ? up : [0, 0, 1]))
}

function radial(a: Vec3, b: Vec3, angle: number) {
  return add(scale(a, Math.cos(angle)), scale(b, Math.sin(angle)))
}

export function growTree() {
  const random = seededRandom(5793)
  const jitter = () => random() * 2 - 1
  const vertices: number[] = [], indices: number[] = []
  function vertex(p: Vec3, n: Vec3, u: number, v: number, shade: number, kind: number) {
    // Lights are fixed. Bake the red, blue and violet contributions once,
    // leaving only palette application for the GPU.
    const leaf = kind === 1
    let red = 0, blue = 0, violet = 0
    if (kind < 2) {
      for (let i = 0; i < uplights.length; i++) {
        const [x, z] = uplights[i]
        const dx = p[0] - x, dy = p[1] - .22, dz = p[2] - z
        const d2 = dx * dx + dy * dy + dz * dz
        const inv = 1 / Math.sqrt(Math.max(.001, d2))
        const slope = leaf ? .111 : .064
        const aim = (dy + (dx * x + dz * z) * slope) * inv / Math.sqrt(1 + (x * x + z * z) * slope * slope)
        const cone = smoothstep(leaf ? .22 : .44, .98, aim)
        const incidence = -(n[0] * dx + n[1] * dy + n[2] * dz) * inv
        const diffuse = leaf ? .39 + .8 * Math.abs(incidence) : .03 + Math.max(incidence, 0)
        const power = ((leaf ? .045 : .43) + cone * cone) * (leaf ? 3.25 : 2.1) / (1 + .008 * d2)
        const value = power * diffuse * shade
        if (i === 0) red = value * 1.13
        else if (i === 1) blue = value * 1.13
        else violet += value * .68
      }
    }
    vertices.push(...p, red, blue, violet, u, v, shade, kind)
  }
  function face(a: number, b: number, c: number, d: number) {
    indices.push(a, b, c, a, c, d)
  }

  // Parallel transport keeps a single bark seam along a twisting, tapered limb.
  function limb(path: Vec3[], radii: number[], sides: number, kind = 0) {
    const start = vertices.length / 10
    let across = perpendicular(normalize(subtract(path[1], path[0])))
    let distance = 0
    const phase = tau * random()
    const flutes = Math.min(9, Math.floor(sides / 3))
    for (let i = 0; i < path.length; i++) {
      const point = path[i]
      const axis = normalize(subtract(path[Math.min(i + 1, path.length - 1)], path[Math.max(0, i - 1)]))
      const side = normalize(cross(axis, across))
      across = cross(side, axis)
      if (i) distance += Math.hypot(...subtract(point, path[i - 1]))
      for (let j = 0; j <= sides; j++) {
        const a = tau * j / sides
        const n = radial(across, side, a)
        const ridge = Math.cos(flutes * a + phase + distance * .78) + .56 * Math.sin(3 * a + distance * 1.1)
        const radius = radii[i] * (kind ? 1 : 1 + .09 * ridge + .045 * jitter())
        const surface = add(point, scale(n, radius))
        if (j === sides) {
          const first = vertices.length - sides * 10
          for (let k = 0; k < 3; k++) surface[k] = vertices[first + k]
        }
        vertex(surface, n, a * radii[0], distance, 1 + .15 * ridge, kind)
        if (i && j) {
          const k = start + i * (sides + 1) + j
          face(k - sides - 2, k - sides - 1, k, k - 1)
        }
      }
    }
  }

  // Lengthen the low scaffold branches while progressively bringing their
  // upper forks toward the central leader. Warp the skeleton before sweeping
  // the bark so the branch widths and leaf sizes remain natural.
  function crown([x, y, z]: Vec3): Vec3 {
    const height = Math.max(0, y - 7)
    const spread = 1.64 - 1.11 * smoothstep(6, 21, y)
    const radius = Math.max(1.05, 19.65 - height * 1.14)
    const ratio = spread * Math.hypot(x, z) / radius
    const stretch = spread / (1 + ratio ** 8) ** .125
    const factor = 1 + (stretch - 1) * smoothstep(3, 6, y)
    // Leave the swing-bearing sections intact and draw in the outer forks.
    const distance = Math.hypot(x, z) * factor
    const width = factor * (1 - .225 * Math.max(smoothstep(7, 17, distance), smoothstep(7, 15, y)))
    const top = y + Math.max(0, y - 9) * .13
    return [x * width, top - .41 * Math.max(0, top - 6.4), z * width]
  }

  // Each spray curves down under its own weight along a terminal twig.
  function spray(base: Vec3, axis: Vec3, length: number, roll: number, shade: number) {
    const a = perpendicular(axis)
    const side = radial(a, cross(axis, a), roll)
    const normal = cross(axis, side)
    const k = vertices.length / 10
    for (let row = 0; row < 3; row++) {
      const t = row * .5
      const center = add(add(base, scale(axis, t * length)), scale(up, -.24 * length * t * t))
      for (let col = 0; col < 2; col++) {
        const p = add(center, scale(side, (col - .5) * length * (row === 2 ? .72 : .94)))
        vertex(p, normal, col, t, shade, 1)
      }
      if (row) {
        const i = k + row * 2
        face(i - 2, i - 1, i + 1, i)
      }
    }
  }

  // Each fork supports the combined cross-sectional area of its children.
  // Lower boughs spread horizontally, younger shoots turn toward the sky.
  function grow(base: Vec3, direction: Vec3, length: number, depth: number): number {
    const steps = depth + 2
    const path = [base]
    let axis = direction
    const twist = random() * tau
    for (let i = 0; i < steps; i++) {
      const bend = depth === 4 ? .23 : .32
      axis = normalize(add(scale(axis, .69), add(scale(direction, .31), scale([jitter(), jitter() + .13, jitter()], bend))))
      if (path[i][1] < 6.9 && axis[1] < .24) axis[1] = .24
      path.push(add(path[i], scale(axis, length / steps)))
    }
    const wood = path.map(crown)
    let area = .027 ** 2
    const radii: number[] = []
    if (depth === 0) {
      axis = normalize(subtract(wood[2], wood[0]))
      const a = perpendicular(axis), b = cross(axis, a)
      for (let i = 0; i < 3; i++) {
        const shoot = normalize(add(axis, scale(radial(a, b, twist + i * 2.4), i === 0 ? .12 : 1.55)))
        const span = 1.35 + random() * .72, roll = random() * tau, shade = .55 + random() * .72
        spray(wood[i % 2 + 1], shoot, span, roll, shade)
      }
    }
    // Work back down the shoot so the wood widens at each branch collar.
    for (let i = steps; i >= 0; i--) {
      if (depth && (i === steps || i === steps - 1 || i === steps - 2 || (depth >= 3 && i === steps - 3))) {
        const joint = normalize(subtract(path[i], path[i - 1]))
        const a = perpendicular(joint)
        const lateral = radial(a, cross(joint, a), twist + (steps - i) * 2.4)
        const branch = add(joint, scale(lateral, i === steps ? .25 : .84 + random() * .72))
        branch[1] += .09
        const r = grow(path[i], normalize(branch), length * (.55 + random() * .22), depth - 1)
        area += r * r
      }
      radii[i] = Math.sqrt(area) * (.7 + .30 * (1 - i / steps))
    }
    limb(wood, radii, [3, 5, 7, 10, 15][depth])
    return radii[0]
  }

  const trunk: Vec3[] = [[0, -.12, 0], [.04, .34, .06], [.13, 1, .04], [.18, 2.1, -.08], [.08, 3.35, -.17]]
  const radii = [1.93, 1.57, 1.34, 1.2, 1.14]
  for (let i = 0; i < 10; i++) {
    trunk.push([-.12 - .45 * Math.sin(i * .59), 4.4 + i * .39, .24 * Math.sin(i * .8)])
  }
  let area = .12
  for (let i = 9; i >= 0; i--) {
    const angle = i * 2.4 + .22 * jitter()
    const direction = normalize([Math.cos(angle), .23 + i * i * .029 + .17 * jitter(), Math.sin(angle)])
    const radius = grow(trunk[i + 5], direction, 5.66 + random() * 1.79, 4)
    area += radius * radius
    radii[i + 5] = Math.sqrt(area)
  }
  limb(trunk.map(crown), radii, 40)
  for (let i = 0; i < 11; i++) {
    const angle = i * tau / 11 + .14 * jitter()
    const length = 2.2 + random() * 1.65
    const path: Vec3[] = []
    for (let j = 0; j <= 6; j++) {
      const t = j / 6, a = angle + .13 * Math.sin(t * 5 + i)
      path.push([Math.cos(a) * (.6 + t * length), 1.3 * (1 - t) ** 4 - .16 * t, Math.sin(a) * (.6 + t * length)])
    }
    limb(path, [.53, .61, .51, .37, .24, .14, .035], 12)
  }
  for (const [i, [x, z]] of uplights.entries()) {
    limb([[x, -.01, z], [x, .13, z], [x, .21, z]], [.29, .29, .24], 16, 2)
    limb([[x, .21, z], [x, .235, z], [x, .236, z]], [.21, .19, 0], 16, i + 3)
  }
  // Finish all ring seams in local space before rotating the mesh once.
  // The swing has its own frame aligned to the rotated branch.
  for (let i = 0; i < vertices.length; i += 10) {
    const x = vertices[i], z = vertices[i + 2]
    vertices[i] = treeCos * x + treeSin * z
    vertices[i + 1] *= tree.scale
    vertices[i + 2] = treeCos * z - treeSin * x
  }
  addTreeSwing(vertices, indices)
  return { vertices: new Float32Array(vertices), indices: new Uint32Array(indices) }
}
