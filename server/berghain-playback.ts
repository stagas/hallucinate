import { Database } from 'bun:sqlite'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type { ClubPlayback, PlaybackSchedule, StagePlayback } from '../src/club-playback.ts'
import playlist from './berghain-playlist.json'
import { cacheDirectory } from './local-paths.ts'

type Queue = Pick<ClubPlayback, 'current' | 'next' | 'startedAt'> & { remaining: string[] }
type Schedules = Queue & { openAir: Queue }
type Skip = { outdoor: boolean; videoId: string }
const durations = new Map(playlist.durations.map(({ id, duration }) => [id, duration]))
let update: ReturnType<typeof openDatabase> | undefined
let boundary: ReturnType<typeof setTimeout> | undefined

function openDatabase() {
  const directory = join(cacheDirectory, 'berghain-playback')
  mkdirSync(directory, { recursive: true })
  const db = new Database(join(directory, 'state.sqlite'))
  db.exec(`
    CREATE TABLE IF NOT EXISTS playback (id INTEGER PRIMARY KEY CHECK (id = 1), state TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS video_blacklist (video_id TEXT PRIMARY KEY, blacklisted_at INTEGER NOT NULL);
  `)
  return db.transaction((skip?: Skip) => updateQueue(db, skip))
}

function shuffled(available: Set<string>, previous?: string) {
  const tracks = [...available]
  for (let i = tracks.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[tracks[i], tracks[j]] = [tracks[j], tracks[i]]
  }
  if (tracks.length > 1 && tracks[0] === previous) [tracks[0], tracks[1]] = [tracks[1], tracks[0]]
  return tracks
}

function takeTrack(available: Set<string>, remaining: string[], previous?: string) {
  // Replacing a blacklisted next set at a shuffle boundary can expose the current one.
  const eligible = remaining[0] === previous ? remaining.slice(1) : remaining
  const [id, ...queued] = eligible.length ? eligible : shuffled(available, previous)
  return { track: { id, duration: durations.get(id)! }, remaining: queued }
}

// Both the prefetched next set and the rest of each saved shuffle must be eligible.
function filterQueue(queue: Queue, available: Set<string>): Queue {
  const remaining = queue.remaining.filter(id => available.has(id))
  if (!available.has(queue.next.id)) {
    const replacement = takeTrack(available, remaining, queue.current.id)
    return { ...queue, next: replacement.track, remaining: replacement.remaining }
  }
  return remaining.length === queue.remaining.length ? queue : { ...queue, remaining }
}

function nextTrack(queue: Queue, startedAt: number, available: Set<string>): Queue {
  const { track: next, remaining } = takeTrack(available, queue.remaining, queue.next.id)
  return { current: queue.next, next, startedAt, remaining }
}

function advance(saved: Queue | undefined, now: number, available: Set<string>, avoid?: string): Queue {
  if (!saved) {
    const first = takeTrack(available, [], avoid)
    const second = takeTrack(available, first.remaining, first.track.id)
    return { current: first.track, next: second.track, startedAt: now, remaining: second.remaining }
  }
  let queue = filterQueue(saved, available)
  while (now >= queue.startedAt + queue.current.duration * 1000) {
    queue = nextTrack(queue, queue.startedAt + queue.current.duration * 1000, available)
  }
  return queue
}

function updateQueue(db: Database, skip?: Skip) {
  const available = new Set(durations.keys())
  for (const row of db.query<{ video_id: string }, []>('SELECT video_id FROM video_blacklist').all()) available.delete(row.video_id)
  if (!available.size) return { queue: null, skipped: false }
  const stored = db.query<{ state: string }, []>('SELECT state FROM playback WHERE id = 1').get()
  const saved = stored ? JSON.parse(stored.state) as Queue & { openAir?: Queue } : undefined
  const now = Date.now()
  let indoor = advance(saved, now, available)
  let openAir = advance(saved?.openAir, now, available, indoor.current.id)

  // A stale click must never blacklist the following set. Save the exclusion and
  // both repaired queues in the same transaction before notifying the room.
  const skipped = !!skip && skip.videoId === (skip.outdoor ? openAir : indoor).current.id
  if (skipped) {
    db.query('INSERT OR IGNORE INTO video_blacklist (video_id, blacklisted_at) VALUES (?, ?)').run(skip.videoId, now)
    available.delete(skip.videoId)
    if (!available.size) {
      db.exec('DELETE FROM playback')
      return { queue: null, skipped }
    }
    indoor = filterQueue(indoor, available)
    openAir = filterQueue(openAir, available)
    // Start an admin-selected set at 1:00 on the shared clock, including for late arrivals.
    const startedAt = now - 60_000
    if (skip.outdoor) openAir = nextTrack(openAir, startedAt, available)
    else indoor = nextTrack(indoor, startedAt, available)
  }
  const queue = { ...indoor, openAir }
  if (indoor !== saved || openAir !== saved?.openAir) {
    db.query('INSERT OR REPLACE INTO playback (id, state) VALUES (1, ?)').run(JSON.stringify(queue))
  }
  return { queue, skipped }
}

function playbackQueue(skip?: Skip) {
  const transact = update ??= openDatabase()
  const result = transact(skip)
  clearTimeout(boundary)
  if (result.queue) {
    const end = (stage: Queue) => stage.startedAt + stage.current.duration * 1000
    boundary = setTimeout(advancePlayback, Math.max(0, Math.min(end(result.queue), end(result.queue.openAir)) - Date.now()))
    boundary.unref()
  }
  return result
}

function advancePlayback() {
  try {
    playbackQueue()
  } catch (error) {
    console.error('[berghain] Playback scheduler failed', error)
    boundary = setTimeout(advancePlayback, 5000)
    boundary.unref()
  }
}

advancePlayback()

function stagePlayback({ current, next, startedAt, remaining }: Queue): StagePlayback {
  const upcoming = [next.id, ...remaining.slice(0, 4)]
  const alternatives = upcoming.map(id => ({ id, duration: durations.get(id)! }))
  return { current, next, startedAt, upcoming, alternatives }
}

function snapshot(queue: Schedules | null, receivedAt?: number): PlaybackSchedule {
  if (!queue) return null
  return { serverTime: Date.now(), receivedAt, ...stagePlayback(queue), openAir: stagePlayback(queue.openAir) }
}

export function nextVideo(outdoor: boolean, videoId: string) {
  const { queue, skipped } = playbackQueue({ outdoor, videoId })
  return { schedule: snapshot(queue), skipped }
}

export function berghainPlaybackResponse(request: Request) {
  const receivedAt = Date.now()
  if (request.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET' } })
  try {
    return Response.json(snapshot(playbackQueue().queue, receivedAt), { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    console.error('[berghain] Playback schedule failed', error)
    return Response.json({ error: 'Playback schedule unavailable' }, { status: 502 })
  }
}
