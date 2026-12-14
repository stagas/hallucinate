import { buddha, onBuddhaLap } from './buddha.ts'
import { characterSoleHeight } from './character-data.ts'
import { yardSeats } from './courtyard.ts'
import { limitToIsland } from './island.ts'
import { nearestSwing } from './tree-swing.ts'
import type { Player } from './types.ts'
import { floorAt, seats, walkable } from './venue.ts'
import { stallAt } from './washroom.ts'

const key = 'party-position'

export type SavedView = { yaw: number; pitch: number; zoom: number; previousZoom?: number }

export function restorePosition(player: Player): { view?: SavedView } | undefined {
  try {
    const { x: px, z: pz, turn, seated, view } = JSON.parse(localStorage.getItem(key) ?? '{}')
    if (!Number.isFinite(px) || !Number.isFinite(pz) || !Number.isFinite(turn)) return undefined
    const [x, z] = limitToIsland(px, pz)
    if (!walkable(x, z)) return undefined
    const outdoor = seated === true && z > 0 ? yardSeats.find(s => s.position[0] === x && s.position[2] === z) : undefined
    const seat = outdoor?.position ?? (seated === true && seats.find(s => s[0] === x && s[2] === z))
    player.position[0] = x
    player.position[1] = seat ? seat[1] : floorAt(x, z, .19) + characterSoleHeight
    player.position[2] = z
    player.turn = outdoor?.turn ?? turn
    if (seat) {
      player.seated = true
      player.seatPose = outdoor?.stool === false ? 'bench' : 'chair'
    }
    if (!Number.isFinite(view?.yaw) || !Number.isFinite(view.pitch) || !Number.isFinite(view.zoom)) return {}
    return { view }
  } catch {
    return undefined
  }
}

export function trackPosition(player: Player, signal: AbortSignal, readView: () => SavedView) {
  let last = '', next = 0
  function save() {
    // Rejoin beside shared seats without displacing another guest.
    const [px, , pz] = player.position
    let beside
    if (player.seatPose === 'swing') beside = nearestSwing(px, pz).beside
    else if (player.seated) beside = onBuddhaLap(px, pz) ? buddha.beside : stallAt(px, pz)?.beside
    const x = beside?.x ?? player.position[0]
    const z = beside?.z ?? player.position[2]
    const data = JSON.stringify({ x, z, turn: player.turn, seated: !!player.seated && !beside, view: readView() })
    if (data === last) return
    try {
      localStorage.setItem(key, data)
      last = data
    } catch { /* Storage may be disabled. */ }
  }
  window.addEventListener('pagehide', save, { signal })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) save()
  }, { signal })
  signal.addEventListener('abort', save, { once: true })
  return (stamp: number) => {
    if (stamp < next) return
    next = stamp + 750
    save()
  }
}
