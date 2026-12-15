import { characterSoleHeight } from './character-data.ts'
import { kiosk, onDeck } from './courtyard.ts'
import { islandFloor } from './island.ts'
import { placed } from './layout.ts'
import type { Vec3 } from './types.ts'
import { inWashroom, washroom } from './washroom.ts'

// Each step ends at t seconds into the trip. Runs interpolate from the
// preceding point. Stops keep the approach point for standing up again.
export type Stop = {
  action: 'dance' | 'stool' | 'couch' | 'swing' | 'toilet' | 'flush' | 'wash' | 'float' | 'stand'
  turn: number
  seat?: Vec3
  fixture?: number
  drink?: number
  clip?: number
}
export type Step = { x: number; z: number; t: number; stop?: Stop }
export type Trip = { index: number; start: number; steps: Step[]; relocate?: boolean }
export type GuestUpdate = {
  now: number
  snapshot?: boolean
  starts: Trip[]
  ends: number[]
  dances: [number, number][]
}

export const guestPacket = 26
const encoder = new TextEncoder(), decoder = new TextDecoder()
export function encodeGuests(update: GuestUpdate) {
  return encoder.encode(String.fromCharCode(guestPacket) + JSON.stringify(update))
}
export function decodeGuests(view: DataView): GuestUpdate {
  return JSON.parse(decoder.decode(new Uint8Array(view.buffer, view.byteOffset + 1, view.byteLength - 1)))
}

// A route stays on the lawn, the bar deck, the WC floor or the beach.
// No need to search nearby furniture to find the support height per stride.
export function guestHeight(x: number, z: number) {
  if (onDeck(placed.bar, x, z)) return kiosk.deck + characterSoleHeight
  return (inWashroom(x, z) ? washroom.floor : islandFloor(x, z)) + characterSoleHeight
}

// Sample only active trips. A late join can start at any point without
// replaying the intervening animation, door pushes or drink orders.
export function sampleTrip(trip: Trip, now: number, p: Vec3) {
  const { steps } = trip
  const time = Math.max(0, now - trip.start)
  let i = 1
  while (i + 1 < steps.length && steps[i].t <= time) i++
  const from = steps[i - 1], to = steps[i]
  const seat = to.stop?.seat
  if (seat) {
    p[0] = seat[0]
    p[1] = seat[1]
    p[2] = seat[2]
  } else {
    const f = Math.min(1, (time - from.t) / (to.t - from.t))
    const x = p[0] = from.x + (to.x - from.x) * f
    const z = p[2] = from.z + (to.z - from.z) * f
    p[1] = guestHeight(x, z)
  }
  return i
}
