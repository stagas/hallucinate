import { Database } from 'bun:sqlite'
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import playlist from '../server/berghain-playlist.json'
import { createCrowd, indoorDancerCount, partyDancers, spawnZ } from '../src/actors.ts'
import { adminReply, decodePlayback, encodeAdminLogin, encodeNextVideo, S_ADMIN, S_PLAYBACK } from '../src/admin-protocol.ts'
import { createLocalBalls } from '../src/local-balls.ts'
import { ballPacket, ballRadius, ballStarts } from '../src/beach-balls.ts'
import { barCenters, barTiles, drinks, pickDrink, tileZ } from '../src/bars.ts'
import { hall } from '../src/berghain.ts'
import { readBinaryResponse } from '../src/binary-response.ts'
import { buddha } from '../src/buddha.ts'
import { characterSoleHeight } from '../src/character-data.ts'
import { accessories, characterAgeIndex, normalizePlayerStyle, streetLooks, validatePlayerStyle } from '../src/character-style.ts'
import { C_CHAT, C_NICKNAME, decodeChatMessage, decodeNickname, encodeClientChat, nicknameReply, S_CHAT, S_CHAT_HISTORY, S_NICKNAME, S_NICKNAME_RESULT } from '../src/chat-protocol.ts'
import { berghainPlaybackRoute, type ClubPlayback } from '../src/club-playback.ts'
import { crowdContact, staffForBars } from '../src/crowd-motion.ts'
import { danceFormat } from '../src/dance-assets.ts'
import { createDancerBatch, createDancerClip, type DancerBatch } from '../src/dancer-batch.ts'
import { decodeDoorPush, doorPacket, encodeDoorPush } from '../src/door-protocol.ts'
import { islandZ, limitToIsland, seaLevel, swimLimit, wadingDepth } from '../src/island.ts'
import { C_PHOTO_TICKET, type Photo, photoUrl, S_PHOTO_CHANGE, S_PHOTO_TICKET } from '../src/photo-protocol.ts'
import { createPlayerMotion } from '../src/player-motion.ts'
import {
  decodeGesture,
  decodeLeave,
  decodeRoomState,
  decodeServerMotion,
  decodeSpawn,
  encodeClientMotion,
  encodeGesture,
  gesturePacket,
  type MotionPacket,
  protocolVersion,
  S_LEAVE,
  S_MOTION,
  S_ROOM_STATE,
  S_SPAWN,
  sceneToProtocol,
  sprayCode,
  waterPacket
} from '../src/protocol.ts'
import { anchors, swing } from '../src/tree-swing.ts'
import { floorAt, inside, orbitDistance, screen, seats, stageFront, stageTop } from '../src/venue.ts'
import { stalls, taps } from '../src/washroom.ts'
import { ballRepair, createSharedCrowd, crowdBit, crowdHash, crowdPacket, crowdSnapshot, encodeNudges, repairRequest } from '../src/world-sync.ts'

const storage = mkdtempSync(join(tmpdir(), 'party-test-'))
let server: Bun.Subprocess, url: URL

async function start(password = '') {
  const child = Bun.spawn([process.execPath, '--no-env-file', '--preload', './tests/mock-moderation.ts', 'server.ts'], {
    env: { ...process.env, HOST: '127.0.0.1', PORT: '0', PARTY_STORAGE: storage, ADMIN_PASSWORD: password },
    stdout: 'pipe',
    stderr: 'inherit'
  })
  server = child
  const { value } = await child.stdout.getReader().read()
  url = new URL(new TextDecoder().decode(value).trim().split(' ').at(-1)!)
}
async function stop() {
  server.kill()
  await server.exited
}
beforeAll(() => start())
afterAll(async () => {
  await stop()
  rmSync(storage, { recursive: true, force: true })
})

const motion: MotionPacket = {
  x: 0,
  y: sceneToProtocol(-46),
  height: 8,
  angle: 128,
  idleClipIndex: 1,
  moving: false,
  jetpackFlight: 'ground'
}

// lib.dom's WebSocket constructor omits Bun's options for simulating a reverse proxy.
const BunSocket = WebSocket as new (url: string, options?: Bun.WebSocketOptions) => WebSocket
function connectGuest(name: string, headers?: Record<string, string>) {
  const socket = new BunSocket('ws://' + url.host + '/ws?protocol=' + protocolVersion, { headers })
  const inbox: DataView[] = []
  socket.binaryType = 'arraybuffer'
  socket.onmessage = event => inbox.push(new DataView(event.data))
  socket.onopen = () => {
    socket.send(encodeClientChat(C_NICKNAME, name))
    socket.send(encodeClientMotion({ ...motion, style: streetLooks[7].style }))
  }
  async function take(type: number, timeout = 1000) {
    const deadline = Date.now() + timeout
    while (Date.now() < deadline) {
      const index = inbox.findIndex(packet => packet.getUint8(0) === type)
      if (index >= 0) return inbox.splice(index, 1)[0]
      await Bun.sleep(4)
    }
    throw new Error('No packet ' + type + ' for ' + name)
  }
  return { socket, take, inbox, hasBall: () => inbox.some(packet => packet.getUint8(0) === ballPacket) }
}

async function joinRoom(name: string) {
  const guest = connectGuest(name)
  const state = decodeRoomState(await guest.take(S_ROOM_STATE))
  return { ...guest, state }
}

async function schedule() {
  const response = await fetch(new URL(berghainPlaybackRoute, url))
  expect(response.status).toBe(200)
  return await response.json() as ClubPlayback
}

test('breakdance keeps one start time across motion updates and late joins', async () => {
  const a = await joinRoom('Breaker'), b = await joinRoom('Observer')
  try {
    const gesture = { kind: 'breakdance', startedAt: a.state.serverTime * .001 - 2.1 } as const
    a.socket.send(encodeGesture(gesture))
    a.socket.send(encodeGesture({ ...gesture, startedAt: gesture.startedAt + .05 }))
    a.socket.send(encodeClientMotion({ ...motion, idleClipIndex: 3 }))
    const update = await b.take(gesturePacket)
    expect(update.getUint16(1)).toBe(a.state.selfId)
    expect(decodeGesture(update, 3)).toEqual(gesture)
    expect(decodeServerMotion(await b.take(S_MOTION)).idleClipIndex).toBe(3)
    const c = await joinRoom('Arrival')
    try {
      expect(decodeGesture(await c.take(gesturePacket), 3)).toEqual(gesture)
    } finally { c.socket.close() }
  } finally {
    a.socket.close()
    b.socket.close()
  }
})

