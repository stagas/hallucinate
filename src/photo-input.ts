import { isScenePointerTarget } from './camera-input.ts'
import type { createControls } from './controls.ts'
import type { PhotoGallery } from './photo-gallery.ts'
import { hitWall } from './photo-wall.ts'

export function bindPhotoWall(
  canvas: HTMLCanvasElement,
  controls: ReturnType<typeof createControls>,
  gallery: PhotoGallery,
  open: (slot: number) => void,
  enabled: () => boolean,
  signal: AbortSignal
) {
  const venue = canvas.parentElement!
  const capture = { signal, capture: true }
  let drag: { id: number; x: number; y: number; slot: number; moved: boolean } | undefined
  function pick(e: MouseEvent) {
    if (!enabled() || e.ctrlKey || controls.editing || !isScenePointerTarget(e.target, canvas)) return
    return hitWall(controls.camera, controls.eye, e.clientX, e.clientY)
  }
  function consume(event: Event) {
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  window.addEventListener('pointerdown', e => {
    if (e.button || !e.isPrimary) return
    const slot = pick(e)
    if (slot === undefined) return
    consume(e)
    controls.reset()
    canvas.focus({ preventScroll: true })
    canvas.setPointerCapture(e.pointerId)
    drag = { id: e.pointerId, slot, x: e.clientX, y: e.clientY, moved: false }
  }, capture)
  window.addEventListener('pointermove', e => {
    if (!drag || drag.id !== e.pointerId) {
      if (e.pointerType === 'mouse') venue.toggleAttribute('data-photo', (pick(e) ?? -1) >= 0)
      return
    }
    consume(e)
    const dy = drag.y - e.clientY
    if (Math.hypot(dy, e.clientX - drag.x) > 6) drag.moved = true
    if (Math.abs(dy) > 36) {
      void gallery.scroll(Math.sign(dy))
      drag.y = e.clientY
    }
  }, capture)
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    window.addEventListener(type, e => {
      if (!drag || drag.id !== e.pointerId) return
      consume(e)
      if (!drag.moved && type === 'pointerup' && drag.slot >= 0) open(drag.slot)
      drag = undefined
    }, capture)
  }
  let last = 0, scroll = 0
  window.addEventListener('wheel', e => {
    if (pick(e) === undefined) return
    consume(e)
    if (e.timeStamp - last > 180) scroll = 0
    last = e.timeStamp
    scroll += e.deltaY * (e.deltaMode ? 30 : 1)
    if (Math.abs(scroll) >= 36) {
      void gallery.scroll(Math.sign(scroll))
      scroll = 0
    }
  }, { ...capture, passive: false })
  window.addEventListener('blur', () => {
    drag = undefined
  }, { signal })
}
