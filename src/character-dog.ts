import type { Vec3 } from './types.ts'
export const dogWalkSpeed = 1.6
const heelOffset = 0.83
export const dogPeeDuration = 1.65
export type WalkingDog = {
  position: Vec3
  turn: number
  stride: number
  motion: number
  sniff: number
  idleTime: number
  markCooldown: number
  mark?: { position: Vec3; turn: number; peeTime: number }
}

function beside([x, y, z]: Vec3, turn: number, side: number, ahead: number): Vec3 {
  const sin = Math.sin(turn), cos = Math.cos(turn)
  return [x + cos * side + sin * ahead, y, z - sin * side + cos * ahead]
}

export function createWalkingDog(owner: Vec3, turn: number): WalkingDog {
  return { position: beside(owner, turn, heelOffset, 0.08), turn, stride: 0, motion: 0, sniff: 0, idleTime: 0, markCooldown: 0 }
}
