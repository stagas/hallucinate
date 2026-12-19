import { type Photo, type PhotoChange, photoPageSize, photoUrl } from './photo-protocol.ts'

const cellWidth = 384, cellHeight = 288

// Only paint the nine visible cards. The wood, clotheslines, pegs and lights are separate geometry.
export function createPhotoGallery(signal: AbortSignal) {
  const surface = document.createElement('canvas')
  const ctx = surface.getContext('2d')!
  const photos: Photo[] = []
  const thumbs = new Map<string, HTMLImageElement>()
  let start = 0, dirty = true, loaded = false, more = true
  let pending: Promise<void> | undefined, revision = 0, retryAt = 0
  let listener = () => {}

  function clampStart(index: number) {
    return Math.max(0, Math.min(index, Math.ceil(photos.length / 3) * 3 - 9))
  }
  function changed() {
    dirty = true
    start = clampStart(start)
    listener()
  }
  function change(event: PhotoChange) {
    if ('added' in event) {
      const photo = event.added
      if (photos.some(p => p.id === photo.id)) return
      revision++
      photos.unshift(photo)
      if (start) start++
    } else {
      revision++
      const index = photos.findIndex(p => p.id === event.removed)
      if (index < 0) return
      photos.splice(index, 1)
      if (index < start) start--
    }
    changed()
  }
  async function load() {
    if (pending) return pending
    if (loaded && !more) return
    pending = (async () => {
      try {
        // If a publish, delete or rejoin overlaps the request, refetch from the updated cursor.
        while (!signal.aborted) {
          const stamp = revision
          const before = loaded && photos.at(-1)?.sequence
          const response = await fetch('/api/photos' + (before ? '?before=' + before : ''), { signal })
          if (!response.ok) throw new Error('Photo gallery unavailable')
          const page: Photo[] = await response.json()
          if (stamp !== revision) continue
          if (!loaded) photos.length = start = 0
          photos.push(...page)
          more = page.length === photoPageSize
          loaded = true
          changed()
          break
        }
      } catch {
        retryAt = Date.now() + 5000
      } finally {
        pending = undefined
      }
    })()
    return pending
  }
  function reset() {
    revision++
    loaded = false
    dirty = true
  }
  function paint() {
    if (!loaded && !pending && Date.now() >= retryAt) void load()
    if (!dirty) return
    dirty = false
    if (surface.width !== cellWidth * 3) {
      surface.width = cellWidth * 3
      surface.height = cellHeight * 3
    }
    const visible = photos.slice(start, start + 9)
    for (const id of thumbs.keys()) if (!visible.some(p => p.id === id)) thumbs.delete(id)
    ctx.clearRect(0, 0, surface.width, surface.height)
    if (!visible.length && loaded) {
      ctx.fillStyle = '#fff6db'
      ctx.fillRect(cellWidth, cellHeight, cellWidth, cellHeight)
      ctx.fillStyle = '#312939'
      ctx.textAlign = 'center'
      ctx.font = 'bold 42px system-ui'
      ctx.fillText('Take a photo', cellWidth * 1.5, cellHeight + 193)
      ctx.lineWidth = 8
      ctx.strokeStyle = ctx.fillStyle
      ctx.beginPath()
      ctx.roundRect(cellWidth * 1.5 - 45, cellHeight + 58, 90, 62, 9)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(cellWidth * 1.5, cellHeight + 89, 18, 0, 2 * Math.PI)
      ctx.stroke()
      ctx.fillRect(cellWidth * 1.5 - 17, cellHeight + 45, 34, 12)
    }
    visible.forEach(({ id }, index) => {
      let image = thumbs.get(id)
      if (!image) {
        image = new Image()
        image.onload = () => {
          dirty = true
        }
        image.src = photoUrl(id, true)
        thumbs.set(id, image)
      }
      const x = index % 3 * cellWidth, y = Math.floor(index / 3) * cellHeight
      ctx.fillStyle = '#fff8e9'
      ctx.fillRect(x, y, cellWidth, cellHeight)
      const w = cellWidth - 28, h = cellHeight - 62
      ctx.fillStyle = '#282334'
      ctx.fillRect(x + 14, y + 14, w, h)
      if (!image.naturalWidth) return
      const scale = Math.min(image.naturalWidth / w, image.naturalHeight / h)
      ctx.drawImage(image, (image.naturalWidth - scale * w) / 2, (image.naturalHeight - scale * h) / 2, scale * w, scale * h, x + 14, y + 14, w, h)
    })
    return surface
  }
  return {
    photos,
    paint,
    reset,
    change,
    listen(fn: () => void) {
      listener = fn
    },
    get start() {
      return start
    },
    get more() {
      return more
    },
    async scroll(rows: number) {
      if (rows > 0 && start + 9 >= photos.length && more) await load()
      start = clampStart(start + rows * 3)
      dirty = true
      if (start + 15 >= photos.length && more) void load()
    },
    reveal(index: number) {
      if (index < start || index >= start + 9) {
        start = clampStart(Math.floor(index / 3) * 3 - 3)
        dirty = true
      }
      return index - start
    },
    load
  }
}
export type PhotoGallery = ReturnType<typeof createPhotoGallery>
