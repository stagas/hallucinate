import { Database } from 'bun:sqlite'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type { ClubPlayback } from '../src/club-playback.ts'
import playlist from './berghain-playlist.json'
import { cacheDirectory } from './local-paths.ts'

type Queue = Pick<ClubPlayback, 'current' | 'next' | 'startedAt'> & { remaining: string[] }
const durations = new Map(playlist.durations.map(({ id, duration }) => [id, duration]))
let database: Database | undefined
let pending: Promise<Queue> | undefined
let boundary: ReturnType<typeof setTimeout> | undefined

function openDatabase() {
  const directory = join(cacheDirectory, 'berghain-playback')
  mkdirSync(directory, { recursive: true })
  const db = new Database(join(directory, 'state.sqlite'))
  db.exec('CREATE TABLE IF NOT EXISTS playback (id INTEGER PRIMARY KEY CHECK (id = 1), state TEXT NOT NULL)')
  return db
}

function shuffled(previous?: string) {
  const tracks = [...durations.keys()]
  for (let i = tracks.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[tracks[i], tracks[j]] = [tracks[j], tracks[i]]
  }
  if (tracks.length > 1 && tracks[0] === previous) [tracks[0], tracks[1]] = [tracks[1], tracks[0]]
  return tracks
}

function takeTrack(remaining: string[], previous?: string) {
  const eligible = remaining.filter(id => id !== previous && durations.has(id))
  const [id, ...queued] = eligible.length ? eligible : shuffled(previous)
  const duration = durations.get(id)
  if (duration === undefined || id === previous) throw new Error('No scheduled Berghain track with a known duration')
  return { track: { id, duration }, remaining: queued }
}

async function updateQueue(): Promise<Queue> {
  const db = database ??= openDatabase()
  const stored = db.query<{ state: string }, []>('SELECT state FROM playback WHERE id = 1').get()
  const saved = stored ? JSON.parse(stored.state) as Queue : undefined
  let queue: Queue

  if (saved) {
    queue = saved
    while (Date.now() >= queue.startedAt + queue.current.duration * 1000) {
      const startedAt = queue.startedAt + queue.current.duration * 1000
      const { track: next, remaining } = takeTrack(queue.remaining, queue.next.id)
      queue = { current: queue.next, next, startedAt, remaining }
    }
  } else {
    const first = takeTrack([])
    const second = takeTrack(first.remaining, first.track.id)
    queue = { current: first.track, next: second.track, startedAt: Date.now(), remaining: second.remaining }
  }

  if (!stored || queue !== saved) {
    const { changes } = db.query(`
      INSERT INTO playback (id, state) VALUES (1, ?)
      ON CONFLICT(id) DO UPDATE SET state = excluded.state WHERE playback.state = ?
    `).run(JSON.stringify(queue), stored?.state ?? null)
    if (!changes) return updateQueue()
  }
  return queue
}

function playbackQueue() {
  return pending ??= updateQueue().then(queue => {
    clearTimeout(boundary)
    boundary = setTimeout(advancePlayback, Math.max(0, queue.startedAt + queue.current.duration * 1000 - Date.now()))
    boundary.unref()
    return queue
  }).finally(() => {
    pending = undefined
  })
}

function advancePlayback() {
  void playbackQueue().catch(error => {
    console.error('[berghain] Playback scheduler failed', error)
    boundary = setTimeout(advancePlayback, 5000)
    boundary.unref()
  })
}

advancePlayback()

export async function berghainPlaybackResponse(request: Request) {
  const receivedAt = Date.now()
  if (request.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET' } })
  try {
    const { current, next, startedAt, remaining } = await playbackQueue()
    const upcoming = [next.id, ...remaining.filter(id => durations.has(id)).slice(0, 4)]
    const alternatives = upcoming.map(id => ({ id, duration: durations.get(id)! }))
    return Response.json({ serverTime: Date.now(), receivedAt, startedAt, current, next, upcoming, alternatives } satisfies ClubPlayback, {
      headers: { 'Cache-Control': 'no-store' }
    })
  } catch (error) {
    console.error('[berghain] Playback schedule failed, serving from cache', error)
    const db = database
    const stored = db?.query<{ state: string }, []>('SELECT state FROM playback WHERE id = 1').get()
    if (stored) {
      const { current, next, startedAt } = JSON.parse(stored.state) as Queue
      const upcoming = [next.id]
      return Response.json({ serverTime: Date.now(), receivedAt, startedAt, current, next, upcoming } satisfies ClubPlayback, {
        headers: { 'Cache-Control': 'no-store' }
      })
    }
    return Response.json({ error: 'Playback schedule unavailable' }, { status: 502 })
  }
}
