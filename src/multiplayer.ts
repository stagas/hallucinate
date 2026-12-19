import { createPlayer, spawnOnRock, updateDog } from './actors.ts'
import { type AdminReply, adminReply, decodeAdminText, decodePlayback, encodeAdminLogin, encodeNextVideo, S_ADMIN, S_PLAYBACK } from './admin-protocol.ts'
import { ballPacket } from './beach-balls.ts'
import { onBuddhaLap } from './buddha.ts'
import { characterHeight } from './character-data.ts'
import { resolvePlayerStyle } from './character-style.ts'
import {
  C_CHAT,
  C_NICKNAME,
  chatMaxLength,
  type ChatMessage,
  decodeChatMessage,
  decodeNickname,
  encodeClientChat,
  nicknameReply,
  S_CHAT,
  S_CHAT_HISTORY,
  S_NICKNAME,
  S_NICKNAME_RESULT
} from './chat-protocol.ts'
import type { PlaybackSchedule } from './club-playback.ts'
import { gestureDuration } from './dance-assets.ts'
import { decodeDoorPush, doorPacket, encodeDoorPush } from './door-protocol.ts'
import { createGuestMotion, type GuestEvents } from './guest-motion.ts'
import { decodeGuests, guestPacket } from './guest-trips.ts'
import { createLocalBalls } from './local-balls.ts'
import { deepWater } from './island.ts'
import { mix, smoothAngle } from './math.ts'
import { C_PHOTO_TICKET, type PhotoChange, S_PHOTO_CHANGE, S_PHOTO_TICKET } from './photo-protocol.ts'
import { type PeerJump, receiveJump, updatePeerHeight } from './peer-jump.ts'
import {
  angleToProtocol,
  createClientMotionEncoder,
  decodeGesture,
  decodeLeave,
  decodeRoomState,
  decodeServerMotion,
  decodeSpawn,
  encodeGesture,
  encodeHeartbeat,
  gesturePacket,
  type MotionPacket,
  protocolToAngle,
  protocolToScene,
  protocolVersion,
  S_LEAVE,
  S_MOTION,
  S_ROOM_STATE,
  S_SPAWN,
  sceneToProtocol,
  type ServerMotionPacket,
  waterPacket
} from './protocol.ts'
import { createSprays } from './sprays.ts'
import { anchors, createTreeSwing, nearestSwing } from './tree-swing.ts'
import type { Gesture, Player, Vec3 } from './types.ts'
import { fixtures, stallAt } from './washroom.ts'
import { ballRepair, createSharedCrowd, crowdBit, crowdHash, crowdPacket, crowdSnapshot, encodeNudges, repairRequest, worldCheck } from './world-sync.ts'

type Events = GuestEvents & {
  photo: (change: PhotoChange) => void
  admin: (reply?: AdminReply) => void
  playback: (schedule: PlaybackSchedule) => void
  rejoin: () => void
  status: (online: number) => void
  nickname: (name: string, result: number) => void
  message: (message: ChatMessage, history: boolean) => void
  reset: () => void
  leave: (id: number) => void
}
type Peer = Player & { goal: Vec3; heading: number; moving: boolean; jump?: PeerJump }
const motionInterval = 1000 / 15

