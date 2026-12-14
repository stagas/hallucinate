import { doorX } from './berghain.ts'
import type { Vec3 } from './types.ts'

const x = 34.5, z = 37.1
const turn = Math.atan2(doorX - x, -z)
const sin = Math.sin(turn), cos = Math.cos(turn)
const scale = 1.5
const radius = 1.05 * scale
// Club's lap anchor is measured from the centre of the base along local +Z.
const position: Vec3 = [x + .3 * scale * sin, .8 * scale, z + .3 * scale * cos]
// Leave the view of the lap clear for the next guest.
const exit = turn - Math.PI / 3
export const buddha = {
  x, z, turn, scale, radius, height: 2.9 * scale,
  seat: { position, turn, stool: false },
  beside: { x: x + (radius + .35) * Math.sin(exit), z: z + (radius + .35) * Math.cos(exit) }
}

// Network positions are rounded to centimetres.
export function onBuddhaLap(x: number, z: number) {
  return Math.abs(x - position[0]) < .01 && Math.abs(z - position[2]) < .01
}
