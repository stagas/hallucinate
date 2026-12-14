import { characterSoleHeight, skinPalette } from './character-data.ts'
import { createWalkingDog } from './character-dog.ts'
import { hasWalkingDog, resolvePlayerStyle, streetLooks } from './character-style.ts'
import { kiosk, kioskPoint, kioskTurn } from './courtyard.ts'
import { stagePoint, stageYaw } from './open-air.ts'
import type { Player, PlayerStyle, Vec3 } from './types.ts'
import { floorAt, stageFront } from './venue.ts'

export const spawnZ = stageFront + 20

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

// Ambient dancers have stable outfits, locations and clip IDs across clients.
// They never occupy a multiplayer ID or appear in chat or the online count.
export const indoorDancerCount = 144, stageDancerCount = 88
export function createCrowd(openAir = false) {
  let seed = openAir ? 8181 : 1999
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const actors: Player[] = []
  for (let attempt = 0; attempt < 1200 && actors.length < (openAir ? stageDancerCount : indoorDancerCount); attempt++) {
    const u = (random() - .5) * (openAir ? 27 : 30)
    const v = openAir ? 8 + random() * (actors.length < 64 ? 13 : 20) : stageFront + 1.1 + (actors.length < 99 ? 21 * random() : 58 * random())
    if (!openAir && Math.abs(u) < 3.2 && (v < stageFront + 3 || Math.abs(v - spawnZ) < 6)) continue
    const [x, , z] = openAir ? stagePoint(u, 0, v) : [u, 0, v]
    if (floorAt(x, z, 1) || actors.some(a => (x - a.position[0]) ** 2 + (z - a.position[2]) ** 2 < 2.6)) continue
    const look = streetLooks[Math.floor(random() * streetLooks.length)]
    const style = { ...look.style, skinColorIndex: Math.floor(random() * skinPalette.length) }
    const dancer = createPlayer(style, [x, characterSoleHeight, z], actors.length + (openAir ? 301 : 1))
    dancer.turn = (openAir ? stageYaw : 0) + Math.PI + (random() - .5) * 2.6
    dancer.crowdDancer = true
    dancer.idleClipIndex = 1 + Math.floor(random() * 8)
    actors.push(dancer)
  }
  return actors
}

// Dancer indices are shared by every client and the server. Append local staff last.
export function partyDancers() {
  const guests = [...createCrowd(), ...createCrowd(true)]
  // Keep the approach to the counter open between the two dancing groups.
  for (const side of [-1, 1]) {
    for (const [u, v] of [[2.3, 6.6], [3.95, 7.85], [1.77, 9.3], [3.66, 10.48], [2.12, 12.25]]) {
      const i = guests.length
      const actor = createPlayer(
        streetLooks[(i * 7) % streetLooks.length].style,
        kioskPoint(u * side, kiosk.deck + characterSoleHeight, -v),
        301 + i
      )
      actor.crowdDancer = true
      actor.turn = kioskTurn - side * 1.35 + Math.sin(i * 7)
      actor.idleClipIndex = 1 + i % 8
      guests.push(actor)
    }
  }
  return guests
}
