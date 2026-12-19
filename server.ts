import type { ServerWebSocket } from 'bun'
import { createHash, timingSafeEqual } from 'node:crypto'
import { resolve, sep } from 'node:path'
import { createCrowdLife } from './server/crowd-life.ts'
import { encodeGuests } from './src/guest-trips.ts'
import { openBallStorage } from './server/ball-storage.ts'
import { partyDancers } from './src/actors.ts'
import { clearSpot } from './src/crowd-motion.ts'
import { ballRepair, checkInterval, createSharedCrowd, crowdBit, crowdPacket, encodeNudges, encodeWorldCheck, readNudges, repairRequest } from './src/world-sync.ts'
import { stepBeachBalls } from './src/ball-physics.ts'
import { berghainPlaybackResponse, nextVideo } from './server/berghain-playback.ts'
import { chatHistory, saveChatMessage } from './server/chat-history.ts'
import { openPhotos, photoAddress } from './server/photos.ts'
import { C_PHOTO_TICKET, maxPhotoBytes, photoPacket, S_PHOTO_CHANGE, S_PHOTO_TICKET } from './src/photo-protocol.ts'
import { moderate } from './server/moderation.ts'
import { adminReply, C_ADMIN_LOGIN, C_NEXT_VIDEO, decodeAdminText, encodePlayback, S_ADMIN } from './src/admin-protocol.ts'
import { ballInterval, ballPacket, encodeBalls, readBalls } from './src/beach-balls.ts'
import { hall } from './src/berghain.ts'
import { buddha, onBuddhaLap } from './src/buddha.ts'
import { characterSoleHeight } from './src/character-data.ts'
import { normalizePlayerStyle, validatePlayerStyle } from './src/character-style.ts'
import { C_CHAT, C_NICKNAME, decodeClientChat, encodeChatMessage, encodeNickname, nicknameReply, S_NICKNAME_RESULT, type ChatMessage } from './src/chat-protocol.ts'
import { berghainPlaybackRoute } from './src/club-playback.ts'
import { danceCount, gestureDuration, waveLoopStart } from './src/dance-assets.ts'
import { decodeDoorPush, doorPacket, encodeDoorPush } from './src/door-protocol.ts'
import {
  C_HEARTBEAT,
  C_MOTION,
  decodeClientMotion,
  decodeGesture,
  encodeGesture,
  encodeLeave,
  encodeRoomState,
  encodeServerMotion,
  encodeSpawn,
  gesturePacket,
  type MotionPacket,
  protocolToScene,
  protocolVersion,
  sceneToProtocol,
  type SpawnPacket,
  waterPacket
} from './src/protocol.ts'
import { nearestSwing, onSwingArc } from './src/tree-swing.ts'
import type { Gesture } from './src/types.ts'
import { islandFloor, shoreDistance, swimLimit } from './src/island.ts'
import { indoors } from './src/venue.ts'
import { fixtures, type Stall, stallAt, stalls, washroom } from './src/washroom.ts'

type Session = {
  id: number
  name?: string
  checkingName?: boolean
  pendingSpawn?: MotionPacket
  state?: SpawnPacket
  rateReset: number
  messages: number
  chats: number
  names: number
  chatQueue?: Promise<void>
  pendingChats: number
  recentChat: string[]
  moderation: AbortController
  address: string
  admin: boolean
  logins: number
  lastRepair?: number
  lastWater?: { index: number; until: number }
  gesture?: Gesture
}
const doorPushes = new Map<number, { angle: number; stamp: number }>()
const room = 'party'
const adminPassword = process.env.ADMIN_PASSWORD
const adminDigest = adminPassword ? createHash('sha256').update(adminPassword).digest() : undefined
const lastSkip = { hall: 0, openAir: 0 }
const members = new Map<number, Session>()
const dancers = partyDancers()
const shared = createSharedCrowd(dancers)
const guests = createCrowdLife(dancers, shared, (x, z) => {
  for (const { state } of members.values()) {
    if (state && (protocolToScene(state.x) - x) ** 2 + (protocolToScene(state.y) - z) ** 2 < 1.5 ** 2) return true
  }
  return false
})
// Keep the room clock still while the party is empty.
let guestTime = 0, resumedAt = 0
function roomTime() {
  return guestTime + (performance.now() - resumedAt) / 1000
}
const { balls, save: saveBalls } = openBallStorage()
let nextBallSave = 0
let ballTimer: ReturnType<typeof setInterval> | undefined

