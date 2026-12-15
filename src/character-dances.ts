import { readBinaryResponse } from './binary-response.ts'
import { danceFormat, danceFps, dancePositionScale } from './dance-assets.ts'
import { mix } from './math.ts'
import type { Vec3 } from './types.ts'

const { clipCount, frameSize } = danceFormat
const frameBytes = frameSize * Int16Array.BYTES_PER_ELEMENT
const sharedClips: (WeakRef<Int16Array> | undefined)[] = new Array(clipCount + 1)
const downloads = new Map<number, { controller: AbortController; clip: Promise<Int16Array>; users: number }>()

async function downloadClip(index: number, signal: AbortSignal, priority: RequestPriority) {
  // The first deployment cached HTML at the unversioned request URLs.
  const path = danceFormat.path(index) + '?party=1'
  const request = import.meta.env.DEV ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : signal
  const response = await fetch(path, { signal: request, cache: 'no-cache', priority })
  if (!response.ok) throw new Error(`Dance clip download failed for ${path}: ${response.status}`)
  const data = await readBinaryResponse(response)
  if (data.byteLength < frameBytes * 2 || data.byteLength % frameBytes) {
    throw new Error(`Invalid dance clip ${path}: ${data.byteLength} bytes for ${frameBytes}-byte frames`)
  }
  signal.throwIfAborted()
  const clip = new Int16Array(data.buffer, data.byteOffset, data.byteLength / 2)
  sharedClips[index] = new WeakRef(clip)
  return clip
}

async function loadSharedClip(index: number, signal: AbortSignal, priority: RequestPriority) {
  signal.throwIfAborted()
  let download = downloads.get(index)
  if (!download) {
    const controller = new AbortController()
    const clip = downloadClip(index, controller.signal, priority).finally(() => {
      if (downloads.get(index)?.controller === controller) downloads.delete(index)
    })
    downloads.set(index, download = { controller, clip, users: 0 })
  }
  const request = download
  request.users++
  // Closing one renderer leaves the download alive for the other renderer.
  const cancel = () => {
    if (--request.users || downloads.get(index) !== request) return
    downloads.delete(index)
    request.controller.abort()
  }
  signal.addEventListener('abort', cancel, { once: true })
  try {
    const clip = await request.clip
    signal.throwIfAborted()
    return clip
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}

export function outdoorCrowdDance(seed: number, seconds: number) {
  const interval = 18 + seed % 13
  const phase = (seed % 31) / 31
  return 1 + (seed + Math.floor(seconds / interval + phase)) % 4
}

export function createCharacterDances(signal: AbortSignal) {
  const clips: (Int16Array | undefined)[] = new Array(clipCount + 1)
  const pending = new Map<number, Promise<void>>()
  const retryAfter: number[] = []
  let firstClip: Int16Array | undefined

  function keep(index: number, clip: Int16Array) {
    clips[index] = clip
    firstClip ??= clip
  }

  function load(index: number, priority: RequestPriority = 'auto') {
    if (signal.aborted || clips[index]) return
    const current = pending.get(index)
    if (current) return current
    const existing = sharedClips[index]?.deref()
    if (existing) {
      keep(index, existing)
      return
    }
    if (performance.now() < (retryAfter[index] ?? 0)) return
    const load = loadSharedClip(index, signal, priority).then(clip => {
      if (!signal.aborted) keep(index, clip)
    }).catch(error => {
      retryAfter[index] = performance.now() + 5000
      if (!signal.aborted) console.error('[dance]', error)
    }).finally(() => {
      pending.delete(index)
    })
    pending.set(index, load)
    return load
  }

  return {
    clips,
    get idle() {
      return pending.size === 0
    },
    get firstClip() {
      return firstClip
    },
    load,
    async loadWithRetry(index: number) {
      await load(index)
      if (clips[index] || signal.aborted) return
      const delay = Math.ceil((retryAfter[index] ?? 0) - performance.now())
      if (delay > 0) {
        await new Promise<void>(resolve => {
          const finish = () => {
            clearTimeout(timer)
            signal.removeEventListener('abort', finish)
            resolve()
          }
          const timer = setTimeout(finish, delay)
          signal.addEventListener('abort', finish, { once: true })
        })
      }
      await load(index)
    }
  }
}

export function sampleDancePose(clip: Int16Array, time: number, pose: Vec3[]) {
  const frames = clip.length / frameSize
  const frame = time * danceFps % frames
  const current = Math.floor(frame)
  const weight = frame - current
  let from = current * frameSize
  let to = (current + 1) % frames * frameSize
  for (let i = 0; i < frameSize / 3; i++) {
    const point = pose[i] ??= [0, 0, 0]
    for (let axis = 0; axis < 3; axis++) point[axis] = mix(clip[from++], clip[to++], weight) / dancePositionScale
  }
  return pose
}