test('a held wave and its release stay in phase for observers and late arrivals', async () => {
  const a = await joinRoom('Waver'), b = await joinRoom('Observer')
  try {
    const wave = { kind: 'wave', startedAt: a.state.serverTime * .001 - 5, releaseAfter: Infinity } as const
    a.socket.send(encodeGesture(wave))
    expect(decodeGesture(await b.take(gesturePacket), 3)).toEqual(wave)
    const c = await joinRoom('Arrival')
    try {
      expect(decodeGesture(await c.take(gesturePacket), 3)).toEqual(wave)
      const release = { ...wave, releaseAfter: 5 }
      a.socket.send(encodeGesture(release))
      for (const peer of [b, c]) expect(decodeGesture(await peer.take(gesturePacket), 3)).toEqual(release)
      a.socket.send(encodeGesture(undefined))
      expect(decodeGesture(await c.take(gesturePacket), 3)).toBeUndefined()
    } finally { c.socket.close() }
  } finally {
    a.socket.close()
    b.socket.close()
  }
})

test('spray buttons and camera direction reach peers and late joiners independently of pose', async () => {
  const a = await joinRoom('Sprayer'), b = await joinRoom('Observer')
  try {
    const spray = sprayCode(3, -Math.PI / 2)
    a.socket.send(encodeClientMotion({ ...motion, spray, seatedPose: 'bench' }))
    const update = decodeServerMotion(await b.take(S_MOTION))
    expect(update.spray).toBe(spray)
    expect(update.angle).toBe(motion.angle)
    expect(update.seatedPose).toBe('bench')
    const c = await joinRoom('Arrival')
    try {
      expect(c.state.players.find(p => p.id === a.state.selfId)?.spray).toBe(spray)
      a.socket.send(encodeClientMotion(motion))
      expect(decodeServerMotion(await c.take(S_MOTION)).spray).toBeUndefined()
    } finally { c.socket.close() }
  } finally {
    a.socket.close()
    b.socket.close()
  }
})

test('only the peer receives the contact and neither socket receives flight updates', async () => {
  const player = await joinRoom('Player'), peer = await joinRoom('Spectator')
  try {
    const local = createLocalBalls(), remote = createLocalBalls()
    local.receive(await player.take(ballPacket))
    remote.receive(await peer.take(ballPacket))
    const [x, z] = ballStarts[0]
    player.socket.send(encodeClientMotion({ ...motion, x: sceneToProtocol(x), y: sceneToProtocol(z - 1), moving: true }))
    player.socket.send(local.update(.02, [x, .08, z - 1])!)
    remote.receive(await peer.take(ballPacket))
    remote.update(.02)
    expect(remote.balls[0].position).toEqual(local.balls[0].position)
    await Bun.sleep(200)
    expect(player.hasBall()).toBe(false)
    expect(peer.hasBall()).toBe(false)
    const late = await joinRoom('Late')
    try {
      const view = createLocalBalls()
      view.receive(await late.take(ballPacket))
      expect(view.balls[0].position[1]).toBeGreaterThan(ballRadius)
    } finally {
      late.socket.close()
    }
  } finally {
    player.socket.close()
    peer.socket.close()
  }
})

test('an airborne ball resumes after the last player disconnects and the server restarts', async () => {
  const guest = await joinRoom('Volley')
  const view = createLocalBalls()
  view.receive(await guest.take(ballPacket))
  const [x, z] = ballStarts[1]
  guest.socket.send(encodeClientMotion({ ...motion, x: sceneToProtocol(x), y: sceneToProtocol(z - 1), moving: true }))
  guest.socket.send(view.update(.02, [x, .08, z - 1])!)
  await Bun.sleep(200)
  const closed = new Promise<void>(resolve => guest.socket.onclose = () => resolve())
  guest.socket.close()
  await closed
  await stop()
  const db = new Database(join(storage, 'beach-balls.sqlite'), { readonly: true })
  const saved = db.query<{ z: number }, []>('SELECT z FROM balls WHERE id = 1').get()!
  db.close()
  expect(saved.z).toBeGreaterThan(z)
  await start()
  const returning = await joinRoom('Volley')
  try {
    const restored = createLocalBalls()
    restored.receive(await returning.take(ballPacket))
    const ball = restored.balls[1]
    expect(ball.position[2]).toBe(saved.z)
    expect(ball.position[1]).toBeGreaterThan(ballRadius)
    restored.update(.1)
    expect(ball.position[2]).toBeGreaterThan(saved.z)
    for (let i = 0; i < 300; i++) restored.update(.05)
    expect(ball.active).toBe(false)
  } finally {
    returning.socket.close()
  }
})

test('peers receive joins, changed outfits, motion, jump, seating, chat and departures', async () => {
  const a = await joinRoom('Alpha')
  const b = await joinRoom('Beta')
  try {
    expect(a.state.players).toHaveLength(0)
    expect(b.state.players[0].id).toBe(a.state.selfId)
    expect(decodeSpawn(await a.take(S_SPAWN)).id).toBe(b.state.selfId)
    expect(decodeNickname(await b.take(S_NICKNAME)).nickname).toBe('Alpha')
    expect(decodeNickname(await a.take(S_NICKNAME)).nickname).toBe('Beta')
    b.socket.send(encodeClientChat(C_NICKNAME, 'Bee'))
    expect(decodeNickname(await a.take(S_NICKNAME)).nickname).toBe('Bee')
    const style = { ...streetLooks[7].style, skinColorIndex: 1 }
    b.socket.send(encodeClientMotion({ ...motion, style, idleClipIndex: 19 }))
    const danced = decodeServerMotion(await a.take(S_MOTION))
    expect(danced.style?.skinColorIndex).toBe(1)
    expect(danced.idleClipIndex).toBe(19)
    b.socket.send(encodeClientMotion({ ...motion, moving: true, x: 123, jumpTime: .25 }))
    const moved = decodeServerMotion(await a.take(S_MOTION))
    expect(moved.x).toBe(123)
    expect(moved.jumpTime).toBeCloseTo(.25, 1)
    expect(moved.style).toBeUndefined()
    b.socket.send(encodeClientMotion({ ...motion, seatedPose: 'chair' }))
    expect(decodeServerMotion(await a.take(S_MOTION)).seatedPose).toBe('chair')
    b.socket.send(encodeClientMotion({ ...motion, seatedPose: 'bench' }))
    expect(decodeServerMotion(await a.take(S_MOTION)).seatedPose).toBe('bench')
    b.socket.send(encodeClientChat(C_CHAT, '  Hey 🪩  '))
    for (const peer of [a, b]) {
      expect(decodeChatMessage(await peer.take(S_CHAT))).toEqual({ id: b.state.selfId, nickname: 'Bee', text: 'Hey 🪩' })
    }
    b.socket.close()
    expect(decodeLeave(await a.take(S_LEAVE))).toBe(b.state.selfId)
  } finally {
    a.socket.close()
    b.socket.close()
  }
})

