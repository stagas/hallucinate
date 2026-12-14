import { queryElement } from './dom-query.ts'
import { touchInput } from './input.ts'
import { bubblesHeld, foamHeld } from './protocol.ts'

export const mobileActionSymbols = { interact: '×', jump: '△' }

const stickDeadZone = 0.12
const cueThreshold = 0.18

const controlArt = `
  <svg width="0" height="0" class="absolute overflow-hidden" aria-hidden="true">
    <defs>
      <linearGradient id="mobile-control-light" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#fff5e3" stop-opacity=".25"/>
        <stop offset=".4" stop-color="#fff5e3" stop-opacity=".03"/>
        <stop offset="1" stop-color="#1c211e" stop-opacity=".24"/>
      </linearGradient>
      <linearGradient id="mobile-control-rim" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#fff5e3" stop-opacity=".60"/>
        <stop offset=".5" stop-color="#fff5e3" stop-opacity=".12"/>
        <stop offset="1" stop-color="#22241f" stop-opacity=".50"/>
      </linearGradient>
      <pattern id="mobile-stick-grip" width="13" height="13" patternUnits="userSpaceOnUse">
        <circle cx="6.5" cy="7.2" r="2.3" fill="#28241f" opacity=".30"/>
        <circle cx="6.5" cy="6.1" r="2.2" fill="#fff5e3" opacity=".18"/>
        <path d="M5 5.7 Q6 4.5 7.5 5.1" fill="none" stroke="#fff5e3" stroke-opacity=".30" stroke-width=".8" stroke-linecap="round"/>
      </pattern>
      <g id="mobile-control-face">
        <circle cx="64" cy="64" r="59" fill="currentColor"/>
        <circle cx="64" cy="64" r="59" fill="url(#mobile-control-light)"/>
        <circle cx="64" cy="64" r="51" fill="none" stroke="#22241f" stroke-opacity=".15" stroke-width="1.5"/>
      </g>
      <g id="mobile-control-edge">
        <circle cx="64" cy="64" r="60" fill="none" stroke="#252724" stroke-opacity=".56" stroke-width="2.4"/>
        <circle cx="64" cy="64" r="57.5" fill="none" stroke="url(#mobile-control-rim)" stroke-width="3"/>
        <path d="M19 93 Q64 137 109 93" fill="none" stroke="#242521" stroke-opacity=".29" stroke-width="2.2" stroke-linecap="round"/>
      </g>
      <path id="mobile-stick-arrow" d="M73.5 13 L80 6 L86.5 13 L83.5 16 L80 12 L76.5 16 Z"/>
      <path id="mobile-stick-notch" d="M80 9 V15"/>
      <path id="mobile-action-x" d="M44 44 L84 84 M84 44 L44 84"/>
      <path id="mobile-action-triangle" d="M64 37 L90 83 H38 Z"/>
      <g id="mobile-action-bubbles">
        <circle cx="52" cy="73" r="20"/><circle cx="79" cy="43" r="12"/><circle cx="89" cy="81" r="6"/>
      </g>
      <path id="mobile-action-foam" d="M45 89a14 14 0 0 1-2-28a21 21 0 0 1 41-1a15 15 0 0 1-1 29Z M37 41l-3-4 M91 37l4-4 M63 27v-3"/>
    </defs>
  </svg>`

function directionCue(direction: number) {
  const art = direction % 2 === 0
    ? '<use href="#mobile-stick-arrow" fill="currentColor" stroke="#252724" stroke-opacity=".8" stroke-width="1.2" stroke-linejoin="round"/>'
    : `<g fill="none" stroke-linecap="round">
        <use href="#mobile-stick-notch" stroke="#252724" stroke-opacity=".75" stroke-width="5.2"/>
        <use href="#mobile-stick-notch" stroke="currentColor" stroke-width="3"/>
      </g>`
  return `<div class="mobile-stick-cue absolute inset-0" style="transform: rotate(${direction * 45}deg)">
    <svg class="mobile-stick-cue-normal" viewBox="70 0 20 20">${art}</svg>
    <svg class="mobile-stick-cue-highlight" viewBox="70 0 20 20">${art}</svg>
  </div>`
}

