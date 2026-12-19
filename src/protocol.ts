import { jumpDuration } from './character-jump.ts'
import { styleFields } from './character-style.ts'
import type { Gesture, JetpackFlight, PicnicPose, PlayerStyle, SeatPose, Vec3 } from './types.ts'

export const C_MOTION = 1
export const S_ROOM_STATE = 2
export const S_MOTION = 3
export const S_LEAVE = 4
export const S_SPAWN = 7
export const C_HEARTBEAT = 9
export const S_ONLINE = 10
export const waterPacket = 16
export const gesturePacket = 27

export const roomCount = 1
export const positionScale = 100
export const protocolVersion = 68

const angleScale = 256 / (Math.PI * 2)
const motionSize = 15
const spawnSize = motionSize + styleFields.length + 2
const flightModes: JetpackFlight[] = ['ground', 'airborne', 'thrust', 'sputter']
const seatedPoses: readonly SeatedPose[] = ['bench', 'chair', 'sleeping', 'dining', 'cross-legged', 'knees-up', 'side-sit', 'leaning-back', 'swing']

export type SeatedPose = SeatPose | PicnicPose

export type MotionPacket = {
  x: number
  y: number
  height: number
  moving: boolean
  angle: number
  idleClipIndex: number
  jetpackFlight: JetpackFlight
  jumpTime?: number
  jumpHeld?: boolean
  seatedPose?: SeatedPose
  spray?: number
  style?: PlayerStyle
}

export type ServerMotionPacket = MotionPacket & { id: number }
export type SpawnPacket = ServerMotionPacket & { style: PlayerStyle }

export type RoomStatePacket = { selfId: number; room: number; players: SpawnPacket[] }

export function sceneToProtocol(value: number) {
  return Math.round(value * positionScale)
}

export function protocolToScene(value: number) {
  return value / positionScale
}

export function angleToProtocol(angle: number) {
  return ((Math.round(angle * angleScale) % 256) + 256) % 256
}

export function protocolToAngle(angle: number) {
  return angle / angleScale
}

// Camera aim is independent of the avatar's facing direction. Keep the two
// hold flags and 64 aim directions together in one byte.
export const bubblesHeld = 1, foamHeld = 2
export function sprayCode(held: number, turn: number) {
  return held ? ((Math.round(turn * angleScale / 4) * 4) & 252) | held : 0
}

export function decodeMoveInput(moving: boolean, angle: number): Vec3 {
  if (!moving) {
    return [0, 0, 0]
  }

  const turn = protocolToAngle(angle)
  return [Math.sin(turn), 0, Math.cos(turn)]
}

export function encodeClientMotion(packet: MotionPacket) {
  return encodeMotion(C_MOTION, packet)
}

export function createClientMotionEncoder() {
  const plain = new DataView(new ArrayBuffer(1 + motionSize))
  const styled = new DataView(new ArrayBuffer(1 + motionSize + styleFields.length))
  plain.setUint8(0, C_MOTION)
  styled.setUint8(0, C_MOTION)
  // WebSocket.send copies the bytes before this encoder writes the next packet.
  return (packet: MotionPacket) => {
    const view = packet.style ? styled : plain
    writeMotion(view, 1, packet)
    return view.buffer
  }
}

export function decodeClientMotion(view: DataView): MotionPacket {
  return decodeMotion(view, 1)
}

export function encodeHeartbeat() {
  const data = new ArrayBuffer(1)
  const view = new DataView(data)

  view.setUint8(0, C_HEARTBEAT)

  return data
}

// The payload length distinguishes cancel, breakdance and wave. Only starts
// use room time. The wave's release delay is relative to that same start.
export function encodeGesture(gesture: Gesture | undefined, id?: number) {
  const offset = id === undefined ? 1 : 3
  const view = new DataView(new ArrayBuffer(offset + (!gesture ? 0 : gesture.kind === 'wave' ? 16 : 8)))
  view.setUint8(0, gesturePacket)
  if (id !== undefined) view.setUint16(1, id)
  if (gesture) view.setFloat64(offset, gesture.startedAt)
  if (gesture?.kind === 'wave') view.setFloat64(offset + 8, gesture.releaseAfter)
  return view.buffer
}

export function decodeGesture(view: DataView, offset = 1): Gesture | undefined {
  if (view.byteLength === offset) return
  const startedAt = view.getFloat64(offset)
  if (!Number.isFinite(startedAt)) throw new Error('Invalid gesture start')
  if (view.byteLength === offset + 8) return { kind: 'breakdance', startedAt }
  expectSize(view, offset + 16)
  const releaseAfter = view.getFloat64(offset + 8)
  if (!(releaseAfter >= 0)) throw new Error('Invalid wave release')
  return { kind: 'wave', startedAt, releaseAfter }
}

export function encodeOnline(count: number) {
  const data = new ArrayBuffer(3)
  const view = new DataView(data)

  view.setUint8(0, S_ONLINE)
  view.setUint16(1, count)

  return data
}

export function decodeOnline(view: DataView) {
  expectSize(view, 3)

  return view.getUint16(1)
}

export function encodeSpawn(packet: SpawnPacket) {
  return encodeMotion(S_SPAWN, packet, packet.id)
}

export function decodeSpawn(view: DataView, offset = 1): SpawnPacket {
  expectSize(view, offset + spawnSize)

  return readSpawn(view, offset)
}

export function encodeServerMotion(packet: ServerMotionPacket) {
  return encodeMotion(S_MOTION, packet, packet.id)
}

