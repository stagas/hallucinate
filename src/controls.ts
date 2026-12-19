import { updateDog } from './actors.ts'
import { pickDrink } from './bars.ts'
import type { VisibleBall } from './beach-balls.ts'
import { hall } from './berghain.ts'
import { buddha, onBuddhaLap } from './buddha.ts'
import { cameraInputBlend, createCameraFollow, filterCameraInput, isScenePointerTarget, setSceneMouseDragging } from './camera-input.ts'
import { cameraRay, createCameraMatrix, updateCameraMatrix } from './camera-matrix.ts'
import { characterHeight, characterRunSpeed, characterSoleHeight, sitDownDuration, strollerWalkSpeed } from './character-data.ts'
import { availableSeat, standBesideSeat } from './courtyard.ts'
import { crowdContact } from './crowd-motion.ts'
import { gestureDuration, waveLoopStart } from './dance-assets.ts'
import { createEntranceCamera } from './entrance-camera.ts'
import { bindKeyboardInput, createMovementFilter, isJumpHeld, readMoveInput } from './input.ts'
import { prompts } from './interaction-prompt.ts'
import { inSea, limitToIsland, terrainReach, wadingDepth } from './island.ts'
import { createLayoutEditor } from './layout-editor.ts'
import { clamp, mix, smoothAngle, smoothstep } from './math.ts'
import { createMobileControls } from './mobile-controls.ts'
import { danceCenter, openAirPlacement, openAirRange, stageDistanceSq, stageLocal } from './open-air.ts'
import { framePhotoWall, nearPhotoWall } from './photo-wall.ts'
import { createPlayerMotion } from './player-motion.ts'
import { sprayCode } from './protocol.ts'
import type { SavedView } from './saved-position.ts'
import { createSwingDoorPhysics } from './swing-doors.ts'
import { type createTreeSwing, nearestSwing } from './tree-swing.ts'
import type { Gesture, Player, Point, Vec3 } from './types.ts'
import { floorAt, indoors, seats, walkable } from './venue.ts'
import { createWashroomActions } from './washroom-actions.ts'
import { createStallDoors } from './washroom-doors.ts'
import { cubicleCamera, stallAt } from './washroom.ts'

const maxZoom = 260