test('SQLite retains chat and both independently shuffled sets across restarts', async () => {
  const first = await schedule()
  expect(playlist.durations).toContainEqual(first.current)
  expect(first.current.id).not.toBe(first.next.id)
  expect(playlist.durations).toContainEqual(first.openAir.current)
  expect(first.openAir.current.id).not.toBe(first.current.id)
  expect(first.openAir.current.id).not.toBe(first.openAir.next.id)
  expect(first.startedAt).toBeLessThanOrEqual(first.serverTime)
  const peer = await joinRoom('DJ')
  peer.socket.send(encodeClientChat(C_CHAT, 'Encore'))
  await peer.take(S_CHAT)
  peer.socket.close()
  await stop()
  await start()
  const second = await schedule()
  expect(second.startedAt).toBe(first.startedAt)
  expect(second.openAir).toEqual(first.openAir)
  expect(second.upcoming).toEqual(first.upcoming)
  expect(second.current).toEqual(first.current)
  const guest = await joinRoom('Guest')
  try {
    let found = false
    for (let i = 0; i < 2 && !found; i++) found = decodeChatMessage(await guest.take(S_CHAT_HISTORY)).text === 'Encore'
    expect(found).toBeTrue()
  } finally {
    guest.socket.close()
  }
})

test('only approved nicknames can join or replace an existing name', async () => {
  const peer = await joinRoom('Observer'), guest = connectGuest('Blocked')
  const reply = async () => (await guest.take(S_NICKNAME_RESULT)).getUint8(1)
  try {
    expect(await reply()).toBe(nicknameReply.flagged)
    expect(guest.inbox.some(packet => packet.getUint8(0) === S_ROOM_STATE)).toBeFalse()
    guest.socket.send(encodeClientChat(C_NICKNAME, 'Outage'))
    expect(await reply()).toBe(nicknameReply.unavailable)
    guest.socket.send(encodeClientChat(C_NICKNAME, 'Allowed'))
    expect(await reply()).toBe(nicknameReply.allowed)
    guest.socket.send(encodeClientMotion({ ...motion, style: streetLooks[7].style }))
    await guest.take(S_ROOM_STATE)
    expect(decodeNickname(await peer.take(S_NICKNAME)).nickname).toBe('Allowed')
    guest.socket.send(encodeClientChat(C_NICKNAME, 'Blocked'))
    expect(await reply()).toBe(nicknameReply.flagged)
    guest.socket.send(encodeClientChat(C_CHAT, 'Hello'))
    expect(decodeChatMessage(await peer.take(S_CHAT)).nickname).toBe('Allowed')
    expect(peer.inbox.some(packet => packet.getUint8(0) === S_NICKNAME)).toBeFalse()
  } finally {
    guest.socket.close()
    peer.socket.close()
  }
})

test('chat moderation is ordered, private to the sender on rejection, and excludes rejected history', async () => {
  const a = await joinRoom('Sender'), b = await joinRoom('Observer')
  try {
    const sent = ['Slow', 'One', 'Blocked', 'Two', 'Three', 'Four']
    for (const text of sent) a.socket.send(encodeClientChat(C_CHAT, text))
    a.socket.send(encodeClientMotion({ ...motion, moving: true, x: 123 }))
    await b.take(S_MOTION)
    expect(b.inbox.some(packet => packet.getUint8(0) === S_CHAT)).toBeFalse()
    for (const text of sent) expect(decodeChatMessage(await a.take(S_CHAT)).text).toBe(text)
    // Only the three most recent approved lines plus "Four" match the context rule.
    const visible = ['Slow', 'One', 'Two', 'Three']
    for (const text of visible) expect(decodeChatMessage(await b.take(S_CHAT)).text).toBe(text)
    for (const text of ['Outage', 'Incomplete', 'After']) b.socket.send(encodeClientChat(C_CHAT, text))
    for (const text of ['Outage', 'Incomplete', 'After']) expect(decodeChatMessage(await b.take(S_CHAT)).text).toBe(text)
    expect(decodeChatMessage(await a.take(S_CHAT)).text).toBe('After')
    const late = await joinRoom('Late')
    try {
      await late.take(S_NICKNAME_RESULT)
      b.socket.send(encodeClientChat(C_CHAT, 'End'))
      expect(decodeChatMessage(await late.take(S_CHAT)).text).toBe('End')
      const history = late.inbox.filter(packet => packet.getUint8(0) === S_CHAT_HISTORY).map(decodeChatMessage)
      expect(history.slice(-5).map(message => message.text)).toEqual([...visible, 'After'])
      expect(history.some(message => ['Blocked', 'Four', 'Outage', 'Incomplete'].includes(message.text))).toBeFalse()
    } finally { late.socket.close() }
  } finally {
    a.socket.close()
    b.socket.close()
  }
})