function stopBalls() {
  clearInterval(ballTimer)
  ballTimer = undefined
  nextBallSave = 0
  saveBalls()
}

function updateBalls() {
  // Silent replica for SQLite and guests joining mid-flight.
  const impacts = guests.updateBalls(roomTime(), balls)
  if (impacts) {
    server.publish(room, encodeBalls(balls, impacts))
    nextBallSave = 0
  }
  if (!impacts && !balls.some(ball => ball.active)) return
  stepBeachBalls(balls, 3, shared.world)
  // Checkpoint on launch and once per second during long drifts.
  if (!balls.some(ball => ball.active)) saveBalls()
  else if (Date.now() >= nextBallSave) {
    nextBallSave = Date.now() + 1000
    saveBalls()
  }
}

const sessions = new Set<number>()
const dist = resolve(import.meta.dir, 'dist')
let nextId = 0
type SharedSeat = ReturnType<typeof nearestSwing> | typeof buddha | Stall
const occupants = new Map<SharedSeat, number>()
function releaseSeat(id: number) {
  for (const [site, guest] of occupants) if (guest === id) occupants.delete(site)
}

function join(ws: ServerWebSocket<Session>, state: SpawnPacket) {
  const { id, name } = ws.data
  if (!name) throw new Error('Missing nickname')
  ws.sendBinary(encodeRoomState({ selfId: id, room: 0, players: Array.from(members.values()).flatMap(peer => peer.state ?? []) }))
  ws.sendBinary(new Uint8Array([S_ADMIN, ws.data.admin ? adminReply.ready : adminReply.locked]))
  ws.sendBinary(shared.snapshot())
  if (!members.size) resumedAt = performance.now()
  ws.sendBinary(encodeGuests(guests.snapshot(roomTime())))
  ws.sendBinary(encodeBalls(balls))
  // Resume only after the first returning guest gets the exact saved pose.
  if (!members.size) ballTimer = setInterval(updateBalls, ballInterval)
  for (const peer of members.values()) {
    if (peer.name) ws.sendBinary(encodeNickname(peer.id, peer.name))
    if (peer.gesture && Date.now() * .001 - peer.gesture.startedAt < gestureDuration(peer.gesture)) {
      ws.sendBinary(encodeGesture(peer.gesture, peer.id))
    }
  }
  for (const message of chatHistory(room)) ws.sendBinary(encodeChatMessage(message, true))
  for (const [index, push] of doorPushes) {
    if (Date.now() - push.stamp < 850) ws.sendBinary(encodeDoorPush(index, push.angle))
  }
  members.set(id, ws.data)
  ws.subscribe(room)
  ws.publish(room, encodeSpawn(state))
  ws.publish(room, encodeNickname(id, name))
}

async function checkNickname(ws: ServerWebSocket<Session>, name: string) {
  const data = ws.data
  if (++data.names > 4 || data.checkingName) {
    ws.sendBinary(new Uint8Array([S_NICKNAME_RESULT, nicknameReply.unavailable]))
    return
  }
  data.checkingName = true
  const result = await moderate(name, [], data.moderation.signal)
  data.checkingName = false
  if (ws.readyState !== WebSocket.OPEN) return
  ws.sendBinary(new Uint8Array([S_NICKNAME_RESULT, nicknameReply[result]]))
  if (result !== 'allowed') {
    data.pendingSpawn = undefined
    return
  }
  data.name = name
  if (data.state) ws.publish(room, encodeNickname(data.id, name))
  else if (data.pendingSpawn) {
    move(ws, data.pendingSpawn)
    data.pendingSpawn = undefined
  }
}

