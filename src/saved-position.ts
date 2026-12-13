import { characterSoleHeight } from './character-data.ts'
import type { Player } from './types.ts'
import { floorAt, seats, walkable } from './venue.ts'

const key = 'party-position'

export function restorePosition(player: Player) {
  try {
    const { x, z, turn, seated } = JSON.parse(localStorage.getItem(key) ?? '{}')
    if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(turn) || !walkable(x, z)) return false
    const seat = seated === true && seats.find(s => s[0] === x && s[2] === z)
    player.position[0] = x
    player.position[1] = seat ? seat[1] : floorAt(x, z, .19) + characterSoleHeight
    player.position[2] = z
    player.turn = turn
    if (seat) {
      player.seated = true
      player.seatPose = 'chair'
    }
    return true
  } catch {
    return false
  }
}

export function trackPosition(player: Player, signal: AbortSignal) {
  let last = '', next = 0
  function save() {
    const [x, , z] = player.position
    const data = JSON.stringify({ x, z, turn: player.turn, seated: !!player.seated })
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
