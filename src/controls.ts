import { updateDog } from './actors.ts'
import { pickDrink } from './bars.ts'
import { buddha, onBuddhaLap } from './buddha.ts'
import { cameraInputBlend, createCameraFollow, filterCameraInput, isScenePointerTarget, setSceneMouseDragging } from './camera-input.ts'
import { cameraRay, createCameraMatrix, updateCameraMatrix } from './camera-matrix.ts'
import { characterHeight, characterRunSpeed, characterSoleHeight, strollerWalkSpeed } from './character-data.ts'
import { availableSeat, standBesideSeat } from './courtyard.ts'
import { crowdContact } from './crowd-motion.ts'
import { createEntranceCamera } from './entrance-camera.ts'
import { bindKeyboardInput, isJumpHeld, readMoveInput } from './input.ts'
import { clamp, mix, smoothAngle } from './math.ts'
import { createMobileControls } from './mobile-controls.ts'
import { danceCenter, openAirPlacement, openAirRange, stageDistanceSq, stageLocal, stageYaw } from './open-air.ts'
import { createPlayerMotion } from './player-motion.ts'
import type { SavedView } from './saved-position.ts'
import { createSwingDoorPhysics } from './swing-doors.ts'
import { type createTreeSwing, nearestSwing } from './tree-swing.ts'
import type { Player, Point, Vec3 } from './types.ts'
import { floorAt, indoors, seats, walkable } from './venue.ts'

