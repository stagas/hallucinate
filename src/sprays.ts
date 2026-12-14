import { sweepBuilding } from './entrance-camera.ts'
import { seaLevel } from './island.ts'
import { smoothstep } from './math.ts'
import { bubblesHeld, foamHeld, protocolToAngle } from './protocol.ts'
import type { Player, Vec3 } from './types.ts'
import { floorAt } from './venue.ts'

// Three vec4s per launch. The GPU evaluates the entire flight from this record.
export const sprayStride = 12
export function sprayBuffer(capacity: number) {
  const data = new Float32Array(capacity * sprayStride)
  return {
    data, first: 0, end: 0, dirty: 0,
    expire(time: number) {
      while (this.first < this.end && data[this.first + 3] + data[this.first + 8] <= time) this.first += sprayStride
      if (this.first === this.end) this.first = this.end = this.dirty = 0
    },
    reserve() {
      if (this.end === data.length) {
        // Compact infrequently. Under sustained overload recycle the oldest
        // launches in blocks so new throws are always visible.
        const drop = Math.max(this.first, Math.ceil(capacity / 8) * sprayStride)
        data.copyWithin(0, drop)
        this.end -= drop
        this.first = this.dirty = 0
      }
      this.end += sprayStride
      return this.end - sprayStride
    }
  }
}

type Source = Pick<Player, 'position' | 'seated' | 'seatPose'>
function hand() {
  return { tip: [0, 0, 0] as Vec3, posed: false, next: 0, last: -Infinity, weight: 0 }
}
export type SprayHand = ReturnType<typeof hand>
export type SprayPose = { angle: number; bubble: SprayHand; foam: SprayHand }
type Stream = SprayPose & { code: number; tapped: number }
const gravity = 9.5
function fallTime(height: number, vy: number) {
  return (vy + Math.sqrt(vy * vy + 2 * gravity * Math.max(0, height))) / gravity
}