test('moderation retries nicknames and chat in order, without duplicate or unapproved delivery', async () => {
  const peer = await joinRoom('Observer')
  const start = Date.now()
  const guest = await joinRoom('RetryGuest')
  try {
    expect(Date.now() - start).toBeGreaterThanOrEqual(100)
    expect(decodeNickname(await peer.take(S_NICKNAME)).nickname).toBe('RetryGuest')
    const sent = ['RetryChat', 'RetryBlocked', 'Exhausted', 'Quota', 'Unauthorized', 'Delivered']
    for (const text of sent) guest.socket.send(encodeClientChat(C_CHAT, text))
    for (const text of sent) expect(decodeChatMessage(await guest.take(S_CHAT, 3000)).text).toBe(text)
    for (const text of ['RetryChat', 'Delivered']) expect(decodeChatMessage(await peer.take(S_CHAT)).text).toBe(text)
    const db = new Database(join(storage, 'chat/history.sqlite'), { readonly: true })
    try {
      expect(db.query("SELECT text FROM messages WHERE nickname = 'RetryGuest' ORDER BY sequence").all())
        .toEqual([{ text: 'RetryChat' }, { text: 'Delivered' }])
    } finally { db.close() }
  } finally {
    guest.socket.close()
    peer.socket.close()
  }
})

test('admin skips are authorized per socket, broadcast immediately and blacklisted across stages and restarts', async () => {
  const password = 'Test party 🔑'
  const first = await schedule()
  const next = encodeNextVideo(first.current.id)
  await stop()
  const path = join(storage, 'berghain-playback/state.sqlite')
  const db = new Database(path)
  // Make the hall's current video the prefetched next set on the other stage.
  db.query("UPDATE playback SET state = json_set(state, '$.openAir.next', json(?))").run(JSON.stringify(first.current))
  db.close()
  await start(password)
  const a = await joinRoom('Host'), b = await joinRoom('Guest')
  const reply = async (client: typeof a) => (await client.take(S_ADMIN)).getUint8(1)
  try {
    expect(await reply(a)).toBe(adminReply.locked)
    expect(await reply(b)).toBe(adminReply.locked)
    a.socket.send(encodeAdminLogin('wrong'))
    expect(await reply(a)).toBe(adminReply.denied)
    a.socket.send(next)
    expect(await reply(a)).toBe(adminReply.locked)
    a.socket.send(encodeAdminLogin(password))
    expect(await reply(a)).toBe(adminReply.ready)
    b.socket.send(next)
    expect(await reply(b)).toBe(adminReply.locked)
    expect((await schedule()).current).toEqual(first.current)
    a.socket.send(encodeNextVideo(first.next.id))
    expect(await reply(a)).toBe(adminReply.changed)
    expect(decodePlayback(await a.take(S_PLAYBACK))?.current).toEqual(first.current)

    a.socket.send(next)
    expect(await reply(a)).toBe(adminReply.advanced)
    const hall = decodePlayback(await a.take(S_PLAYBACK))!
    expect(decodePlayback(await b.take(S_PLAYBACK))).toEqual(hall)
    expect(hall.current).toEqual(first.next)
    expect(hall.next.id).toBe(first.upcoming[1])
    expect(hall.startedAt + 60_000).toBeGreaterThanOrEqual(first.serverTime)
    expect(hall.startedAt + 60_000).toBeLessThanOrEqual(hall.serverTime)
    expect(hall.openAir.current).toEqual(first.openAir.current)
    expect(hall.openAir.startedAt).toBe(first.openAir.startedAt)
    expect(hall.openAir.upcoming).not.toContain(first.current.id)

    a.socket.send(encodeClientMotion({ ...motion, y: sceneToProtocol(25) }))
    a.socket.send(encodeNextVideo(hall.openAir.current.id))
    expect(await reply(a)).toBe(adminReply.advanced)
    const yard = decodePlayback(await b.take(S_PLAYBACK))!
    expect(yard.openAir.current).toEqual(hall.openAir.next)
    expect(yard.openAir.startedAt + 60_000).toBeGreaterThanOrEqual(hall.serverTime)
    expect(yard.openAir.startedAt + 60_000).toBeLessThanOrEqual(yard.serverTime)
    expect(yard.current).toEqual(hall.current)
    expect(yard.startedAt).toBe(hall.startedAt)
    expect(yard.upcoming).not.toContain(first.openAir.current.id)
  } finally {
    a.socket.close()
    b.socket.close()
  }
  const saved = await schedule()
  await stop()
  const persisted = new Database(path)
  const blocked = persisted.query('SELECT video_id FROM video_blacklist ORDER BY video_id').values().flat()
  expect(blocked).toEqual([first.current.id, first.openAir.current.id].sort())
  const row = persisted.query<{ state: string }, []>('SELECT state FROM playback').get()!
  const queues = JSON.parse(row.state)
  for (const q of [queues, queues.openAir]) {
    expect(blocked).not.toContain(q.next.id)
    expect(q.remaining.some((id: string) => blocked.includes(id))).toBeFalse()
  }
  persisted.close()
  await start()
  const guest = await joinRoom('New guest')
  try {
    expect(await reply(guest)).toBe(adminReply.ready)
    const restored = await schedule()
    expect(restored.current).toEqual(saved.current)
    expect(restored.startedAt).toBe(saved.startedAt)
    expect(restored.openAir).toEqual(saved.openAir)
    guest.socket.send(encodeNextVideo(saved.current.id))
    expect(await reply(guest)).toBe(adminReply.advanced)
    expect(decodePlayback(await guest.take(S_PLAYBACK))?.current).toEqual(saved.next)
  } finally {
    guest.socket.close()
  }
})

test('fresh shuffles read the blacklist and stop when no eligible videos remain', async () => {
  await stop()
  const db = new Database(join(storage, 'berghain-playback/state.sqlite'))
  const last = playlist.durations[0]
  db.transaction(() => {
    db.exec('DELETE FROM playback; DELETE FROM video_blacklist')
    const block = db.query('INSERT INTO video_blacklist VALUES (?, ?)')
    for (const { id } of playlist.durations.slice(1)) block.run(id, Date.now())
  })()
  await start()
  try {
    const final = await schedule()
    for (const stage of [final, final.openAir]) {
      expect(stage.current).toEqual(last)
      expect(stage.upcoming).toEqual([last.id])
      expect(stage.alternatives).toEqual([last])
    }
    const guest = await joinRoom('Host')
    try {
      guest.socket.send(encodeNextVideo(last.id))
      expect(decodePlayback(await guest.take(S_PLAYBACK))).toBeNull()
      expect(await schedule()).toBeNull()
    } finally {
      guest.socket.close()
    }
  } finally {
    db.exec('DELETE FROM video_blacklist; DELETE FROM playback')
    db.close()
  }
})

