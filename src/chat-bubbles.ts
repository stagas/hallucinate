import '@fontsource/iansui/400.css'
import { characterHeight } from './character-data.ts'
import { characterAges } from './character-style.ts'
import type { ChatMessage } from './chat-protocol.ts'
import { messageEmojis } from './chat-reactions.ts'
import { wadingDepth } from './island.ts'
import { smoothstep } from './math.ts'
import { swing } from './tree-swing.ts'
import type { Player } from './types.ts'
import { labelArrowHeight, type WorldOverlay, type WorldOverlayItem } from './world-overlay.ts'

type Avatar = Pick<Player, 'position' | 'style' | 'seatPose' | 'mode'>
type Graphic = ReturnType<WorldOverlay['text']>
type BubbleMessage = ChatMessage & { icons?: true }

type Projection = { epoch: number; x: number; y: number; z: number; keepInView: boolean; visible: boolean; point: { left: number; top: number } }
type Bubble = {
  label: WorldOverlayItem
  message?: BubbleMessage
  expires: number
  name?: string | null
  renderedMessage?: BubbleMessage
  maxWidth?: number
  size?: number
  graphic?: Graphic
  projection: Projection
  particles: ReactionParticle[]
  flight: number
}
type ReactionParticle = {
  item: WorldOverlayItem
  graphic: Graphic
  start: number
  end: number
  x: number
  rise: number
  size: number
}

const bubbleDuration = 5000
const iconLimit = 36
// Each successive emoji takes one path, alternating sides and sizes.
const iconFlights = [
  [0, 44], [-.8, 29], [.8, 38], [-.38, 22], [.38, 32],
  [-1, 41], [1, 24], [.04, 36], [-.6, 25], [.64, 42]
]
const headGapPx = 10
const nicknameLineHeight = 16
const labelGap = 4
const maxNicknameLift = 2 * (nicknameLineHeight + labelArrowHeight + labelGap)
const screenInsetPx = 4
const headOffsets = characterAges.map(age => characterHeight * age.size)
const nicknameColors = [
  '#ff4fd8',
  '#00f5ff',
  '#ffe45e',
  '#7cff4f',
  '#ff6b35',
  '#9b7cff',
  '#46ffb0',
  '#ff4f6d',
  '#4fa3ff',
  '#f8ff4f',
  '#ff8cff',
  '#35ff6b',
  '#ffb84f',
  '#6bffea',
  '#ff5ef1',
  '#b7ff35',
  '#ff3d81',
  '#39ffbd',
  '#d6ff4f',
  '#7aa2ff',
  '#ff7a3d',
  '#c77dff',
  '#4fff9f',
  '#ffef5a',
  '#58d6ff',
  '#ff5a5f',
  '#a6ff7a',
  '#ff9df2',
  '#70ffdc',
  '#ffd166'
]

export function nicknameColor(name: string) {
  let hash = 2166136261
  for (const char of name) hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 16777619) >>> 0
  return nicknameColors[hash % nicknameColors.length]
}

// Labels kept in view are clamped to the screen edge, so they always project.
export function projectHeadLabel(
  matrix: Float32Array,
  position: Player['position'],
  width: number,
  height: number,
  keepInView: true
): { left: number; top: number }
export function projectHeadLabel(
  matrix: Float32Array,
  position: Player['position'],
  width: number,
  height: number,
  keepInView?: boolean
): { left: number; top: number } | undefined
export function projectHeadLabel(matrix: Float32Array, position: Player['position'], width: number, height: number, keepInView = false) {
  return projectLabel(matrix, position[0], position[1], position[2], width, height, keepInView)
}

