import { doorX, hall } from './berghain.ts'
import { buddha } from './buddha.ts'
import { fireLounge, kiosk, lounges, rugHalf } from './courtyard.ts'
import { danceWear, footpathMap } from './grass-paths.ts'
import { clamp, seededRandom, smoothstep } from './math.ts'
import { rotateTree, tree, uplights } from './tree-site.ts'
import { washroom } from './washroom.ts'
import { bonfire } from './yard-obstacles.ts'

// One tile supplies blade strokes (R), two scales of growth (GB), and a
// separate continuous field for travelling gusts (A). All channels wrap.
const size = 512
function grassTile(random: () => number) {
  const tile = new Uint8ClampedArray(size * size * 4)
  function noise(nx: number, nz: number, channel: number, weight: number) {
    const cells = Float32Array.from({ length: nx * nz }, () => random() * weight)
    for (let z = 0; z < size; z++) {
      const v = z * nz / size, row = Math.floor(v), a = row * nx, b = (row + 1) % nz * nx
      const t = smoothstep(0, 1, v - row)
      for (let x = 0; x < size; x++) {
        const u = x * nx / size, i = Math.floor(u), j = (i + 1) % nx
        const s = smoothstep(0, 1, u - i)
        tile[(z * size + x) * 4 + channel] += (1 - t) * (cells[a + i] * (1 - s) + cells[a + j] * s)
          + t * (cells[b + i] * (1 - s) + cells[b + j] * s)
      }
    }
  }
  noise(48, 48, 1, 150)
  noise(102, 102, 1, 105)
  noise(9, 9, 2, 170)
  noise(21, 21, 2, 85)
  noise(11, 5, 3, 175)
  noise(29, 13, 3, 80)
  for (let i = 0; i < tile.length; i += 4) tile[i] = 60 + random() * 109
  // Curving strokes with dark roots and pale tips stay visible between tufts.
  for (let i = 0; i < 39000; i++) {
    const x = random() * size, z = random() * size, angle = random() * Math.PI * 2
    const c = Math.cos(angle), s = Math.sin(angle), bend = random() * .85 - .3
    const length = 4 + random() * 10, brightness = 95 + random() * 145
    for (let k = 0; k < length; k++) {
      const t = k / length
      const u = Math.floor(x + (c - s * bend * t) * k) & (size - 1)
      const v = Math.floor(z + (s + c * bend * t) * k) & (size - 1)
      tile[(v * size + u) * 4] = 33 + t * brightness
    }
  }
  return new Uint8Array(tile.buffer)
}