test('a guest can move outside and nearby pushes reach current and arriving guests', async () => {
  const a = await joinRoom('Walker'), b = await joinRoom('Observer')
  try {
    a.socket.send(encodeDoorPush(1, -.8)) // Too far from the entrance.
    a.socket.send(encodeClientMotion({ ...motion, x: sceneToProtocol(hall.door[0]), y: sceneToProtocol(.6) }))
    a.socket.send(encodeDoorPush(0, -.52))
    const expected = { index: 0, angle: -.52 }
    expect(decodeDoorPush(await b.take(doorPacket))).toEqual(expected)
    const c = await joinRoom('New')
    try {
      expect(decodeDoorPush(await c.take(doorPacket))).toEqual(expected)
    } finally {
      c.socket.close()
    }
    a.socket.send(encodeClientMotion({ ...motion, x: sceneToProtocol(30), y: sceneToProtocol(42) }))
    expect(decodeServerMotion(await b.take(S_MOTION)).y).toBe(sceneToProtocol(.6))
    expect(decodeServerMotion(await b.take(S_MOTION)).y).toBe(sceneToProtocol(42))
  } finally {
    a.socket.close()
    b.socket.close()
  }
})

test('peers receive negative swim heights and the server enforces the offshore limit on a diagonal', async () => {
  const guest = await joinRoom('Swimmer')
  const observer = await joinRoom('Observer')
  try {
    const [x, z] = limitToIsland(150, islandZ + 150)
    const swim = (offset: number) => {
      guest.socket.send(encodeClientMotion({
        ...motion, x: sceneToProtocol(x + offset), y: sceneToProtocol(z + offset),
        height: sceneToProtocol(seaLevel - wadingDepth + characterSoleHeight), moving: true, idleClipIndex: 0
      }))
    }
    swim(0)
    const received = decodeServerMotion(await observer.take(S_MOTION))
    expect(received.height).toBe(sceneToProtocol(seaLevel - wadingDepth + characterSoleHeight))
    expect(received.moving).toBeTrue()
    const closed = new Promise<number>(resolve => {
      guest.socket.onclose = event => resolve(event.code)
    })
    swim(.1)
    expect(await closed).toBe(1008)
  } finally {
    guest.socket.close()
    observer.socket.close()
  }
})

test('rejects unknown origins, incompatible clients and movement beyond the world bounds', async () => {
  expect((await fetch(new URL('/ws', url), { headers: { origin: 'null' } })).status).toBe(403)
  expect((await fetch(new URL('/ws?protocol=0', url))).status).toBe(426)
  const guest = await joinRoom('Guest')
  const code = new Promise<number>(resolve => {
    guest.socket.onclose = event => resolve(event.code)
  })
  guest.socket.send(encodeClientMotion({ ...motion, y: sceneToProtocol(120 + swimLimit) }))
  expect(await code).toBe(1008)
})

test('avatar presets and chat limits agree with the wire format', () => {
  for (const look of streetLooks) validatePlayerStyle(look.style)
  const gear = normalizePlayerStyle({
    ...streetLooks[0].style,
    ageIndex: characterAgeIndex.parent,
    accessoryIndex: accessories.Backpack | accessories.WalkingDog
  })
  expect(gear.ageIndex).toBe(characterAgeIndex.adult)
  expect(gear.accessoryIndex).toBe(accessories.Backpack)
  const legacy = { ...streetLooks[0].style, ageIndex: characterAgeIndex.teen }
  expect(normalizePlayerStyle(legacy).ageIndex).toBe(characterAgeIndex.adult)
  expect(() => encodeClientChat(C_NICKNAME, '<bad>')).toThrow()
  expect(() => encodeClientChat(C_CHAT, 'x'.repeat(121))).toThrow()
  expect(() => encodeClientChat(C_CHAT, 'a\nb')).toThrow()
})

test('all dance clips decode to complete joint frames', async () => {
  for (let i = 1; i <= danceFormat.clipCount; i++) {
    const bytes = await readBinaryResponse(new Response(Bun.file('public' + danceFormat.path(i))))
    const frameBytes = danceFormat.frameSize * Int16Array.BYTES_PER_ELEMENT
    expect(bytes.byteLength % frameBytes).toBe(0)
    expect(bytes.byteLength).toBeGreaterThan(frameBytes)
  }
})

test('the same crowd fits the room on each client and steps reach the stage', () => {
  const crowd = createCrowd()
  expect(crowd.length).toBe(144)
  expect(crowd.map(p => p.position)).toEqual(createCrowd().map(p => p.position))
  for (const actor of crowd) {
    const [x, , z] = actor.position
    expect(inside(x, z)).toBeTrue()
    expect(actor.crowdDancer).toBeTrue()
    expect(floorAt(x, z)).toBe(0)
  }
  expect(seats).toHaveLength(10)
  let height = 0
  for (let z = stageFront + 2; z >= stageFront - .4; z -= .1) {
    const floor = floorAt(0, z, .19)
    expect(floor - height).toBeLessThanOrEqual(.2)
    height = floor
  }
  expect(height).toBe(stageTop)
})

test('the maximum zoom orbit stops at the stage backdrop and releases when turned away', () => {
  expect(inside(0, screen.z - 1)).toBeFalse()
  expect(inside(0, screen.z + 1)).toBeTrue()
  for (const x of [-10, 0, 10]) {
    const target: [number, number, number] = [x, 1.32, spawnZ]
    for (const pitch of [0, .35, .63]) {
      const dz = -Math.cos(pitch)
      const reach = orbitDistance(target, 0, Math.sin(pitch), dz, 45)
      const eyeZ = spawnZ + dz * reach
      expect(eyeZ).toBeCloseTo(screen.z + .3, 5)
    }
    expect(orbitDistance(target, 0, 0, 1, 45)).toBe(45)
    expect(orbitDistance(target, 0, 0, -1, 5)).toBe(5)
  }
})

test('a speaker can hide the player without pulling the camera in', () => {
  const x = hall.width * .42, z = -hall.depth * .19
  const target: [number, number, number] = [x, 1.32, z - 2]
  expect(floorAt(x, z)).toBeGreaterThan(target[1])
  expect(orbitDistance(target, 0, 0, 1, 5)).toBe(5)
  const insideSpeaker = orbitDistance(target, 0, 0, 1, 2)
  expect(insideSpeaker).toBeLessThan(2)
  expect(floorAt(x, target[2] + insideSpeaker, .1)).toBe(0)
})