export function createSprays() {
  const bubbles = sprayBuffer(4096), foam = sprayBuffer(4096)
  const streams = new Map<Source, Stream>()
  const from: Vec3 = [0, 0, 0], to: Vec3 = [0, 0, 0]
  let time = 0
  function burst(source: Source, stream: Stream, count: number, froth: boolean) {
    const pool = froth ? foam : bubbles
    const { data } = pool
    const dx = Math.sin(stream.angle), dz = Math.cos(stream.angle)
    const tool = froth ? stream.foam : stream.bubble
    const range = froth ? 2.5 : 4
    const [px, py, pz] = source.position
    // Offscreen players have no sampled pose. Approximate their outstretched
    // hands so a spray can still enter the view from outside the frame.
    const side = froth ? .37 : -.37
    const x0 = tool.posed ? tool.tip[0] : px + dx * .72 + dz * side
    const y0 = tool.posed ? tool.tip[1] : py + (source.seated ? source.seatPose === 'bench' ? 1.1 : .65 : 1.36)
    const z0 = tool.posed ? tool.tip[2] : pz + dz * .72 - dx * side
    from[0] = px
    from[1] = y0
    from[2] = pz
    to[0] = x0
    to[2] = z0
    to[1] = from[1]
    if (sweepBuilding(from, to, .03) < 1) return
    from[0] = x0
    from[2] = z0
    for (let j = 0; j < count; j++) {
      const x = x0 + (Math.random() - .5) * .05
      const y = y0 + (Math.random() - .5) * .05
      const z = z0 + (Math.random() - .5) * .05
      // Fan bubbles across the aim direction, even when facing diagonally.
      const speed = froth ? 4.6 : 2.5 + Math.random() * 1.2
      const drift = froth ? 0 : (Math.random() - .5) * 2.8
      const vx = dx * speed + (froth ? (Math.random() - .5) * 2.4 : dz * drift)
      const vy = froth ? 2.2 + Math.random() * 2.2 : Math.random() * .28 - .06
      const vz = dz * speed + (froth ? (Math.random() - .5) * 2.4 : -dx * drift)
      const r = froth ? .06 + Math.random() * .09 : .023 + Math.random() ** 2 * .187
      to[0] = x + vx * range
      to[2] = z + vz * range
      const hit = sweepBuilding(from, to, r)
      const limit = hit * range
      if (limit <= 0) continue
      let life = froth ? 4 + Math.random() * 3 : 7 + Math.random() * 4
      let floor = 0
      if (froth) {
        // Predict the resting surface once, refining for landings on steps,
        // furniture and the sloped beach. Include the short skid after impact.
        floor = Math.max(seaLevel, py)
        for (let pass = 0; pass < 3; pass++) {
          const t = Math.min(limit, fallTime(y - floor - r, vy) + 1 / 7)
          const next = Math.max(seaLevel, floorAt(x + vx * t, z + vz * t))
          if (Math.abs(next - floor) < .005) break
          floor = Math.min(y - r, next)
        }
      } else if (hit < 1) {
        // Invert the shader's horizontal drag to pop at the wall.
        life = Math.min(life, -Math.log1p(-limit / range) * range)
      }
      const i = pool.reserve()
      data[i] = x
      data[i + 1] = y
      data[i + 2] = z
      data[i + 3] = time
      data[i + 4] = vx
      data[i + 5] = vy
      data[i + 6] = vz
      data[i + 7] = r
      data[i + 8] = life
      data[i + 9] = Math.random()
      data[i + 10] = floor
      data[i + 11] = froth ? limit : range
    }
  }
  return {
    bubbles, foam,
    get time() { return time },
    pose(source: Source): SprayPose | undefined {
      const stream = streams.get(source)
      if (!stream) return
      const mask = stream.code | stream.tapped
      stream.bubble.weight = mask & bubblesHeld ? 1 : 1 - smoothstep(.06, .23, time - stream.bubble.last)
      stream.foam.weight = mask & foamHeld ? 1 : 1 - smoothstep(.06, .23, time - stream.foam.last)
      return stream
    },
    set(source: Source, code: number) {
      const stream = streams.get(source)
      if (stream) {
        if (stream.code === code) return
        // A press and release can arrive in the same frame.
        const pressed = code & ~stream.code & 3
        stream.tapped |= pressed
        if (pressed & bubblesHeld) stream.bubble.next = time
        if (pressed & foamHeld) stream.foam.next = time
        stream.code = code
        if (code) stream.angle = protocolToAngle(code & 252)
      } else if (code & 3) {
        streams.set(source, { code, tapped: code & 3, angle: protocolToAngle(code & 252), bubble: hand(), foam: hand() })
      }
    },
    remove(source: Source) {
      streams.delete(source)
    },
    update(dt: number, local: Source) {
      time += dt
      if (bubbles.end) bubbles.expire(time)
      if (foam.end) foam.expire(time)
      if (!streams.size) return
      const [x, , z] = local.position
      for (const [source, stream] of streams) {
        const mask = stream.code | stream.tapped
        stream.tapped = 0
        const { bubble, foam } = stream
        if (mask & bubblesHeld) bubble.last = time
        if (mask & foamHeld) foam.last = time
        if (time - Math.max(bubble.last, foam.last) > .23) streams.delete(source)
        const d2 = (source.position[0] - x) ** 2 + (source.position[2] - z) ** 2
        if (d2 > 60 ** 2 || !(mask & 3)) {
          bubble.posed = foam.posed = false
          continue
        }
        // Thin out distant sprays and share the remote budget in a busy crowd.
        // Once down to one particle per burst, reduce the rate as well.
        const density = source === local ? 1 : Math.min(1, 5 / streams.size, 400 / Math.max(1, d2))
        if (mask & bubblesHeld && time >= bubble.next) {
          bubble.next = Math.max(bubble.next, time - dt) + .055 / Math.min(1, 3 * density)
          burst(source, stream, Math.ceil(3 * density), false)
        }
        if (mask & foamHeld && time >= foam.next) {
          foam.next = Math.max(foam.next, time - dt) + .25 / Math.min(1, 22 * density)
          burst(source, stream, Math.ceil(22 * density), true)
        }
        bubble.posed = foam.posed = false
      }
    }
  }
}

export type Sprays = ReturnType<typeof createSprays>