function queueChat(ws: ServerWebSocket<Session>, message: ChatMessage) {
  const data = ws.data
  // Keep each sender in order without blocking movement or other guests.
  if (data.pendingChats >= 8) return
  data.pendingChats++
  data.chatQueue = (data.chatQueue ?? Promise.resolve()).then(async () => {
    if (ws.readyState !== WebSocket.OPEN) return
    const result = await moderate(message.text, data.recentChat, data.moderation.signal)
    if (ws.readyState !== WebSocket.OPEN) return
    const packet = encodeChatMessage(message)
    ws.sendBinary(packet)
    if (result !== 'allowed') return
    saveChatMessage(room, message)
    data.recentChat.push(message.text)
    if (data.recentChat.length > 3) data.recentChat.shift()
    ws.publish(room, packet)
  }).catch(error => console.error('[hallucinate] Could not deliver chat', error)).finally(() => data.pendingChats--)
}

function receive(ws: ServerWebSocket<Session>, view: DataView) {
  const data = ws.data
  const { id, name, state } = data
  if (Date.now() >= data.rateReset) {
    data.rateReset = Date.now() + 2000
    data.names = data.chats = data.messages = data.logins = 0
  }
  if (++data.messages > 100) throw new Error('Rate limit')
  const type = view.getUint8(0)
  if (type === crowdPacket && state) {
    const accepted = new Set<number>(), rejected = new Set<number>()
    readNudges(view, (index, x, z) => {
      const actor = dancers[index]
      if (!actor || accepted.has(index) || rejected.has(index)) throw new Error('Invalid dancer')
      const [px, py, pz] = actor.position
      if (guests.active.has(index) || Math.hypot(px - x, pz - z) > 1 || Math.hypot(protocolToScene(state.x) - px, protocolToScene(state.y) - pz) > 1.6
        || Math.abs(protocolToScene(state.height) - py) > 1.8 || !clearSpot(dancers, actor, x, z)) {
        rejected.add(index)
        return
      }
      shared.set(index, x, z)
      accepted.add(index)
    })
    if (accepted.size) ws.publish(room, encodeNudges(dancers, accepted))
    if (rejected.size) ws.sendBinary(encodeNudges(dancers, rejected))
    return
  }
  if (type === repairRequest && state) {
    const mask = view.getUint8(1)
    if (view.byteLength !== 2 || !mask || mask > 15) throw new Error('Invalid repair request')
    const now = Date.now()
    if (data.lastRepair && now - data.lastRepair < 250) return
    data.lastRepair = now
    if (mask & crowdBit) ws.sendBinary(shared.snapshot())
    if (mask & 7) {
      const repair = encodeBalls(balls, mask & 7)
      repair[0] = ballRepair
      ws.sendBinary(repair)
    }
    return
  }
  if (type === ballPacket && state) {
    const updates = new Map<number, typeof balls[number]>()
    readBalls(view, (i, ball) => {
      const [x, y, z] = ball.position
      const distance = Math.hypot(x - protocolToScene(state.x), z - protocolToScene(state.y))
      if (!ball.active || distance > 1.6 || Math.abs(y - protocolToScene(state.height)) > 2.9
        || shoreDistance(x, z) > swimLimit || y < islandFloor(x, z) || y > hall.height
        || Math.hypot(...ball.velocity) > 10 || Math.abs(ball.wave ?? 0) > 1e8) throw new Error('Invalid ball contact')
      updates.set(i, ball)
    })
    for (const [i, ball] of updates) balls[i] = ball
    ws.publish(room, encodeBalls(balls, view.getUint8(1)))
    // Checkpoint the first simulated step as well as the final disconnect.
    // The opening contact itself can still be resting on the ground.
    nextBallSave = 0
    return
  }
  if (type === C_HEARTBEAT && view.byteLength === 1) return
  if (type === C_PHOTO_TICKET && state && view.byteLength === 1) {
    const ticket = photos.issue(data.address, data.moderation.signal, !!adminDigest && data.admin)
    ws.sendBinary(photoPacket(S_PHOTO_TICKET, ticket))
    return
  }
  if (type === C_ADMIN_LOGIN && state) {
    if (++data.logins > 4) {
      ws.sendBinary(new Uint8Array([S_ADMIN, adminReply.limited]))
      return
    }
    const bytes = new Uint8Array(view.buffer, view.byteOffset + 1, view.byteLength - 1)
    data.admin = !adminDigest || timingSafeEqual(adminDigest, createHash('sha256').update(bytes).digest())
    ws.sendBinary(new Uint8Array([S_ADMIN, data.admin ? adminReply.ready : adminReply.denied, Number(!!adminDigest && data.admin)]))
    return
  }
  if (type === C_NEXT_VIDEO && state) {
    if (!data.admin) {
      ws.sendBinary(new Uint8Array([S_ADMIN, adminReply.locked]))
      return
    }
    const outdoor = !indoors(protocolToScene(state.x), protocolToScene(state.y))
    const stage = outdoor ? 'openAir' : 'hall'
    if (Date.now() - lastSkip[stage] < 750) {
      ws.sendBinary(new Uint8Array([S_ADMIN, adminReply.limited]))
      return
    }
    try {
      const { schedule, skipped } = nextVideo(outdoor, decodeAdminText(view))
      const packet = encodePlayback(schedule)
      if (!skipped) {
        ws.sendBinary(packet)
        ws.sendBinary(new Uint8Array([S_ADMIN, adminReply.changed]))
        return
      }
      lastSkip[stage] = Date.now()
      server.publish(room, packet)
      ws.sendBinary(new Uint8Array([S_ADMIN, schedule ? adminReply.advanced : adminReply.empty]))
    } catch (error) {
      console.error('[hallucinate] Could not advance playback', error)
      ws.sendBinary(new Uint8Array([S_ADMIN, adminReply.failed]))
    }
    return
  }
  if (type === C_NICKNAME) {
    void checkNickname(ws, decodeClientChat(view, type)).catch(error => rejectSession(ws, error))
    return
  }
  if (type === C_CHAT && name && state) {
    if (++data.chats > 6) return
    queueChat(ws, { id, nickname: name, text: decodeClientChat(view, type) })
    return
  }
  if (type === gesturePacket && state) {
    const now = Date.now() * .001
    let gesture = decodeGesture(view)
    if (data.gesture?.kind === 'breakdance' && now - data.gesture.startedAt < gestureDuration(data.gesture)) return
    if (gesture) {
      const releasing = gesture.kind === 'wave' && gesture.releaseAfter !== Infinity
      const previous = data.gesture
      gesture.startedAt = releasing && previous?.kind === 'wave' && previous.releaseAfter === Infinity
        ? previous.startedAt : Math.min(now, gesture.startedAt)
      const elapsed = now - gesture.startedAt
      if (gesture.kind === 'wave' && gesture.releaseAfter !== Infinity) {
        gesture.releaseAfter = Math.max(waveLoopStart, Math.min(gesture.releaseAfter, elapsed))
      }
      // A delayed release must still clear a held wave.
      if (elapsed >= gestureDuration(gesture)) gesture = undefined
    }
    data.gesture = gesture
    ws.publish(room, encodeGesture(gesture, id))
    return
  }
  if (type === waterPacket && state && view.byteLength === 2) {
    // Relay one start event. Each client animates the water and hands locally.
    const fixture = fixtures[view.getUint8(1)]
    if (!fixture || data.lastWater?.index === fixture.index && Date.now() < data.lastWater.until) return
    const [x, , z] = fixture.outlet
    if (
      Math.hypot(protocolToScene(state.x) - x, protocolToScene(state.y) - z) > 1.9
      || protocolToScene(state.height) > washroom.floor + .65
    ) return
    data.lastWater = { index: fixture.index, until: Date.now() + fixture.duration * 1000 - 100 }
    ws.publish(room, new Uint8Array([waterPacket, fixture.index, id >> 8, id & 255]))
    return
  }
  if (type === doorPacket && state) {
    const { index, angle } = decodeDoorPush(view)
    const doorway = index < 2 ? hall : stalls[index - 2].room
    if (
      Math.hypot(protocolToScene(state.x) - doorway.door[0], protocolToScene(state.y) - doorway.door[1]) < (index < 2 ? 5.5 : 3)
      && protocolToScene(state.height) < doorway.floor + doorway.doorHeight + .6
    ) {
      doorPushes.set(index, { angle, stamp: Date.now() })
      ws.publish(room, encodeDoorPush(index, angle))
    }
    return
  }
  if (type !== C_MOTION) throw new Error('Unknown packet')
  const packet = decodeClientMotion(view)
  // Older clients send their first pose together with the nickname.
  if (!name) {
    if (data.checkingName && packet.style) data.pendingSpawn = packet
    return
  }
  move(ws, packet)
}