test('dancers entering view only build missing poses until the sample or animation changes', () => {
  const [first, second] = createCrowd()
  const clip = createDancerClip(), live = createDancerBatch()
  const animation = new Int16Array(1)
  const active: DancerBatch[] = []
  function prepare(time = 1, dance = animation) {
    const built: number[] = []
    active.length = 0
    clip.prepare(time, dance, actor => built.push(actor.seed), live, active)
    return built
  }
  clip.actors.push(first)
  expect(prepare()).toEqual([first.seed])
  const original = active[0]
  clip.actors[0] = second
  expect(prepare()).toEqual([second.seed])
  expect(active).toHaveLength(1)
  expect(active[0]).not.toBe(original)
  clip.actors.push(first)
  expect(prepare()).toEqual([])
  expect(active).toHaveLength(2)
  expect(active[0]).toBe(original)
  expect(prepare(1, new Int16Array(1))).toEqual([second.seed, first.seed])
  expect(active).toHaveLength(1)
  expect(prepare(2)).toEqual([second.seed, first.seed])
  expect(prepare(2)).toEqual([])
  const revision = live.revision
  live.begin()
  live.begin()
  expect(live.revision).toBe(revision + 2)
})

test('the entrance bisects the facade and the indoor bars mirror each other', () => {
  expect(hall.door).toEqual([0, 0])
  const center = (hall.width + hall.doorWidth) / 4
  expect(barCenters).toEqual([-center, center])
  for (let i = 0; i < 5; i++) expect(seats[i][0]).toBeCloseTo(-seats[9 - i][0])
  for (const tile of barTiles.slice(0, 24)) {
    expect(barTiles.slice(24).some(other => other.y === tile.y && other.x === -tile.x)).toBeTrue()
  }
})

test('four staggered shelves on each bar leave the gaps between drinks clear', () => {
  for (const [side, center] of barCenters.entries()) {
    const tiles = barTiles.slice(side * 24, (side + 1) * 24)
    const heights = new Set(tiles.map(tile => tile.y))
    expect(heights.size).toBe(4)
    for (const [row, y] of [...heights].entries()) {
      const shelf = tiles.filter(tile => tile.y === y)
      expect(shelf).toHaveLength(6)
      const x = (shelf[2].x + shelf[3].x) / 2
      expect(Math.abs(x) > Math.abs(center)).toBe(row % 2 === 0)
      expect(pickDrink([x, y, -6], [0, 0, 1], [center, 0, -4])).toBeUndefined()
    }
  }
})

test('both indoor bars offer all 24 drinks up close and across the hall', () => {
  expect(staffForBars()).toHaveLength(3)
  expect(barTiles).toHaveLength(48)
  for (const [i, tile] of barTiles.entries()) {
    const eye: [number, number, number] = [tile.x, tile.y, tileZ - 6]
    expect(pickDrink(eye, [0, 0, 1], [tile.x, 0, -4])).toBe(drinks[i % 24])
    expect(pickDrink([0, 1.5, -24], [tile.x, tile.y - 1.5, tileZ + 24], [0, 0, -20])).toBe(drinks[i % 24])
    expect(pickDrink(eye, [0, 0, -1], [tile.x, 0, -4])).toBeUndefined()
    expect(pickDrink([tile.x, .2, -3.3], [0, tile.y - .2, tileZ + 3.3], [tile.x, 0, -4])).toBeUndefined()
  }
})

test('nudges reach peers, rejoining guests and only the client requesting a repair', async () => {
  const a = await joinRoom('Mover'), b = await joinRoom('Observer')
  const actors = partyDancers(), others = partyDancers()
  const mover = createSharedCrowd(actors), observer = createSharedCrowd(others)
  try {
    mover.receive(await a.take(crowdSnapshot))
    observer.receive(await b.take(crowdSnapshot))
    await b.take(ballPacket)
    for (const index of [0, indoorDancerCount, actors.length - 1]) {
      const [x, y, z] = actors[index].position
      a.socket.send(encodeClientMotion({ ...motion, x: sceneToProtocol(x), y: sceneToProtocol(z + .59), height: sceneToProtocol(y) }))
      mover.set(index, x + .04, z - .04)
      a.socket.send(encodeNudges(actors, new Set([index])))
      observer.receive(await b.take(crowdPacket))
      expect(others[index].position).toEqual(actors[index].position)
    }
    const late = await joinRoom('Rejoining')
    try {
      const snapshot = await late.take(crowdSnapshot)
      expect(snapshot.byteLength).toBe(1 + 3 * 18)
      const guests = partyDancers()
      createSharedCrowd(guests).receive(snapshot)
      expect(crowdHash(guests)).toBe(crowdHash(actors))
    } finally {
      late.socket.close()
    }
    observer.set(3, 0, -30)
    expect(crowdHash(others)).not.toBe(crowdHash(actors))
    b.socket.send(new Uint8Array([repairRequest, crowdBit | 4]))
    observer.receive(await b.take(crowdSnapshot))
    expect(crowdHash(others)).toBe(crowdHash(actors))
    expect((await b.take(ballRepair)).getUint8(1)).toBe(4)
    // A remote attempt to move the first dancer is corrected at its source.
    mover.set(0, 0, -10)
    a.socket.send(encodeNudges(actors, new Set([0])))
    mover.receive(await a.take(crowdPacket))
    expect(actors[0].position).toEqual(others[0].position)
  } finally {
    a.socket.close()
    b.socket.close()
  }
})

for (const first of [0, indoorDancerCount]) {
  const area = first ? 'outdoor' : 'indoor'
  test(area + ' dancers yield immediately before the nudge reaches other sessions', () => {
    const dancers = partyDancers(), actor = dancers[first]
    const other = partyDancers()[first]
    expect(other.position).toEqual(actor.position)
    const [x, y, z] = actor.position
    let index = -1
    const contact = crowdContact(dancers, i => {
      index = i
    })
    createPlayerMotion([x, y + 2, z + .59], contact).move(.016, 0, -5)
    expect(index).toBe(-1)
    const player: [number, number, number] = [x, y, z + .59]
    createPlayerMotion(player, contact).move(.016, 0, -5)
    expect(player[0] - x).toBeCloseTo(x - actor.position[0], 6)
    expect(Math.hypot(player[0] - actor.position[0], player[2] - actor.position[2])).toBeGreaterThanOrEqual(.572)
    expect(index).toBe(first)
    expect(actor.position[0]).not.toBe(x)
    expect(other.position).toEqual([x, y, z])
    expect(partyDancers()[first].position).toEqual([x, y, z])
  })
}

