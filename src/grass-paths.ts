import { doorX, hall } from './berghain.ts'
import { buddha } from './buddha.ts'
import { entranceLounge, kiosk, type Lounge, rugHalf, stageLounge, treeLounge } from './courtyard.ts'
import { mix, smoothstep } from './math.ts'
import { danceCenter, danceFan, deckFront, stageDistanceSq, stageLocal } from './open-air.ts'
import { rock } from './rock.ts'
import { anchors } from './tree-swing.ts'
import { washroom } from './washroom.ts'
import { bonfire } from './yard-obstacles.ts'

type Knot = [x: number, z: number, radius: number, wear?: number]

// Approach each rug through the open side of its three sofas.
function opening({ x, z, turns }: Lounge): Knot {
  const d = rugHalf - .3
  return [x + d * Math.sin(turns[0]), z + d * Math.cos(turns[0]), 1.15, .76]
}

function catmullRom(a: number, b: number, c: number, d: number, t: number) {
  return b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))
}

// A half-disc centred on the stage steps. The long falloff lets the grass
// recover gradually through the scattered dancers at the back and sides.
export function danceWear(x: number, z: number) {
  const { origin, core, radius } = danceFan
  if (stageDistanceSq(x, z) > (origin + radius) ** 2) return 0
  const [u, v] = stageLocal(x, z)
  if (v < deckFront) return 0
  const distance = Math.sqrt(u * u + (v - origin) ** 2)
  return .94 * smoothstep(deckFront, origin, v) * (1 - smoothstep(core, radius, distance))
}