function move(ws: ServerWebSocket<Session>, packet: MotionPacket) {
  const data = ws.data
  const { id, state } = data
  const px = protocolToScene(packet.x), pz = protocolToScene(packet.y)
  // Motion packets round each horizontal component to the nearest centimetre.
  if (
    shoreDistance(px, pz) > swimLimit + .008
    || packet.height < sceneToProtocol(islandFloor(px, pz)) || packet.height > sceneToProtocol(hall.height) || packet.idleClipIndex > danceCount
    || packet.jetpackFlight !== 'ground'
    || packet.seatedPose && packet.seatedPose !== 'bench' && packet.seatedPose !== 'chair' && packet.seatedPose !== 'swing'
  ) throw new Error('Invalid pose')
  if (packet.style) {
    validatePlayerStyle(packet.style)
    packet.style = normalizePlayerStyle(packet.style)
  }
  const style = packet.style ?? state?.style
  if (!style) throw new Error('Missing style')
  let site: SharedSeat | undefined
  if (packet.seatedPose === 'swing') {
    if (
      packet.moving || packet.jumpTime !== undefined
      || !onSwingArc(protocolToScene(packet.x), protocolToScene(packet.height), protocolToScene(packet.y))
    ) {
      throw new Error('Invalid swing position')
    }
    site = nearestSwing(protocolToScene(packet.x), protocolToScene(packet.y))
  } else if (packet.seatedPose && onBuddhaLap(protocolToScene(packet.x), protocolToScene(packet.y))) {
    if (packet.moving || packet.jumpTime !== undefined || packet.height !== sceneToProtocol(buddha.seat.position[1])) {
      throw new Error('Invalid lap position')
    }
    site = buddha
  } else if (packet.seatedPose) {
    const stall = stallAt(protocolToScene(packet.x), protocolToScene(packet.y))
    if (stall) {
      if (
        packet.moving || packet.jumpTime !== undefined || packet.seatedPose !== 'chair'
        || packet.height !== sceneToProtocol(stall.seat[1]) || packet.x !== sceneToProtocol(stall.seat[0])
        || packet.y !== sceneToProtocol(stall.seat[2])
      ) throw new Error('Invalid cubicle position')
      site = stall
    }
  }
  if (site) {
    const occupant = occupants.get(site)
    if (occupant !== id) releaseSeat(id)
    if (occupant && occupant !== id) {
      // The winner's pose is already in this connection's ordered stream.
      // Keep the other guest on the ground until their client steps aside.
      packet.seatedPose = undefined
      packet.x = sceneToProtocol(site.beside.x)
      packet.y = sceneToProtocol(site.beside.z)
      packet.height = sceneToProtocol(characterSoleHeight + ('kind' in site ? washroom.floor : 0))
    } else occupants.set(site, id)
  } else if (state?.seatedPose) releaseSeat(id)
  data.state = { ...packet, style, id }
  if (!state) join(ws, data.state)
  else ws.publish(room, encodeServerMotion({ ...packet, id }))
}

