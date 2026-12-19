export const C_PHOTO_TICKET = 29
export const S_PHOTO_TICKET = 30
export const S_PHOTO_CHANGE = 31
export const photoLimit = 5
export const photoPageSize = 30
export const maxPhotoBytes = 12 * 1024 * 1024
export const maxPhotoPixels = 24_000_000

export function validPhotoSize(width: number, height: number) {
  return Math.min(width, height) >= 64 && Math.max(width, height) <= 8192 && width * height <= maxPhotoPixels
}

export type Photo = { id: string; sequence: number }
export type PhotoChange = { added: Photo } | { removed: string }

export function photoPacket(type: number, value: string) {
  const bytes = new TextEncoder().encode(value)
  const packet = new Uint8Array(1 + bytes.length)
  packet[0] = type
  packet.set(bytes, 1)
  return packet
}

export function photoUrl(id: string, thumbnail = false) {
  return '/api/photos/' + id + (thumbnail ? '.thumb.webp' : '.webp')
}
