import { characterSoleHeight, skinPalette } from './character-data.ts'
import { createWalkingDog } from './character-dog.ts'
import { bottomColors, hasWalkingDog, resolvePlayerStyle, streetLooks, topColors } from './character-style.ts'
import { kiosk, kioskPoint, kioskTurn } from './courtyard.ts'
import { danceCount } from './dance-assets.ts'
import { seededRandom } from './math.ts'
import { danceFan, openAirPlacement, stagePoint, stageYaw } from './open-air.ts'
import { rock } from './rock.ts'
import type { Player, PlayerStyle, Vec3 } from './types.ts'
import { floorAt, stageFront } from './venue.ts'

export const spawnZ = stageFront + 20

export function spawnOnRock(player: Player, available?: (x: number, z: number) => boolean) {
  // Try the centre first, then six spots around the crown.
  for (let i = 0; i <= 6; i++) {
    const radius = i === 0 ? 0 : .85
    const x = rock.x + radius * Math.cos(i * Math.PI / 3)
    const z = rock.z + radius * Math.sin(i * Math.PI / 3)
    if (available && !available(x, z)) continue
    player.position[0] = x
    player.position[1] = floorAt(x, z, .19) + characterSoleHeight
    player.position[2] = z
    player.turn = Math.atan2(openAirPlacement.x - x, openAirPlacement.z - z)
    return
  }
}

export function createPlayer(style: PlayerStyle, position: Vec3, seed: number): Player {
  return {
    style,
    position,
    seed,
    resolvedStyle: resolvePlayerStyle(style),
    input: [0, 0, 0],
    turn: Math.PI,
    mode: 'stand',
    motionBlend: 0,
    idleClipIndex: 0,
    distance: 0,
    jumpPositionIncludesLift: true
  }
}

export function updateDog(player: Player) {
  if (!hasWalkingDog(player.style)) {
    player.dog = undefined
    return
  }
  const dog = player.dog = createWalkingDog(player.position, player.turn)
  dog.motion = player.motionBlend
  dog.stride = (player.distance ?? 0) * 5
}

// Choose the clothes and clip with the most space to their nearest match.
// Only run at spawn so nudging someone never swaps their outfit or animation.
function dancerSpawner(guests: Player[], random: () => number) {
  const tops = new Float32Array(topColors.length), bottoms = new Float32Array(bottomColors.length)
  const dances = new Float32Array(danceCount)
  return (position: Vec3, seed: number, heading: number, variation = 0) => {
    tops.fill(Infinity)
    bottoms.fill(Infinity)
    dances.fill(Infinity)
    for (const guest of guests) {
      const d = (position[0] - guest.position[0]) ** 2 + (position[2] - guest.position[2]) ** 2
      const { topStyleIndex: top, bottomStyleIndex: bottom } = guest.style
      const clip = guest.idleClipIndex - 1
      tops[top] = Math.min(tops[top], d)
      bottoms[bottom] = Math.min(bottoms[bottom], d)
      dances[clip] = Math.min(dances[clip], d)
    }

    // Break ties with the existing seeded sequence, keeping the layout stable.
    const start = Math.floor(random() * streetLooks.length)
    let style = streetLooks[start].style, best = -1
    for (let i = 0; i < streetLooks.length; i++) {
      const candidate = streetLooks[(start + i) % streetLooks.length].style
      const distance = Math.min(tops[candidate.topStyleIndex], bottoms[candidate.bottomStyleIndex])
      if (distance > best) {
        style = candidate
        best = distance
      }
    }
    const dancer = createPlayer({ ...style, skinColorIndex: Math.floor(random() * skinPalette.length) }, position, seed)
    dancer.turn = heading + (random() - .5) * variation
    dancer.crowdDancer = true
    // Two distant guests can otherwise win both distance comparisons and
    // look like synchronized copies from the other side of the floor.
    for (const guest of guests) {
      if (guest.style.topStyleIndex === style.topStyleIndex && guest.style.bottomStyleIndex === style.bottomStyleIndex) {
        dances[guest.idleClipIndex - 1] = 0
      }
    }
    const first = Math.floor(random() * danceCount)
    let pick = first
    for (let i = 1; i < danceCount; i++) {
      const index = (first + i) % danceCount
      if (dances[index] > dances[pick]) pick = index
    }
    dancer.idleClipIndex = pick + 1
    guests.push(dancer)
  }
}

// Ambient dancers start with the same outfits, home spots and clips on every client.
// They never occupy a multiplayer ID or appear in chat or the online count.
export const indoorDancerCount = 144, stageDancerCount = 132
export function createCrowd(openAir = false) {
  const random = seededRandom(openAir ? 8181 : 1999)
  const actors: Player[] = []
  const spawn = dancerSpawner(actors, random)
  for (let attempt = 0; attempt < 1200 && actors.length < (openAir ? stageDancerCount : indoorDancerCount); attempt++) {
    let u: number, v: number
    if (openAir) {
      // Fill each sector in turn. Start with a denser crowd near the steps,
      // then scatter the rest out into the fading edge of the grass.
      const sector = (actors.length % 6 + random()) / 6
      const radius = Math.sqrt(random()) * (actors.length < 72 ? danceFan.core + 2.5 : danceFan.radius - 2.5)
      // Narrow the arc near the steps so even the wings have 1.5 m of clearance.
      if (radius < 1.5) continue
      const angle = (2 * sector - 1) * Math.acos(1.5 / radius)
      u = Math.sin(angle) * radius
      v = danceFan.origin + Math.cos(angle) * radius
    } else {
      u = (random() - .5) * 30
      v = stageFront + 1.1 + (actors.length < 99 ? 21 * random() : 58 * random())
      if (Math.abs(u) < 3.2 && (v < stageFront + 3 || Math.abs(v - spawnZ) < 6)) continue
    }
    const [x, , z] = openAir ? stagePoint(u, 0, v) : [u, 0, v]
    if (floorAt(x, z, 1) || actors.some(a => (x - a.position[0]) ** 2 + (z - a.position[2]) ** 2 < 2.6)) continue
    const heading = openAir ? stageYaw + Math.PI + .75 * Math.atan2(u, v) : Math.PI
    spawn([x, characterSoleHeight, z], actors.length + (openAir ? 301 : 1), heading, openAir ? 1.26 : 2.6)
  }
  return actors
}

// Stable indices let the room share just the dancers moved from these spots.
export function partyDancers() {
  const guests = [...createCrowd(), ...createCrowd(true)]
  const spawn = dancerSpawner(guests, seededRandom(3107))
  // Keep the approach to the counter open between the two dancing groups.
  for (const side of [-1, 1]) {
    for (const [u, v] of [[2.3, 6.6], [3.95, 7.85], [1.77, 9.3], [3.66, 10.48], [2.12, 12.25]]) {
      const i = guests.length
      spawn(kioskPoint(u * side, kiosk.deck + characterSoleHeight, -v), 301 + i, kioskTurn - side * 1.35 + Math.sin(i * 7))
    }
  }
  return guests
}