export function connect(local: Player, nickname: string, visibleCrowd: Player[], restored: boolean, events: Events, signal: AbortSignal) {
  const peers = new Map<number, Peer>(), names = new Map<number, string>()
  const swings = anchors.map(createTreeSwing)
  const crowd = visibleCrowd.slice()
  const shared = createSharedCrowd(crowd)
  const guests = createGuestMotion(visibleCrowd, crowd, shared, local, peers, swings, events)
  const beach = createLocalBalls(shared.world)
  const sprays = createSprays()
  let photoAdmin = false
  let ticketReply: ((key?: string) => void) | undefined
  let localSpray = 0
  const pending = new Set<number>()
  let lastNudge = -Infinity, repairCrowd = false
  const encode = createClientMotionEncoder()
  let socket: WebSocket, self = 0, delay = 500, next = 0
  let approvedName = '', requestedName = ''
  let firstJoin = true
  // The encoder writes into reusable wire buffers. Keep the last transmitted
  // values here too, so both idle checks and motion sends avoid a new object.
  const packet: MotionPacket = { x: 0, y: 0, height: 0, angle: 0, moving: false, idleClipIndex: 0, jetpackFlight: 'ground' }
  let sentStyle: MotionPacket['style']
  let joinedAt = 0, serverOffset = 0
  let lastSent = 0
  const pushes = new Map<number, number>()

  function gesture(value?: Gesture) {
    local.gesture = value
    if (!self || socket.readyState !== WebSocket.OPEN) return
    socket.send(encodeGesture(value && { ...value, startedAt: value.startedAt + serverOffset }))
  }

  function send(stamp: number) {
    if (!approvedName || socket.readyState !== WebSocket.OPEN) return
    const jumpTime = local.mode === 'jump' ? local.modeTime : undefined
    // Send takeoff and landing on the first frame, even between motion ticks.
    if (stamp < next && (packet.jumpTime === undefined) === (jumpTime === undefined)) return
    next = stamp + motionInterval
    if (pending.size) {
      socket.send(encodeNudges(crowd, pending))
      pending.clear()
      lastNudge = stamp
    }
    if (pushes.size) {
      for (const [index, angle] of pushes) socket.send(encodeDoorPush(index, angle))
      pushes.clear()
    }
    const [px, py, pz] = local.position
    const x = sceneToProtocol(px), y = sceneToProtocol(pz), height = sceneToProtocol(py)
    const angle = angleToProtocol(local.turn)
    const moving = local.mode === 'run' || local.mode === 'walk' || local.mode === 'swimMove'
    const seatedPose = local.seated ? local.seatPose : undefined
    if (
      sentStyle === local.style && packet.x === x && packet.y === y && packet.height === height
      && packet.moving === moving && packet.angle === angle && packet.jumpTime === jumpTime
      && packet.idleClipIndex === local.idleClipIndex && packet.seatedPose === seatedPose && packet.spray === localSpray
    ) return
    packet.x = x
    packet.y = y
    packet.height = height
    packet.angle = angle
    packet.moving = moving
    packet.jumpTime = jumpTime
    packet.idleClipIndex = local.idleClipIndex
    packet.seatedPose = seatedPose
    packet.spray = localSpray
    packet.style = sentStyle !== local.style ? local.style : undefined
    socket.send(encode(packet))
    sentStyle = local.style
    lastSent = stamp
  }

  function apply(packet: ServerMotionPacket) {
    const { id, style } = packet
    const x = protocolToScene(packet.x), y = protocolToScene(packet.height), z = protocolToScene(packet.y)
    const heading = protocolToAngle(packet.angle)
    let peer = peers.get(id)
    if (!peer) {
      if (!style) return
      peer = { ...createPlayer(style, [x, y, z], id), goal: [x, y, z], heading, turn: heading, moving: false }
      peers.set(id, peer)
    } else if (style) {
      peer.style = style
      peer.resolvedStyle = resolvePlayerStyle(style)
    }
    peer.goal[0] = x
    peer.goal[1] = y
    peer.goal[2] = z
    peer.heading = heading
    peer.moving = packet.moving
    // Plant the feet on confirmed landing instead of easing down in the standing pose.
    if (peer.jump && packet.jumpTime === undefined) peer.position[1] = y
    peer.jump = receiveJump(peer.jump, packet.jumpTime, y)
    const site = packet.seatedPose === 'swing' ? nearestSwing(x, z) : undefined
    for (const ride of swings) if (ride.site !== site) ride.release(peer)
    if (site) swings.find(ride => ride.site === site)!.receive(peer, x, y, z)
    else {
      // Snap across the solid base so the seat is occupied as soon as the packet arrives.
      const [px, , pz] = peer.position
      if (packet.seatedPose && (onBuddhaLap(x, z) || stallAt(x, z)) || peer.seated && (onBuddhaLap(px, pz) || stallAt(px, pz))) {
        peer.position[0] = x
        peer.position[1] = y
        peer.position[2] = z
        peer.turn = heading
      }
      peer.seatPose = packet.seatedPose === 'chair' || packet.seatedPose === 'bench' ? packet.seatedPose : undefined
      peer.seated = !!peer.seatPose
    }
    peer.idleClipIndex = packet.idleClipIndex
    sprays.set(peer, packet.spray ?? 0)
  }

  // All chat shares six packets per two seconds. Send the first immediately
  // and combine adjacent clicks of the same kind while the next packet waits.
  type ChatKind = 'reaction' | 'drink' | 'text'
  const outbox: { kind: ChatKind; text: string }[] = []
  let chatTimer: number | undefined
  function flushChat() {
    chatTimer = undefined
    if (!outbox.length || socket.readyState !== WebSocket.OPEN) return
    socket.send(encodeClientChat(C_CHAT, outbox.shift()!.text))
    chatTimer = window.setTimeout(flushChat, 420)
  }

  function requestName() {
    if (!nickname || requestedName || socket.readyState !== WebSocket.OPEN) return
    requestedName = nickname
    socket.send(encodeClientChat(C_NICKNAME, nickname))
  }

  function open() {
    if (signal.aborted) return
    socket = new WebSocket(`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws?protocol=${protocolVersion}`)
    socket.binaryType = 'arraybuffer'
    socket.onopen = requestName
    socket.onmessage = event => {
      const view = new DataView(event.data)
      const type = view.getUint8(0)
      switch (type) {
        case guestPacket:
          return guests.receive(decodeGuests(view), performance.now() / 1000)
        case crowdPacket:
        case crowdSnapshot:
          shared.receive(view, pending)
          return
        case worldCheck:
          // An unacknowledged local stride can briefly differ from the room.
          repairCrowd = !pending.size && performance.now() - lastNudge > 500 && crowdHash(crowd) !== view.getUint32(1)
          beach.checks.receive(view)
          return
        case ballRepair:
        case ballPacket:
          return beach.receive(view)
        case S_PHOTO_TICKET:
          ticketReply?.(decodeAdminText(view))
          return
        case S_PHOTO_CHANGE:
          return events.photo(JSON.parse(decodeAdminText(view)))
        case S_ADMIN:
          if (view.getUint8(1) === adminReply.ready || view.getUint8(1) === adminReply.denied) {
            photoAdmin = view.byteLength > 2 && !!view.getUint8(2)
          }
          return events.admin(view.getUint8(1) as AdminReply)
        case S_PLAYBACK:
          return events.playback(decodePlayback(view))
        case gesturePacket: {
          const peer = peers.get(view.getUint16(1))
          if (!peer) return
          peer.gesture = decodeGesture(view, 3)
          if (peer.gesture) peer.gesture.startedAt -= serverOffset
          return
        }
        case waterPacket: {
          const peer = peers.get(view.getUint16(2))
          if (peer) events.useWater(fixtures[view.getUint8(1)], peer)
          return
        }
        case doorPacket: {
          const { index, angle } = decodeDoorPush(view)
          events.pushDoor(index, angle)
          return
        }
        case S_ROOM_STATE: {
          const room = decodeRoomState(view)
          // Estimate server time halfway through the join round trip.
          serverOffset = (room.serverTime - (joinedAt + performance.now()) / 2) * .001
          events.reset()
          pending.clear()
          self = room.selfId
          if (local.gesture) gesture(local.gesture)
          delay = 500
          for (const other of room.players) apply(other)
          if (firstJoin && !restored && peers.size && !local.distance && !local.seated) {
            spawnOnRock(local, (x, z) => room.players.every(p =>
              Math.hypot(protocolToScene(p.x) - x, protocolToScene(p.y) - z) >= .75
            ))
          }
          if (!firstJoin) events.rejoin()
          firstJoin = false
          break
        }
        case S_SPAWN:
          apply(decodeSpawn(view))
          break
        case S_NICKNAME_RESULT: {
          const result = view.getUint8(1), name = requestedName
          requestedName = ''
          if (result === nicknameReply.allowed) {
            const joining = !approvedName
            approvedName = name
            if (joining) {
              // Keep moderation latency out of the server clock estimate.
              sentStyle = undefined
              next = 0
              joinedAt = performance.now()
              send(joinedAt)
            }
          }
          if (name !== nickname) return requestName()
          nickname = approvedName
          return events.nickname(name, result)
        }
        case S_MOTION:
          return apply(decodeServerMotion(view))
        case S_NICKNAME: {
          const { id, nickname } = decodeNickname(view)
          names.set(id, nickname)
          return
        }
        case S_LEAVE: {
          const id = decodeLeave(view)
          const peer = peers.get(id)
          if (peer) {
            sprays.remove(peer)
            for (const swing of swings) swing.release(peer)
          }
          peers.delete(id)
          names.delete(id)
          events.leave(id)
          break
        }
        case S_CHAT:
        case S_CHAT_HISTORY: {
          const chat = decodeChatMessage(view)
          // Local messages already appeared on input. Always replay saved history.
          if (type === S_CHAT && chat.id === self) return
          return events.message(chat, type === S_CHAT_HISTORY)
        }
      }
      events.status(peers.size + 1)
    }
    socket.onclose = () => {
      photoAdmin = false
      ticketReply?.()
      clearTimeout(chatTimer)
      chatTimer = undefined
      outbox.length = 0
      if (signal.aborted) return
      pushes.clear()
      pending.clear()
      repairCrowd = false
      beach.reset()
      guests.reset()
      self = 0
      approvedName = requestedName = ''
      events.admin()
      for (const swing of swings) if (swing.rider) swing.release(swing.rider)
      for (const peer of peers.values()) sprays.remove(peer)
      peers.clear()
      names.clear()
      events.status(0)
      window.setTimeout(open, delay)
      delay = Math.min(8000, delay * 2)
    }
  }
  open()
  const heartbeat = window.setInterval(() => {
    if (socket.readyState === WebSocket.OPEN && performance.now() - lastSent > 8000) socket.send(encodeHeartbeat())
  }, 10000)
  signal.addEventListener('abort', () => {
    clearInterval(heartbeat)
    clearTimeout(chatTimer)
    socket.close()
  })
  return {
    peers,
    names,
    swings,
    balls: beach.balls,
    sprays,
    gesture,
    spray(code: number) {
      if (code === localSpray) return
      const toggled = (code ^ localSpray) & 3
      localSpray = code
      sprays.set(local, code)
      // Send button edges even on a short tap or when pause stops the frame loop.
      // Aim changes ride along at the ordinary movement cadence.
      if (toggled) {
        next = 0
        send(performance.now())
      }
    },
    nudge(index: number) {
      if (!crowd[index].crowdDancer) return
      repairCrowd = false
      shared.world.move(index)
      if (self) pending.add(index)
    },
    useWater(index: number) {
      if (self && socket.readyState === WebSocket.OPEN) socket.send(new Uint8Array([waterPacket, index]))
    },
    pushDoor(index: number, angle: number) {
      if (self) pushes.set(index, angle)
    },
    get self() {
      return self
    },
    get photoAdmin() {
      return photoAdmin
    },
    photoTicket() {
      return new Promise<string>((resolve, reject) => {
        if (!self || socket.readyState !== WebSocket.OPEN || ticketReply) return reject(new Error('Join Party to publish photos.'))
        const timeout = setTimeout(() => ticketReply?.(), 8000)
        ticketReply = value => {
          clearTimeout(timeout)
          ticketReply = undefined
          if (value) resolve(value)
          else reject(new Error('Connection lost. Please retry.'))
        }
        socket.send(new Uint8Array([C_PHOTO_TICKET]))
      })
    },
    login(password: string) {
      if (!self || socket.readyState !== WebSocket.OPEN) return false
      socket.send(encodeAdminLogin(password))
      return true
    },
    nextVideo(videoId: string) {
      if (!self || socket.readyState !== WebSocket.OPEN) return false
      socket.send(encodeNextVideo(videoId))
      return true
    },
    rename(value: string) {
      nickname = value
      requestName()
    },
    chat(text: string, kind: ChatKind = 'text') {
      if (!self || socket.readyState !== WebSocket.OPEN) return false
      const last = outbox.at(-1)
      if (kind !== 'text' && last?.kind === kind && last.text.length + 1 + text.length <= chatMaxLength) {
        last.text += ' ' + text
      } else {
        if (outbox.length >= 6) return false
        outbox.push({ kind, text })
        if (chatTimer === undefined) flushChat()
      }
      events.message({ id: self, nickname: approvedName, text }, false)
      return true
    },
    update(stamp: number, dt: number) {
      guests.update(stamp / 1000, dt)
      const motion = beach.update(dt, local.position, local.seated ? 1.15 : characterHeight)
      if (motion) next = 0
      send(stamp)
      if (motion && self && socket.readyState === WebSocket.OPEN) socket.send(motion)
      const repair = beach.checks.repair(dt * 60) | (repairCrowd && !pending.size ? crowdBit : 0)
      repairCrowd = false
      if (repair && self && socket.readyState === WebSocket.OPEN) socket.send(new Uint8Array([repairRequest, repair]))
      const blend = 1 - Math.exp(-19 * dt)
      for (const actor of peers.values()) {
        if (actor.gesture && stamp * .001 - actor.gesture.startedAt >= gestureDuration(actor.gesture)) actor.gesture = undefined
        if (actor.seatPose === 'swing') {
          actor.mode = 'stand'
          actor.motionBlend = 0
          continue
        }
        const { position: p, goal, moving } = actor
        const dx = (goal[0] - p[0]) * blend, dz = (goal[2] - p[2]) * blend
        p[0] += dx
        p[2] += dz
        actor.distance = (actor.distance ?? 0) + Math.hypot(dx, dz)
        actor.turn = smoothAngle(actor.turn, actor.heading, 23, dt)
        actor.modeTime = updatePeerHeight(actor, stamp * .001, blend)
        const swimming = actor.modeTime === undefined && deepWater(p[0], p[2])
        actor.motionBlend = swimming ? 0 : mix(actor.motionBlend, Number(moving), blend)
        actor.mode = actor.modeTime !== undefined ? 'jump'
          : swimming ? (moving ? 'swimMove' : 'swimStand')
          : moving ? 'run' : 'stand'
        updateDog(actor)
      }
    }
  }
}
