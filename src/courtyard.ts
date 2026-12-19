import { buddha, onBuddhaLap } from './buddha.ts'
import { local, orientedBox, placed, type Site, world } from './layout.ts'
import type { Player, Point, Vec3 } from './types.ts'
import { wallHalf, wallHeight, wallOffset } from './photo-wall.ts'
import { bonfire, nearProp } from './yard-obstacles.ts'

// Furniture is authored from the back wall. Rotate the whole pavilion about its centre.
const depth = 14.5
const [backX, backZ] = world(placed.bar, 0, depth / 2)
export const kiosk = { ...placed.bar, x: backX, z: backZ, deck: .12, half: 12.5, depth, eaves: 4.65, peak: 8.25 }
export const kioskTurn = kiosk.turn
export function kioskPoint(u: number, y: number, v: number): Vec3 {
  const [x, z] = world(kiosk, u, v)
  return [x, y, z]
}
export function kioskLocal([x, y, z]: Vec3): Vec3 {
  const [u, v] = local(kiosk, x, z)
  return [u, y, v]
}
const { deck, half } = kiosk
export const counterZ = -2.66
export const kioskMenuZ = -.62
export const menuSize = .56
export const kioskTiles = Array.from({ length: 24 }, (_, index) => ({
  x: (5.5 - index % 12) * .706,
  y: deck + 2.42 + Math.floor(index / 12) * .74,
  index
}))
export const pillars = [-11.94, 11.94].flatMap(dx => [-.55, -7.3, -13.94].map(dz => ({ x: dx, z: dz })))
export const planters = [-1, 1].flatMap(side => [
  { u: side * 11.38, v: -4, h: 1.86 },
  { u: side * 11.38, v: -10.65, h: 1.86 },
  { u: side * 10.48, v: -1.34, h: 2.22 },
  { u: side * 10.48, v: -13.32, h: 2.22 }
])
export const stoolOffsets = [-4.18, -2.62, -1.06, 1.06, 2.62, 4.18]
export const stoolZ = counterZ - 1.11
export function onDeck(bar: typeof placed.bar, x: number, z: number) {
  const [u, v] = local(bar, x, z)
  return Math.abs(u) < half && Math.abs(v) < depth / 2
}
export function pavilionFloor(px: number, pz: number) {
  const [u, v] = local(kiosk, px, pz)
  return Math.abs(u) < 4.82 && v > -13.95 && v < -5.3
}

export type YardSeat = { position: Vec3; turn: number; stool: boolean }
export const yardSeats: YardSeat[] = []
export const yardSolids: ReturnType<typeof orientedBox>[] = []
export const kioskWalls: [Vec3, Vec3][] = []
function pavilionSolid(u: number, v: number, width: number, depth: number, top: number) {
  const w = width / 2, d = depth / 2
  yardSolids.push(orientedBox(kiosk, u, v, w, d, top))
  if (top >= kiosk.eaves) kioskWalls.push([[u - w, 0, v - d], [u + w, top, v + d]])
}
pavilionSolid(0, -depth / 2, 2 * half, depth, deck)
pavilionSolid(0, -.23, 2 * half, .46, kiosk.eaves + deck)
pavilionSolid(0, counterZ, 10.6, .85, deck + 1.15)
pavilionSolid(0, -1.37, 10.4, 1.85, deck + .16)
for (const post of pillars) pavilionSolid(post.x, post.z, .42, .42, kiosk.eaves)
for (const { u, v } of planters) pavilionSolid(u, v, .81, .81, deck + .75)
for (const side of [-1, 1]) pavilionSolid(11.94 * side, -depth / 2, .22, 13.43, deck + 1.11)
for (const offset of stoolOffsets) {
  pavilionSolid(offset, stoolZ, .47, .47, deck + .68)
  yardSeats.push({ position: kioskPoint(offset, deck + .68, stoolZ), turn: kioskTurn, stool: true })
}

export type Upholstery = 'rococo' | 'chesterfield' | 'velvet' | 'modular'
type Furniture = { x: number; z: number; c: number; s: number; w: number; d: number; top: number; corners: Point[] }
export type Lounge = { id: Extract<Site, `${string}Lounge`>; x: number; z: number; y: number; style: Upholstery; color: Vec3; turns: number[]; sofaRadius: number; furniture: Furniture[] }
export const lounges: Lounge[] = []
export const rugHalf = 3.12
function lounge(id: Lounge['id'], style: Upholstery, color: Vec3) {
  const { x, z, turn: facing } = placed[id]
  const y = onDeck(placed.bar, x, z) ? deck : 0
  const turns = [facing, facing + Math.PI / 2, facing - Math.PI / 2]
  const group: Lounge = { id, x, z, y, style, color, turns, sofaRadius: 2.43, furniture: [] }
  lounges.push(group)
  return group
}

