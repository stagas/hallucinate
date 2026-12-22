import { characterSoleHeight } from './character-data.ts'
import { prompts } from './interaction-prompt.ts'
import { local as roomLocal } from './layout.ts'
import { smoothstep } from './math.ts'
import type { Player, Vec3 } from './types.ts'
import { type Fixture, inWashroom, nearbyFixture, type Stall, stallAt, washroom } from './washroom.ts'

type Run = { player: Player; elapsed: number }
export type WaterRuns = Map<Fixture, Run>

export function createWashroomTrip() {
  const duration = 5 * 60
  let inside = false, started = -Infinity
  const trip = { kind: -1, age: 0, strength: 0 }
  return (player: Player, time: number) => {
    const [x, y, z] = player.position
    const here = y < washroom.floor + washroom.ceiling && inWashroom(x, z)
    if (player.seated) started = -Infinity
    else if (inside && !here) {
      trip.kind = (trip.kind + 1) % 4
      started = time
    }
    inside = here
    trip.age = time - started
    if (trip.age >= duration) return
    trip.strength = smoothstep(0, 1.5, trip.age) * (1 - smoothstep(60, duration, trip.age))
    return trip
  }
}

// Berlin's band-pass sweep. Cache a single noise buffer, and create the
// context only on the first local interaction (also a mobile audio gesture).
function waterAudio(signal: AbortSignal, muted: () => boolean) {
  let audio: AudioContext | undefined, noise: AudioBuffer | undefined
  let output: GainNode | undefined
  signal.addEventListener('abort', () => void audio?.close(), { once: true })
  return {
    play(flush: boolean, duration: number) {
      if (muted() || typeof AudioContext === 'undefined') return
      audio ??= new AudioContext()
      if (audio.state === 'suspended') void audio.resume()
      if (!noise) {
        noise = audio.createBuffer(1, audio.sampleRate * 3, audio.sampleRate)
        const samples = noise.getChannelData(0)
        for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
        output = audio.createGain()
        output.connect(audio.destination)
      }
      const now = audio.currentTime
      const source = audio.createBufferSource(), filter = audio.createBiquadFilter(), gain = audio.createGain()
      source.buffer = noise
      filter.type = 'bandpass'
      filter.frequency.setValueAtTime(flush ? 1500 : 3400, now)
      filter.frequency.exponentialRampToValueAtTime(flush ? 280 : 2900, now + duration)
      gain.gain.setValueAtTime(.0001, now)
      gain.gain.exponentialRampToValueAtTime(flush ? .38 : .18, now + .12)
      gain.gain.setValueAtTime(flush ? .25 : .18, now + duration * (flush ? .48 : .9))
      gain.gain.exponentialRampToValueAtTime(.0001, now + duration)
      source.connect(filter).connect(gain).connect(output!)
      source.start(now, 0, duration)
      source.onended = () => {
        source.disconnect()
        filter.disconnect()
        gain.disconnect()
      }
    },
    update() {
      if (output) output.gain.value = muted() ? 0 : 1
    },
    pause(paused: boolean) {
      if (audio) void (paused ? audio.suspend() : audio.resume())
    }
  }
}

export function createWashroomActions(
  local: Player,
  peers: ReadonlyMap<number, Player>,
  send: (index: number) => void,
  signal: AbortSignal,
  muted: () => boolean
) {
  const water: WaterRuns = new Map()
  const audio = waterAudio(signal, muted)
  let used: Stall | undefined

  function occupied(stall: Stall) {
    for (const peer of peers.values()) {
      if (peer.seated && stallAt(peer.position[0], peer.position[2]) === stall) return true
    }
    return false
  }
  function stand() {
    if (!used || !local.seated) return false
    const p = local.position
    p[0] = used.beside.x
    p[1] = washroom.floor + characterSoleHeight
    p[2] = used.beside.z
    local.seated = false
    local.seatPose = undefined
    return true
  }
  function start(fixture: Fixture, player: Player) {
    if (water.has(fixture)) return
    // Starting another tap must not let an older stream override this pose.
    if (fixture.kind === 'tap') {
      for (const [other, run] of water) if (other.kind === 'tap' && run.player === player) water.delete(other)
    }
    water.set(fixture, { player, elapsed: 0 })
    if (player === local) {
      send(fixture.index)
      audio.play(fixture.kind === 'toilet', fixture.duration)
    }
  }
  return {
    water,
    start,
    stand,
    pause: audio.pause,
    interact() {
      const p = local.position, fixture = nearbyFixture(p)
      if (!fixture) return false
      if (water.has(fixture)) return true
      if (fixture.kind === 'tap') {
        p[0] = fixture.beside.x
        p[2] = fixture.beside.z
        local.turn = washroom.turn + Math.PI / 2
        start(fixture, local)
      } else if (occupied(fixture)) {
        return true
      } else if (used === fixture) {
        stand()
        local.turn = washroom.turn + Math.PI
        used = undefined
        start(fixture, local)
      } else {
        used = fixture
        p[0] = fixture.seat[0]
        p[1] = fixture.seat[1]
        p[2] = fixture.seat[2]
        local.turn = washroom.turn
        local.seated = true
        local.seatPose = 'chair'
      }
      return true
    },
    update(dt: number) {
      const [x, , z] = local.position
      if (used && (stallAt(x, z) !== used || occupied(used))) {
        stand()
        used = undefined
      }
      if (!water.size) return
      audio.update()
      for (const [fixture, run] of water) {
        run.elapsed += dt
        if (fixture.kind === 'tap') {
          const [px, y, pz] = run.player.position
          const atSink = Math.hypot(px - fixture.beside.x, y - washroom.floor - characterSoleHeight, pz - fixture.beside.z) <= .1
          run.player.handWashTime = atSink && run.elapsed < fixture.duration ? run.elapsed : undefined
        }
        if (run.elapsed >= fixture.duration) water.delete(fixture)
      }
    },
    prompt() {
      const fixture = nearbyFixture(local.position)
      if (!fixture) return
      if (water.has(fixture)) {
        if (fixture.kind === 'toilet') return prompts.flushing
        return local.handWashTime !== undefined ? prompts.washing : prompts.running
      }
      if (fixture.kind === 'tap') return prompts.wash
      if (occupied(fixture)) return prompts.occupied
      return fixture === used ? prompts.flush : prompts.toilet
    },
    camera(eye: Vec3, target: Vec3) {
      if (local.handWashTime === undefined) return
      const [x, y, z] = local.position
      // Look along the trough toward the tiled wall, keeping the open porch
      // behind the eye so the garden can be culled at every tap.
      const { c, s, depth } = washroom
      const reach = Math.min(1.67, depth - roomLocal(washroom, x, z)[1] - .25)
      const side = reach < 1.5 ? 1.27 : .94
      eye[0] = x - c * side + s * reach
      eye[1] = y + 2.12
      eye[2] = z + s * side + c * reach
      target[0] = x + c * .24
      target[1] = y + 1.11
      target[2] = z - s * .24
    }
  }
}
