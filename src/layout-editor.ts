import { isScenePointerTarget, setSceneMouseDragging } from './camera-input.ts'
import { type CameraMatrix, cameraRay } from './camera-matrix.ts'
import { queryElement } from './dom-query.ts'
import { pickSite } from './layout-pick.ts'
import { copyLayout, degrees, type Layout, layout, type Placement, preview, previewLayout, reposition, type Site, sites, world } from './layout.ts'
import type { Vec3 } from './types.ts'

const names: Record<Site, string> = {
  rock: 'Rock',
  tree: 'Tree & swings',
  statue: 'Buddha statue',
  bar: 'Bar pavilion',
  wc: 'Restrooms',
  entranceLounge: 'Entrance couches',
  treeLounge: 'Teal couches',
  stageLounge: 'Purple couches',
  fireLounge: 'Firepit & couches',
  wineLounge: 'Bar · red couches',
  emeraldLounge: 'Bar · green couches'
}

const hint = 'Drag to move · Ctrl+click to switch. Esc closes the editor. Changes stay visible until reload.'

export function createLayoutEditor(
  canvas: HTMLCanvasElement,
  camera: CameraMatrix,
  eye: Vec3,
  enabled: () => boolean,
  reset: () => void,
  signal: AbortSignal
) {
  const panel = queryElement<HTMLElement>(document, '#placement')
  const guide = queryElement<SVGSVGElement>(document, '#placement-guide')
  const [outline, arrow] = guide.querySelectorAll('path')
  const select = queryElement(panel, 'select'), output = queryElement(panel, 'output')
  const manual = queryElement(panel, 'textarea')
  const range = queryElement<HTMLInputElement>(panel, '[type=range]')
  const fields = panel.querySelectorAll<HTMLInputElement>('[type=number]')
  const button = (name: string) => queryElement<HTMLButtonElement>(panel, 'button[name=' + name + ']')
  select.replaceChildren(...sites.map(id => new Option(names[id], id)))
  let draft: Layout = layout
  let selected: Site | undefined
  let drag: { pointer: number; x: number; y: number; ray: Vec3; distance: number; pose: Placement } | undefined

  function refresh(focus?: HTMLInputElement) {
    if (!selected) return
    const pose = draft[selected]
    for (const field of fields) {
      if (field === focus) continue
      const value = field.name === 'yawDegrees' ? degrees(pose.yawDegrees) : pose[field.name as keyof Placement]
      field.value = String(+value.toFixed(2))
    }
    range.value = String(degrees(pose.yawDegrees))
    manual.hidden = true
    output.textContent = hint
  }
  function change(patch: Partial<Placement>, focus?: HTMLInputElement) {
    if (!selected) return
    draft = reposition(draft, selected, { ...draft[selected], ...patch })
    previewLayout(draft)
    refresh(focus)
  }
  function choose(id: Site) {
    selected = id
    select.value = id
    panel.hidden = false
    refresh()
  }
  function release() {
    if (!drag) return
    const { pointer } = drag
    drag = undefined
    if (canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer)
    setSceneMouseDragging(canvas, false)
  }
  function close() {
    release()
    reset()
    selected = undefined
    panel.hidden = true
    outline.removeAttribute('d')
    arrow.removeAttribute('d')
    canvas.focus({ preventScroll: true })
  }

  select.onchange = () => choose(select.value as Site)
  for (const field of fields) {
    field.oninput = () => {
      const n = field.valueAsNumber
      if (Number.isFinite(n)) change({ [field.name]: n }, field)
    }
    field.onblur = () => refresh()
  }
  range.oninput = () => change({ yawDegrees: range.valueAsNumber })
  function rotate(step: number) {
    if (selected) change({ yawDegrees: degrees(draft[selected].yawDegrees + step) })
  }
  button('minus').onclick = () => rotate(-15)
  button('plus').onclick = () => rotate(15)
  button('exit').onclick = close
  button('reset').onclick = () => {
    if (selected) change(layout[selected])
  }
  button('copy').onclick = async () => {
    const text = copyLayout(draft)
    try {
      await navigator.clipboard.writeText(text)
      output.textContent = 'Positions copied. Paste into src/exterior-layout.json or send them in chat.'
    } catch {
      manual.value = text
      manual.hidden = false
      manual.select()
      output.textContent = 'Press Ctrl+C to copy the selected layout.'
    }
  }

  const capture = { signal, capture: true }
  window.addEventListener('keydown', event => {
    if (!selected || !enabled()) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopImmediatePropagation()
      close()
    } else if (panel.contains(event.target as Node)) {
      event.stopImmediatePropagation()
      if (event.key === 'Enter' && event.target instanceof HTMLInputElement) canvas.focus({ preventScroll: true })
    }
  }, capture)
  const rayAt = (e: PointerEvent) => cameraRay(camera, e.clientX * 2 / innerWidth - 1, 1 - e.clientY * 2 / innerHeight, innerWidth / innerHeight)
  window.addEventListener('pointerdown', event => {
    if (drag || (!selected && !event.ctrlKey) || event.button !== 0 || !enabled() || !isScenePointerTarget(event.target, canvas)) return
    const ray = rayAt(event), hit = pickSite(eye, ray)
    if (!event.ctrlKey && hit?.id !== selected) return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (!hit) return
    reset()
    canvas.focus({ preventScroll: true })
    if (selected !== hit.id) choose(hit.id)
    drag = { pointer: event.pointerId, x: event.clientX, y: event.clientY, ray, distance: hit.distance, pose: draft[hit.id] }
    setSceneMouseDragging(canvas, true)
    canvas.setPointerCapture(event.pointerId)
  }, capture)
  window.addEventListener('pointermove', event => {
    if (!drag || drag.pointer !== event.pointerId) return
    const { ray, distance, pose } = drag
    const next = rayAt(event)
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y
    let x: number, z: number
    if (ray[1] < -.15) {
      // Intersect the horizontal plane through the grabbed point. A roof or
      // treetop stays under the cursor without snapping its centre to ground.
      const t = distance * ray[1] / Math.min(-.08, next[1])
      x = pose.x + t * next[0] - distance * ray[0]
      z = pose.z + t * next[2] - distance * ray[2]
    } else {
      // At the horizon the ray is parallel to the plane. Use camera axes.
      const step = 2 * distance / (innerHeight * camera.focalLength)
      x = pose.x + (camera.right[0] * dx - camera.right[2] * dy) * step
      z = pose.z + (camera.right[2] * dx + camera.right[0] * dy) * step
    }
    change({ x: +x.toFixed(2), z: +z.toFixed(2) })
  }, capture)
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    window.addEventListener(type, event => {
      if (drag?.pointer === event.pointerId) release()
    }, capture)
  }
  window.addEventListener('blur', release, { signal })
  signal.addEventListener('abort', () => {
    if (selected) close()
    previewLayout()
  }, { once: true })

  // Outline the entire footprint and mark its facing, including from high orbit.
  function draw() {
    if (!selected) return
    const f = preview[selected], m = camera.viewProjection
    const r = selected === 'tree' ? 4.7 : selected === 'fireLounge' ? 4.25 : selected === 'rock' || selected === 'statue' ? 1.9 : 3.19
    const w = selected === 'bar' ? 12.5 : selected === 'wc' ? 5.3 : r
    const d = selected === 'bar' ? -7.25 : selected === 'wc' ? 4.3 : r
    let visible = true
    function point(u: number, v: number) {
      const [x, z] = world(f, u, v)
      const depth = m[3] * x + m[11] * z + m[15]
      if (depth <= .05) visible = false
      const px = (1 + (m[0] * x + m[8] * z + m[12]) / depth) * innerWidth / 2
      const py = (1 - (m[1] * x + m[9] * z + m[13]) / depth) * innerHeight / 2
      return px.toFixed(1) + ',' + py.toFixed(1)
    }
    const box = 'M' + [point(-w, -d), point(w, -d), point(w, d), point(-w, d)].join('L') + 'Z'
    const tip = 'M' + [point(-w * .18, d), point(0, d * 1.21), point(w * .18, d)].join('L') + 'Z'
    if (!visible) {
      outline.removeAttribute('d')
      arrow.removeAttribute('d')
    } else {
      if (outline.getAttribute('d') !== box) outline.setAttribute('d', box)
      if (arrow.getAttribute('d') !== tip) arrow.setAttribute('d', tip)
    }
  }
  return {
    get active() {
      return !!selected
    },
    get dragging() {
      return !!drag
    },
    draw
  }
}