// Rasterize only the travelled parts of the lawn, once in the grass worker.
// Overlapping footprints take the strongest wear so forks stay soft.
export function footpathMap(width: number, height: number, scale: number) {
  const mask = new Uint8ClampedArray(width * height)
  function stamp(x: number, z: number, radius: number, wear: number) {
    const cx = x * scale + width / 2 - .5, cz = z * scale + height / 2 - .5
    const r = radius * scale
    for (let j = Math.max(0, Math.ceil(cz - r)); j <= cz + r && j < height; j++) {
      for (let i = Math.max(0, Math.ceil(cx - r)); i <= cx + r && i < width; i++) {
        const distance = Math.sqrt((i - cx) ** 2 + (j - cz) ** 2) / r
        const pressure = wear * (1 - smoothstep(.12, 1, distance))
        const index = j * width + i
        mask[index] = Math.max(mask[index], 255 * pressure)
      }
    }
  }

  function path(...points: Knot[]) {
    for (let i = 1; i < points.length; i++) {
      const b = points[i - 1], c = points[i]
      const a = points[i - 2] ?? b, d = points[i + 1] ?? c
      const steps = Math.max(1, Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) * scale * 2))
      for (let n = 0; n <= steps; n++) {
        const t = n / steps
        // Walking flattens the grass more gently than dancing in place.
        const wear = .64 * mix(b[3] ?? 1, c[3] ?? 1, t)
        stamp(
          catmullRom(a[0], b[0], c[0], d[0], t), catmullRom(a[1], b[1], c[1], d[1], t),
          mix(b[2], c[2], t), wear
        )
      }
    }
  }

  // The main track fans out into the crowd.
  const [cx, , cz] = danceCenter
  const fork: Knot = [doorX + .65, 5, 2.5]
  const bend: Knot = [2.4, 11, 2.05]
  path([doorX, 0, hall.doorWidth * .65], fork, bend, [.6, 17, 1.95], [-2.4, 23.5, 2.3],
    [-1.6, 29, 3.2, .8], [cx, cz, 6, .73])

  // A fork past the first lounge and a shortcut back from the bar to the dancers.
  const bar = kiosk.x + kiosk.depth
  const barBend: Knot = [-17.2, 26.8, 1.85, .9]
  path(fork, [-2.7, 11.6, 1.7, .94], [-8.1, 15.2, 1.9, .92], [-14.1, 19.7, 1.55, .91],
    barBend, [bar, kiosk.z, 2.2])
  path([-4.4, 13, 1.45, .8], [-7.2, 13.9, 1.25, .75], opening(entranceLounge))
  path(barBend, [-14.4, 30, 1.5, .82], [-9.7, 31.7, 1.6, .72], [cx - 6, cz + 1, 3.7, .25])

  // The two paths meet on the lawn just before the washroom porch.
  const approach: Knot = [washroom.x + 2.2, washroom.z + 7.8, 1.65, .86]
  path(fork, [-6, 3.6, 1.8, .83], [-16, 5, 1.5, .76], [-27, 3.2, 1.7, .8],
    [-37, 2.6, 1.58, .77], approach, [washroom.x, washroom.z + washroom.depth, 1.84])
  path([bar, kiosk.z - 3.8, 1.7, .62], [-23, 18.2, 1.52, .68], [-31, 14.8, 1.39, .66],
    [-39, 9.5, 1.47, .76], approach)

  // The upper and lower trails skirt the tree roots, passing one swing each.
  const [far, near] = anchors
  const split: Knot = [14, 15, 1.55, .83], east: Knot = [30, 21.3, 1.45, .82]
  path(bend, [rock.x, rock.z - 2.45, 1.58, .93], split, [near.x, near.z, 1.35, .76])
  path(split, [20, 17.4, 1.45, .85], [25.7, 18.4, 1.4, .77], east,
    [bonfire.x - 5, bonfire.z, 1.3, .89], [bonfire.x - bonfire.paving, bonfire.z, 1.05, .86])
  path([20, 17.4, 1.3, .79], [22.1, 17, 1.18, .73], opening(treeLounge))
  const grove: Knot = [17, 30.1, 1.75, .85]
  path([cx + 6, cz, 3.6, .25], [11.3, 31, 1.65, .75], grove,
    [far.x, far.z, 1.35, .8], east)

  // A quieter loop through the far end of the garden.
  const statue: Knot = [buddha.x - 1.1, buddha.z - 1.1, 1.6, .83]
  const turn: Knot = [21, 35, 1.55, .8]
  path(grove, turn, [27.2, 34.8, 1.28, .71], [32, 33.4, 1.18, .74], statue)
  path(turn, [20.4, 38.3, 1.23, .79], opening(stageLounge))
  path([bonfire.x, bonfire.z + bonfire.paving, 1.1, .84], [bonfire.x, 28, 1.25, .78],
    [37.5, 32, 1.18, .71], statue)

  // Less travelled shortcuts. Broader shoulders and lighter pressure keep
  // green grass between the individual patches of wear.
  path([-8.1, 15.2, 1.7, .54], [-13.9, 14.3, 1.5, .42], [-19.4, 17.5, 1.7, .49],
    [-21, 22.7, 1.36, .44], [bar, kiosk.z - 3.8, 1.7, .62])
  path([bar, kiosk.z + 3.6, 2, .65], [-19.1, 36.3, 1.65, .56], [-15.5, 40.1, 1.5, .46],
    [cx - 9, cz + 7, 3.6, .2])
  path([-8.1, 15.2, 1.7, .41], [-8.8, 19.8, 1.35, .47], [-6.4, 24.9, 1.65, .36],
    [-1.6, 29, 2.4, .49])

  // Cut across the meadow to the tree lounge, and from the swings to the crowd.
  path([fork[0], fork[1], 2, .56], [6.8, 8.1, 1.54, .49], [13.2, 8.6, 1.75, .41],
    [17.6, 12.5, 1.4, .48], [20, 17.4, 1.75, .54])
  path([near.x, near.z, 1.55, .54], [15.1, 21.1, 1.66, .52], [10.6, 26.4, 1.4, .48],
    [cx + 4, cz - 4, 2.7, .32])
  path([cx + 9, cz + 3, 3, .22], [15.1, 39.7, 1.8, .51], [20.4, 38.3, 1.5, .62])

  // Enter the fire circle through the south gap or follow the far swing to the statue.
  path([25.7, 18.4, 1.6, .47], [31, 16.4, 1.5, .4], [36.2, 15.2, 1.66, .52],
    [bonfire.x - .5, bonfire.z - 5, 1.3, .5], [bonfire.x, bonfire.z - bonfire.paving, 1.12, .59])
  path([far.x, far.z, 1.6, .54], [29.6, 27.5, 1.42, .45], [32, 31.7, 1.6, .49],
    [35.8, 34.4, 1.76, .52])
  return mask
}
