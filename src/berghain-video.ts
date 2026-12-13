import { doorX, hall } from './berghain.ts'
import { setProjectedVideoInput } from './camera-input.ts'
import { berghainPlaybackRoute, type ClubPlayback } from './club-playback.ts'
import { createHudMusicButton } from './dom-elements.ts'
import { smoothstep } from './math.ts'
import type { Point, Vec3 } from './types.ts'
import { indoors } from './venue.ts'

const fadeInMs = 3000
const volumeUpdateMs = 40
export const videoScreenClass = 'pointer-events-none fixed top-0 left-0 z-0 h-[360px] w-[640px] origin-top-left overflow-hidden bg-black'
export const hiddenVideoClip = 'inset(100%)'

export function clipVideoScreen(top: number[], right: number[], bottom: number[]) {
  let polygon: Point[] = [[0, 0], [1, 0], [1, 1], [0, 1]]
  // Clip in screen UVs before perspective division, including across the near plane.
  for (let axis = 0; axis < 3; axis++) {
    for (let sign = -1; sign <= 1; sign += 2) {
      const origin = top[3] + sign * top[axis]
      const dx = right[3] + sign * right[axis] - origin, dy = bottom[3] + sign * bottom[axis] - origin
      if (origin >= 0 && origin + dx >= 0 && origin + dy >= 0 && origin + dx + dy >= 0) continue
      const clipped: Point[] = []
      let a = polygon[polygon.length - 1]
      let da = origin + dx * a[0] + dy * a[1]
      for (let i = 0; i < polygon.length; i++) {
        const b = polygon[i]
        const db = origin + dx * b[0] + dy * b[1]
        if ((da < 0) !== (db < 0)) {
          const t = da / (da - db)
          clipped.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])])
        }
        if (db >= 0) clipped.push(b)
        a = b
        da = db
      }
      polygon = clipped
      if (polygon.length < 3) return []
    }
  }
  return polygon
}

function videoCorner(matrix: Float32Array, [x, y, z]: Vec3) {
  const clip = [0, 0, 0, 0]
  for (let i = 0; i < 4; i++) clip[i] = matrix[i] * x + matrix[i + 4] * y + matrix[i + 8] * z + matrix[i + 12]
  return clip
}

function videoColumn(x: number, y: number, w: number, left: number, top: number, width: number, height: number) {
  return `${x * width / 2 + w * (left + width / 2)},${-y * height / 2 + w * (top + height / 2)},0,${w}`
}

export function projectVideoScreen(matrix: Float32Array, corners: [Vec3, Vec3, Vec3, Vec3], readRect: () => DOMRectReadOnly) {
  const top = videoCorner(matrix, corners[3]), right = videoCorner(matrix, corners[2]), bottom = videoCorner(matrix, corners[0])
  const visible = clipVideoScreen(top, right, bottom)
  if (!visible.length) return
  const { left, top: offsetTop, width, height } = readRect()
  const x = videoColumn((right[0] - top[0]) / 640, (right[1] - top[1]) / 640, (right[3] - top[3]) / 640, left, offsetTop, width, height)
  const y = videoColumn((bottom[0] - top[0]) / 360, (bottom[1] - top[1]) / 360, (bottom[3] - top[3]) / 360, left, offsetTop, width, height)
  const origin = videoColumn(top[0], top[1], top[3], left, offsetTop, width, height)
  let clip = 'polygon('
  for (let i = 0; i < visible.length; i++) {
    const [u, v] = visible[i]
    clip += `${i ? ',' : ''}${u * 100}% ${v * 100}%`
  }
  clip += ')'
  const transform = `matrix3d(${x},${y},0,0,1,0,${origin})`
  return { clip, transform }
}

type TrackRequest = { videoId: string; startSeconds: number }
type Player = {
  playVideo(): void
  getCurrentTime(): number
  seekTo(seconds: number, allowSeekAhead: boolean): void
  cueVideoById(track: TrackRequest): void
  loadVideoById(track: TrackRequest): void
  getIframe(): HTMLIFrameElement
  pauseVideo(): void
  mute(): void
  unMute(): void
  setVolume(volume: number): void
  destroy(): void
}
type PlayerOptions = {
  playerVars: Record<string, string | number>
  events: {
    onReady: (event: { target: Player }) => void
    onStateChange: (event: { data: number }) => void
    onAutoplayBlocked: () => void
    onError: (event: { data: number }) => void
  }
}
type YouTube = { Player: new(element: HTMLElement, options: PlayerOptions) => Player; loading?: number }
type YouTubeWindow = Window & { YT?: YouTube; onYouTubeIframeAPIReady?: () => void }
let api: Promise<YouTube> | undefined

