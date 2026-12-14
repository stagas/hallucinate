import type { ServerWebSocket } from 'bun'
import { resolve, sep } from 'node:path'
import { berghainPlaybackResponse } from './server/berghain-playback.ts'
import { chatHistory, saveChatMessage } from './server/chat-history.ts'
import { partyDancers } from './src/actors.ts'
import { hall } from './src/berghain.ts'
import { buddha, onBuddhaLap } from './src/buddha.ts'
import { characterSoleHeight } from './src/character-data.ts'
import { normalizePlayerStyle, validatePlayerStyle } from './src/character-style.ts'
import { C_CHAT, C_NICKNAME, decodeClientChat, encodeChatMessage, encodeNickname } from './src/chat-protocol.ts'
import { berghainPlaybackRoute } from './src/club-playback.ts'
import { clearSpot, crowdHeight, crowdPacket, decodeNudge, encodeNudge } from './src/crowd-motion.ts'
import { danceCount } from './src/dance-assets.ts'
import { decodeDoorPush, doorPacket, encodeDoorPush } from './src/door-protocol.ts'
import {
  C_HEARTBEAT,
  C_MOTION,
  decodeClientMotion,
  encodeLeave,
  encodeRoomState,
  encodeServerMotion,
  encodeSpawn,
  protocolToScene,
  protocolVersion,
  sceneToProtocol,
  type SpawnPacket
} from './src/protocol.ts'
import { nearestSwing, onSwingArc } from './src/tree-swing.ts'
import { worldLimit } from './src/venue.ts'

type Session = {
  id: number
  name?: string
  state?: SpawnPacket
  rateReset: number
  messages: number
  chats: number
}
const dancers = partyDancers()
const displaced = new Set<number>()
const doorPushes = new Map<number, { angle: number; stamp: number }>()
const room = 'party'
const members = new Map<number, Session>()
const sessions = new Set<number>()
const dist = resolve(import.meta.dir, 'dist')
let nextId = 0
type SharedSeat = ReturnType<typeof nearestSwing> | typeof buddha
const occupants = new Map<SharedSeat, number>()
function releaseSeat(id: number) {
  for (const [site, guest] of occupants) if (guest === id) occupants.delete(site)
}

function join(ws: ServerWebSocket<Session>, state: SpawnPacket) {
  const { id, name } = ws.data
  if (!name) throw new Error('Missing nickname')
  ws.sendBinary(encodeRoomState({ selfId: id, room: 0, players: Array.from(members.values()).flatMap(peer => peer.state ?? []) }))
  for (const peer of members.values()) if (peer.name) ws.sendBinary(encodeNickname(peer.id, peer.name))
  for (const message of chatHistory(room)) ws.sendBinary(encodeChatMessage(message, true))
  for (const i of displaced) {
    const [x, , z] = dancers[i].position
    ws.sendBinary(encodeNudge(i, x, z))
  }
  for (const [index, push] of doorPushes) {
    if (Date.now() - push.stamp < 850) ws.sendBinary(encodeDoorPush(index, push.angle))
  }
  members.set(id, ws.data)
  ws.subscribe(room)
  ws.publish(room, encodeSpawn(state))
  ws.publish(room, encodeNickname(id, name))
}

function receive(ws: ServerWebSocket<Session>, view: DataView) {
  const data = ws.data
  const { id, name, state } = data
  if (Date.now() >= data.rateReset) {
    data.rateReset = Date.now() + 2000
    data.chats = data.messages = 0
  }
  if (++data.messages > 100) throw new Error('Rate limit')
  const type = view.getUint8(0)
  if (type === C_HEARTBEAT && view.byteLength === 1) return
  if (type === C_NICKNAME) {
    data.name = decodeClientChat(view, type)
    if (state) ws.publish(room, encodeNickname(id, data.name))
    return
  }
  if (type === C_CHAT && name && state) {
    if (++data.chats > 6) throw new Error('Chat rate limit')
    const message = { id, nickname: name, text: decodeClientChat(view, type) }
    saveChatMessage(room, message)
    const packet = encodeChatMessage(message)
    ws.sendBinary(packet)
    ws.publish(room, packet)
    return
  }
  if (type === doorPacket && state) {
    const { index, angle } = decodeDoorPush(view)
    if (Math.hypot(protocolToScene(state.x) - hall.door[0], protocolToScene(state.y)) < 5.5 && protocolToScene(state.height) < hall.doorHeight + .6) {
      doorPushes.set(index, { angle, stamp: Date.now() })
      ws.publish(room, encodeDoorPush(index, angle))
    }
    return
  }
  if (type === crowdPacket && state) {
    const { index, x, z } = decodeNudge(view)
    const actor = dancers[index]
    if (!actor) throw new Error('Invalid dancer')
    const p = actor.position
    if (
      Math.hypot(p[0] - x, p[2] - z) > 1 || Math.hypot(protocolToScene(state.x) - p[0], protocolToScene(state.y) - p[2]) > 1.6
      || Math.abs(protocolToScene(state.height) - p[1]) > 1.8
      || !clearSpot(dancers, actor, x, z)
    ) {
      ws.sendBinary(encodeNudge(index, p[0], p[2]))
      return
    }
    p[0] = x
    p[1] = crowdHeight(x, z)
    p[2] = z
    displaced.add(index)
    ws.publish(room, encodeNudge(index, x, z))
    return
  }
  if (type !== C_MOTION) throw new Error('Unknown packet')
  const packet = decodeClientMotion(view)
  if (
    Math.max(Math.abs(packet.x), Math.abs(packet.y)) > sceneToProtocol(worldLimit)
    || packet.height < 0 || packet.height > sceneToProtocol(hall.height) || packet.idleClipIndex > danceCount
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
      packet.height = sceneToProtocol(characterSoleHeight)
    } else occupants.set(site, id)
  } else if (state?.seatedPose) releaseSeat(id)
  data.state = { ...packet, style, id }
  if (!state) join(ws, data.state)
  else ws.publish(room, encodeServerMotion({ ...packet, id }))
}

const server = Bun.serve({
  port: Number(process.env.PORT ?? 3001),
  hostname: process.env.HOST ?? '127.0.0.1',
  fetch(request, server) {
    const url = new URL(request.url)
    if (url.pathname === '/ws') {
      const origin = request.headers.get('origin')
      if (origin && URL.parse(origin)?.host !== request.headers.get('host')) return new Response('Wrong origin', { status: 403 })
      if (url.searchParams.get('protocol') !== String(protocolVersion)) return new Response('Update required', { status: 426 })
      if (sessions.size >= 512) return new Response('Full', { status: 503 })
      do nextId = nextId % 65535 + 1
      while (sessions.has(nextId))
      if (server.upgrade(request, { data: { id: nextId, rateReset: 0, messages: 0, chats: 0 } })) {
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
        headers: { 'Content-Disposition': 'attachment; filename="party-source.tar.gz"' }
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
        console.warn('Rejected session', ws.data.id, String(error))
        ws.close(1008, 'Invalid packet or rate exceeded')
      }
    },
    close(ws) {
      releaseSeat(ws.data.id)
      sessions.delete(ws.data.id)
      if (members.delete(ws.data.id)) server.publish(room, encodeLeave(ws.data.id))
    }
  }
})
console.log('Party listening on', server.url.href)