function projectLabel(
  matrix: Float32Array,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  keepInView: boolean,
  result?: { left: number; top: number }
) {
  const w = matrix[3] * x + matrix[7] * y + matrix[11] * z + matrix[15]
  if (!keepInView && w <= 0.1) return
  const depth = keepInView ? Math.max(w, 0.1) : w
  let screenX = (matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12]) / depth
  let screenY = (matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13]) / depth
  if (keepInView) {
    screenX = Math.max(-1, Math.min(1, screenX))
    screenY = Math.max(-1, Math.min(1, screenY))
  } else if (Math.abs(screenX) > 1 || Math.abs(screenY) > 1) return
  result ??= { left: 0, top: 0 }
  result.left = Math.round(width * (screenX + 1) * 0.5)
  result.top = Math.round(height * (1 - screenY) * 0.5) - headGapPx
  return result
}

function drawIcon(particle: ReactionParticle, t: number, left: number, top: number, width: number) {
  const { graphic, x, size, rise } = particle
  // Sprout, wobble as the bubble inflates, then briefly swell and snap shut.
  const grow = 1 - (1 - Math.min(1, t / .14)) ** 3
  const swell = .72 + .28 * t + .075 * Math.sin(t * 15) + .13 * smoothstep(.8, .91, t)
  const scale = size * grow * swell * (1 - smoothstep(.91, 1, t))
  const spread = Math.min(78, width * .18) * x * (1 - .52 * (1 - t) ** 2)
  const drift = Math.sin(t * 9 + x * 4) * (3 + t * 5)
  const cx = left + spread + drift
  const cy = top - 13 - rise * t * (1.22 - .22 * t)
  // Shrink around the centre of the glyph, keeping it on its flight path.
  particle.item.show(cx - graphic.width * scale / 2, cy - graphic.height * scale / 2, graphic, 1, scale)
}