// Four texels per metre. The margin is plain lawn, so clamping at the
// edges continues seamlessly into the rest of the world.
const width = 512, height = 768, texelsPerMeter = 4
function courtyardMap(tile: Uint8Array) {
  const paths = footpathMap(width, height, texelsPerMeter)
  const data = new Uint8ClampedArray(width * height * 4)
  const rugs = lounges.filter(l => !l.y).map(l => ({ x: l.x, z: l.z, c: Math.cos(l.turns[0]), s: Math.sin(l.turns[0]) }))
  const lamps = uplights.map(([x, z]) => rotateTree(x, z))
  for (let j = 0; j < height; j++) {
    const z = (j + .5 - height / 2) / texelsPerMeter
    for (let i = 0; i < width; i++) {
      const x = (i + .5 - width / 2) / texelsPerMeter
      const wall = Math.max(Math.abs(x) - hall.width / 2, z, -z - hall.depth)
      const bar = Math.max(kiosk.x - x, x - kiosk.x - kiosk.depth, Math.abs(z - kiosk.z) - kiosk.half)
      const statue = Math.sqrt((x - buddha.x) ** 2 + (z - buddha.z) ** 2)
      const wc = Math.max(Math.abs(x - washroom.x) - washroom.half - .2, Math.abs(z - washroom.z - .54) - washroom.depth - .74)
      let gap = Math.min(wall, bar, wc, statue - .65 * buddha.scale)
      for (const rug of rugs) {
        const u = x - rug.x, v = z - rug.z
        gap = Math.min(gap, Math.max(Math.abs(u * rug.c - v * rug.s), Math.abs(u * rug.s + v * rug.c)) - rugHalf)
      }
      const fx = x - bonfire.x, fz = z - bonfire.z, fireD2 = fx * fx + fz * fz
      let firelight = 0
      if (fireD2 < 49) {
        const d = Math.sqrt(fireD2)
        // The couches sit on the diagonals. Fold their footprints into one quadrant.
        const u = Math.abs(fx), v = Math.abs(fz)
        const seat = Math.max(Math.abs(u - v) * Math.SQRT1_2 - 1.48, Math.abs((u + v) * Math.SQRT1_2 - fireLounge.sofaRadius) - .52)
        gap = Math.min(gap, d - bonfire.paving, seat)
        firelight = 115 * (1 - smoothstep(1, 6, d)) * smoothstep(-.2, .7, seat)
      }
      const dx = x - tree.x, dz = z - tree.z, root = Math.sqrt(dx * dx + dz * dz) / tree.scale
      const shade = (.44 + .56 * smoothstep(0, 1.65, gap)) * (.34 + .66 * smoothstep(1, 10.4, root))
      const porch = Math.exp(-.095 * ((x - doorX) ** 2 + (z - .75) ** 2))
      const amber = firelight + 78 * porch + 39 * (1 - smoothstep(0, 4, bar))
      // Reuse the meadow noise at world scale to break up the grass along
      // the shoulders and leave little islands of green in the worn centres.
      const index = j * width + i
      const crowd = danceWear(x, z)
      let wear = Math.max(paths[index] / 255, crowd), dry = 0
      if (wear) {
        const sample = ((j % size) * size + i % size) * 4
        const mottling = (tile[sample] - 116) * .002 + (tile[sample + 1] - 128) * .0035 + (tile[sample + 2] - 128) * .002
        // Keep variation at the edges, with less mottling in the packed rows.
        const variation = 1 - .65 * smoothstep(.05, .55, crowd)
        wear = clamp(wear + mottling * Math.sqrt(wear) * variation, 0, 1)
        // Trails show the paler green stems. Reserve straw tones for
        // the most heavily trampled grass under the crowd.
        dry = smoothstep(.55, 1.03, wear + (tile[sample + 3] - 128) * .003 * variation)
      }
      let r = (33 + wear * (25 + 32 * dry)) * shade + amber
      let g = (60 + wear * (25 - 6 * dry)) * shade + amber * .68
      let b = (44 + wear * (9 - 5 * dry)) * shade + amber * .35
      if (wc < 4) {
        const light = 62 * Math.exp(-.32 * ((x - washroom.x) ** 2 + (z - washroom.z - washroom.depth - 1) ** 2))
        g += light
        b += light * .93
      }
      if (root < 16) {
        for (let n = 0; n < lamps.length; n++) {
          const [u, v] = lamps[n]
          const d2 = ((dx - u) ** 2 + (dz - v) ** 2) / (tree.scale * tree.scale)
          const glow = 125 * Math.exp(-1.6 * d2) + 49 * Math.exp(-.09 * d2)
          r += glow * (n === 0 ? 1 : n === 1 ? .055 : .55)
          g += glow * (n === 0 ? .035 : n === 1 ? .34 : .18)
          b += glow * (n === 0 ? .06 : n === 1 ? 1 : .86)
          gap = Math.min(gap, (Math.sqrt(d2) - .18) * tree.scale)
        }
      }
      const p = index * 4
      data[p] = r
      data[p + 1] = g
      data[p + 2] = b
      data[p + 3] = 255 * smoothstep(.3, .9, gap) * (1 - .67 * porch) * (1 - .86 * wear)
    }
  }
  return new Uint8Array(data.buffer)
}

export function buildGrassField() {
  const tile = grassTile(seededRandom(5381))
  return { tile, size, map: courtyardMap(tile), width, height, texelsPerMeter }
}
