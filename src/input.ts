import type { Vec3 } from './types.ts'

export const touchInput = { move: [0, 0, 0] as Vec3, jumpHeld: false }

export function readMoveInput(keys: Set<string>, target: Vec3) {
  let sideways = 0
  let forward = 0
  // The held keys are in press order, so the latest press wins on each axis.
  for (const code of keys) {
    switch (code) {
      case 'KeyA':
      case 'KeyJ':
      case 'ArrowLeft':
        sideways = -1
        break
      case 'KeyD':
      case 'KeyL':
      case 'ArrowRight':
        sideways = 1
        break
      case 'KeyW':
      case 'KeyI':
      case 'ArrowUp':
        forward = 1
        break
      case 'KeyS':
      case 'KeyK':
      case 'ArrowDown':
        forward = -1
        break
    }
  }

  target[0] = sideways
  target[1] = 0
  target[2] = forward

  if (!target[0] && !target[2]) {
    target[0] = touchInput.move[0]
    target[2] = touchInput.move[2]
  }

  return target
}

export function isJumpHeld(keys: Set<string>) {
  return keys.has('KeyB') || keys.has('Space') || touchInput.jumpHeld
}

function isFormField(target: EventTarget | null) {
  if (target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement) return true
  return target instanceof HTMLElement && target.closest('dialog') !== null
}

export function bindKeyboardInput(
  options: {
    canvas: HTMLCanvasElement
    keys: Set<string>
    startJumping: () => void
    interact: () => void
    enabled: () => boolean
    signal: AbortSignal
  }
) {
  window.addEventListener('keydown', event => {
    if (!options.enabled() || isFormField(event.target)) return
    const code = event.code
    const spaceJump = code === 'Space' && !event.isComposing && !event.ctrlKey && !event.metaKey && !event.altKey
      && !(event.target instanceof HTMLElement && event.target.closest('input, textarea, select, button, a, [contenteditable], [role=log], dialog'))
    if (code === 'Space' && !spaceJump) return
    if (spaceJump) event.preventDefault()
    if (event.repeat) return

    options.keys.add(code)
    if (spaceJump || code === 'KeyB') options.startJumping()
    if (code === 'KeyE' && !event.isComposing && !event.ctrlKey && !event.metaKey && !event.altKey) options.interact()
  }, { signal: options.signal })

  window.addEventListener('focusin', event => {
    if (isFormField(event.target)) options.keys.clear()
  }, { signal: options.signal })

  window.addEventListener('keyup', event => {
    if (isFormField(event.target)) return
    options.keys.delete(event.code)
  }, { signal: options.signal })

  window.addEventListener('blur', () => options.keys.clear(), { signal: options.signal })
}
