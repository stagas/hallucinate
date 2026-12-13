import { type BerghainHall, clubLightColumns, clubLightRows } from './berghain.ts'
import { mix, smoothstep } from './math.ts'

const clubFixtureLimit = clubLightColumns.length * 12

// Share swing offsets and blackout levels across surfaces, lenses, and beam instances.
export function createClubFixtures() {
  let fixtures = new Float32Array(0)
  let strobes = new Float64Array(0)
  let room: BerghainHall | undefined
  let stamp = -Infinity
  return (hall: BerghainHall, time: number) => {
    if (hall !== room) {
      const count = clubLightRows(hall.stage) * clubLightColumns.length
      if (count > clubFixtureLimit) throw new Error(`Berghain has too many light fixtures: ${count}`)
      fixtures = new Float32Array(count * 3)
      strobes = new Float64Array(count * 4)
      strobes.fill(NaN)
      room = hall
      stamp = -Infinity
    }
    if (time !== stamp) {
      updateClubFixtures(fixtures, strobes, time)
      stamp = time
    }
    return fixtures
  }
}

function updateClubFixtures(fixtures: Float32Array, strobes: Float64Array, time: number) {
  const cycle = time - Math.floor(time / 16) * 16
  const sweep = 1 - smoothstep(5.5, 7, cycle) * (1 - smoothstep(12.5, 14, cycle))
  for (let offset = 0, strobe = 0, id = 1; offset < fixtures.length; offset += 3, strobe += 4, id++) {
    const phase = time * 1.15 + id * 1.27
    fixtures[offset] = (Math.sin(phase) * 4.2 + Math.sin(phase * 1.7)) * sweep
    fixtures[offset + 1] = (Math.cos(time * 1.3 + id * 1.43) * 5 + Math.sin(phase * 2.1)) * sweep
    const clock = time + id * 0.731
    const slot = Math.floor(clock / 6)
    if (strobes[strobe] !== slot) {
      // The pulse pattern changes only when this fixture enters its next slot.
      const seed = id * 0.219 + slot * 0.873
      strobes[strobe] = slot
      strobes[strobe + 1] = random(39.3468 * seed) * 2.6
      strobes[strobe + 2] = mix(1.2, 3, random(73.1569 * seed))
      strobes[strobe + 3] = random(12.9898 * seed)
    }
    const age = clock - slot * 6 - strobes[strobe + 1]
    const duration = strobes[strobe + 2]
    fixtures[offset + 2] = strobes[strobe + 3] < 0.22 ? 1 : 1 - smoothstep(0, 0.16, age) * (1 - smoothstep(duration - 0.16, duration, age))
  }
}

function random(seed: number) {
  const value = Math.sin(seed) * 43758.5453
  return value - Math.floor(value)
}
