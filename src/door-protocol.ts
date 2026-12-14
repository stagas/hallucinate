import { stalls } from './washroom.ts'

// The first two leaves belong to the club, followed by one per cubicle.
// Only transmit contact. Each client integrates the same damped hinges between pushes.
export const doorPacket = 15
export const swingLimit = 1.48

export function encodeDoorPush(index: number, angle: number) {
  const data = new Uint8Array(4)
  data[0] = doorPacket
  data[1] = index
  new DataView(data.buffer).setInt16(2, Math.round(angle * 10000))
  return data
}

export function decodeDoorPush(view: DataView) {
  if (view.byteLength !== 4) throw new Error('Invalid door update')
  const index = view.getUint8(1), angle = view.getInt16(2) / 10000
  if (index >= 2 + stalls.length || Math.abs(angle) > swingLimit) throw new Error('Invalid door push')
  return { index, angle }
}