export function createChatBubbles(overlay: WorldOverlay) {
  const projectionMatrix = new Float32Array(16)
  let projectionEpoch = 0, projectionWidth = NaN, projectionHeight = NaN
  const bubbles = new Map<number, Bubble>()
  const orders = new Map<number, Avatar>()
  const iconGraphics = new Map<string, Graphic>()
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')

  function bubbleFor(id: number) {
    const existing = bubbles.get(id)
    if (existing) return existing
    const bubble: Bubble = {
      label: overlay.createItem(),
      expires: 0,
      particles: [],
      flight: 0,
      projection: { epoch: -1, x: 0, y: 0, z: 0, keepInView: false, visible: false, point: { left: 0, top: 0 } }
    }
    bubbles.set(id, bubble)
    return bubble
  }

  function hideBubble(bubble: Bubble) {
    bubble.label.hide()
    for (const particle of bubble.particles) particle.item.hide()
  }

  function remove(id: number) {
    const bubble = bubbles.get(id)
    if (bubble) hideBubble(bubble)
    bubbles.delete(id)
  }

  function expireParticles(bubble: Bubble, stamp: number) {
    while (bubble.particles.length && bubble.particles[0].end <= stamp) bubble.particles.shift()?.item.hide()
  }

  function launchIcon(bubble: Bubble, emoji: string, now: number) {
    // All sizes share one transparent, full-size raster per emoji.
    let graphic = iconGraphics.get(emoji)
    if (!graphic) {
      graphic = overlay.text(emoji, { maxWidth: 96, size: 56, weight: 400, lineHeight: 68, color: '#fff' })
      if (iconGraphics.size >= 128) iconGraphics.delete(iconGraphics.keys().next().value!)
      iconGraphics.set(emoji, graphic)
    }
    const previous = bubble.particles.at(-1)
    bubble.flight = previous ? (bubble.flight + 1) % iconFlights.length : 0
    const [x, diameter] = iconFlights[bubble.flight]
    // Stagger batched clicks without letting a long queue build up.
    const start = previous ? Math.max(now, Math.min(now + 750, previous.start + 150)) : now
    bubble.particles.push({
      item: overlay.createItem(),
      graphic,
      start,
      end: start + bubbleDuration,
      x,
      rise: 132 + Math.random() * 36,
      size: diameter / 56
    })
  }

  function drawIcons(bubble: Bubble, stamp: number, left: number, top: number, width: number) {
    for (let i = 0; i < bubble.particles.length; i++) {
      const particle = bubble.particles[i]
      if (stamp < particle.start) continue
      if (reducedMotion.matches) {
        const icon = particle.graphic
        const columns = Math.min(6, bubble.particles.length)
        const x = left + (i % columns - (columns - 1) / 2) * 32
        particle.item.show(x - icon.width / 4, top - icon.height / 2 - Math.floor(i / columns) * 32, icon, 1, .5)
      } else drawIcon(particle, (stamp - particle.start) / (particle.end - particle.start), left, top, width)
    }
  }

  // Reserve space for active speech before drawing nearby nicknames.
  const labels: { left: number; top: number; right: number; bottom: number }[] = []
  let used = 0

  function updateBubble(
    bubble: Bubble,
    avatar: Avatar,
    nickname: string | null,
    stamp: number,
    width: number,
    height: number,
    keepInView = false,
    canSeeSpeech?: (player: Avatar) => boolean
  ) {
    if (bubble.message && bubble.expires <= stamp) bubble.message = undefined
    expireParticles(bubble, stamp)
    let message = nickname === null ? undefined : bubble.message
    if (message && canSeeSpeech && !canSeeSpeech(avatar)) {
      for (const particle of bubble.particles) particle.item.hide()
      message = undefined
    }
    if (!message && nickname === '') return hideBubble(bubble)
    const [px, py, pz] = avatar.position
    const age = avatar.style.ageIndex
    // A rider's head follows a shorter arc than the plank.
    const lift = avatar.seatPose === 'swing' ? 1.16 * characterAges[age].size / swing.length : 0
    const x = px + (swing.x - px) * lift, z = pz + (swing.z - pz) * lift
    const offset = avatar.mode === 'swimMove' ? wadingDepth + .56 : avatar.mode === 'swimStand' ? wadingDepth + .84
      : avatar.seatPose === 'bench' || avatar.seatPose === 'chair' ? 1.22 * characterAges[age].size : headOffsets[age]
    const y = py + (lift ? (swing.pivot - py) * lift : offset)
    const projection = bubble.projection
    if (
      projection.epoch !== projectionEpoch || projection.x !== x || projection.y !== y || projection.z !== z || projection.keepInView !== keepInView
    ) {
      projection.epoch = projectionEpoch
      projection.x = x
      projection.y = y
      projection.z = z
      projection.keepInView = keepInView
      projection.visible = projectLabel(projectionMatrix, x, y, z, width, height, keepInView, projection.point) !== undefined
    }
    if (!projection.visible) return hideBubble(bubble)
    const { left, top } = projection.point
    const icons = message?.icons
    if (icons) {
      if (!nickname) {
        bubble.label.hide()
        return drawIcons(bubble, stamp, left, top, width)
      }
      message = undefined
    }
    const size = message ? (width >= 640 ? 20 : 18) : 12
    const maxWidth = message ? Math.min(width * 0.78, 432) : Math.min(width * 0.42, 384)
    if (!bubble.graphic || bubble.name !== nickname || bubble.renderedMessage !== message
      || bubble.maxWidth !== maxWidth || bubble.size !== size) {
      bubble.name = nickname
      bubble.renderedMessage = message
      bubble.maxWidth = maxWidth
      bubble.size = size
      const name = nickname || message?.nickname || ''
      const value = message && name ? `${name}: ${message.text}` : name
      // Re-measure the nickname or caption once its glyphs arrive.
      if (value && !document.fonts.check('400 1rem Iansui', value)) {
        document.fonts.load('400 1rem Iansui', value).then(() => {
          if (bubble.name === nickname && bubble.renderedMessage === message) bubble.graphic = undefined
        }).catch(() => {}) // Keep the fallback font if loading fails.
      }
      bubble.graphic = overlay.text(value, {
        maxWidth,
        weight: 700,
        size,
        lineHeight: message ? size * 1.25 : nicknameLineHeight,
        color: nicknameColor(name),
        appearance: message ? 'caption' : 'nickname'
      })
    }
    const graphic = bubble.graphic
    const x0 = Math.max(screenInsetPx, Math.min(Math.round(left - graphic.width / 2), width - screenInsetPx - graphic.width))
    let y0 = Math.max(screenInsetPx, top + labelArrowHeight - graphic.height)
    // Keep names close to their own heads. When the rows fill up, draw even if they overlap.
    const minTop = message ? screenInsetPx : Math.max(screenInsetPx, y0 - maxNicknameLift)
    for (let i = 0; i < used; i++) {
      const other = labels[i]
      if (x0 + graphic.width <= other.left || x0 >= other.right || y0 + graphic.height <= other.top || y0 >= other.bottom) continue
      const above = other.top - graphic.height - labelGap
      if (above < minTop) break
      y0 = above
      i = -1
    }
    const rect = labels[used] ??= { left: 0, top: 0, right: 0, bottom: 0 }
    used++
    rect.left = x0
    rect.top = y0
    rect.right = x0 + graphic.width
    rect.bottom = y0 + graphic.height
    bubble.label.show(x0, y0, graphic)
    if (icons) drawIcons(bubble, stamp, left, y0, width)
  }

  return {
    order(index: number, actor: Avatar, text: string) {
      const id = -1 - index
      orders.set(id, actor)
      this.show({ id, nickname: '', text }, messageEmojis(text))
    },
    show(message: ChatMessage, emojis: string[] | undefined) {
      const bubble = bubbleFor(message.id)
      const now = performance.now()
      if (emojis) {
        expireParticles(bubble, now)
        bubble.message = { ...message, icons: true }
        for (const emoji of emojis.slice(-iconLimit)) launchIcon(bubble, emoji, now)
        while (bubble.particles.length > iconLimit) bubble.particles.shift()?.item.hide()
        bubble.expires = bubble.particles.at(-1)!.end
      } else {
        for (const particle of bubble.particles) particle.item.hide()
        bubble.particles.length = 0
        bubble.message = message
        const length = Array.from(message.text.replace(/[\s\ufe0f]/g, '')).length
        bubble.expires = now + Math.max(bubbleDuration, 1000 + length * 360, 1000 + message.text.length * 52)
      }
    },
    update(
      matrix: Float32Array | undefined,
      stamp: number,
      width: number,
      height: number,
      selfId: number,
      self: Avatar | undefined,
      selfNickname: string | null,
      keepSelfInView: boolean,
      players: ReadonlyMap<number, Avatar>,
      nicknames: ReadonlyMap<number, string>,
      canSeeSpeech?: (player: Avatar) => boolean
    ) {
      if (!matrix) {
        for (const bubble of bubbles.values()) hideBubble(bubble)
        return
      }
      let changed = width !== projectionWidth || height !== projectionHeight
      for (let i = 0; !changed && i < projectionMatrix.length; i++) changed = matrix[i] !== projectionMatrix[i]
      if (changed) {
        projectionMatrix.set(matrix)
        projectionWidth = width
        projectionHeight = height
        projectionEpoch++
      }
      used = 0
      if (self) updateBubble(bubbleFor(selfId), self, selfNickname, stamp, width, height, keepSelfInView)
      else {
        const local = bubbles.get(selfId)
        if (local) hideBubble(local)
      }
      for (const [id, actor] of orders) {
        const bubble = bubbles.get(id)
        if (!bubble || bubble.expires <= stamp) {
          orders.delete(id)
          remove(id)
        } else updateBubble(bubble, actor, '', stamp, width, height, false, canSeeSpeech)
      }
      for (const speaking of [true, false]) {
        for (const [id, player] of players) {
          const bubble = bubbles.get(id)
          if (!!(bubble && bubble.expires > stamp) !== speaking) continue
          const nickname = nicknames.get(id) ?? ''
          if (!nickname && !bubble) continue
          updateBubble(bubble ?? bubbleFor(id), player, nickname, stamp, width, height, false, canSeeSpeech)
        }
      }
    },
    remove,
    reset() {
      for (const bubble of bubbles.values()) hideBubble(bubble)
      bubbles.clear()
      orders.clear()
    }
  }
}