export function youtubeApi() {
  const host = window as YouTubeWindow
  api ??= new Promise<YouTube>((resolve, reject) => {
    if (host.YT?.Player) {
      resolve(host.YT)
      return
    }
    const script = document.createElement('script')
    const widgetId = 'www-widgetapi-script'
    const cleanup = () => {
      clearTimeout(timeout)
      delete host.onYouTubeIframeAPIReady
      document.removeEventListener('error', widgetFailed, true)
      script.onerror = null
      script.remove()
    }
    const fail = (message: string) => {
      cleanup()
      document.getElementById(widgetId)?.remove()
      // YouTube's bootstrap only inserts the player script when this flag is clear.
      if (host.YT) host.YT.loading = 0
      reject(new Error(message))
    }
    function widgetFailed(event: Event) {
      if (event.target instanceof HTMLScriptElement && event.target.id === widgetId) {
        fail('YouTube IFrame API player script failed to load')
      }
    }
    const ready = () => {
      const youtube = host.YT
      if (!youtube?.Player) return false
      cleanup()
      resolve(youtube)
      return true
    }
    const timeout = setTimeout(() => {
      if (!ready()) fail('YouTube IFrame API timed out')
    }, 45_000)
    host.onYouTubeIframeAPIReady = ready
    script.src = 'https://www.youtube.com/iframe_api'
    script.onerror = () => fail('YouTube IFrame API bootstrap failed to load')
    document.addEventListener('error', widgetFailed, true)
    document.head.append(script)
  }).catch(error => {
    api = undefined
    throw error
  })
  return api
}

const venue = { id: 'berghain', name: 'Berghain', route: berghainPlaybackRoute }