function furnish(group: Lounge) {
  const { x, z, y, style, turns, sofaRadius, furniture } = group
  function piece(x: number, z: number, turn: number, width: number, depth: number, height: number) {
    const c = Math.cos(turn), s = Math.sin(turn), w = width / 2, d = depth / 2
    const corners = [[-w, -d], [w, -d], [w, d], [-w, d]].map(([u, v]): Point =>
      [x + c * u + s * v, z - s * u + c * v])
    furniture.push({ x, z, c, s, w, d, top: y + height, corners })
  }
  if (group !== fireLounge) piece(x, z, turns[0], 1.34, .83, .42)
  else {
    const [wx, wz] = world(placed.fireLounge, wallOffset, 0)
    piece(wx, wz, turns[0], .16, 2 * wallHalf + .15, wallHeight)
  }
  for (const turn of turns) {
    const s = Math.sin(turn), c = Math.cos(turn)
    const cx = x - s * sofaRadius, cz = z - c * sofaRadius
    function box(u: number, v: number, w: number, d: number, h: number) {
      piece(cx + c * u + s * v, cz - s * u + c * v, turn, w, d, h)
    }
    box(0, 0, 2.93, 1.02, .52)
    box(0, -.39, 2.88, .27, style === 'rococo' ? 1.36 : 1.13)
    for (const side of [-1, 1]) box(side * 1.32, .08, .28, .84, .83)
    for (const u of [-.78, 0, .78]) {
      yardSeats.push({ position: [cx + c * u + s * .12, y + .52, cz - s * u + c * .12], turn, stool: false })
    }
  }
}

const wine: Vec3 = [.59, .055, .092], emerald: Vec3 = [.028, .36, .29], cognac: Vec3 = [.62, .24, .085], petrol: Vec3 = [.035, .33, .41]
lounge('wineLounge', 'rococo', wine)
lounge('emeraldLounge', 'chesterfield', emerald)
export const entranceLounge = lounge('entranceLounge', 'chesterfield', cognac)
export const treeLounge = lounge('treeLounge', 'modular', petrol)
export const stageLounge = lounge('stageLounge', 'rococo', [.36, .13, .54])

// A gap on each axis gives a straight approach from the tree and the statue.
export const fireLounge: Lounge = {
  id: 'fireLounge', x: bonfire.x, z: bonfire.z, y: 0, style: 'velvet', color: [.054, .193, .216],
  turns: [0, 1, 2, 3].map(n => bonfire.turn + n * Math.PI / 2), sofaRadius: 3.5, furniture: []
}
export const seatingGroups = [...lounges, fireLounge]
for (const group of seatingGroups) furnish(group)

export function loungeReach(group: Lounge) {
  return group === fireLounge ? 8 : group.sofaRadius + 1.5
}

export function loungeFloorAt(x: number, z: number, radius: number) {
  let top = (x - bonfire.x) ** 2 + (z - bonfire.z) ** 2 < (bonfire.paving + radius) ** 2 ? bonfire.step : 0
  for (const group of seatingGroups) {
    const reach = loungeReach(group) + radius
    if (Math.abs(x - group.x) > reach || Math.abs(z - group.z) > reach) continue
    for (const b of group.furniture) {
      const dx = x - b.x, dz = z - b.z
      // Match the swept circle in collideRoom, including the arc around each corner.
      const u = Math.abs(dx * b.c - dz * b.s) - b.w, v = Math.abs(dx * b.s + dz * b.c) - b.d
      if (u >= radius || v >= radius) continue
      if (u > 0 && v > 0 && u * u + v * v >= radius * radius) continue
      top = Math.max(top, b.top)
    }
  }
  return top
}

export function availableSeat(p: Vec3, peers: ReadonlyMap<number, Player>) {
  if (nearProp(buddha, p[0], p[2], .46)) {
    for (const peer of peers.values()) {
      if (peer.seated && onBuddhaLap(peer.position[0], peer.position[2])) return
    }
    return buddha.seat
  }
  let nearest: YardSeat | undefined, distance = 1.28 ** 2
  for (const seat of yardSeats) {
    const [x, y, z] = seat.position
    const dx = p[0] - x, dz = p[2] - z, d = dx * dx + dz * dz
    if (d >= distance || Math.abs(p[1] - y) > .85) continue
    if (!seat.stool && dx * Math.sin(seat.turn) + dz * Math.cos(seat.turn) < -.12) continue
    let taken = false
    for (const peer of peers.values()) {
      if (peer.seated && Math.hypot(peer.position[0] - x, peer.position[2] - z) < .38) {
        taken = true
        break
      }
    }
    if (!taken) {
      nearest = seat
      distance = d
    }
  }
  return nearest
}

export function standBesideSeat(p: Vec3, turn: number) {
  if (onBuddhaLap(p[0], p[2])) {
    p[0] = buddha.beside.x
    p[2] = buddha.beside.z
    return
  }
  const seat = yardSeats.find(s => s.position[0] === p[0] && s.position[2] === p[2])
  const distance = seat?.stool ? -.87 : .83
  p[0] += Math.sin(turn) * distance
  p[2] += Math.cos(turn) * distance
}
