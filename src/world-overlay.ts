type OverlayGraphic = {
  width: number
  height: number
  draw: (ctx: CanvasRenderingContext2D) => void
}

type Bounds = { left: number; top: number; right: number; bottom: number }
type Drawing = {
  x: number
  y: number
  graphic: OverlayGraphic
  opacity: number
  scale: number
  bounds: Bounds
}
type OverlayItem = { current?: Drawing; painted?: Drawing; order: number }

const paintInset = 10
export const labelArrowHeight = 6

function intersects(a: Bounds, b: Bounds) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}

export function createWorldOverlay(parent: HTMLElement, placement = 'absolute') {
  const canvas = document.createElement('canvas')
  canvas.className = `pointer-events-none inset-0 h-dvh w-dvw ${placement}`
  canvas.style.imageRendering = 'auto'
  canvas.setAttribute('aria-hidden', 'true')
  parent.prepend(canvas)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not create world overlay canvas')

  const fontFamily = getComputedStyle(document.body).fontFamily
  const visible = new Set<OverlayItem>()
  const changed = new Set<OverlayItem>()
  const regions: Bounds[] = []
  const redraw: OverlayItem[] = []
  // Rasterize each nickname or speech line once, then only move the bitmap as
  // the camera turns. Weak keys release expired messages and departing players.
  let rasters = new WeakMap<OverlayGraphic, HTMLCanvasElement>()
  function raster(graphic: OverlayGraphic, ratio: number) {
    const cached = rasters.get(graphic)
    if (cached) return cached
    const tile = document.createElement('canvas')
    tile.width = Math.ceil((graphic.width + 2 * paintInset) * ratio)
    tile.height = Math.ceil((graphic.height + 2 * paintInset) * ratio)
    const ink = tile.getContext('2d')
    if (!ink) throw new Error('Cannot draw a player label')
    ink.scale(ratio, ratio)
    ink.translate(paintInset, paintInset)
    graphic.draw(ink)
    rasters.set(graphic, tile)
    return tile
  }
  let nextOrder = 0
  let previousWidth = 0, previousHeight = 0

  function createItem() {
    const item: OverlayItem = { order: nextOrder++ }
    return {
      show(x: number, y: number, graphic: OverlayGraphic, opacity = 1, scale = 1) {
        const old = item.current
        if (old?.graphic === graphic && old.x === x && old.y === y && old.opacity === opacity && old.scale === scale) return
        item.current = {
          x,
          y,
          graphic,
          opacity,
          scale,
          bounds: {
            left: x - paintInset,
            top: y - paintInset,
            right: x + graphic.width * scale + paintInset,
            bottom: y + graphic.height * scale + paintInset
          }
        }
        visible.add(item)
        changed.add(item)
      },
      hide() {
        if (!item.current) return
        item.current = undefined
        visible.delete(item)
        changed.add(item)
      }
    }
  }

  return {
    createItem,
    text(value: string, style: OverlayText) {
      return createTextGraphic(ctx, fontFamily, value, style)
    },
    paint(width: number, height: number, ratio: number) {
      if ((!changed.size && !visible.size) || width <= 0 || height <= 0) return
      const pixelWidth = Math.max(1, Math.round(width * ratio))
      const pixelHeight = Math.max(1, Math.round(height * ratio))
      const resized = width !== previousWidth || height !== previousHeight
        || canvas.width !== pixelWidth || canvas.height !== pixelHeight
      if (!resized && !changed.size) return
      previousWidth = width
      previousHeight = height
      const scaleX = pixelWidth / width
      const scaleY = pixelHeight / height
      regions.length = 0
      redraw.length = 0
      const repaint = resized || changed.size > 6
      if (resized) {
        rasters = new WeakMap()
        canvas.width = pixelWidth
        canvas.height = pixelHeight
      } else if (repaint) {
        ctx.clearRect(0, 0, pixelWidth, pixelHeight)
      } else {
        for (const item of changed) {
          if (item.current === item.painted) continue
          if (item.painted) regions.push(item.painted.bounds)
          if (item.current) regions.push(item.current.bounds)
        }
      }
      for (const item of changed) item.painted = item.current
      changed.clear()

      // Clear in device pixels, then clip to the union so overlapping labels
      // are restored exactly once and only inside the damaged regions.
      if (!repaint && !regions.length) return
      ctx.save()
      ctx.resetTransform()
      if (!repaint) {
        ctx.beginPath()
        for (const region of regions) {
          const left = Math.max(0, Math.floor(region.left * scaleX))
          const top = Math.max(0, Math.floor(region.top * scaleY))
          const right = Math.min(pixelWidth, Math.ceil(region.right * scaleX))
          const bottom = Math.min(pixelHeight, Math.ceil(region.bottom * scaleY))
          if (right <= left || bottom <= top) continue
          ctx.clearRect(left, top, right - left, bottom - top)
          ctx.rect(left, top, right - left, bottom - top)
        }
        ctx.clip()
      }
      // Item bounds already include padding for strokes and device-pixel rounding.
      for (const item of visible) {
        if (repaint || regions.some(region => !!item.current && intersects(region, item.current.bounds))) redraw.push(item)
      }
      redraw.sort((a, b) => a.order - b.order)
      for (const item of redraw) {
        if (!item.current) continue
        const { x, y, graphic, opacity, scale } = item.current
        const tile = raster(graphic, ratio)
        ctx.globalAlpha = opacity
        const left = Math.round(scaleX * (x - paintInset * scale))
        const top = Math.round(scaleY * (y - paintInset * scale))
        ctx.drawImage(tile, left, top, tile.width * scale, tile.height * scale)
      }
      ctx.restore()
    },
    close() {
      canvas.remove()
    }
  }
}