export function createClubVideo(canvas: HTMLCanvasElement, lifetime: AbortSignal) {
  const wall = document.createElement('div')
  wall.id = `${venue.id}-video-wall`
  wall.className = videoScreenClass
  let projected = false
  let lastClip = '',
    lastTransform = ''
  // Keep the iframe mounted and laid out while the screen is out of view.
  const hide = () => {
    if (!projected) return
    projected = false
    lastClip = ''
    wall.style.clipPath = hiddenVideoClip
    setProjectedVideoInput(canvas, wall, false)
  }
  wall.style.clipPath = hiddenVideoClip
  const mount = document.createElement('div')
  const readCanvasRect = () => canvas.getBoundingClientRect()
  wall.append(mount)
  canvas.before(wall)
  const button = createHudMusicButton()
  button.id = `${venue.id}-music-toggle`
  let player: Player | undefined, ready = false, inside = false, nearby = false, loading = false
  const rejectedEmbeds = new Set<string>()
  let blocked = false, muted = false, loaded = '', playing = false, failed = '', volume = -1
  let inputRetry = false, nativePlay = false, unavailable = false
  let stall: ReturnType<typeof setTimeout> | undefined
  let loudness = 0, gain = 0, silenced: boolean | undefined
  let fadeStartedAt: number | undefined, lastVolumeAt: number | undefined
  let volumeTimer: ReturnType<typeof setTimeout> | undefined
  let schedule: ClubPlayback | undefined, offset = 0
  let timer: ReturnType<typeof setTimeout> | undefined, boundary: ReturnType<typeof setTimeout> | undefined
  let request: AbortController | undefined

  const text = () => {
    const label = unavailable ? 'Retry music' : nativePlay ? 'Continue without sound' : muted ? 'Unmute music' : blocked ? 'Play music' : 'Mute music'
    if (button.title !== label) {
      button.title = label
      button.setAttribute('aria-label', label)
    }
    button.toggleAttribute('data-silent', unavailable || blocked || muted)
    button.toggleAttribute('data-retry', unavailable)
    button.toggleAttribute('data-native', nativePlay)
    button.setAttribute('aria-pressed', String(muted))
  }

  function showNativePlay(show: boolean) {
    if (nativePlay === show) return
    hide()
    nativePlay = show
    // Safari can require the gesture inside the YouTube frame itself.
    wall.className = show
      ? 'fixed top-1/2 left-1/2 z-60 aspect-video w-[min(36rem,92dvw,100dvh)] -translate-x-1/2 -translate-y-1/2 overflow-hidden bg-black'
      : videoScreenClass
    wall.style.clipPath = show ? '' : hiddenVideoClip
    wall.style.transform = lastTransform = ''
  }

  function silence(forceMute = false) {
    if (volumeTimer !== undefined) {
      clearTimeout(volumeTimer)
      volumeTimer = undefined
    }
    gain = 0
    fadeStartedAt = lastVolumeAt = undefined
    if (!ready || !player) return
    if (forceMute || !silenced) {
      silenced = true
      player.mute()
    }
    if (volume !== 0) player.setVolume(volume = 0)
  }

  function unmute() {
    if (silenced && !muted && player) {
      silenced = false
      player.setVolume(0)
      player.unMute()
      // YouTube can restore its previous volume on unmute.
      player.setVolume(volume = 0)
    }
  }

  function updateVolume() {
    volumeTimer = undefined
    if (!player || !ready || !nearby || !playing || blocked || muted || loudness <= 0) return
    const now = performance.now()
    unmute()
    fadeStartedAt ??= now
    const previous = lastVolumeAt ?? now
    lastVolumeAt = now
    gain += (loudness - gain) * (1 - Math.exp(-(now - previous) / 450))
    if (Math.abs(loudness - gain) < 0.05) gain = loudness
    // Use elapsed time so slow rendering cannot stretch the fade.
    const elapsed = now - fadeStartedAt
    const wasFading = previous - fadeStartedAt < fadeInMs
    const fade = smoothstep(0, fadeInMs, elapsed) ** 3
    const nextVolume = Math.round(wasFading ? Math.min(loudness, Math.max(volume, gain * fade)) : gain)
    if (wasFading && elapsed >= fadeInMs && gain > loudness) gain = loudness
    if (nextVolume !== volume) player.setVolume(volume = nextVolume)
    if (elapsed < fadeInMs || gain !== loudness) volumeTimer = setTimeout(updateVolume, volumeUpdateMs)
    else lastVolumeAt = undefined
  }

  function scheduledTrack(now = performance.now() + offset) {
    if (!schedule) return
    const end = schedule.startedAt + schedule.current.duration * 1000
    const track = now < end ? schedule.current : schedule.next
    const at = now < end ? schedule.startedAt : end
    const seconds = (now - at) / 1000
    if (seconds < track.duration) return { track, at, seconds: Math.max(0, seconds) }
  }

  function sync(retry?: 'gesture' | 'sound') {
    if (!nearby || unavailable) return
    const scheduled = scheduledTrack()
    if (!ready || !player) {
      if (scheduled && !loading) load()
      return
    }
    if (!scheduled) {
      if (loaded) {
        silence()
        player.pauseVideo()
      }
      loaded = ''
      playing = false
      inputRetry = false
      showNativePlay(false)
      return
    }
    let { track, seconds } = scheduled
    const { at } = scheduled
    if (rejectedEmbeds.has(track.id)) {
      const next = schedule?.alternatives?.find(candidate => !rejectedEmbeds.has(candidate.id)) ?? schedule?.next
      if (!next || rejectedEmbeds.has(next.id)) {
        unavailable = true
        text()
        return
      }
      track = next
      seconds %= next.duration
    }
    const key = `${track.id}:${at}`
    if (key === failed || (key === loaded && !retry)) return
    loaded = key
    playing = false
    if (retry) blocked = false
    if (!blocked) inputRetry = !!retry
    silence()
    if (retry === 'sound' && Math.round(loudness) > 0) {
      unmute()
    }
    const cue = { videoId: track.id, startSeconds: seconds }
    clearTimeout(stall)
    if (!blocked) {
      // Some embeds never send an error or start playing. Offer a manual retry.
      stall = setTimeout(() => {
        if (!playing && !blocked && loaded === key) {
          unavailable = true
          text()
        }
      }, 18000)
      player.loadVideoById(cue)
    } else player.cueVideoById(cue)
  }

  function syncAtBoundary() {
    sync()
    const scheduled = scheduledTrack()
    if (scheduled) boundary = setTimeout(syncAtBoundary, (scheduled.track.duration - scheduled.seconds) * 1000 + 20)
  }

  function stopRefresh() {
    clearTimeout(timer)
    clearTimeout(boundary)
    request?.abort()
  }

  function refresh() {
    const route = venue.route
    const controller = request = new AbortController()
    const sent = performance.now()
    void Promise.resolve().then(() => fetch(route, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(18_000)]) })).then(
      async response => {
        const received = performance.now()
        if (!response.ok) throw new Error(`${venue.name} queue: ${response.status}`)
        const data: ClubPlayback = await response.json()
        if (controller.signal.aborted) return
        // Queue preparation can take seconds, so exclude it from the round-trip estimate.
        const transit = Math.max(0, received - sent - (data.serverTime - (data.receivedAt ?? data.serverTime)))
        offset = data.serverTime + transit / 2 - received
        if (schedule && schedule.startedAt !== data.startedAt) {
          rejectedEmbeds.clear()
          unavailable = false
          failed = ''
        }
        schedule = data
        clearTimeout(boundary)
        syncAtBoundary()
        text()
        const remaining = data.startedAt + data.current.duration * 1000 - performance.now() - offset
        timer = setTimeout(refresh, Math.min(15_000, Math.max(1000, remaining + 250)))
      }
    ).catch(error => {
      if (controller.signal.aborted) return
      console.error(`[${venue.id}] Playback schedule request failed`, error)
      sync()
      text()
      timer = setTimeout(refresh, 5000)
    })
  }

  function load() {
    loading = true
    text()
    void youtubeApi().then(YT => {
      if (lifetime.aborted) return
      player = new YT.Player(mount, {
        playerVars: { origin: location.origin, enablejsapi: 1, autoplay: 0, controls: 1, playsinline: 1, rel: 0 },
        events: {
          onReady({ target }) {
            if (lifetime.aborted) return
            ready = true
            loading = false
            const frame = target.getIframe()
            frame.style.width = frame.style.height = '100%'
            frame.tabIndex = -1
            frame.title = `${venue.name} video wall`
            frame.allow = 'autoplay; encrypted-media; picture-in-picture'
            silence()
            sync()
            text()
          },
          onStateChange({ data }) {
            if (data === 1) {
              if (!nearby || !loaded) player?.pauseVideo()
              else {
                clearTimeout(stall)
                unavailable = false
                playing = true
                blocked = false
                inputRetry = false
                showNativePlay(false)
                sync()
                if (volumeTimer === undefined) updateVolume()
              }
            } else if (data === 2 && playing && nearby && loaded) {
              playing = false
              blocked = true
              silence()
            } else if (data === 0) {
              playing = false
              silence()
              sync()
            }
            text()
          },
          onAutoplayBlocked() {
            if (!nearby || !loaded || playing) return
            blocked = true
            if (inputRetry) {
              silence()
              showNativePlay(loudness > 0)
            }
            text()
          },
          onError({ data }) {
            const videoId = loaded.split(':')[0]
            const message = `[${venue.id}] YouTube player error ${data} for ${videoId || 'unknown video'}`
            const skipEmbed = [5, 100, 101, 150].includes(data)
            clearTimeout(stall)
            // These venues can keep running even when one video cannot be embedded.
            if (skipEmbed) console.warn(message)
            else console.error(message)
            if (loaded) {
              failed = loaded
              playing = false
              showNativePlay(false)
              silence()
              if (skipEmbed) {
                unavailable = false
                rejectedEmbeds.add(videoId)
                sync()
              } else unavailable = true
            }
            text()
          }
        }
      })
    }).catch(error => {
      console.error(`[${venue.id}]`, error)
      loading = false
      unavailable = true
      text()
    })
  }

  function playOnInput(event: Event) {
    // An in-flight load already has a scheduled start; a gesture must not interrupt it.
    if (!event.isTrusted || muted || !blocked || inputRetry || nativePlay) return
    if (event.composedPath().includes(button)) return
    sync('gesture')
    text()
  }

  // iOS Safari recognizes touchend as a media gesture. Let it handle touch before marking the retry.
  window.addEventListener('touchend', playOnInput, { capture: true, signal: lifetime })
  window.addEventListener('pointerup', event => {
    if (event.pointerType !== 'touch') playOnInput(event)
  }, { capture: true, signal: lifetime })
  window.addEventListener('keydown', playOnInput, { capture: true, signal: lifetime })

  function toggleMusic() {
    if (unavailable) {
      unavailable = false
      rejectedEmbeds.clear()
      loaded = failed = ''
      muted = blocked = false
      sync('sound')
    } else if (nativePlay) {
      muted = true
      inputRetry = false
      showNativePlay(false)
      silence(true)
    } else if (!blocked && !muted) {
      muted = true
      silence(true)
    } else {
      muted = false
      if (blocked) sync('sound')
      else if (player && ready && playing && loudness > 0) {
        gain = loudness
        fadeStartedAt = performance.now() - fadeInMs
        unmute()
        player.setVolume(volume = Math.round(gain))
      }
    }
    text()
    canvas.focus({ preventScroll: true })
  }

  // The windows still follow the set beyond earshot. Only the player needs proximity.
  refresh()
  return {
    danceTime(stamp: number) {
      return scheduledTrack(stamp + offset)?.seconds ?? stamp * 0.001
    },
    playingNearby() {
      return playing && nearby && (inside || projected || !muted && loudness > 0)
    },
    mountControls(panel: HTMLElement) {
      button.onclick = toggleMusic
      panel.append(button)
      text()
    },
    update(near: boolean, inHall: boolean, level: number) {
      const levelChanged = loudness !== level
      loudness = level
      if (inHall !== inside) {
        inside = inHall
        if (projected) setProjectedVideoInput(canvas, wall, inside)
      }
      if (near !== nearby) {
        nearby = near
        if (nearby) {
          sync()
        } else {
          silence()
          if (ready && loaded) player?.pauseVideo()
          loaded = ''
          playing = blocked = false
          inputRetry = false
          showNativePlay(false)
          hide()
          text()
        }
      }
      if (!nearby || muted || loudness === 0) silence()
      else if (volumeTimer === undefined && (levelChanged || fadeStartedAt === undefined)) updateVolume()
      const prompt = blocked && inputRetry && loudness > 0 && !!loaded && loaded !== failed
      if (prompt !== nativePlay) {
        showNativePlay(prompt)
        text()
      }
      const hidden = !inside && !(loudness > 0 && (blocked || muted))
      if (button.hidden !== hidden) button.hidden = hidden
    },
    project(matrix: Float32Array, corners: [Vec3, Vec3, Vec3, Vec3]) {
      if (!playing || !nearby) {
        hide()
        return false
      }
      const projection = projectVideoScreen(matrix, corners, readCanvasRect)
      if (!projection) {
        hide()
        return false
      }
      const { clip, transform } = projection
      if (clip !== lastClip) wall.style.clipPath = lastClip = clip
      if (transform !== lastTransform) wall.style.transform = lastTransform = transform
      if (!projected) {
        projected = true
        setProjectedVideoInput(canvas, wall, inside)
      }
      return true
    },
    hide,
    close() {
      stopRefresh()
      clearTimeout(stall)
      clearTimeout(volumeTimer)
      hide()
      button.onclick = null
      player?.destroy()
      wall.remove()
      button.remove()
    }
  }
}

// Match the Berlin hall's wall leakage and doorway falloff at Party's listening level.
export function venueVolume([x, y, z]: Vec3, opening: number) {
  if (indoors(x, z)) return 80
  const wall = Math.hypot(Math.max(0, Math.abs(x) - hall.width / 2), Math.max(0, z, -z - hall.depth))
  const leak = 14 * (1 - smoothstep(15, 80, wall))
  if (z < 0 || y > 3) return leak
  const direct = 80 * (1 - smoothstep(2, 12, Math.hypot(x - doorX, z)))
  return leak + Math.max(0, direct - leak) * smoothstep(.035, .33, opening)
}
