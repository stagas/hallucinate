import { characterSoleHeight, skinPalette } from './character-data.ts'
import { createWalkingDog } from './character-dog.ts'
import { hasWalkingDog, resolvePlayerStyle, streetLooks } from './character-style.ts'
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
export function createCrowd() {
  let seed = 1999
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const actors: Player[] = []
  for (let attempt = 0; attempt < 1200 && actors.length < 144; attempt++) {
    const x = (random() - .5) * 30
    const z = stageFront + 1.1 + (actors.length < 99 ? 21 * random() : 58 * random())
    if (Math.abs(x) < 3.2 && (z < stageFront + 3 || Math.abs(z - spawnZ) < 6)) continue
    if (floorAt(x, z, 1) || actors.some(a => (x - a.position[0]) ** 2 + (z - a.position[2]) ** 2 < 2.6)) continue
    const look = streetLooks[Math.floor(random() * streetLooks.length)]
    const style = { ...look.style, skinColorIndex: Math.floor(random() * skinPalette.length) }
    const dancer = createPlayer(style, [x, characterSoleHeight, z], actors.length + 1)
    dancer.turn = Math.PI + (random() - .5) * 2.6
    dancer.crowdDancer = true
    dancer.idleClipIndex = 1 + Math.floor(random() * 8)
    actors.push(dancer)
  }
  return actors
}
