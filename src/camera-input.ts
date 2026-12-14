import { clamp, mix } from './math.ts'

export function isScenePointerTarget(target: EventTarget | null, canvas: HTMLCanvasElement) {
  // When a video wall is interactive, the viewport receives input outside the video.
  return target === canvas || target === canvas.parentElement || target === document.body || target === document.documentElement
}

type SceneVideoInput = { walls: Set<HTMLElement>; behindCanvas: Set<HTMLElement>; dragging: boolean }
const sceneVideoInputs = new WeakMap<HTMLCanvasElement, SceneVideoInput>()

function sceneVideoInput(canvas: HTMLCanvasElement) {
  let input = sceneVideoInputs.get(canvas)
  if (!input) sceneVideoInputs.set(canvas, input = { walls: new Set(), behindCanvas: new Set(), dragging: false })
  return input
}

function updateCanvasInput(canvas: HTMLCanvasElement, input: SceneVideoInput) {
  // The canvas stays above the live iframe so world geometry can cover the video.
  canvas.style.pointerEvents = input.behindCanvas.size && !input.dragging ? 'none' : ''
}

export function setProjectedVideoInput(canvas: HTMLCanvasElement, wall: HTMLElement, active: boolean, behindCanvas = true) {
  const input = sceneVideoInput(canvas)
  wall.toggleAttribute('data-video-interactive', active)
  if (active) {
    input.walls.add(wall)
    if (behindCanvas) input.behindCanvas.add(wall)
    wall.style.pointerEvents = input.dragging ? 'none' : 'auto'
  } else {
    input.walls.delete(wall)
    input.behindCanvas.delete(wall)
    wall.style.pointerEvents = ''
  }
  updateCanvasInput(canvas, input)
}

export function setSceneMouseDragging(canvas: HTMLCanvasElement, dragging: boolean) {
  const input = sceneVideoInput(canvas)
  if (input.dragging === dragging) return
  input.dragging = dragging
  for (const wall of input.walls) wall.style.pointerEvents = dragging ? 'none' : 'auto'
  updateCanvasInput(canvas, input)
}

export function cameraInputBlend(delta: number) {
  // Apply 60% of the remaining input per frame at 60 Hz.
  return 1 - 0.4 ** (delta * 60)
}

export function filterCameraInput(current: number, target: number, blend: number) {
  const next = current + (target - current) * blend
  return Math.abs(target - next) < 0.0001 ? target : next
}

// Yaw points from the avatar toward the eye. Carry angular velocity through
// direction changes and release so the camera eases into the final turn.
export function createCameraFollow() {
  let active = false, velocity = 0
  return (yaw: number, heading: number, moving: boolean, forward: number, manual: boolean, dt: number) => {
    if (moving) active = true
    if (manual || forward < 0) {
      if (manual) active = false
      velocity = 0
      return yaw
    }
    if (!active) return yaw
    const delta = heading + Math.PI - yaw
    const angle = Math.atan2(Math.sin(delta), Math.cos(delta))
    const rate = moving ? mix(.52, 1.3, forward) : 3.2
    const limit = moving ? 1.1 : 2.15
    const wanted = clamp(angle * rate, -limit, limit)
    velocity = mix(velocity, wanted, 1 - Math.exp(-12 * dt))
    if (!moving && Math.abs(angle) < .002 && Math.abs(velocity) < .012) {
      active = false
      velocity = 0
      return yaw + angle
    }
    return yaw + velocity * dt
  }
}