test('one guest owns the tree swing until they get off or disconnect', async () => {
  const a = await joinRoom('Alpha')
  const b = await joinRoom('Beta')
  const ride = encodeClientMotion({
    ...motion,
    idleClipIndex: 0,
    seatedPose: 'swing',
    x: sceneToProtocol(swing.x),
    y: sceneToProtocol(swing.z),
    height: sceneToProtocol(swing.pivot - swing.length)
  })
  try {
    a.socket.send(ride)
    expect(decodeServerMotion(await b.take(S_MOTION)).seatedPose).toBe('swing')
    const second = anchors[1]
    b.socket.send(encodeClientMotion({
      ...motion, idleClipIndex: 0, seatedPose: 'swing',
      x: sceneToProtocol(second.x), y: sceneToProtocol(second.z), height: sceneToProtocol(second.pivot - second.length)
    }))
    expect(decodeServerMotion(await a.take(S_MOTION)).seatedPose).toBe('swing')
    b.socket.send(ride)
    expect(decodeServerMotion(await a.take(S_MOTION)).seatedPose).toBeUndefined()
    const c = await joinRoom('Gamma')
    try {
      expect(c.state.players.filter(p => p.seatedPose === 'swing').map(p => p.id)).toEqual([a.state.selfId])
      a.socket.send(encodeClientMotion(motion))
      expect(decodeServerMotion(await b.take(S_MOTION)).seatedPose).toBeUndefined()
      b.socket.send(ride)
      expect(decodeServerMotion(await a.take(S_MOTION)).seatedPose).toBe('swing')
      b.socket.close()
      expect(decodeLeave(await a.take(S_LEAVE))).toBe(b.state.selfId)
      await c.take(S_MOTION)
      await c.take(S_MOTION)
      a.socket.send(ride)
      expect(decodeServerMotion(await c.take(S_MOTION)).seatedPose).toBe('swing')
    } finally {
      c.socket.close()
    }
  } finally {
    a.socket.close()
    b.socket.close()
  }
})

test('the first guest to sit on the Buddha keeps the lap until they leave', async () => {
  const a = await joinRoom('Alpha')
  const b = await joinRoom('Beta')
  const [x, y, z] = buddha.seat.position
  const sit = encodeClientMotion({
    ...motion, seatedPose: 'bench', idleClipIndex: 0,
    x: sceneToProtocol(x), height: sceneToProtocol(y), y: sceneToProtocol(z)
  })
  try {
    a.socket.send(sit)
    b.socket.send(sit)
    const atB = decodeServerMotion(await b.take(S_MOTION))
    const atA = decodeServerMotion(await a.take(S_MOTION))
    const [winner, loser, seated, standing] = atB.seatedPose ? [a, b, atB, atA] : [b, a, atA, atB]
    expect(seated.seatedPose).toBe('bench')
    expect(standing.seatedPose).toBeUndefined()
    expect([standing.x, standing.y]).toEqual([sceneToProtocol(buddha.beside.x), sceneToProtocol(buddha.beside.z)])
    winner.socket.send(encodeClientMotion(motion))
    expect(decodeServerMotion(await loser.take(S_MOTION)).seatedPose).toBeUndefined()
    loser.socket.send(sit)
    expect(decodeServerMotion(await winner.take(S_MOTION)).seatedPose).toBe('bench')
  } finally {
    a.socket.close()
    b.socket.close()
  }
})

test('cubicle doors, exclusive seating and water starts reach other guests', async () => {
  const a = await joinRoom('Alpha'), b = await joinRoom('Beta')
  const stall = stalls[1], tap = taps[2]
  const [x, height, z] = stall.seat
  const sit = encodeClientMotion({
    ...motion,
    idleClipIndex: 0,
    seatedPose: 'chair',
    x: sceneToProtocol(x),
    height: sceneToProtocol(height),
    y: sceneToProtocol(z)
  })
  try {
    a.socket.send(new Uint8Array([waterPacket, 0])) // Too far from this fixture.
    a.socket.send(encodeClientMotion({ ...motion, x: sceneToProtocol(x), y: sceneToProtocol(stall.room.door[1]) }))
    a.socket.send(encodeDoorPush(stall.index + 2, .92))
    await b.take(S_MOTION)
    let door
    do door = decodeDoorPush(await b.take(doorPacket))
    while (door.index < 2) // The club entrance may still be closing from an earlier guest.
    expect(door).toEqual({ index: stall.index + 2, angle: .92 })
    a.socket.send(sit)
    expect(decodeServerMotion(await b.take(S_MOTION)).seatedPose).toBe('chair')
    b.socket.send(sit)
    const denied = decodeServerMotion(await a.take(S_MOTION))
    expect(denied.seatedPose).toBeUndefined()
    expect(denied.y).toBe(sceneToProtocol(stall.beside.z))
    a.socket.send(new Uint8Array([waterPacket, stall.index]))
    const flush = await b.take(waterPacket)
    expect([flush.getUint8(1), flush.getUint16(2)]).toEqual([stall.index, a.state.selfId])
    a.socket.send(encodeClientMotion({ ...motion, x: sceneToProtocol(tap.beside.x), y: sceneToProtocol(tap.beside.z) }))
    expect(decodeServerMotion(await b.take(S_MOTION)).seatedPose).toBeUndefined()
    a.socket.send(new Uint8Array([waterPacket, tap.index]))
    expect((await b.take(waterPacket)).getUint8(1)).toBe(tap.index)
    b.socket.send(sit)
    expect(decodeServerMotion(await a.take(S_MOTION)).seatedPose).toBe('chair')
  } finally {
    a.socket.close()
    b.socket.close()
  }
})