function rejectSession(ws: ServerWebSocket<Session>, error: unknown) {
  console.warn('Rejected session', ws.data.id, String(error))
  ws.close(1008, 'Invalid packet or rate exceeded')
}

const photos = openPhotos(change => {
  server.publish(room, photoPacket(S_PHOTO_CHANGE, JSON.stringify(change)))
})

const server = Bun.serve({
  maxRequestBodySize: maxPhotoBytes,
  port: Number(process.env.PORT ?? 3001),
  hostname: process.env.HOST ?? '127.0.0.1',
  fetch(request, server) {
    const url = new URL(request.url)
    const address = () => photoAddress(request, server.requestIP(request)?.address ?? 'unknown')
    if (url.pathname === '/api/photos' || url.pathname.startsWith('/api/photos/')) {
      // Allow time for the image safety check, including the bounded upstream retries.
      if (request.method === 'POST') server.timeout(request, 30)
      return photos.handle(request, url, address()).catch(error => {
        console.error('[hallucinate] Photo storage failed', error)
        return new Response(null, { status: 503 })
      })
    }
    if (url.pathname === '/ws') {
      const origin = request.headers.get('origin')
      if (origin && URL.parse(origin)?.host !== request.headers.get('host')) return new Response('Wrong origin', { status: 403 })
      if (url.searchParams.get('protocol') !== String(protocolVersion)) return new Response('Update required', { status: 426 })
      if (sessions.size >= 512) return new Response('Full', { status: 503 })
      do nextId = nextId % 65535 + 1
      while (sessions.has(nextId))
      if (server.upgrade(request, {
        data: {
          address: address(), id: nextId, rateReset: 0, messages: 0, chats: 0, names: 0, pendingChats: 0, recentChat: [],
          moderation: new AbortController(), admin: !adminDigest, logins: 0
        }
      })) {
        sessions.add(nextId)
        return
      }
      return new Response('WebSocket required', { status: 400 })
    }
    if (url.pathname === berghainPlaybackRoute) return berghainPlaybackResponse(request)
    if (url.pathname === '/api/health') return Response.json({ online: members.size, protocol: protocolVersion })
    if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 })
    if (url.pathname === '/api/credits') {
      return new Response(Bun.file(resolve(import.meta.dir, 'CREDITS.md')), {
        headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      })
    }
    if (url.pathname === '/api/source') {
      return new Response(Bun.file(resolve(dist, 'party-source.tar.gz')), {
        headers: { 'Content-Disposition': 'attachment; filename="hallucinate-source.tar.gz"' }
      })
    }
    const path = resolve(dist, url.pathname === '/' ? 'index.html' : url.pathname.slice(1))
    if (!path.startsWith(dist + sep)) return new Response(null, { status: 404 })
    return Bun.file(path).exists().then(exists =>
      exists
        ? new Response(Bun.file(path), {
          headers: {
            'Cache-Control': url.pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
            'X-Content-Type-Options': 'nosniff'
          }
        })
        : new Response('Not found', { status: 404 })
    )
  },
  websocket: {
    data: {} as Session,
    maxPayloadLength: 512,
    idleTimeout: 45,
    backpressureLimit: 1024 * 1024,
    closeOnBackpressureLimit: true,
    message(ws, message) {
      try {
        if (typeof message === 'string') throw new Error('Binary required')
        receive(ws, new DataView(message.buffer, message.byteOffset, message.byteLength))
      } catch (error) {
        rejectSession(ws, error)
      }
    },
    close(ws) {
      ws.data.moderation.abort()
      releaseSeat(ws.data.id)
      sessions.delete(ws.data.id)
      if (members.delete(ws.data.id)) {
        if (!members.size) guestTime = roomTime()
        server.publish(room, encodeLeave(ws.data.id))
      }
      if (!members.size && ballTimer) stopBalls()
    }
  }
})
setInterval(() => {
  if (!members.size) return
  const update = guests.tick(roomTime())
  if (guests.moved.size) server.publish(room, encodeNudges(dancers, guests.moved))
  server.publish(room, encodeGuests(update))
}, 500)
setInterval(() => {
  if (members.size) server.publish(room, encodeWorldCheck(dancers, balls))
}, checkInterval)
console.log('hallucinate listening on', server.url.href)
