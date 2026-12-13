import { Database } from 'bun:sqlite'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type { ClubPlayback, StagePlayback } from '../src/club-playback.ts'
import playlist from './berghain-playlist.json'
import { cacheDirectory } from './local-paths.ts'

type Queue = Pick<ClubPlayback, 'current' | 'next' | 'startedAt'> & { remaining: string[] }
type Schedules = Queue & { openAir: Queue }
const durations = new Map(playlist.durations.map(({ id, duration }) => [id, duration]))
let database: Database | undefined
let pending: Promise<Schedules> | undefined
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

function advance(saved: Queue | undefined, now: number, avoid?: string): Queue {
  if (!saved) {
    const first = takeTrack(shuffled(avoid))
    const second = takeTrack(first.remaining, first.track.id)
    return { current: first.track, next: second.track, startedAt: now, remaining: second.remaining }
  }
  let queue = saved
  while (now >= queue.startedAt + queue.current.duration * 1000) {
    const startedAt = queue.startedAt + queue.current.duration * 1000
    const { track: next, remaining } = takeTrack(queue.remaining, queue.next.id)
    queue = { current: queue.next, next, startedAt, remaining }
  }
  return queue
}

async function updateQueue(): Promise<Schedules> {
  const db = database ??= openDatabase()
  const stored = db.query<{ state: string }, []>('SELECT state FROM playback WHERE id = 1').get()
  const saved = stored ? JSON.parse(stored.state) as Queue & { openAir?: Queue } : undefined
  const now = Date.now()
  // Add the second shuffle to existing installations without restarting the current set.
  const indoor = advance(saved, now)
  const openAir = advance(saved?.openAir, now, indoor.current.id)
  const queue = { ...indoor, openAir }
  if (indoor !== saved || openAir !== saved?.openAir) {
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
    const end = (stage: Queue) => stage.startedAt + stage.current.duration * 1000
    boundary = setTimeout(advancePlayback, Math.max(0, Math.min(end(queue), end(queue.openAir)) - Date.now()))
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

function stagePlayback({ current, next, startedAt, remaining }: Queue): StagePlayback {
  const upcoming = [next.id, ...remaining.filter(id => durations.has(id)).slice(0, 4)]
  const alternatives = upcoming.map(id => ({ id, duration: durations.get(id)! }))
  return { current, next, startedAt, upcoming, alternatives }
}

export async function berghainPlaybackResponse(request: Request) {
  const receivedAt = Date.now()
  if (request.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET' } })
  let queue: Schedules
  try {
    queue = await playbackQueue()
  } catch (error) {
    console.error('[berghain] Playback schedule failed, serving from cache', error)
    const stored = database?.query<{ state: string }, []>('SELECT state FROM playback WHERE id = 1').get()
    if (!stored) return Response.json({ error: 'Playback schedule unavailable' }, { status: 502 })
    queue = JSON.parse(stored.state)
  }
  return Response.json(
    {
      serverTime: Date.now(),
      receivedAt,
      ...stagePlayback(queue),
      openAir: stagePlayback(queue.openAir ?? queue)
    } satisfies ClubPlayback,
    { headers: { 'Cache-Control': 'no-store' } }
  )
}
