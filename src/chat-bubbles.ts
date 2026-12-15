import { characterHeight } from './character-data.ts'
import { characterAges } from './character-style.ts'
import type { ChatMessage } from './chat-protocol.ts'
import { emojiReactionFromMessage } from './chat-reactions.ts'
import { wadingDepth } from './island.ts'
import { swing } from './tree-swing.ts'
import type { Player } from './types.ts'
import { type WorldOverlay, type WorldOverlayItem } from './world-overlay.ts'

type Avatar = Pick<Player, 'position' | 'style' | 'seatPose' | 'mode'>
type BubbleMessage = ChatMessage & { reaction?: true }

type Projection = { epoch: number; x: number; y: number; z: number; keepInView: boolean; visible: boolean; point: { left: number; top: number } }
type Bubble = {
  label: WorldOverlayItem
  message?: BubbleMessage
  expires: number
  name?: string | null
  renderedMessage?: BubbleMessage
  maxWidth?: number
  graphic?: ReturnType<WorldOverlay['text']>
  projection: Projection
  particles: ReactionParticle[]
}
type ReactionParticle = {
  item: WorldOverlayItem
  graphic: ReturnType<WorldOverlay['text']>
  start: number
  end: number
  x: number
  rise: number
  size: number
}

const bubbleDuration = 4000
const reactionLimit = 8
const headGapPx = 10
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

export function createChatBubbles(overlay: WorldOverlay) {
  const projectionMatrix = new Float32Array(16)
  let projectionEpoch = 0, projectionWidth = NaN, projectionHeight = NaN
  const bubbles = new Map<number, Bubble>()
  const orders = new Map<number, Avatar>()
  let lastReactionId: number | undefined
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')

  function bubbleFor(id: number) {
    const existing = bubbles.get(id)
    if (existing) return existing
    const bubble: Bubble = {
      label: overlay.createItem(),
      expires: 0,
      particles: [],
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
    keepInView = false
  ) {
    if (bubble.message && bubble.expires <= stamp) bubble.message = undefined
    expireParticles(bubble, stamp)
    const message = nickname === null ? undefined : bubble.message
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
    const maxWidth = Math.min(width * 0.42, 384)
    if (!bubble.graphic || bubble.name !== nickname || bubble.renderedMessage !== message || bubble.maxWidth !== maxWidth) {
      bubble.name = nickname
      bubble.renderedMessage = message
      bubble.maxWidth = maxWidth
      bubble.graphic = overlay.text(message?.nickname ? `${message.nickname}:${message.reaction ? '' : ` ${message.text}`}` : nickname ?? '', {
        maxWidth,
        weight: message ? 700 : 600,
        size: message ? 16 : 12,
        lineHeight: message ? 22 : 16,
        color: nicknameColor(message?.nickname ?? nickname ?? ''),
        appearance: message ? 'speech' : 'nickname',
        reaction: message?.reaction ? message.text : undefined
      })
    }
    const { left, top } = projection.point
    const graphic = bubble.graphic
    const x0 = Math.max(screenInsetPx, Math.min(Math.round(left - graphic.width / 2), width - screenInsetPx - graphic.width))
    let y0 = Math.max(screenInsetPx, top - graphic.height)
    for (let i = 0; i < used; i++) {
      const other = labels[i]
      if (x0 + graphic.width <= other.left || x0 >= other.right || y0 + graphic.height <= other.top || y0 >= other.bottom) continue
      if (!message) return hideBubble(bubble)
      const above = other.top - graphic.height - 4
      if (above < screenInsetPx) break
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
    if (!message || !bubble.particles.length) return
    const center = x0 + graphic.width / 2
    const base = y0 + graphic.height - 4
    for (const particle of bubble.particles) {
      if (stamp < particle.start) continue
      const t = (stamp - particle.start) / (particle.end - particle.start)
      const opacity = Math.max(0, Math.min(t / 0.08, (1 - t) / 0.32, 1))
      const scale = particle.size * (0.86 + 0.28 * t)
      particle.item.show(center + particle.x - 10 * (1 - t), base + 8 - (particle.rise + 8) * t, particle.graphic, opacity, scale)
    }
  }

  return {
    order(index: number, actor: Avatar, text: string) {
      const id = -1 - index
      orders.set(id, actor)
      this.show({ id, nickname: '', text })
    },
    show(message: ChatMessage) {
      const bubble = bubbleFor(message.id)
      const now = performance.now()
      const emoji = emojiReactionFromMessage(message.text)
      if (emoji) {
        const previous = bubble.message
        const text = lastReactionId === message.id && previous?.reaction && previous.nickname === message.nickname && bubble.expires > now
          ? [...previous.text.split(' ').slice(-(reactionLimit - 1)), emoji].join(' ')
          : emoji
        bubble.message = { ...message, text, reaction: true }
        if (!reducedMotion.matches) {
          expireParticles(bubble, now)
          const graphic = overlay.text(emoji, { maxWidth: 96, size: 24, weight: 400, lineHeight: 32, color: '#fff' })
          for (let i = 0; i < 8; i++) {
            const start = now + Math.random() * bubbleDuration * 0.42
            bubble.particles.push({
              item: overlay.createItem(),
              graphic,
              start,
              end: start + bubbleDuration * 0.56,
              x: Math.random() * 96 - 48,
              rise: 72 + Math.random() * 64,
              size: 0.6 + Math.random() * 0.9
            })
          }
          bubble.particles.sort((a, b) => a.end - b.end)
        }
      } else bubble.message = message
      bubble.expires = now + bubbleDuration
      if (message.id >= 0) lastReactionId = emoji ? message.id : undefined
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
      visible?: (player: Avatar) => boolean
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
        } else if (visible && !visible(actor)) hideBubble(bubble)
        else updateBubble(bubble, actor, '', stamp, width, height)
      }
      for (const speaking of [true, false]) {
        for (const [id, player] of players) {
          const bubble = bubbles.get(id)
          if (!!(bubble && bubble.expires > stamp) !== speaking) continue
          const nickname = nicknames.get(id) ?? ''
          if (!nickname && !bubble) continue
          if (visible && !visible(player)) {
            if (bubble) hideBubble(bubble)
            continue
          }
          updateBubble(bubble ?? bubbleFor(id), player, nickname, stamp, width, height)
        }
      }
    },
    remove,
    reset() {
      for (const bubble of bubbles.values()) hideBubble(bubble)
      bubbles.clear()
      orders.clear()
      lastReactionId = undefined
    }
  }
}