export function createControls(
  canvas: HTMLCanvasElement,
  player: Player,
  crowd: Player[],
  network: {
    peers: ReadonlyMap<number, Player>
    balls: readonly VisibleBall[]
    nudge: (index: number) => void
    spray: (code: number) => void
    gesture: (gesture?: Gesture) => void
    swings: ReturnType<typeof createTreeSwing>[]
    useWater: (index: number) => void
    muted: () => boolean
    pushDoor: (index: number, angle: number) => void
    chat: (text: string) => boolean
  },
  left: HTMLElement,
  right: HTMLElement,
  enabled: () => boolean,
  nextDance: () => void,
  signal: AbortSignal,
  view?: SavedView
) {
  const { swings } = network
  const currentSwing = () => {
    const site = nearestSwing(p[0], p[2])
    return swings.find(ride => ride.site === site)!
  }
  const keys = new Set<string>()
  const camera = createCameraMatrix(), eye: Vec3 = [0, 0, 0], target: Vec3 = [0, 0, 0]
  const p = player.position
  // Face the stage when returning to the outdoor audience. Orbit and follow
  // work normally from the first input onward.
  const atStage = stageDistanceSq(p[0], p[2]) < openAirRange ** 2 && stageLocal(p[0], p[2])[1] > 0
  const screenYaw = () => Math.atan2(p[0] - openAirPlacement.x, p[2] - openAirPlacement.z)
  let yaw = view ? view.yaw % (2 * Math.PI) : atStage ? screenYaw() : 0
  let pitch = view ? clamp(view.pitch, -.88, 1.49) : atStage ? -.10 : .052
  let zoom = view ? clamp(view.zoom, .8, maxZoom) : 5.2
  let desiredYaw = yaw, desiredPitch = pitch, desiredZoom = zoom
  let nudged = false
  const motion = createPlayerMotion(
    p,
    crowdContact(crowd, index => {
      nudged = true
      network.nudge(index)
    }),
    () => characterHeight * player.resolvedStyle.age.size,
    createSwingDoorPhysics(2, network.pushDoor),
    createStallDoors(p, network.pushDoor, crowd),
    network.balls
  )
  const restroom = createWashroomActions(player, network.peers, network.useWater, signal, network.muted)
  const entrance = createEntranceCamera(motion.hinges, p, eye, motion.stallDoors.sweep)
  const follow = createCameraFollow()
  const movement = createMovementFilter()
  let goal: Point | undefined
  let seat: Vec3 | undefined, seatTurn = 0, bench = false
  const pointers = new Map<number, Point>()
  let pinch = 0, press: Point | undefined, mouse: Point | undefined
  let pressedDrink: string | undefined

  let fixedShot = false, firstFrame = true, focalScale = 1
  let blend: { eye: Vec3; target: Vec3; time: number } | undefined
  let previousZoom: number | undefined
  let seatView: { yaw: number; pitch: number; zoom: number; center: Vec3; time: number; duration: number } | undefined
  function easeSeatView() {
    if (firstFrame) {
      yaw = desiredYaw
      pitch = desiredPitch
      zoom = desiredZoom
      return
    }
    const duration = Math.max(sitDownDuration, .46 + .2 * Math.abs(desiredYaw - yaw))
    seatView = { yaw, pitch, zoom, center: [...target], time: 0, duration }
  }
  function cancelSeatView() {
    if (!seatView) return
    seatView = undefined
    desiredYaw = yaw
    desiredPitch = pitch
    desiredZoom = zoom
  }
  function frameSeat() {
    if (indoors(p[0], p[2]) || !player.seated) return
    const couch = player.seatPose === 'bench'
    const lap = onBuddhaLap(p[0], p[2])
    // Bisect the two sight lines so side couches see both the screen and crowd.
    const screenAngle = screenYaw()
    const crowdAngle = Math.atan2(p[0] - danceCenter[0], p[2] - danceCenter[2])
    const heading = couch
      ? Math.atan2(Math.sin(screenAngle) + Math.sin(crowdAngle), Math.cos(screenAngle) + Math.cos(crowdAngle))
      : lap ? screenAngle : player.turn + Math.PI
    desiredYaw = yaw + Math.atan2(Math.sin(heading - yaw), Math.cos(heading - yaw))
    if (player.seatPose === 'swing') {
      desiredPitch = -.08
      desiredZoom = clamp(desiredZoom, 3.6, 6)
    } else {
      previousZoom = desiredZoom
      desiredPitch = lap ? .08 : couch ? .075 : .042
      desiredZoom = lap ? (innerWidth < innerHeight ? 4.6 : 3.55) * buddha.scale : couch ? 4.6 : 2.86
    }
    easeSeatView()
  }
  if (!view) frameSeat()
  else if (player.seated && typeof view.previousZoom === 'number' && Number.isFinite(view.previousZoom)) {
    previousZoom = clamp(view.previousZoom, .8, maxZoom)
  }
  function readView(): SavedView {
    return { yaw: desiredYaw, pitch: desiredPitch, zoom: desiredZoom, previousZoom }
  }
  function stand(jumping = false) {
    if (!player.seated || restroom.stand()) return
    cancelSeatView()
    const swing = currentSwing(), anchor = swing.site
    if (swing.rider === player) {
      const rise = p[1] - (anchor.pivot - anchor.length)
      swing.release(player)
      if (rise > .06) {
        p[1] += rise
        if (!jumping) motion.fall()
      }
      return
    }
    if (previousZoom !== undefined) {
      desiredZoom = previousZoom
      previousZoom = undefined
    }
    if (!indoors(p[0], p[2])) {
      easeSeatView()
      standBesideSeat(p, player.turn)
    } else p[2] = -4.42
    p[1] = floorAt(p[0], p[2], .19) + characterSoleHeight
    player.seated = false
    player.seatPose = undefined
  }
  let held = 0
  function spray(mask: number, down: boolean) {
    held = down ? held | mask : held & ~mask
    network.spray(sprayCode(held, yaw + Math.PI))
  }
  function stopMoving() {
    movement.reset()
    keys.clear()
    if (held) spray(held, false)
    mobile.reset()
    goal = undefined
  }
  function canGesture() {
    return player.gesture?.kind !== 'breakdance' && !player.seated && motion.airTime === undefined
      && !inSea(p[0], p[2]) && player.handWashTime === undefined
  }
  function breakdance() {
    if (!canGesture()) return
    stopMoving()
    player.motionBlend = 0
    network.gesture({ kind: 'breakdance', startedAt: performance.now() * .001 })
  }
  function wave(held = false) {
    if (!canGesture()) return
    const now = performance.now() * .001
    const current = player.gesture
    const startedAt = current?.kind === 'wave' && now - current.startedAt < current.releaseAfter ? current.startedAt : now
    goal = undefined
    network.gesture({ kind: 'wave', startedAt, releaseAfter: held ? Infinity : waveLoopStart })
  }
  function releaseWave() {
    const gesture = player.gesture
    if (gesture?.kind !== 'wave' || gesture.releaseAfter !== Infinity) return
    const elapsed = performance.now() * .001 - gesture.startedAt
    network.gesture({ ...gesture, releaseAfter: Math.max(waveLoopStart, elapsed) })
  }
  let viewingWall = false
  function leaveWall() {
    viewingWall = false
    canvas.parentElement?.removeAttribute('data-gallery')
  }
  function interact() {
    if (viewingWall) return leaveWall()
    if (!player.seated && motion.airTime === undefined && nearPhotoWall(p)) {
      stopMoving()
      viewingWall = true
      canvas.parentElement?.setAttribute('data-gallery', '')
      return
    }
    if (motion.airTime === undefined && restroom.interact()) return stopMoving()
    const swing = currentSwing()
    if (player.seated) stand()
    else if (motion.airTime === undefined && swing.near(p)) {
      if (swing.rider?.roaming) swing.release(swing.rider)
      if (swing.rider) return
      // Ignore the last approach stride until a new movement input.
      stopMoving()
      swing.sit(player)
      frameSeat()
    } else if (seat && motion.airTime === undefined) {
      stopMoving()
      p[0] = seat[0]
      p[1] = seat[1]
      p[2] = seat[2]
      player.turn = seatTurn
      player.seated = true
      player.seatPose = bench ? 'bench' : 'chair'
      frameSeat()
    } else nextDance()
  }
  function startJumping() {
    if (!enabled()) return
    leaveWall()
    stand(true)
    motion.jump()
  }
  const editor = createLayoutEditor(canvas, camera, eye, enabled, reset, signal)
  const actions = { enabled: () => enabled() && !editor.active && player.gesture?.kind !== 'breakdance', interact, startJumping, spray }
  const mobile = createMobileControls(left, right, actions, signal)
  bindKeyboardInput({ canvas, keys, signal, ...actions })

  function rayAt([x, y]: Point) {
    return cameraRay(camera, x * 2 / innerWidth - 1, 1 - y * 2 / innerHeight, innerWidth / innerHeight)
  }
  function clearHover() {
    mouse = undefined
    canvas.parentElement?.removeAttribute('data-drink')
  }
  function reset() {
    releaseWave()
    pointers.clear()
    clearHover()
    stopMoving()
    setSceneMouseDragging(canvas, false)
    press = undefined
    pressedDrink = undefined
  }
  function span() {
    const [a, b] = pointers.values()
    return Math.hypot(a[0] - b[0], a[1] - b[1])
  }
  function zoomBy(factor: number) {
    if (viewingWall) leaveWall()
    if (fixedShot) return
    cancelSeatView()
    desiredZoom = clamp(desiredZoom * factor, .8, maxZoom)
  }
  window.addEventListener('pointerdown', event => {
    if (!enabled() || event.button !== 0 || !isScenePointerTarget(event.target, canvas)) return
    canvas.focus({ preventScroll: true })
    if (viewingWall) leaveWall()
    press = pointers.size === 0 ? [event.clientX, event.clientY] : undefined
    pressedDrink = press && !editor.active ? pickDrink(eye, rayAt(press), p) : undefined
    setSceneMouseDragging(canvas, !pressedDrink)
    canvas.setPointerCapture(event.pointerId)
    pointers.set(event.pointerId, [event.clientX, event.clientY])
    if (pointers.size === 2) pinch = span()
  }, { signal })
  window.addEventListener('pointerout', clearHover, { signal })
  window.addEventListener('pointermove', event => {
    if (event.pointerType === 'mouse' && isScenePointerTarget(event.target, canvas)) mouse = [event.clientX, event.clientY]
    const last = pointers.get(event.pointerId)
    if (!last) return
    const dx = event.clientX - last[0], dy = event.clientY - last[1]
    last[0] = event.clientX
    last[1] = event.clientY
    if (pointers.size === 2) {
      const current = span()
      if (pinch && current) zoomBy(pinch / current)
      pinch = current
    } else {
      // Moving off a drink cancels the click without turning it into an orbit.
      if (!fixedShot && !pressedDrink) {
        cancelSeatView()
        desiredYaw -= dx * .005
        desiredPitch = clamp(desiredPitch + dy * .005, -.88, 1.49)
      }
      if (press && Math.hypot(last[0] - press[0], last[1] - press[1]) > 5) press = undefined
    }
  }, { signal })
  function release(event: PointerEvent) {
    if (!pointers.delete(event.pointerId)) return
    if (!pointers.size) setSceneMouseDragging(canvas, false)
    if (!editor.active && press && event.type === 'pointerup') {
      const ray = rayAt(press)
      if (pressedDrink) {
        goal = undefined
        network.chat(pressedDrink)
      } else if (ray[1] < -.025 || eye[1] < 0) {
        const t = terrainReach(eye, ...ray, 600)
        const point = limitToIsland(eye[0] + ray[0] * t, eye[2] + ray[2] * t)
        if (t < 600 && walkable(...point)) goal = point
      }
    }
    press = undefined
    pressedDrink = undefined
  }
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) window.addEventListener(name, release, { signal })
  window.addEventListener('wheel', event => {
    if (editor.dragging || !enabled() || !isScenePointerTarget(event.target, canvas)) return
    event.preventDefault()
    const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1
    zoomBy(Math.exp(clamp(event.deltaY * units, -240, 240) * .0018))
  }, { passive: false, signal })
  window.addEventListener('blur', reset, { signal })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) reset()
  }, { signal })

  function update(dt: number, dance: number, time: number) {
    if (player.gesture && time - player.gesture.startedAt >= gestureDuration(player.gesture)) player.gesture = undefined
    const manual = editor.active || !!seatView || pointers.size > 0 || yaw !== desiredYaw || pitch !== desiredPitch || zoom !== desiredZoom
    if (seatView) {
      seatView.time += dt
      const t = smoothstep(0, seatView.duration, seatView.time)
      yaw = mix(seatView.yaw, desiredYaw, t)
      pitch = mix(seatView.pitch, desiredPitch, t)
      zoom = mix(seatView.zoom, desiredZoom, t)
      if (t >= 1) seatView = undefined
    } else {
      const ease = cameraInputBlend(dt)
      yaw = filterCameraInput(yaw, desiredYaw, ease)
      pitch = filterCameraInput(pitch, desiredPitch, ease)
      zoom = filterCameraInput(zoom, desiredZoom, 1 - Math.exp(-12 * dt))
    }
    const sin = Math.sin(yaw), cos = Math.cos(yaw)
    const input = readMoveInput(keys, player.input)
    let dx = input[0] * cos - input[2] * sin, dz = -input[0] * sin - input[2] * cos
    if (!actions.enabled()) {
      dx = dz = 0
      movement.reset()
      goal = undefined
    }
    if (viewingWall && (dx || dz || editor.active || player.gesture?.kind === 'breakdance' || !nearPhotoWall(p))) leaveWall()
    if (dx || dz) goal = undefined
    if (goal) {
      dx = goal[0] - p[0]
      dz = goal[1] - p[2]
      if (Math.hypot(dx, dz) < .15) {
        dx = dz = 0
        goal = undefined
      }
    }
    if (actions.enabled() && isJumpHeld(keys)) startJumping()
    const length = Math.hypot(dx, dz)
    const walking = player.resolvedStyle.walkingDog || player.resolvedStyle.age.stroller
    // If two guests sat together, only the server's first arrival is broadcast as seated.
    if (player.seated && onBuddhaLap(p[0], p[2]) && !availableSeat(p, network.peers)) stand()
    if (length) {
      stand()
      player.turn = smoothAngle(player.turn, Math.atan2(dx, dz), 14, dt)
    }
    const forward = goal ? -(dx * sin + dz * cos) / Math.max(1, length) : input[2]
    yaw = follow(yaw, player.turn, length > 0, forward, manual || !!player.seated || fixedShot, dt)
    if (!manual) desiredYaw = yaw
    const scale = 1 / Math.max(1, length)
    movement.update(dx * scale, dz * scale, dt)
    const moving = !!(movement.x || movement.z)
    const speed = walking ? strollerWalkSpeed : characterRunSpeed
    const x = p[0], z = p[2]
    nudged = false
    entrance.update(dt, network.peers)
    for (const ride of swings) ride.update(dt)
    motion.move(dt, movement.x * speed, movement.z * speed, network.peers)
    restroom.update(dt)
    if (moving) {
      const distance = Math.hypot(p[0] - x, p[2] - z)
      if (!distance && !nudged) goal = undefined
      player.distance = (player.distance ?? 0) + distance
    }
    const airTime = motion.airTime
    const swimming = motion.swimming
    if (player.gesture?.kind === 'wave' && !canGesture()) network.gesture()
    player.motionBlend = swimming ? 0 : mix(player.motionBlend, Number(!!length), 1 - Math.exp(-19 * dt))
    player.mode = airTime !== undefined ? 'jump'
      : swimming ? (p[0] !== x || p[2] !== z ? 'swimMove' : 'swimStand')
      : moving ? walking ? 'walk' : 'run' : 'stand'
    player.modeTime = airTime
    const shot = !!stallAt(p[0], p[2]) || player.handWashTime !== undefined
    if (shot !== fixedShot) {
      if (!firstFrame) blend = { eye: [...eye], target: [...target], time: 0 }
      fixedShot = shot
    }
    player.idleClipIndex = inSea(p[0], p[2]) || moving || airTime !== undefined || player.seated || walking || shot ? 0 : dance
    updateDog(player)
    seat = undefined
    if (!swimming && !player.seated && airTime === undefined) {
      if (!indoors(p[0], p[2])) {
        const outdoor = availableSeat(p, network.peers)
        seat = outdoor?.position
        seatTurn = outdoor?.turn ?? 0
        bench = outdoor?.stool === false
      } else {
        seat = seats.find(([x, , z]) => Math.hypot(p[0] - x, p[2] - z) < 1.2)
        seatTurn = 0
        bench = false
      }
    }
    target[0] = p[0]
    const couch = player.seated && player.seatPose === 'bench'
    const lap = player.seated && onBuddhaLap(p[0], p[2])
    const eyeLevel = lap ? buddha.height * .5
      : p[1] + (swimming ? wadingDepth + .48 : couch ? 1.64 : player.seated ? .64 : 1.28) * player.resolvedStyle.age.size
    // Soften the steps at the stage and deck without delaying a jump or fall.
    target[1] = !firstFrame && !player.seated && !seatView && !shot && airTime === undefined && (p[1] < 0 || Math.abs(eyeLevel - target[1]) < .45)
      ? filterCameraInput(target[1], eyeLevel, 1 - Math.exp(-14 * dt))
      : eyeLevel
    target[2] = p[2]
    if (lap) {
      // Look past the side of the statue, leaving the rider beside the screen.
      const offset = Math.min(1.6 * buddha.scale, zoom * .44)
      target[0] += Math.cos(yaw) * offset
      target[2] -= Math.sin(yaw) * offset
    }
    const swing = currentSwing(), anchor = swing.site
    if (swing.rider === player) {
      // Hold some of the frame on the tree so the rider moves across it.
      // At close zoom or on portrait screens follow the seat more closely.
      const hold = Math.min(.78, zoom * .10, zoom * .077 * canvas.width / canvas.height)
      target[0] = mix(p[0], anchor.x, hold)
      target[1] = mix(target[1], anchor.pivot - anchor.length + .77, hold)
      target[2] = mix(p[2], anchor.z, hold)
    }
    if (seatView) {
      const t = smoothstep(0, player.seated ? sitDownDuration : .35, seatView.time)
      for (let i = 0; i < 3; i++) target[i] = mix(seatView.center[i], target[i], t)
    }
    const flat = Math.cos(pitch)
    const vx = Math.sin(yaw) * flat, vy = Math.sin(pitch), vz = Math.cos(yaw) * flat
    const cubicle = cubicleCamera(p, eye, target, !!player.seated)
    if (!cubicle) {
      entrance.orbit(target, vx, vy, vz, zoom, dt)
      restroom.camera(eye, target)
    }
    // Blend from the last presented frame, including a reversal halfway through the door.
    if (blend) {
      blend.time += dt
      const t = smoothstep(0, .55, blend.time)
      for (let i = 0; i < 3; i++) {
        eye[i] = mix(blend.eye[i], eye[i], t)
        target[i] = mix(blend.target[i], target[i], t)
      }
      if (t >= 1) blend = undefined
    }
    if (viewingWall) {
      framePhotoWall(camera, eye, target, canvas)
      return prompts.leavePhotos
    }
    // Keep a wide horizontal field of view on portrait screens.
    const framing = fixedShot || couch || lap ? clamp(canvas.width / canvas.height, .5, 1) : 1
    if (firstFrame) focalScale = framing
    else if (focalScale !== framing) focalScale = filterCameraInput(focalScale, framing, 1 - Math.exp(-8 * dt))
    updateCameraMatrix(camera, eye, target, canvas.width, canvas.height, focalScale, eye[1] <= hall.height && indoors(eye[0], eye[2]) ? 125 : 600)
    if (mouse) {
      // The camera can move under a stationary cursor, even after a drag ends.
      const drink = pressedDrink ?? (!pointers.size && actions.enabled() && pickDrink(eye, rayAt(mouse), p))
      canvas.parentElement?.toggleAttribute('data-drink', !!drink)
    }
    if (held) network.spray(sprayCode(held, Math.atan2(camera.forward[0], camera.forward[2])))
    firstFrame = false
    if (editor.active) {
      editor.draw()
      return
    }
    if (player.gesture?.kind === 'breakdance') return
    const action = airTime === undefined && restroom.prompt()
    if (action) return action
    if (swing.rider === player) return prompts.getOff
    if (airTime === undefined && swing.near(p)) return swing.rider && !swing.rider.roaming ? prompts.swingOccupied : prompts.swing
    if (seat === buddha.seat.position) return prompts.lap
    if (player.seated) return prompts.stand
    if (airTime === undefined && nearPhotoWall(p)) return prompts.photos
    if (seat) return prompts.sit
  }
  function activatePrompt() {
    if (!actions.enabled()) return
    interact()
    canvas.focus({ preventScroll: true })
  }
  return {
    get editing() { return editor.active },
    get viewingWall() { return viewingWall },
    leaveWall,
    update, eye, camera, readView, mobile, reset, breakdance, wave, releaseWave, interact: activatePrompt,
    hinges: motion.hinges, stallDoors: motion.stallDoors, restroom
  }
}
