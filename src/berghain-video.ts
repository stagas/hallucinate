import { passes } from './render-passes.ts'
import { setProjectedVideoInput } from './camera-input.ts'
import { berghainPlaybackRoute, type PlaybackSchedule, type StagePlayback } from './club-playback.ts'
import { createHudMusicButton } from './dom-elements.ts'
import type { Point, Vec3 } from './types.ts'
import { indoors } from './venue.ts'

export const videoScreenClass =
  'pointer-events-none fixed top-0 left-0 z-0 h-[360px] w-[640px] origin-top-left overflow-hidden bg-black will-change-transform'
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

function insideViewport(p: number[]) {
  return Math.abs(p[0]) < p[3] && Math.abs(p[1]) < p[3]
}

export function projectVideoScreen(matrix: Float32Array, corners: [Vec3, Vec3, Vec3, Vec3], readRect: () => DOMRectReadOnly) {
  const top = videoCorner(matrix, corners[3]), right = videoCorner(matrix, corners[2]), bottom = videoCorner(matrix, corners[0])
  // The viewport already clips the four screen edges. Updating a CSS polygon
  // for those edges repaints the iframe as the camera moves. Only depth
  // clipping needs a mask, since the CSS projection discards clip-space Z.
  const mask = Math.abs(top[2]) > top[3] || Math.abs(right[2]) > right[3] || Math.abs(bottom[2]) > bottom[3]
    || Math.abs(right[2] + bottom[2] - top[2]) > right[3] + bottom[3] - top[3]
  let clip = ''
  if (mask || !(insideViewport(top) || insideViewport(right) || insideViewport(bottom))) {
    const visible = clipVideoScreen(top, right, bottom)
    if (!visible.length) return
    if (mask) {
      clip = 'polygon('
      for (let i = 0; i < visible.length; i++) {
        const [u, v] = visible[i]
        clip += `${i ? ',' : ''}${u * 100}% ${v * 100}%`
      }
      clip += ')'
    }
  }
  const { left, top: offsetTop, width, height } = readRect()
  const x = videoColumn((right[0] - top[0]) / 640, (right[1] - top[1]) / 640, (right[3] - top[3]) / 640, left, offsetTop, width, height)
  const y = videoColumn((bottom[0] - top[0]) / 360, (bottom[1] - top[1]) / 360, (bottom[3] - top[3]) / 360, left, offsetTop, width, height)
  const origin = videoColumn(top[0], top[1], top[3], left, offsetTop, width, height)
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

export function createClubVideo(canvas: HTMLCanvasElement, lifetime: AbortSignal, position?: Vec3) {
  const button = createHudMusicButton()
  button.id = `${venue.id}-music-toggle`
  let openAir = position ? outsideMusic(position) : true
  let entered = false, muted = false, suspended = false
  let schedule: PlaybackSchedule | undefined, offset = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let request: AbortController | undefined

  function trackAt(now: number, stage?: StagePlayback | null) {
    if (!stage) return
    const end = stage.startedAt + stage.current.duration * 1000
    const track = now < end ? stage.current : stage.next
    const at = now < end ? stage.startedAt : end
    const seconds = (now - at) / 1000
    if (seconds < track.duration) return { track, at, seconds: Math.max(0, seconds) }
  }

  function applySchedule(data: PlaybackSchedule) {
    schedule = data
    club.schedule(data ?? undefined)
    yard.schedule(data?.openAir)
    const untilEnd = (stage: StagePlayback) => stage.startedAt + stage.current.duration * 1000
    const remaining = data ? Math.min(untilEnd(data), untilEnd(data.openAir)) - performance.now() - offset : 15_000
    clearTimeout(timer)
    timer = setTimeout(refresh, Math.min(15_000, Math.max(1000, remaining + 250)))
  }

  function refresh() {
    clearTimeout(timer)
    request?.abort()
    const route = venue.route
    const controller = request = new AbortController()
    const sent = performance.now()
    void Promise.resolve().then(() => fetch(route, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(18_000)]) })).then(
      async response => {
        const received = performance.now()
        if (!response.ok) throw new Error(`${venue.name} queue: ${response.status}`)
        const data: PlaybackSchedule = await response.json()
        if (controller.signal.aborted) return
        if (!data) return applySchedule(null)
        // Queue preparation can take seconds, so exclude it from the round-trip estimate.
        const transit = Math.max(0, received - sent - (data.serverTime - (data.receivedAt ?? data.serverTime)))
        offset = data.serverTime + transit / 2 - received
        applySchedule(data)
      }
    ).catch(error => {
      if (controller.signal.aborted) return
      console.error(`[${venue.id}] Playback schedule request failed`, error)
      timer = setTimeout(refresh, 5000)
    })
  }

  // Both screens use the same fixed canvas. Keep fractional CSS pixels on
  // zoomed displays, without forcing a layout after each HUD change.
  let canvasRect: DOMRectReadOnly | undefined
  const readCanvasRect = () => canvasRect ??= canvas.getBoundingClientRect()
  function invalidateRect() {
    canvasRect = undefined
  }
  const resize = new ResizeObserver(invalidateRect)
  resize.observe(canvas)
  window.addEventListener('resize', invalidateRect, { signal: lifetime })
  lifetime.addEventListener('abort', () => resize.disconnect(), { once: true })

  function createStage(outdoor: boolean) {
    const wall = document.createElement('div')
    wall.id = outdoor ? 'open-air-video-wall' : 'berghain-video-wall'
    wall.className = videoScreenClass
    let projected = false
    const lastMatrix = new Float32Array(16)
    let lastClip = hiddenVideoClip, lastTransform = ''
    // Keep the iframe mounted and laid out while the screen is out of view.
    const hide = () => {
      if (!projected) return
      projected = false
      wall.style.clipPath = lastClip = hiddenVideoClip
      setProjectedVideoInput(canvas, wall, false)
    }
    wall.style.clipPath = hiddenVideoClip
    const mount = document.createElement('div')
    wall.append(mount)
    canvas.before(wall)
    let player: Player | undefined, ready = false, loading = false
    const rejectedEmbeds = new Set<string>()
    let blocked = false, loaded = '', playing = false, failed = ''
    let inputRetry = false, nativePlay = false, unavailable = false
    let stall: ReturnType<typeof setTimeout> | undefined
    let paused = false
    let boundary: ReturnType<typeof setTimeout> | undefined
    let schedule: StagePlayback | undefined
    const active = () => !suspended && outdoor === openAir
    let posterId = '', thumbnail: HTMLImageElement | undefined
    function preparePoster(id: string) {
      if (id === posterId) return
      posterId = id
      thumbnail = undefined
      if (!id) return
      const sizes = ['maxresdefault', 'sddefault', 'hqdefault']
      const image = new Image()
      image.crossOrigin = 'anonymous'
      image.onload = () => {
        if (id !== posterId) return
        if (image.naturalWidth <= 120) return next()
        thumbnail = image
      }
      image.onerror = next
      function next() {
        if (id === posterId && sizes.length && !lifetime.aborted) {
          image.src = 'https://i.ytimg.com/vi/' + encodeURIComponent(id) + '/' + sizes.shift() + '.jpg'
        }
      }
      next()
    }
    const scheduledTrack = () => trackAt(performance.now() + offset, schedule)

    const text = () => {
      if (!active()) return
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
      wall.style.clipPath = lastClip = show ? '' : hiddenVideoClip
      wall.style.transform = lastTransform = ''
    }

    function silence() {
      if (!ready || !player) return
      player.mute()
      player.setVolume(0)
    }

    function unmute() {
      if (!entered || !active() || !ready || !player || muted) return
      player.unMute()
      player.setVolume(100)
    }

    function sync(retry?: 'sound' | 'resume') {
      if (suspended || unavailable || (!entered && !active())) return
      const scheduled = scheduledTrack()
      if (!ready || !player) {
        preparePoster(scheduled?.track.id ?? '')
        if (scheduled && !loading) load()
        return
      }
      if (!scheduled) {
        preparePoster('')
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
        const stage = schedule
        const next = stage?.alternatives?.find(candidate => !rejectedEmbeds.has(candidate.id)) ?? stage?.next
        if (!next || rejectedEmbeds.has(next.id)) {
          unavailable = true
          text()
          return
        }
        track = next
        seconds %= next.duration
      }
      const key = `${track.id}:${at}`
      if (key === failed) return
      const reuse = key === loaded
      if (reuse && !retry) {
        // Keep the paused player near the shared clock during long visits.
        if (!active() && paused && Math.abs(player.getCurrentTime() - seconds) > 10) player.seekTo(seconds, true)
        return
      }
      paused = false
      loaded = key
      preparePoster(track.id)
      playing = false
      if (retry) blocked = false
      if (!blocked) inputRetry = retry === 'sound'
      silence()
      if (inputRetry) unmute()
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
        if (reuse) {
          if (Math.abs(player.getCurrentTime() - seconds) > 1) player.seekTo(seconds, true)
          player.playVideo()
        } else player.loadVideoById(cue)
      } else player.cueVideoById(cue)
    }

    function syncAtBoundary() {
      sync()
      const scheduled = scheduledTrack()
      if (scheduled) boundary = setTimeout(syncAtBoundary, (scheduled.track.duration - scheduled.seconds) * 1000 + 20)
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
              frame.title = 'hallucinate video wall'
              frame.allow = 'autoplay; encrypted-media; picture-in-picture'
              silence()
              sync()
              text()
            },
            onStateChange({ data }) {
              if (data === 1) {
                if (!active() || !loaded) {
                  clearTimeout(stall)
                  silence()
                  playing = false
                  player?.pauseVideo()
                } else {
                  clearTimeout(stall)
                  unavailable = false
                  playing = true
                  blocked = false
                  inputRetry = false
                  showNativePlay(false)
                  sync()
                  if (playing && !blocked && !muted) unmute()
                }
              } else if (data === 2 && !active()) {
                paused = true
              } else if (data === 2 && playing && loaded) {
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
              if (!active()) {
                clearTimeout(stall)
                return
              }
              if (!loaded || playing) return
              blocked = true
              if (inputRetry) {
                silence()
                showNativePlay(true)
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
      if (!entered || !blocked || inputRetry || nativePlay) return
      if (!active() || !event.isTrusted || muted || event.composedPath().includes(button)) return
      sync('sound')
      text()
    }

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
        silence()
      } else if (!blocked && !muted) {
        muted = true
        silence()
      } else {
        muted = false
        if (blocked) sync('sound')
        else if (playing) unmute()
      }
      text()
      canvas.focus({ preventScroll: true })
    }

    return {
      photo: () => ({ outdoor, thumbnail }),
      schedule(data?: StagePlayback) {
        if (schedule && (schedule.startedAt !== data?.startedAt || schedule.current.id !== data.current.id)) {
          rejectedEmbeds.clear()
          unavailable = false
          failed = ''
        }
        schedule = data
        clearTimeout(boundary)
        syncAtBoundary()
        text()
      },
      pause() {
        clearTimeout(stall)
        silence()
        playing = blocked = inputRetry = false
        if (ready && loaded) player?.pauseVideo()
        showNativePlay(false)
        if (!suspended) hide()
      },
      warm: () => sync(),
      playOnInput,
      enter() {
        if (playing) unmute()
        else if (blocked) sync('resume')
        text()
      },
      resume() {
        sync('resume')
        text()
      },
      toggleMusic,
      update() {
        const prompt = blocked && inputRetry && !!loaded && loaded !== failed
        if (prompt !== nativePlay) {
          showNativePlay(prompt)
          text()
        }
      },
      project(matrix: Float32Array, corners: [Vec3, Vec3, Vec3, Vec3]) {
        // Keep playback and the screen aperture unchanged while profiling
        // the cost of projecting the iframe. Avoid enabling the fallback shader.
        if (!playing || !passes.video) {
          hide()
          return playing
        }
        // A stage's screen corners are fixed. Playback continues independently
        // of the camera, so an unchanged view needs no new CSS matrix.
        if (projected && canvasRect) {
          let i = 0
          while (i < 16 && lastMatrix[i] === matrix[i]) i++
          if (i === 16) return true
        }
        const projection = projectVideoScreen(matrix, corners, readCanvasRect)
        if (!projection) {
          hide()
          return false
        }
        const { clip, transform } = projection
        lastMatrix.set(matrix)
        if (clip !== lastClip) wall.style.clipPath = lastClip = clip
        if (transform !== lastTransform) wall.style.transform = lastTransform = transform
        if (!projected) {
          projected = true
          setProjectedVideoInput(canvas, wall, true)
        }
        return true
      },
      hide,
      close() {
        clearTimeout(boundary)
        clearTimeout(stall)
        hide()
        player?.destroy()
        wall.remove()
      }
    }
  }

  const club = createStage(false), yard = createStage(true)
  let current = openAir ? yard : club
  const warmOtherStage = () => (current === club ? yard : club).warm()
  // Route the gesture only to the active player. Safari needs touchend.
  const playOnInput = (event: Event) => current.playOnInput(event)
  window.addEventListener('touchend', playOnInput, { capture: true, signal: lifetime })
  window.addEventListener('pointerup', event => {
    if (event.pointerType !== 'touch') playOnInput(event)
  }, { capture: true, signal: lifetime })
  window.addEventListener('keydown', playOnInput, { capture: true, signal: lifetime })
  refresh()
  return {
    refresh,
    receive(data: PlaybackSchedule) {
      // An in-flight poll may predate the skip. Keep the measured clock offset.
      request?.abort()
      if (!schedule && data) offset = data.serverTime - performance.now()
      applySchedule(data)
    },
    photo: () => current.photo(),
    currentVideo() {
      return trackAt(performance.now() + offset, openAir ? schedule?.openAir : schedule)?.track.id
    },
    danceTime(stamp: number, outdoor = false) {
      return trackAt(stamp + offset, outdoor ? schedule?.openAir : schedule)?.seconds ?? stamp * .001
    },
    muted: () => muted,
    setPaused(value: boolean) {
      suspended = value
      if (value) {
        club.pause()
        yard.pause()
      } else {
        current.resume()
        warmOtherStage()
      }
    },
    enter(panel: HTMLElement) {
      entered = true
      button.onclick = () => current.toggleMusic()
      panel.append(button)
      current.enter()
      warmOtherStage()
    },
    update(position: Vec3) {
      const outdoor = outsideMusic(position)
      if (outdoor !== openAir) {
        openAir = outdoor
        current.pause()
        current = outdoor ? yard : club
        current.resume()
      }
      current.update()
      return openAir
    },
    project(matrix: Float32Array, corners: [Vec3, Vec3, Vec3, Vec3]) {
      return current.project(matrix, corners)
    },
    hide() {
      current.hide()
    },
    close() {
      resize.disconnect()
      clearTimeout(timer)
      request?.abort()
      club.close()
      yard.close()
      button.onclick = null
      button.remove()
    }
  }
}

export function outsideMusic([x, , z]: Vec3) {
  return !indoors(x, z)
}
