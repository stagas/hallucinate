import type { createControls } from './controls.ts'
import { queryElement } from './dom-query.ts'
import type { connect } from './multiplayer.ts'
import type { PhotoGallery } from './photo-gallery.ts'
import { bindPhotoWall } from './photo-input.ts'
import { maxPhotoBytes, type Photo, photoLimit, photoUrl, validPhotoSize } from './photo-protocol.ts'
import { projectSlot } from './photo-wall.ts'

const keyName = (id: string) => 'party-photo-' + id
const hint = 'Accept to post on the bonfire wall. Anyone with the link can view it.'
const motion = matchMedia('(prefers-reduced-motion: reduce)')

function photoKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function createPhotoMode(
  canvas: HTMLCanvasElement,
  controls: ReturnType<typeof createControls>,
  gallery: PhotoGallery,
  network: ReturnType<typeof connect>,
  enabled: () => boolean,
  signal: AbortSignal
) {
  const dialog = queryElement<HTMLDialogElement>(document, '#photo-dialog')
  const stage = queryElement<HTMLElement>(dialog, '#photo-stage')
  const status = queryElement<HTMLElement>(dialog, '#photo-status')
  const button = (name: string) => queryElement<HTMLButtonElement>(dialog, '#photo-' + name)
  const camera = queryElement<HTMLButtonElement>(document, '#camera')
  const close = button('close'), discard = button('discard'), accept = button('accept')
  const back = button('back'), forward = button('forward'), link = button('link'), remove = button('remove')
  const probe = document.createElement('canvas')
  probe.width = probe.height = 1
  const type = probe.toDataURL('image/webp').startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg'
  const preload = new Map<string, HTMLImageElement>()
  let queued = false, saving = false, sliding = false, closing = false
  let pending: { blob: Blob; url: string; key: string } | undefined
  let current: Photo | undefined
  let card: HTMLElement | undefined
  const index = () => gallery.photos.findIndex(p => p.id === current?.id)

  function update() {
    const preview = !current
    dialog.toggleAttribute('data-preview', preview)
    dialog.setAttribute('aria-label', preview ? 'Photo preview' : 'Bonfire gallery')
    for (const action of [close, discard, accept, remove]) action.disabled = saving
    discard.hidden = !preview
    accept.hidden = !pending
    link.hidden = back.hidden = forward.hidden = preview
    remove.hidden = !current || !(network.photoAdmin || localStorage.getItem(keyName(current.id)))
    if (!current) return
    const i = index()
    back.disabled = i <= 0
    forward.disabled = i + 1 >= gallery.photos.length && !gallery.more
    const nearby = gallery.photos.slice(Math.max(0, i - 1), i + 2)
    for (const id of preload.keys()) if (!nearby.some(photo => photo.id === id)) preload.delete(id)
    for (const { id } of nearby) {
      if (preload.has(id)) continue
      const image = new Image()
      image.src = photoUrl(id)
      preload.set(id, image)
    }
  }

  function show() {
    controls.reset()
    status.textContent = current ? '' : hint
    remove.textContent = 'Delete'
    link.textContent = 'Copy link'
    discard.textContent = pending ? 'Discard' : 'Close'
    accept.textContent = 'Accept'
    update()
    if (!dialog.open) dialog.showModal()
  }

  function flight(element: HTMLElement, slot: number) {
    const source = projectSlot(controls.camera.viewProjection, slot)
    const rect = element.getBoundingClientRect()
    const dx = source.x - rect.x - rect.width / 2, dy = source.y - rect.y - rect.height / 2
    return 'translate(' + dx + 'px,' + dy + 'px) rotate(' + source.angle + 'rad) scale('
      + source.width / element.offsetWidth + ',' + source.height / element.offsetHeight + ')'
  }
  function animate(element: HTMLElement, from: string, to: string, ms: number) {
    return element.animate([{ transform: from }, { transform: to }], {
      duration: motion.matches ? 0 : ms,
      easing: 'cubic-bezier(.22,.74,.24,1)',
      fill: 'forwards'
    }).finished.catch(() => {})
  }

  function display(slot?: number, direction = 0) {
    const old = card
    const print = document.createElement('figure')
    const image = current ? preload.get(current.id)! : new Image()
    const caption = document.createElement('figcaption')
    caption.textContent = 'hallucinate'
    print.className = 'photo-print'
    const angle = current ? [-3, 2, -2, 3, -1.5, 2.5][current.sequence % 6] : -2
    print.style.setProperty('--angle', angle + 'deg')
    const pose = 'rotate(' + angle + 'deg)'
    image.alt = current ? 'Party photo' : 'Your photo'
    image.draggable = false
    print.append(image, caption)
    card = print
    if (pending) image.src = pending.url
    void image.decode().then(() => {
      if (card !== print || !dialog.open) return
      stage.append(print)
      const start = direction
        ? 'translateX(' + direction * 105 + 'vw) rotate(' + direction * 13 + 'deg)'
        : slot === undefined
        ? 'translateY(12vh) scale(.74) rotate(5deg)'
        : flight(print, slot)
      if (old) {
        void animate(old, getComputedStyle(old).transform, 'translateX(' + -direction * 110 + 'vw) rotate(' + -direction * 13 + 'deg)', 360)
          .then(() => old.remove())
      }
      void animate(print, start, pose, direction ? 380 : 510).then(() => {
        if (card === print) sliding = false
      })
    }, () => {
      if (card !== print) return
      old?.remove()
      status.textContent = 'This photo could not be loaded.'
      sliding = false
    })
  }
  function finish() {
    if (pending) URL.revokeObjectURL(pending.url)
    pending = current = card = undefined
    closing = sliding = false
    preload.clear()
    stage.replaceChildren()
    dialog.close()
    canvas.focus({ preventScroll: true })
  }
  async function dismiss() {
    if (saving || closing) return
    closing = true
    if (card?.isConnected && current && index() >= 0) {
      const slot = gallery.reveal(index())
      await animate(card, getComputedStyle(card).transform, flight(card, slot), 360)
    }
    finish()
  }
  dialog.oncancel = event => {
    event.preventDefault()
    void dismiss()
  }
  close.onclick = discard.onclick = dismiss
  // After a swipe Chrome can deliver touchend without a click. Consume the tap
  // here so it cannot also activate the settings button behind the close icon.
  close.ontouchend = event => {
    const touch = event.changedTouches[0]
    if (event.touches.length || !close.contains(document.elementFromPoint(touch.clientX, touch.clientY))) return
    event.preventDefault()
    void dismiss()
  }
  signal.addEventListener('abort', finish, { once: true })

  function browse(photo: Photo, slot?: number, direction = 0) {
    current = photo
    sliding = true
    show()
    display(slot, direction)
  }
  async function next(direction: number) {
    if (!current || sliding || closing || saving) return
    const viewed = current
    if (direction > 0 && index() + 1 >= gallery.photos.length && gallery.more) {
      await gallery.load()
      if (viewed !== current || closing) return
    }
    const i = index() + direction
    if (gallery.photos[i]) {
      gallery.reveal(i)
      browse(gallery.photos[i], undefined, direction)
    }
  }
  back.onclick = () => next(-1)
  forward.onclick = () => next(1)
  dialog.onkeydown = event => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      void next(event.key === 'ArrowLeft' ? -1 : 1)
    }
  }
  // A tap on the wall can generate a second, synthetic click on the newly opened dialog.
  // Only close when the interaction also started on the backdrop.
  let swipe: number | undefined, backdrop = false
  dialog.onpointerdown = event => {
    backdrop = event.target === dialog
    swipe = event.target instanceof Element && event.target.closest('.photo-print') ? event.clientX : undefined
  }
  dialog.onpointerup = event => {
    if (backdrop && event.target === dialog) void dismiss()
    backdrop = false
    if (swipe !== undefined && Math.abs(event.clientX - swipe) > 36) void next(event.clientX < swipe ? 1 : -1)
    swipe = undefined
  }
  link.onclick = async () => {
    if (!current) return
    const url = new URL(photoUrl(current.id), location.href).href
    try {
      await navigator.clipboard.writeText(url)
      link.textContent = 'Copied'
    } catch {
      window.prompt('Copy photo link', url)
    }
  }
  gallery.listen(() => {
    if (current && index() < 0 && !saving) finish()
    else if (dialog.open) update()
  })
  remove.onclick = async () => {
    if (!current || saving || closing) return
    if (remove.textContent === 'Delete') {
      remove.textContent = 'Confirm delete'
      return
    }
    const id = current.id
    saving = true
    update()
    try {
      const key = localStorage.getItem(keyName(id))
      const headers = new Headers()
      if (key) headers.set('x-photo-key', key)
      else headers.set('x-photo-ticket', await network.photoTicket())
      const response = await fetch(photoUrl(id), { method: 'DELETE', headers, signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]) })
      if (!response.ok && response.status !== 404) throw new Error()
      localStorage.removeItem(keyName(id))
      gallery.change({ removed: id })
      finish()
    } catch {
      status.textContent = 'Could not delete the photo. Please try again.'
    } finally {
      saving = false
      update()
    }
  }

  function captureError(message: string) {
    camera.disabled = false
    show()
    status.textContent = message
  }
  function take() {
    if (camera.disabled || dialog.open) return
    if (!validPhotoSize(Math.round(innerWidth * devicePixelRatio), Math.round(innerHeight * devicePixelRatio))) {
      return captureError('Cannot capture at this size. Try resizing the window.')
    }
    camera.disabled = queued = true
  }
  camera.onclick = take
  bindPhotoWall(
    canvas,
    controls,
    gallery,
    slot => {
      const photo = gallery.photos[gallery.start + slot]
      if (photo) browse(photo, slot)
      else if (!gallery.photos.length && slot === 4) take()
    },
    () => enabled() && !camera.disabled,
    signal
  )
  accept.onclick = async () => {
    if (!pending || saving || closing) return
    saving = true
    update()
    accept.textContent = 'Posting…'
    status.textContent = 'Checking the photo before it goes public…'
    const { blob, key, url } = pending
    try {
      const ticket = await network.photoTicket()
      const response = await fetch('/api/photos', {
        method: 'POST',
        signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]),
        body: blob,
        headers: { 'x-photo-ticket': ticket, 'x-photo-key': key }
      })
      if (!response.ok) {
        if (response.status === 429) throw new Error('Try again later. Limit of ' + photoLimit + ' photos per hour.')
        if (response.status === 422) throw new Error('This photo did not pass the safety check.')
        if ([413, 415].includes(response.status)) throw new Error('Cannot process this photo. Try another shot.')
        throw new Error('Could not publish the photo. Please retry.')
      }
      const photo = await response.json() as Photo
      gallery.change({ added: photo })
      try {
        localStorage.setItem(keyName(photo.id), key)
        finish()
      } catch {
        URL.revokeObjectURL(url)
        pending = undefined
        discard.textContent = 'Close'
        status.textContent = 'Photo posted. This browser could not save the delete key. An admin can still remove it.'
      }
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : 'Please retry.'
      accept.textContent = 'Retry'
    } finally {
      saving = false
      update()
    }
  }
  return {
    get queued() {
      return queued
    },
    capture() {
      queued = false
      try {
        canvas.toBlob(
          blob => {
            if (signal.aborted) return
            if (!blob || blob.size > maxPhotoBytes) return captureError('Could not capture this frame. Try a smaller window.')
            camera.disabled = false
            pending = { blob, url: URL.createObjectURL(blob), key: photoKey() }
            show()
            display()
          },
          type,
          .96
        )
      } catch {
        captureError('Could not capture this frame. Please try again.')
      }
    }
  }
}
