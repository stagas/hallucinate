export const jumpDuration = 0.8
export const jumpApex = jumpDuration / 2
// The jump clip plants both feet after this point.
export const fallPoseEnd = 0.7
export const landingBlendDuration = 0.08
export const gravity = 12
export const jetpackMoveSpeed = 7.5
const jumpHeight = 2.35
const jumpRate = Math.PI / jumpDuration
export const jumpEndSpeed = jumpRate * jumpHeight

export function jumpOffset(elapsed: number) {
  return Math.sin(elapsed * jumpRate) * jumpHeight
}

export function jetpackVelocity(velocity: number, delta: number, thrust: boolean) {
  return thrust ? Math.min(2.8, velocity + 10 * delta) : velocity - gravity * delta
}