export function createControls(
  canvas: HTMLCanvasElement,
  player: Player,
  crowd: Player[],
  network: {
    peers: ReadonlyMap<number, Player>
    swings: ReturnType<typeof createTreeSwing>[]
    pushDoor: (index: number, angle: number) => void
    nudge: (index: number) => void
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
  let yaw = view ? view.yaw % (2 * Math.PI) : atStage ? stageYaw : 0
  let pitch = view ? clamp(view.pitch, -.88, 1.49) : atStage ? -.10 : .052
  let zoom = view ? clamp(view.zoom, .8, 45) : 5.2
  let desiredYaw = yaw, desiredPitch = pitch, desiredZoom = zoom
  let nudged = false
  const motion = createPlayerMotion(
    p,
    crowdContact(crowd, index => {
      nudged = true
      if (crowd[index].crowdDancer) network.nudge(index)
    }),
    () => characterHeight * player.resolvedStyle.age.size,
    createSwingDoorPhysics(2, network.pushDoor)
  )
  const entrance = createEntranceCamera(motion.hinges, p, eye)
  const follow = createCameraFollow()
  let goal: Point | undefined
  let seat: Vec3 | undefined, seatTurn = 0, bench = false
  const pointers = new Map<number, Point>()
  let pinch = 0, press: Point | undefined

  let previousZoom: number | undefined
  function frameSeat() {
    if (p[2] <= 0 || !player.seated) return
    const couch = player.seatPose === 'bench'
    const lap = onBuddhaLap(p[0], p[2])
    // Bisect the two sight lines so side couches see both the screen and crowd.
    const screenAngle = Math.atan2(p[0] - openAirPlacement.x, p[2] - openAirPlacement.z)
    const crowdAngle = Math.atan2(p[0] - danceCenter[0], p[2] - danceCenter[2])
    const heading = couch
      ? Math.atan2(Math.sin(screenAngle) + Math.sin(crowdAngle), Math.cos(screenAngle) + Math.cos(crowdAngle))
      : lap ? screenAngle : player.turn + Math.PI
    desiredYaw = yaw + Math.atan2(Math.sin(heading - yaw), Math.cos(heading - yaw))
    if (player.seatPose === 'swing') {
      desiredPitch = -.08
      desiredZoom = clamp(desiredZoom, 3.6, 6)
      return
    }
    previousZoom = desiredZoom
    if (lap) {
      desiredPitch = .08
      desiredZoom = (innerWidth < innerHeight ? 4.6 : 3.55) * buddha.scale
      return
    }
    desiredPitch = couch ? .075 : .042
    desiredZoom = couch ? 4.6 : 2.86
  }
  if (!view) frameSeat()
  else if (player.seated && typeof view.previousZoom === 'number' && Number.isFinite(view.previousZoom)) {
    previousZoom = clamp(view.previousZoom, .8, 45)
  }
  function readView(): SavedView {
    return { yaw: desiredYaw, pitch: desiredPitch, zoom: desiredZoom, previousZoom }
  }
  function stand(jumping = false) {
    if (!player.seated) return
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
    if (p[2] > 0) standBesideSeat(p, player.turn)
    else p[2] = -4.42
    p[1] = floorAt(p[0], p[2], .19) + characterSoleHeight
    player.seated = false
    player.seatPose = undefined
  }
  function interact() {
    const swing = currentSwing()
    if (player.seated) stand()
    else if (motion.airTime === undefined && swing.near(p)) {
      if (swing.rider) return
      // Ignore the last approach stride until a new movement input.
      keys.clear()
      mobile.reset()
      goal = undefined
      swing.sit(player)
      frameSeat()
    } else if (seat && motion.airTime === undefined) {
      goal = undefined
      keys.clear()
      mobile.reset()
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
    stand(true)
    motion.jump()
  }
  const actions = { enabled, interact, startJumping }
  const mobile = createMobileControls(left, right, actions, signal)
  bindKeyboardInput({ canvas, keys, signal, ...actions })

  function reset() {
    pointers.clear()
    keys.clear()
    setSceneMouseDragging(canvas, false)
    mobile.reset()
    goal = undefined
    press = undefined
  }
  function span() {
    const [a, b] = pointers.values()
    return Math.hypot(a[0] - b[0], a[1] - b[1])
  }
  function zoomBy(factor: number) {
    desiredZoom = clamp(desiredZoom * factor, .8, 45)
  }
  window.addEventListener('pointerdown', event => {
    if (!enabled() || event.button !== 0 || !isScenePointerTarget(event.target, canvas)) return
    canvas.focus({ preventScroll: true })
    setSceneMouseDragging(canvas, true)
    canvas.setPointerCapture(event.pointerId)
    pointers.set(event.pointerId, [event.clientX, event.clientY])
    press = pointers.size === 1 ? [event.clientX, event.clientY] : undefined
    if (pointers.size === 2) pinch = span()
  }, { signal })
  window.addEventListener('pointermove', event => {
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
      desiredYaw -= dx * .005
      desiredPitch = clamp(desiredPitch + dy * .005, -.88, 1.49)
      if (press && Math.hypot(last[0] - press[0], last[1] - press[1]) > 5) press = undefined
    }
  }, { signal })
  function release(event: PointerEvent) {
    if (!pointers.delete(event.pointerId)) return
    if (!pointers.size) setSceneMouseDragging(canvas, false)
    if (press && event.type === 'pointerup') {
      const ray = cameraRay(camera, press[0] * 2 / innerWidth - 1, 1 - press[1] * 2 / innerHeight, innerWidth / innerHeight)
      const drink = pickDrink(eye, ray, p)
      if (drink) {
        goal = undefined
        network.chat(drink)
      } else if (ray[1] < -.025) {
        const t = -eye[1] / ray[1]
        const x = eye[0] + ray[0] * t, z = eye[2] + ray[2] * t
        if (walkable(x, z)) goal = [x, z]
      }
    }
    press = undefined
  }
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) window.addEventListener(name, release, { signal })
  window.addEventListener('wheel', event => {
    if (!enabled() || !isScenePointerTarget(event.target, canvas)) return
    event.preventDefault()
    const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1
    zoomBy(Math.exp(clamp(event.deltaY * units, -240, 240) * .0018))
  }, { passive: false, signal })
  window.addEventListener('blur', reset, { signal })

  function update(dt: number, dance: number) {
    const ease = cameraInputBlend(dt)
    const manual = pointers.size > 0 || yaw !== desiredYaw || pitch !== desiredPitch || zoom !== desiredZoom
    yaw = filterCameraInput(yaw, desiredYaw, ease)
    pitch = filterCameraInput(pitch, desiredPitch, ease)
    zoom = filterCameraInput(zoom, desiredZoom, 1 - Math.exp(-12 * dt))
    const sin = Math.sin(yaw), cos = Math.cos(yaw)
    const input = readMoveInput(keys, player.input)
    let dx = input[0] * cos - input[2] * sin, dz = -input[0] * sin - input[2] * cos
    if (!enabled()) {
      dx = dz = 0
      goal = undefined
    }
    if (dx || dz) goal = undefined
    if (goal) {
      dx = goal[0] - p[0]
      dz = goal[1] - p[2]
      if (Math.hypot(dx, dz) < .15) {
        dx = dz = 0
        goal = undefined
      }
    }
    if (enabled() && isJumpHeld(keys)) startJumping()
    const length = Math.hypot(dx, dz)
    const walking = player.resolvedStyle.walkingDog || player.resolvedStyle.age.stroller
    // If two guests sat together, only the server's first arrival is broadcast as seated.
    if (player.seated && onBuddhaLap(p[0], p[2]) && !availableSeat(p, network.peers)) stand()
    if (length) {
      stand()
      player.turn = smoothAngle(player.turn, Math.atan2(dx, dz), 22, dt)
    }
    const forward = goal ? -(dx * sin + dz * cos) / Math.max(1, length) : input[2]
    yaw = follow(yaw, player.turn, length > 0, forward, manual || !!player.seated, dt)
    if (!manual) desiredYaw = yaw
    const speed = (walking ? strollerWalkSpeed : characterRunSpeed) / Math.max(1, length)
    const x = p[0], z = p[2]
    nudged = false
    entrance.update(dt, network.peers)
    for (const ride of swings) ride.update(dt)
    motion.move(dt, dx * speed, dz * speed)
    if (length) {
      const distance = Math.hypot(p[0] - x, p[2] - z)
      if (!distance && !nudged) goal = undefined
      player.distance = (player.distance ?? 0) + distance
    }
    const airTime = motion.airTime
    player.motionBlend = mix(player.motionBlend, Number(!!length), 1 - Math.exp(-19 * dt))
    player.mode = airTime !== undefined ? 'jump' : length ? walking ? 'walk' : 'run' : 'stand'
    player.modeTime = airTime
    player.idleClipIndex = length || airTime !== undefined || player.seated || walking ? 0 : dance
    updateDog(player)
    seat = undefined
    if (!player.seated && airTime === undefined) {
      if (p[2] > 0) {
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
    target[1] = lap ? buddha.height * .5
      : p[1] + (couch ? 1.64 : player.seated ? .64 : 1.28) * player.resolvedStyle.age.size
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
    const flat = Math.cos(pitch)
    const vx = Math.sin(yaw) * flat, vy = Math.sin(pitch), vz = Math.cos(yaw) * flat
    entrance.orbit(target, vx, vy, vz, zoom, dt)
    // Keep a wide horizontal field of view on portrait screens.
    const focalScale = couch || lap ? clamp(canvas.width / canvas.height, .5, 1) : 1
    updateCameraMatrix(camera, eye, target, canvas.width, canvas.height, focalScale, indoors(eye[0], eye[2]) ? 125 : 600)
    const key = mobile.visible ? '×  ' : 'E  '
    if (swing.rider === player) return key + 'Get off'
    if (airTime === undefined && swing.near(p)) return swing.rider ? 'Swing occupied' : key + 'Sit on swing'
    if (seat === buddha.seat.position) return key + 'Sit on lap'
    return player.seated ? key + 'Stand up' : seat ? key + 'Sit down' : ''
  }
  return { update, eye, camera, readView, mobile, reset, hinges: motion.hinges }
}