export type WorldOverlay = ReturnType<typeof createWorldOverlay>
export type WorldOverlayItem = ReturnType<WorldOverlay['createItem']>

type OverlayText = {
  maxWidth: number
  size: number
  weight: number
  lineHeight: number
  color: string
  appearance?: 'nickname' | 'caption'
}

const graphemes = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : undefined

function* textSegments(value: string) {
  if (!graphemes) yield* value
  else for (const { segment } of graphemes.segment(value)) yield segment
}

function fitText(ctx: CanvasRenderingContext2D, value: string, width: number, ellipsis: string) {
  if (ctx.measureText(value).width <= width) return value
  let fitted = ''
  for (const segment of textSegments(value)) {
    if (ctx.measureText(fitted + segment + ellipsis).width > width) break
    fitted += segment
  }
  return fitted + ellipsis
}

function wrapText(ctx: CanvasRenderingContext2D, value: string, width: number) {
  const lines: string[] = []
  let line = ''
  for (const word of value.trim().split(/\s+/)) {
    const next = line ? `${line} ${word}` : word
    if (ctx.measureText(next).width <= width) {
      line = next
      continue
    }
    if (line) lines.push(line)
    line = word
    while (ctx.measureText(line).width > width) {
      const part = fitText(ctx, line, width, '')
        || (graphemes?.segment(line).containing(0)?.segment ?? String.fromCodePoint(line.codePointAt(0) ?? 0))
      if (part === line) break
      lines.push(part)
      line = line.slice(part.length)
    }
  }
  lines.push(line)
  return lines
}

function balanceText(ctx: CanvasRenderingContext2D, value: string, width: number) {
  let lines = wrapText(ctx, value, width)
  if (lines.length < 2) return lines

  // Keep the original line count and avoid splitting words just to balance the lines.
  let minimum = Math.max(...value.trim().split(/\s+/).map(word => ctx.measureText(word).width))
  let maximum = width
  while (maximum - minimum > 1) {
    const candidateWidth = (minimum + maximum) / 2
    const candidate = wrapText(ctx, value, candidateWidth)
    if (candidate.length > lines.length) minimum = candidateWidth
    else {
      maximum = candidateWidth
      lines = candidate
    }
  }
  return lines
}

function createTextGraphic(
  ctx: CanvasRenderingContext2D,
  family: string,
  value: string,
  { maxWidth, size, weight, lineHeight, color, appearance }: OverlayText
): OverlayGraphic {
  if (appearance) family = 'Iansui, ' + family
  const font = `${weight} ${size}px ${family}`
  ctx.font = font
  const wrap = appearance === 'caption' ? balanceText : wrapText
  const lines = wrap(ctx, value, maxWidth)
  const contentWidth = Math.ceil(Math.max(...lines.map(line => ctx.measureText(line).width)))
  const width = Math.max(appearance ? 10 : 1, contentWidth)
  const textHeight = lines.length * lineHeight
  const height = textHeight + (appearance ? labelArrowHeight : 0)
  return {
    width,
    height,
    draw(ctx) {
      ctx.font = font
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      const center = width / 2
      const { a: scaleX, d: scaleY, e: originX, f: originY } = ctx.getTransform()
      // Snap in backing-canvas pixels so fractional canvas scaling cannot shift the outline offsets.
      const pixelX = Math.round(originX + center * scaleX)
      for (const [i, line] of lines.entries()) {
        const y = (i + 0.5) * lineHeight
        const pixelY = Math.round(originY + y * scaleY)
        if (appearance === 'caption') {
          ctx.fillStyle = '#000'
          for (let dy = -3; dy <= 3; dy++) {
            for (let dx = -3; dx <= 3; dx++) {
              if (dx !== 0 || dy !== 0) {
                ctx.fillText(line, (pixelX + dx - originX) / scaleX, (pixelY + dy - originY) / scaleY)
              }
            }
          }
        } else if (appearance === 'nickname') {
          ctx.lineJoin = 'round'
          ctx.lineWidth = 5 / scaleX
          ctx.strokeStyle = '#000'
          ctx.strokeText(line, (pixelX - originX) / scaleX, (pixelY - originY) / scaleY)
        }
        ctx.fillStyle = color
        ctx.fillText(line, (pixelX - originX) / scaleX, (pixelY - originY) / scaleY)
      }
      if (appearance) {
        ctx.fillStyle = color
        ctx.beginPath()
        ctx.moveTo(center - 5, textHeight)
        ctx.lineTo(center + 5, textHeight)
        ctx.lineTo(center, height)
        ctx.fill()
      }
    }
  }
}

export function placeOverheadText(
  item: WorldOverlayItem,
  graphic: OverlayGraphic,
  left: number,
  top: number,
  width: number,
  inset: number,
  topInset = inset
) {
  const x = Math.max(inset, Math.min(Math.round(left - graphic.width / 2), width - inset - graphic.width))
  item.show(x, Math.max(topInset, top - graphic.height), graphic)
}
