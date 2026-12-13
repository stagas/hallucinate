import { mix, smoothAngle } from './math.ts'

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

// As in Berlin, follow the heading gently during movement and finish the
// turn faster on release. Party's yaw points from the avatar toward the eye.
export function createCameraFollow() {
  let wasMoving = false, returning = false
  return (yaw: number, heading: number, moving: boolean, forward: number, manual: boolean, dt: number) => {
    if (wasMoving && !moving) returning = true
    wasMoving = moving
    if (manual || forward < 0) {
      returning = false
      return yaw
    }
    if (!moving && !returning) return yaw

    const target = heading + Math.PI
    const next = smoothAngle(yaw, target, returning ? 6 : mix(.8, 2.2, forward), dt)
    if (returning && Math.abs(Math.atan2(Math.sin(target - next), Math.cos(target - next))) < .01) returning = false
    return next
  }
}