export function decodeServerMotion(view: DataView): ServerMotionPacket {
  return { ...decodeMotion(view, 3), id: view.getUint16(1) }
}

export function encodeLeave(id: number) {
  const data = new ArrayBuffer(3)
  const view = new DataView(data)

  view.setUint8(0, S_LEAVE)
  view.setUint16(1, id)

  return data
}

export function decodeLeave(view: DataView) {
  expectSize(view, 3)

  return view.getUint16(1)
}

export function encodeRoomState(packet: RoomStatePacket, serverTime = Date.now()) {
  const data = new ArrayBuffer(14 + packet.players.length * spawnSize)
  const view = new DataView(data)

  view.setUint8(0, S_ROOM_STATE)
  view.setUint16(1, packet.selfId)
  view.setUint8(3, packet.room)
  view.setUint16(4, packet.players.length)
  view.setFloat64(6, serverTime)
  packet.players.forEach((player, index) => writeSpawn(view, 14 + index * spawnSize, player))

  return data
}

export function decodeRoomState(view: DataView): RoomStatePacket & { serverTime: number } {
  expectAtLeastSize(view, 14)

  const count = view.getUint16(4)
  expectSize(view, 14 + count * spawnSize)
  const players: SpawnPacket[] = []

  for (let i = 0; i < count; i++) {
    players.push(readSpawn(view, 14 + i * spawnSize))
  }

  return { serverTime: view.getFloat64(6), selfId: view.getUint16(1), room: view.getUint8(3), players }
}

function writeSpawn(view: DataView, offset: number, packet: SpawnPacket) {
  view.setUint16(offset, packet.id)
  writeMotion(view, offset + 2, packet)
}

function readSpawn(view: DataView, offset: number): SpawnPacket {
  return { id: view.getUint16(offset), ...readMotion(view, offset + 2), style: readStyle(view, offset + 2 + motionSize) }
}

function encodeMotion(type: number, packet: MotionPacket, id?: number) {
  const offset = id === undefined ? 1 : 3
  const data = new ArrayBuffer(offset + motionSize + (packet.style ? styleFields.length : 0))
  const view = new DataView(data)
  view.setUint8(0, type)
  if (id !== undefined) view.setUint16(1, id)
  writeMotion(view, offset, packet)
  return data
}

function decodeMotion(view: DataView, offset: number): MotionPacket {
  const size = offset + motionSize
  const withStyle = view.byteLength === size + styleFields.length
  if (!withStyle) expectSize(view, size)
  const packet = readMotion(view, offset)
  if (withStyle) packet.style = readStyle(view, size)
  return packet
}

function writeMotion(view: DataView, offset: number, packet: MotionPacket) {
  const flight = flightModes.indexOf(packet.jetpackFlight)
  if (flight < 0) throw new Error('Invalid jetpack flight mode')
  if (!Number.isInteger(packet.idleClipIndex) || packet.idleClipIndex < 0 || packet.idleClipIndex >= 32) {
    throw new Error(`Invalid idle clip ${packet.idleClipIndex}`)
  }
  view.setInt32(offset, packet.x)
  view.setInt32(offset + 4, packet.y)
  view.setInt16(offset + 8, packet.height)
  view.setUint8(offset + 10, packet.angle)
  view.setUint8(offset + 11, (packet.idleClipIndex << 3) | (flight << 1) | Number(packet.moving))
  const jump = packet.jumpTime === undefined ? 0 : 1 + Math.round(packet.jumpTime / jumpDuration * 126)
  view.setUint8(offset + 12, jump | (packet.jumpHeld ? 128 : 0))
  view.setUint8(offset + 13, packet.seatedPose === undefined ? 0 : seatedPoses.indexOf(packet.seatedPose) + 1)
  view.setUint8(offset + 14, packet.spray ?? 0)
  const style = packet.style
  if (style) {
    for (let index = 0; index < styleFields.length; index++) view.setUint8(offset + motionSize + index, style[styleFields[index]])
  }
}

function readMotion(view: DataView, offset: number): MotionPacket {
  const state = view.getUint8(offset + 11)
  const jumpState = view.getUint8(offset + 12)
  const jump = jumpState & 127
  const seat = view.getUint8(offset + 13)
  if (seat > seatedPoses.length) throw new Error(`Invalid seated pose ${seat}`)
  return {
    x: view.getInt32(offset),
    y: view.getInt32(offset + 4),
    height: view.getInt16(offset + 8),
    angle: view.getUint8(offset + 10),
    moving: (state & 1) !== 0,
    jetpackFlight: flightModes[(state >> 1) & 3],
    idleClipIndex: state >> 3,
    jumpTime: jump ? (jump - 1) / 126 * jumpDuration : undefined,
    jumpHeld: (jumpState & 128) !== 0 || undefined,
    seatedPose: seatedPoses[seat - 1],
    spray: view.getUint8(offset + 14) || undefined
  }
}

function readStyle(view: DataView, offset: number): PlayerStyle {
  return Object.fromEntries(styleFields.map((field, index) => [field, view.getUint8(offset + index)])) as PlayerStyle
}

function expectSize(view: DataView, size: number) {
  if (view.byteLength !== size) {
    throw new Error(`Invalid packet size ${view.byteLength}`)
  }
}

function expectAtLeastSize(view: DataView, size: number) {
  if (view.byteLength < size) {
    throw new Error(`Invalid packet size ${view.byteLength}`)
  }
}
