import { hall } from './berghain.ts'
import { counterZ, kiosk, kioskLocal, kioskMenuZ, kioskTiles, menuSize } from './courtyard.ts'
import type { Vec3 } from './types.ts'

export const drinks = [
  '🍺',
  '🍻',
  '🥂',
  '🍾',
  '🍷',
  '🥃',
  '🍸',
  '🍹',
  '🍶',
  '🧉',
  '🧋',
  '🧃',
  '💧',
  '🥤',
  '🥛',
  '☕️',
  '🍵',
  '🫖',
  '🍼',
  '🥥',
  '🫗',
  '🧊',
  '🍌',
  '🍦'
]
export const barWidth = 8.4
export const tileStep = barWidth * .059
export const tileSize = tileStep * .82
export const tileZ = -.90
export const barTiles: { x: number; y: number; index: number }[] = []
export const barCenters: number[] = []

export function pickDrink(eye: Vec3, ray: Vec3, player: Vec3) {
  const outside = player[2] > 0 || Math.abs(player[0]) > hall.width / 2 || player[2] < -hall.depth
  if (outside) {
    player = kioskLocal(player)
    if (player[2] < kioskMenuZ - 9.1 || player[2] > kioskMenuZ || player[1] > 3) return
    eye = kioskLocal(eye)
    ray = [kiosk.c * ray[0] - kiosk.s * ray[2], ray[1], kiosk.s * ray[0] + kiosk.c * ray[2]]
  }
  const plane = outside ? kioskMenuZ : tileZ
  if (ray[2] <= 0 || eye[2] >= plane) return
  const counter = outside ? counterZ - .425 : -2.83
  const radius = (outside ? menuSize : tileSize) / 2
  const t = (plane - eye[2]) / ray[2]
  const x = eye[0] + ray[0] * t, y = eye[1] + ray[1] * t
  if (outside && Math.abs(player[0] - x) > 5.5) return
  if (eye[2] < counter && eye[1] + ray[1] * (counter - eye[2]) / ray[2] < (outside ? kiosk.deck + 1.15 : 1.16)) return
  for (const tile of (outside ? kioskTiles : barTiles)) {
    if (Math.abs(tile.x - x) < radius && Math.abs(tile.y - y) < radius) return drinks[tile.index]
  }
}

const tile = 96, padding = 6
export const tileTextureSize = tileSize * tile / (tile - 2 * padding)

export function menuArtwork(items: readonly string[], columns: number, rows: number, framed: boolean) {
  const canvas = document.createElement('canvas')
  const width = canvas.width = columns * tile
  canvas.height = rows * tile
  const paint = canvas.getContext('2d')
  if (!paint) throw new Error('Could not create Berghain bar artwork canvas')
  if (framed) {
    paint.fillStyle = '#100d0e'
    paint.fillRect(0, 0, width, canvas.height)
  }
  paint.textBaseline = 'middle'
  paint.textAlign = 'center'
  paint.font = '64px sans-serif'
  for (const [i, emoji] of items.entries()) {
    const col = i % columns, row = Math.floor(i / columns)
    const x = col * tile, y = row * tile
    if (framed) {
      paint.beginPath()
      paint.roundRect(x + 5, y + 5, tile - 10, tile - 10, 5)
      paint.fillStyle = '#1b1416'
      paint.fill()
      paint.strokeStyle = '#41292d'
      paint.lineWidth = 1.5
      paint.stroke()
    }
    paint.fillStyle = '#fbf4e9'
    paint.fillText(emoji, x + tile / 2, y + tile / 2 + 2)
  }
  if (!framed) {
    // Emoji font metrics share a baseline even when the visible bottoms differ.
    const pixels = paint.getImageData(0, 0, width, canvas.height)
    paint.clearRect(0, 0, width, canvas.height)
    for (let i = 0; i < items.length; i++) {
      const x = i % columns * tile, y = Math.floor(i / columns) * tile
      let bottom = y + tile
      while (bottom > y) {
        const start = ((bottom - 1) * width + x) * 4
        let col = 0
        while (col < tile && pixels.data[start + col * 4 + 3] < 96) col++
        if (col < tile) break
        bottom--
      }
      paint.putImageData(pixels, 0, y + tile - padding - bottom, x, y, tile, bottom - y)
    }
  }
  return canvas
}
