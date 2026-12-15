import { doorX, hall } from './berghain.ts'
import { buddha } from './buddha.ts'
import { wallDepth } from './club-facade.ts'
import { fireLounge, kiosk, lounges, rugHalf } from './courtyard.ts'
import { danceWear, footpathMap } from './grass-paths.ts'
import { local, placed } from './layout.ts'
import { clamp, seededRandom, smoothstep } from './math.ts'
import { deckHeight, stageBoxes, stageDistanceSq, stageLocal, stagePoint } from './open-air.ts'
import { rock } from './rock.ts'
import { tree, uplights } from './tree-site.ts'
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
// Distance from a rectangular footprint, rounded around the outer corners.
function boxGap(u: number, v: number) {
  return u > 0 && v > 0 ? Math.sqrt(u * u + v * v) : Math.max(u, v)
}

export function courtyardMap(tile: Uint8Array, sites = placed) {
  const stage = stageBoxes.filter(box => box.top <= deckHeight)
  const [poolX, , poolZ] = stagePoint(0, 0, 8)
  const paths = footpathMap(width, height, texelsPerMeter, sites)
  const data = new Uint8ClampedArray(width * height * 4)
  const rugs = lounges.map(l => sites[l.id])
  const { tree: trunk, fireLounge: fire, statue } = sites
  const lamps = uplights.map(([x, z]) => [tree.scale * (trunk.c * x + trunk.s * z), tree.scale * (trunk.c * z - trunk.s * x)])
  for (let j = 0; j < height; j++) {
    const z = (j + .5 - height / 2) / texelsPerMeter
    for (let i = 0; i < width; i++) {
      const x = (i + .5 - width / 2) / texelsPerMeter
      const wall = boxGap(Math.abs(x) - hall.width / 2, Math.max(z, -z - hall.depth)) - wallDepth
      const [bu, bv] = local(sites.bar, x, z), [wu, wv] = local(sites.wc, x, z)
      const bar = boxGap(Math.abs(bu) - kiosk.half, Math.abs(bv) - kiosk.depth / 2)
      const statueGap = Math.sqrt((x - statue.x) ** 2 + (z - statue.z) ** 2) - buddha.radius
      const wc = boxGap(Math.abs(wu) - washroom.half - .2, Math.abs(wv - .54) - washroom.depth - .74)
      const dx = x - trunk.x, dz = z - trunk.z, root = Math.sqrt(dx * dx + dz * dz)
      // Share the bar's warm grass tint at the statue, rock and carpets.
      const stone = Math.sqrt((x - sites.rock.x) ** 2 + (z - sites.rock.z) ** 2) - rock.radius
      let warmGap = Math.min(bar, statueGap, stone)
      for (const rug of rugs) {
        const u = x - rug.x, v = z - rug.z
        warmGap = Math.min(warmGap, boxGap(Math.abs(u * rug.c - v * rug.s) - rugHalf, Math.abs(u * rug.s + v * rug.c) - rugHalf))
      }
      let gap = Math.min(wall, warmGap, wc, root - tree.radius)
      const spill = Math.max(0, 1 - ((x - poolX) ** 2 + (z - poolZ) ** 2) * .0014)
      const pool = spill * spill
      if (stageDistanceSq(x, z) < 20 ** 2) {
        const [u, v] = stageLocal(x, z)
        for (const box of stage) gap = Math.min(gap, boxGap(Math.abs(u - box.u) - box.w, Math.abs(v - box.v) - box.d))
      }
      const fx = x - fire.x, fz = z - fire.z, fireD2 = fx * fx + fz * fz
      let firelight = 0
      if (fireD2 < 49) {
        const d = Math.sqrt(fireD2)
        // Fold the four rotated couch footprints onto one axis.
        const u = Math.abs(fx * fire.c - fz * fire.s), v = Math.abs(fx * fire.s + fz * fire.c)
        const seat = boxGap(Math.min(u, v) - 1.48, Math.abs(Math.max(u, v) - fireLounge.sofaRadius) - .52)
        gap = Math.min(gap, d - bonfire.paving, seat)
        firelight = 115 * (1 - smoothstep(1, 6, d)) * smoothstep(-.2, .7, seat)
      }
      // Carry one soft contact shadow through path ends, stage spill and
      // entrance lights. Keep the broader canopy shade beyond the roots.
      const edge = smoothstep(0, 1.65, gap)
      const shade = Math.min(.44 + .56 * edge, .34 + .66 * smoothstep(1, 10.4, root / tree.scale))
      const porch = Math.exp(-.095 * ((x - doorX) ** 2 + (z - .75) ** 2))
      const amber = firelight + 78 * porch + 39 * (1 - smoothstep(0, 4, warmGap))
      // Reuse the meadow noise at world scale to break up the grass along
      // the shoulders and leave little islands of green in the worn centres.
      const index = j * width + i
      const crowd = danceWear(x, z)
      // Merge foot traffic around the perimeter with paths without stacking wear.
      const perimeter = .50 * (1 - smoothstep(.65, 2.85, gap))
      let wear = Math.max(paths[index] / 255, crowd, perimeter), dry = 0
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
      const stems = wear * edge
      let r = 33 + stems * (25 + 32 * dry) + amber + 255 * .083 * pool
      let g = 60 + stems * (25 - 6 * dry) + amber * .68 - 255 * .015 * pool
      let b = 44 + stems * (9 - 5 * dry) + amber * .35 + 255 * .12 * pool
      if (wc < 4) {
        const light = 62 * Math.exp(-.32 * (wu ** 2 + (wv - washroom.depth - 1) ** 2))
        g += light
        b += light * .93
      }
      r *= shade
      g *= shade
      b *= shade
      if (root < 16 * tree.scale) {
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
      data[p + 3] = 255 * smoothstep(.3, .9, gap) * (1 - .67 * porch) * (1 - .86 * wear) * (1 - .70 * pool)
    }
  }
  return new Uint8Array(data.buffer)
}

export function buildGrassField() {
  const tile = grassTile(seededRandom(5381))
  return { tile, size, map: courtyardMap(tile), width, height, texelsPerMeter }
}