function createActionButton(symbol: 'x' | 'triangle' | 'bubbles' | 'foam', key: string, label: string) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'mobile-action pointer-events-auto relative cursor-pointer touch-none select-none rounded-full border-0 bg-transparent p-0'
  button.dataset.symbol = symbol
  button.setAttribute('aria-label', label)
  button.setAttribute('aria-keyshortcuts', key)
  const icon = `#mobile-action-${symbol}`
  button.innerHTML = `
    <svg class="mobile-action-face absolute inset-0" viewBox="0 0 128 128" aria-hidden="true">
      <use href="#mobile-control-face"/>
    </svg>
    <svg class="relative" viewBox="0 0 128 128" aria-hidden="true">
      <use href="#mobile-control-edge"/>
      <g fill="none" stroke-linecap="round" stroke-linejoin="round">
        <use href="${icon}" stroke="#22241f" stroke-opacity=".65" stroke-width="11" transform="translate(0 1.5)"/>
        <use href="${icon}" stroke="#f8e9d4" stroke-width="9"/>
      </g>
    </svg>`
  return button
}

const captureEndEvents = ['pointerup', 'pointercancel', 'lostpointercapture'] as const

export function createMobileControls(
  left: HTMLElement,
  right: HTMLElement,
  actions: { enabled: () => boolean; interact: () => void; startJumping: () => void; spray: (mask: number, held: boolean) => void },
  signal: AbortSignal
) {
  const listen = { signal }
  const joystick = document.createElement('div')
  joystick.id = 'mobile-joystick'
  joystick.className = 'pointer-events-auto relative grid touch-none select-none place-items-center rounded-full [&[hidden]]:hidden'
  joystick.setAttribute('role', 'group')
  joystick.setAttribute('aria-label', 'Movement joystick')
  joystick.innerHTML = `
    ${controlArt}
    <div class="mobile-stick-base pointer-events-none absolute rounded-full" aria-hidden="true"></div>
    <div class="mobile-stick-cues pointer-events-none absolute" aria-hidden="true">
      ${Array.from({ length: 8 }, (_, direction) => directionCue(direction)).join('')}
    </div>
    <div class="mobile-stick-cap pointer-events-none relative z-1 rounded-full" aria-hidden="true">
      <svg viewBox="0 0 128 128">
        <use href="#mobile-control-face"/>
        <use href="#mobile-control-edge"/>
        <circle cx="64" cy="64" r="45" fill="url(#mobile-stick-grip)"/>
      </svg>
    </div>`
  const thumb = queryElement<HTMLElement>(joystick, '.mobile-stick-cap')
  const cues = joystick.querySelectorAll<HTMLElement>('.mobile-stick-cue')
  left.append(joystick)

  const buttons = document.createElement('div')
  buttons.id = 'mobile-actions'
  buttons.className = 'mb-2 mt-3 grid grid-cols-2 place-items-center gap-3 [&[hidden]]:hidden'
  const bubbles = createActionButton('bubbles', 'C', 'Blow bubbles')
  const foam = createActionButton('foam', 'V', 'Throw foam')
  const interact = createActionButton('x', 'E', 'Interact')
  const jump = createActionButton('triangle', 'B', 'Jump or lift')
  buttons.append(bubbles, foam, interact, jump)
  right.append(buttons)

  let stickPointer: number | undefined
  let pointerX = 0
  let pointerY = 0
  let centerX = 0
  let centerY = 0
  let radius = 44
  let stickX = 0
  let stickY = 0
  let renderedX = 0
  let renderedY = 0
  let activeCue: HTMLElement | undefined
  let stickFrame: number | undefined

  function renderStick() {
    joystick.classList.toggle('dragging', stickPointer !== undefined)
    const x = stickX * radius
    const y = stickY * radius
    if (x !== renderedX || y !== renderedY) {
      thumb.style.transform = `translate3d(${x}px, ${y}px, 0)`
      renderedX = x
      renderedY = y
    }
    const cue = stickX * stickX + stickY * stickY < cueThreshold * cueThreshold
      ? undefined
      : cues[(Math.round(Math.atan2(stickX, -stickY) / (Math.PI / 4)) + 8) % 8]
    if (cue !== activeCue) {
      activeCue?.classList.remove('active')
      activeCue = cue
      activeCue?.classList.add('active')
    }
  }

  function updateStick() {
    const x = (pointerX - centerX) / radius
    const y = (pointerY - centerY) / radius
    const distance = Math.hypot(x, y)
    const magnitude = Math.min(1, distance)
    const capScale = 1 / Math.max(1, distance)
    stickX = x * capScale
    stickY = y * capScale

    const strength = Math.max(0, (magnitude - stickDeadZone) / (1 - stickDeadZone))
    const moveScale = strength / Math.max(distance, stickDeadZone)
    touchInput.move[0] = x * moveScale
    touchInput.move[2] = -y * moveScale

    if (stickFrame === undefined) {
      stickFrame = requestAnimationFrame(() => {
        stickFrame = undefined
        renderStick()
      })
    }
  }

  // Cache the fixed center and travel so pointer moves never read layout.
  function refreshGeometry() {
    if (stickPointer === undefined) return
    const bounds = joystick.getBoundingClientRect()
    centerX = bounds.left + bounds.width / 2
    centerY = bounds.top + bounds.height / 2
    const travel = Number.parseFloat(getComputedStyle(joystick).getPropertyValue('--mobile-stick-travel')) || 44
    radius = Math.max(1, Math.min(travel, (bounds.width - thumb.offsetWidth) / 2, (bounds.height - thumb.offsetHeight) / 2))
    updateStick()
  }
  const stickSize = new ResizeObserver(refreshGeometry)

  function resetStick() {
    const pointer = stickPointer
    stickPointer = undefined
    stickSize.disconnect()
    if (pointer !== undefined && joystick.hasPointerCapture(pointer)) joystick.releasePointerCapture(pointer)
    if (stickFrame !== undefined) {
      cancelAnimationFrame(stickFrame)
      stickFrame = undefined
    }
    stickX = stickY = 0
    touchInput.move.fill(0)
    renderStick()
  }

  joystick.addEventListener('pointerdown', event => {
    if (event.button !== 0 || stickPointer !== undefined || !actions.enabled()) return
    event.preventDefault()
    joystick.setPointerCapture(event.pointerId)
    stickPointer = event.pointerId
    pointerX = event.clientX
    pointerY = event.clientY
    refreshGeometry()
    stickSize.observe(joystick)
  }, listen)
  joystick.addEventListener('pointermove', event => {
    if (event.pointerId !== stickPointer) return
    pointerX = event.clientX
    pointerY = event.clientY
    updateStick()
  }, listen)
  for (const type of captureEndEvents) {
    joystick.addEventListener(type, event => {
      if (event.pointerId === stickPointer) resetStick()
    }, listen)
  }

  function bindAction(button: HTMLButtonElement, activate?: () => void, setHeld?: (held: boolean) => void) {
    let pointer: number | undefined
    function release() {
      if (pointer === undefined) return
      const id = pointer
      pointer = undefined
      if (button.hasPointerCapture(id)) button.releasePointerCapture(id)
      button.classList.remove('pressed')
      setHeld?.(false)
    }
    button.addEventListener('pointerdown', event => {
      if (event.button !== 0 || pointer !== undefined || !actions.enabled()) return
      event.preventDefault()
      button.setPointerCapture(event.pointerId)
      pointer = event.pointerId
      button.classList.add('pressed')
      setHeld?.(true)
      activate?.()
    }, listen)
    button.addEventListener('click', event => {
      if (event.detail !== 0 || !actions.enabled()) return
      setHeld?.(true)
      activate?.()
      setHeld?.(false)
    }, listen)
    for (const type of captureEndEvents) {
      button.addEventListener(type, event => {
        if (event.pointerId === pointer) release()
      }, listen)
    }
    return release
  }

  const releaseInteract = bindAction(interact, () => actions.interact())
  const releaseJump = bindAction(jump, () => actions.startJumping(), held => {
    touchInput.jumpHeld = held
  })
  const releaseBubbles = bindAction(bubbles, undefined, held => actions.spray(bubblesHeld, held))
  const releaseFoam = bindAction(foam, undefined, held => actions.spray(foamHeld, held))
  function reset() {
    resetStick()
    releaseInteract()
    releaseJump()
    releaseBubbles()
    releaseFoam()
  }

  const coarsePointer = matchMedia('(pointer: coarse)')
  const mobile = /iPad|iPhone|Android/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  function updateVisibility() {
    const hidden = !mobile && !coarsePointer.matches
    if (hidden) reset()
    joystick.hidden = buttons.hidden = hidden
  }
  updateVisibility()
  coarsePointer.addEventListener('change', updateVisibility, listen)
  window.addEventListener('resize', refreshGeometry, listen)
  window.visualViewport?.addEventListener('resize', refreshGeometry, listen)
  window.visualViewport?.addEventListener('scroll', refreshGeometry, listen)
  window.addEventListener('blur', reset, listen)
  window.addEventListener('pagehide', reset, listen)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) reset()
  }, listen)
  signal.addEventListener('abort', reset, { once: true })
  return {
    reset,
    get visible() {
      return !buttons.hidden
    }
  }
}
