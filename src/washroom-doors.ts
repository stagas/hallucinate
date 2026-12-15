import { local } from './layout.ts'
import { createSwingDoorPhysics, type DoorObstacle } from './swing-doors.ts'
import type { Player, Vec3 } from './types.ts'
import { stallAt, stallFront, stalls, washroom } from './washroom.ts'

export function createStallDoors(position: Vec3, send?: (index: number, angle: number) => void, crowd: readonly Player[] = []) {
  const hinges = stalls.map(({ index, room }) => {
    const door = createSwingDoorPhysics(1, (_, angle) => send?.(index + 2, angle))
    door.update(room, position, 0, false, position, 0)
    return door
  })
  const obstacles: DoorObstacle[] = []
  const uniforms = new Float32Array(stalls.length * 3)
  let guests: ReadonlyMap<number, Player> | undefined
  return {
    receive(index: number, angle: number) {
      hinges[index].receivePush(0, angle, position)
    },
    update(dt: number, peers?: ReadonlyMap<number, Player>) {
      guests = peers
      for (let i = 0; i < hinges.length; i++) {
        hinges[i].update(stalls[i].room, position, dt, false, position, 0, peers)
      }
    },
    obstacles(x: number, z: number) {
      if (Math.abs(local(washroom, position[0], position[2])[1] - stallFront) > 2.7) return
      const next: Vec3 = [x, position[1], z]
      obstacles.length = 0
      for (const door of hinges) obstacles.push(...door.obstacles(position, next))
      return obstacles
    },
    state() {
      for (let i = 0; i < hinges.length; i++) {
        const angle = hinges[i].angle()
        uniforms[i * 3] = Math.cos(angle)
        uniforms[i * 3 + 1] = Math.sin(angle)
        uniforms[i * 3 + 2] = 0
      }
      const here = stallAt(position[0], position[2])
      if (here) uniforms[here.index * 3 + 2] = 1
      if (guests) {
        for (const peer of guests.values()) {
          const stall = stallAt(peer.position[0], peer.position[2])
          if (stall) uniforms[stall.index * 3 + 2] = 1
        }
      }
      for (const actor of crowd) {
        if (!actor.roaming) continue
        const stall = stallAt(actor.position[0], actor.position[2])
        if (stall) uniforms[stall.index * 3 + 2] = 1
      }
      return uniforms
    },
    sweep(from: Vec3, to: Vec3, radius: number) {
      let clear = 1
      for (const door of hinges) clear = Math.min(clear, door.sweepLeaves(from, to, radius))
      return clear
    }
  }
}