test('photo tickets follow the same visitor across different Cloudflare edges behind Caddy', async () => {
  const visitor = '192.0.2.10'
  const headers = (edge: string, client = visitor) => ({ 'x-forwarded-for': edge, 'cf-connecting-ip': client })
  const guest = connectGuest('Gallery', headers('172.64.10.1'))
  try {
    await guest.take(S_ROOM_STATE)
    guest.socket.send(new Uint8Array([C_PHOTO_TICKET]))
    const ticket = new TextDecoder().decode(new Uint8Array((await guest.take(S_PHOTO_TICKET)).buffer, 1))
    function upload(edge: string, client?: string) {
      return fetch(new URL('/api/photos', url), {
        method: 'POST',
        headers: { ...headers(edge, client), 'x-photo-ticket': ticket, 'x-photo-key': 'a'.repeat(64), 'content-type': 'image/webp' },
        body: new Uint8Array([0])
      })
    }
    expect((await upload('172.64.10.1', '192.0.2.11')).status).toBe(403)
    expect((await upload('172.64.10.1, 203.0.113.1')).status).toBe(403)
    // The matching client gets through ticket validation to image decoding.
    expect((await upload('2606:4700::1234')).status).toBe(415)
    expect((await upload('2606:4700::1234')).status).toBe(403)
  } finally {
    guest.socket.close()
  }
})

test('photos require a live ticket and moderation, persist and can only be removed by owner or authenticated admin', async () => {
  const guest = await joinRoom('Photographer'), peer = await joinRoom('Visitor')
  const owner = 'a'.repeat(64), other = 'b'.repeat(64)
  const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
  const image = (width: number) => new Bun.Image(pixel).resize(width, 450).webp().bytes()
  const full = await image(800)
  const endpoint = () => new URL('/api/photos', url)
  async function ticket(client: typeof guest) {
    client.socket.send(new Uint8Array([C_PHOTO_TICKET]))
    return new TextDecoder().decode(new Uint8Array((await client.take(S_PHOTO_TICKET)).buffer, 1))
  }
  function publish(value: string, key = owner, body = full) {
    return fetch(endpoint(), {
      method: 'POST', headers: { 'content-type': 'image/webp', 'x-photo-ticket': value, 'x-photo-key': key }, body: new Uint8Array(body)
    })
  }
  function remove(id: string, key: string, value = '') {
    return fetch(new URL(photoUrl(id), url), { method: 'DELETE', headers: { 'x-photo-key': key, 'x-photo-ticket': value } })
  }
  const list = async () => (await fetch(endpoint())).json()
  async function change() {
    return JSON.parse(new TextDecoder().decode(new Uint8Array((await peer.take(S_PHOTO_CHANGE)).buffer, 1)))
  }
  expect((await publish('invalid')).status).toBe(403)
  expect((await publish(await ticket(guest), 'short key')).status).toBe(403)
  const ticketForPeer = await ticket(peer)
  expect((await fetch(endpoint(), {
    method: 'POST', headers: { 'x-photo-ticket': ticketForPeer, 'x-photo-key': other, 'content-type': 'image/jpeg' }, body: new Uint8Array(full)
  })).status).toBe(415)
  expect((await fetch(endpoint(), {
    method: 'POST', headers: { 'x-photo-ticket': await ticket(guest), 'x-photo-key': owner, origin: 'https://other.invalid' }, body: new Uint8Array(full)
  })).status).toBe(403)
  const disconnected = await joinRoom('Gone')
  const expired = await ticket(disconnected)
  disconnected.socket.close()
  await guest.take(S_LEAVE)
  expect((await publish(expired)).status).toBe(403)
  expect((await publish(await ticket(guest), owner, full.slice(0, 32))).status).toBe(415)
  expect((await publish(await ticket(guest), owner, await image(8193))).status).toBe(415)
  expect((await publish(await ticket(guest), owner, await image(801))).status).toBe(422)
  expect((await publish(await ticket(guest), owner, await image(802))).status).toBe(503)
  expect(await list()).toEqual([])
  const stale = await ticket(guest)
  const nonce = await ticket(guest)
  expect((await publish(stale)).status).toBe(403)
  const saved = await publish(nonce)
  expect(saved.ok).toBeTrue()
  const photo = await saved.json() as Photo
  expect(await change()).toEqual({ added: photo })
  expect((await publish(nonce, other)).status).toBe(403)
  expect(await (await publish(await ticket(guest))).json()).toEqual(photo)
  expect(await list()).toEqual([{ id: photo.id, sequence: 1 }])
  for (const thumbnail of [false, true]) {
    const response = await fetch(new URL(photoUrl(photo.id, thumbnail), url))
    expect(response.headers.get('cache-control')).toBe('no-cache')
    expect(await new Bun.Image(await response.bytes()).metadata()).toEqual({
      width: thumbnail ? 480 : 800, height: thumbnail ? 270 : 450, format: 'webp'
    })
  }
  expect((await remove(photo.id, other, await ticket(peer))).status).toBe(403)
  expect((await remove(photo.id, owner)).status).toBe(204)
  expect(await change()).toEqual({ removed: photo.id })
  for (const thumb of [false, true]) expect((await fetch(new URL(photoUrl(photo.id, thumb), url))).status).toBe(404)
  const remaining = await (await publish(await ticket(guest), other)).json() as Photo
  guest.socket.close()
  peer.socket.close()
  await stop()
  await start('photos password')
  const admin = await joinRoom('Photo admin')
  try {
    expect(await list()).toEqual([remaining])
    expect((await fetch(new URL(photoUrl(remaining.id), url))).status).toBe(200)
    await admin.take(S_ADMIN)
    admin.socket.send(encodeAdminLogin('photos password'))
    expect((await admin.take(S_ADMIN)).getUint8(2)).toBe(1)
    expect((await remove(remaining.id, '', await ticket(admin))).status).toBe(204)
    expect(await list()).toEqual([])
    for (let i = 0; i < 5; i++) expect((await publish(await ticket(admin), String(i).repeat(64))).ok).toBeTrue()
    const page = await list() as Photo[]
    expect(page).toHaveLength(5)
    expect(await (await fetch(new URL('/api/photos?before=' + page[2].sequence, url))).json()).toEqual(page.slice(3))
    const another = await joinRoom('Returning')
    expect((await publish(await ticket(another))).status).toBe(429)
    another.socket.close()
  } finally {
    admin.socket.close()
    await stop()
    await start()
  }
})
