import { bubblesHeld, foamHeld } from './protocol.ts'
import type { Vec3 } from './types.ts'

export const touchInput = { move: [0, 0, 0] as Vec3, jumpHeld: false }

// Ease the world-space direction after combining keyboard, stick or click input.
// Brake more quickly than we accelerate to keep short taps precise near furniture.
export function createMovementFilter() {
  let x = 0, z = 0
  return {
    reset() {
      x = z = 0
    },
    update(dx: number, dz: number, dt: number) {
      const braking = !dx && !dz
      const blend = 1 - Math.exp(-(braking ? 28 : 17) * dt)
      x += (dx - x) * blend
      z += (dz - z) * blend
      if (braking && x * x + z * z < .0004) x = z = 0
    },
    get x() { return x },
    get z() { return z }
  }
}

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
    spray: (mask: number, held: boolean) => void
    enabled: () => boolean
    signal: AbortSignal
  }
) {
  const sprayKey = (code: string) => code === 'KeyC' ? bubblesHeld : code === 'KeyV' ? foamHeld : 0
  window.addEventListener('keydown', event => {
    if (!options.enabled() || isFormField(event.target)) return
    const code = event.code
    const spaceJump = code === 'Space' && !event.isComposing && !event.ctrlKey && !event.metaKey && !event.altKey
      && !(event.target instanceof HTMLElement && event.target.closest('input, textarea, select, button, a, [contenteditable], [role=log], dialog'))
    if (code === 'Space' && !spaceJump) return
    if (spaceJump) event.preventDefault()
    if (event.repeat) return
    const spray = sprayKey(code)
    if (spray) {
      if (!event.isComposing && !event.ctrlKey && !event.metaKey && !event.altKey) options.spray(spray, true)
      return
    }

    options.keys.add(code)
    if (spaceJump || code === 'KeyB') options.startJumping()
    if (code === 'KeyE' && !event.isComposing && !event.ctrlKey && !event.metaKey && !event.altKey) options.interact()
  }, { signal: options.signal })

  window.addEventListener('focusin', event => {
    if (isFormField(event.target)) {
      options.keys.clear()
      options.spray(bubblesHeld | foamHeld, false)
    }
  }, { signal: options.signal })

  window.addEventListener('keyup', event => {
    const spray = sprayKey(event.code)
    if (spray) options.spray(spray, false)
    options.keys.delete(event.code)
  }, { signal: options.signal })

  window.addEventListener('blur', () => options.keys.clear(), { signal: options.signal })
}
