import type { PlaybackSchedule } from './club-playback.ts'

export const C_ADMIN_LOGIN = 17
export const C_NEXT_VIDEO = 18
export const S_ADMIN = 19
export const S_PLAYBACK = 20

export const adminReply = { locked: 0, ready: 1, denied: 2, advanced: 3, failed: 4, limited: 5, changed: 6, empty: 7 } as const
export type AdminReply = typeof adminReply[keyof typeof adminReply]

const encoder = new TextEncoder()
const decoder = new TextDecoder()

function textPacket(type: number, text: string) {
  const bytes = encoder.encode(text)
  const packet = new Uint8Array(1 + bytes.length)
  packet[0] = type
  packet.set(bytes, 1)
  return packet
}

export function encodeAdminLogin(password: string) {
  return textPacket(C_ADMIN_LOGIN, password)
}

export function encodeNextVideo(videoId: string) {
  return textPacket(C_NEXT_VIDEO, videoId)
}

export function encodePlayback(schedule: PlaybackSchedule) {
  return textPacket(S_PLAYBACK, JSON.stringify(schedule))
}

export function decodeAdminText(view: DataView) {
  return decoder.decode(new Uint8Array(view.buffer, view.byteOffset + 1, view.byteLength - 1))
}

export function decodePlayback(view: DataView): PlaybackSchedule {
  return JSON.parse(decodeAdminText(view))
}
