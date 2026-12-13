// Jetpack geometry and pose adapted from Club (MIT).
import { characterDimensionScale } from './character-data.ts'
import { addCharacterBox, characterJetpackMaterial, type VertexWriter } from './character-geometry.ts'
import { characterPoseJoints } from './character-parts.ts'
import { addBox } from './geometry.ts'
import { cross, dot, normalize, scale, setVec3, subtract } from './math.ts'
import type { Vec3, Vertex } from './types.ts'

type TurnBasis = { sin: number; cos: number }
type CharacterLight = Parameters<typeof addCharacterBox>[10]
type JetpackPose = { turn: number; jetpacking: boolean; female: boolean }

const joint = (name: string) => characterPoseJoints.indexOf(`mixamorig:${name}`)
const spine2Index = joint('Spine2')
const neckIndex = joint('Neck')
const leftArmIndex = joint('LeftArm')
const leftForeArmIndex = joint('LeftForeArm')
const leftHandIndex = joint('LeftHand')
const leftUpLegIndex = joint('LeftUpLeg')
const leftLegIndex = joint('LeftLeg')
const leftFootIndex = joint('LeftFoot')
const leftToeIndex = joint('LeftToe_End')
const rightArmIndex = joint('RightArm')
const rightForeArmIndex = joint('RightForeArm')
const rightHandIndex = joint('RightHand')
const rightUpLegIndex = joint('RightUpLeg')
const rightLegIndex = joint('RightLeg')
const rightFootIndex = joint('RightFoot')
const rightToeIndex = joint('RightToe_End')

const jetpackBodyA: Vec3 = [0, 0, 0]
const jetpackBodyB: Vec3 = [0, 0, 0]
const jetpackNozzleA: Vec3 = [0, 0, 0]
const jetpackNozzleB: Vec3 = [0, 0, 0]
const jetpackNozzleGlowA: Vec3 = [0, 0, 0]
const jetpackNozzleGlowB: Vec3 = [0, 0, 0]
const jetpackHandleA: Vec3 = [0, 0, 0]
const jetpackHandleB: Vec3 = [0, 0, 0]
const jetpackSide: Vec3 = [1, 0, 0]
const boxBasis = { side: jetpackSide }
let jetpackAxis: Vec3 = [0, 1, 0]
let jetpackBack: Vec3 = [0, 0, -1]
const jetpackNozzleColor: Vec3 = [0.08, 0.085, 0.1]
const jetpackNozzleGlow: Vec3 = [1, 0.32, 0.04]
const jetpackHandleColor: Vec3 = [0.035, 0.04, 0.055]
const jetpackHandleForearmEnd = 1.22
const jetpackColor: Vec3 = [0.23, 0.25, 0.3]

export function createJetpackItemMesh() {
  const vertices: Vertex[] = []
  addBox(vertices, 0, 0.35, 0, 0.41, 0.50, 0.20, jetpackColor, 0)
  addBox(vertices, 0, 0.40, 0.105, 0.28, 0.30, 0.025, [0.44, 0.47, 0.53], 0)
  for (const side of [-1, 1]) {
    addBox(vertices, side * 0.12, 0.12, 0.03, 0.09, 0.13, 0.10, jetpackNozzleColor, 0)
    addBox(vertices, side * 0.12, 0.055, 0.03, 0.105, 0.06, 0.11, jetpackNozzleGlow, 0.28)
    addBox(vertices, side * 0.235, 0.39, 0, 0.075, 0.045, 0.045, jetpackHandleColor, 0)
    addBox(vertices, side * 0.27, 0.39, -0.07, 0.045, 0.045, 0.17, jetpackHandleColor, 0)
  }
  return new Float32Array(vertices.flat())
}

export function addJetpack(
  target: VertexWriter,
  boxInstances: VertexWriter,
  pose: Vec3[],
  player: JetpackPose,
  turn: TurnBasis,
  light: CharacterLight,
  localReflection: boolean
) {
  setJetpackReferenceBox(pose)
  jetpackBox(target, boxInstances, jetpackBodyA, jetpackBodyB, 0.26, 0.13, jetpackColor, 0.08, player.turn, localReflection, light, turn)
  addJetpackNozzle(target, boxInstances, player, turn, light, localReflection, -0.075, player.jetpacking)
  addJetpackNozzle(target, boxInstances, player, turn, light, localReflection, 0.075, player.jetpacking)
  addJetpackHandle(target, boxInstances, pose, player, turn, light, localReflection, -0.2, pose[rightForeArmIndex], pose[rightHandIndex])
  addJetpackHandle(target, boxInstances, pose, player, turn, light, localReflection, 0.2, pose[leftForeArmIndex], pose[leftHandIndex])
}

function addJetpackNozzle(
  target: VertexWriter,
  boxInstances: VertexWriter,
  player: Pick<JetpackPose, 'turn'>,
  turn: TurnBasis,
  light: CharacterLight,
  localReflection: boolean,
  sideOffset: number,
  active: boolean
) {
  setJetpackBoxPoint(jetpackNozzleA, sideOffset, 0.02, 0.02)
  setJetpackBoxPoint(jetpackNozzleB, sideOffset, -0.03, 0.02)
  jetpackBox(target, boxInstances, jetpackNozzleA, jetpackNozzleB, 0.055, 0.06, jetpackNozzleColor, 0.18, player.turn, localReflection, light, turn)
  setJetpackBoxPoint(jetpackNozzleGlowA, sideOffset, -0.025, 0.02)
  setJetpackBoxPoint(jetpackNozzleGlowB, sideOffset, -0.055, 0.02)
  jetpackBox(
    target,
    boxInstances,
    jetpackNozzleGlowA,
    jetpackNozzleGlowB,
    0.065,
    0.07,
    jetpackNozzleGlow,
    active ? 1.6 : 0.38,
    player.turn,
    localReflection,
    light,
    turn
  )
}

function addJetpackHandle(
  target: VertexWriter,
  boxInstances: VertexWriter,
  pose: Vec3[],
  player: JetpackPose,
  turn: TurnBasis,
  light: CharacterLight,
  localReflection: boolean,
  sideOffset: number,
  elbow: Vec3,
  hand: Vec3
) {
  const sideSign = Math.sign(sideOffset)
  const endSideSpread = (player.female ? 0.06 : 0.08) * characterDimensionScale

  setJetpackPoint(jetpackHandleA, pose, sideOffset, 0.3, 0.17)
  jetpackHandleB[0] = elbow[0]
  jetpackHandleB[1] = elbow[1]
  jetpackHandleB[2] = elbow[2]
  jetpackBox(target, boxInstances, jetpackHandleA, jetpackHandleB, 0.026, 0.026, jetpackHandleColor, 0.12, player.turn, localReflection, light, turn)

  jetpackHandleA[0] = elbow[0]
  jetpackHandleA[1] = elbow[1] - 0.055 * characterDimensionScale
  jetpackHandleA[2] = elbow[2]
  jetpackHandleB[0] = elbow[0] + (hand[0] - elbow[0]) * jetpackHandleForearmEnd + turn.cos * sideSign * endSideSpread
  jetpackHandleB[1] = elbow[1] + (hand[1] - elbow[1]) * jetpackHandleForearmEnd - 0.015 * characterDimensionScale
  jetpackHandleB[2] = elbow[2] + (hand[2] - elbow[2]) * jetpackHandleForearmEnd - turn.sin * sideSign * endSideSpread
  jetpackBox(target, boxInstances, jetpackHandleA, jetpackHandleB, 0.026, 0.026, jetpackHandleColor, 0.12, player.turn, localReflection, light, turn)
}

export function setPoseJetpackNozzles(left: Vec3, right: Vec3) {
  setJetpackBoxPoint(left, -0.075, -0.055, 0.02)
  setJetpackBoxPoint(right, 0.075, -0.055, 0.02)
}

function setJetpackReferenceBox(pose: Vec3[]) {
  setJetpackFrame(pose)
  setJetpackPoint(jetpackBodyA, pose, 0, -0.34, 0.17)
  setJetpackPoint(jetpackBodyB, pose, 0, 1.1, 0.17)
}

function setJetpackBoxPoint(target: Vec3, side: number, along: number, back: number) {
  side *= characterDimensionScale
  along *= characterDimensionScale
  back *= characterDimensionScale
  target[0] = jetpackBodyA[0] + jetpackAxis[0] * along + jetpackSide[0] * side + jetpackBack[0] * back
  target[1] = jetpackBodyA[1] + jetpackAxis[1] * along + jetpackSide[1] * side + jetpackBack[1] * back
  target[2] = jetpackBodyA[2] + jetpackAxis[2] * along + jetpackSide[2] * side + jetpackBack[2] * back
}

function setJetpackFrame(pose: Vec3[]) {
  jetpackAxis = normalize(subtract(pose[neckIndex], pose[spine2Index]))
  const shoulder = subtract(pose[leftArmIndex], pose[rightArmIndex])
  setVec3(jetpackSide, normalize(subtract(shoulder, scale(jetpackAxis, dot(shoulder, jetpackAxis)))))
  jetpackBack = cross(jetpackAxis, jetpackSide)
}

function setJetpackPoint(target: Vec3, pose: Vec3[], side: number, lift: number, back: number) {
  side *= characterDimensionScale
  back *= characterDimensionScale
  const spine = pose[spine2Index]
  const neck = pose[neckIndex]
  const torsoX = neck[0] - spine[0]
  const torsoY = neck[1] - spine[1]
  const torsoZ = neck[2] - spine[2]

  target[0] = spine[0] + torsoX * lift + jetpackSide[0] * side + jetpackBack[0] * back
  target[1] = spine[1] + torsoY * lift + jetpackSide[1] * side + jetpackBack[1] * back
  target[2] = spine[2] + torsoZ * lift + jetpackSide[2] * side + jetpackBack[2] * back
}

export function setJetpackArmPose(pose: Vec3[], turn: TurnBasis) {
  setJetpackArmSide(pose[leftArmIndex], pose[leftForeArmIndex], pose[leftHandIndex], turn, 1)
  setJetpackArmSide(pose[rightArmIndex], pose[rightForeArmIndex], pose[rightHandIndex], turn, -1)
}

function setJetpackArmSide(shoulder: Vec3, elbow: Vec3, hand: Vec3, turn: TurnBasis, sign: -1 | 1) {
  const upperLength = distance(shoulder, elbow)
  const foreArmLength = distance(elbow, hand)
  const sideX = turn.cos * sign
  const sideZ = -turn.sin * sign
  const forwardX = turn.sin
  const forwardZ = turn.cos

  elbow[0] = shoulder[0] + sideX * 0.02 * characterDimensionScale
  elbow[1] = shoulder[1] - upperLength
  elbow[2] = shoulder[2] + sideZ * 0.02 * characterDimensionScale
  hand[0] = elbow[0] + forwardX * foreArmLength
  hand[1] = elbow[1]
  hand[2] = elbow[2] + forwardZ * foreArmLength
}

export function setJetpackLegPose(pose: Vec3[], turn: TurnBasis) {
  const backX = -turn.sin
  const backZ = -turn.cos

  setAirborneLegSide(pose[leftUpLegIndex], pose[leftLegIndex], pose[leftFootIndex], pose[leftToeIndex], backX, backZ)
  setAirborneLegSide(pose[rightUpLegIndex], pose[rightLegIndex], pose[rightFootIndex], pose[rightToeIndex], backX, backZ)
}

function setAirborneLegSide(hip: Vec3, knee: Vec3, foot: Vec3, toe: Vec3, backX: number, backZ: number) {
  const upperLength = distance(hip, knee)
  const lowerLength = distance(knee, foot)
  const footLength = distance(foot, toe)
  const kneeBack = Math.min(0.12 * characterDimensionScale, upperLength * 0.45)
  const footBack = Math.min(0.18 * characterDimensionScale, lowerLength * 0.55)
  const toeForward = Math.min(0.07 * characterDimensionScale, footLength * 0.75)

  knee[0] = hip[0] + backX * kneeBack
  knee[1] = hip[1] - Math.sqrt(Math.max(0, upperLength * upperLength - kneeBack * kneeBack))
  knee[2] = hip[2] + backZ * kneeBack
  foot[0] = knee[0] + backX * footBack
  foot[1] = knee[1] - Math.sqrt(Math.max(0, lowerLength * lowerLength - footBack * footBack))
  foot[2] = knee[2] + backZ * footBack
  toe[0] = foot[0] - backX * toeForward
  toe[1] = foot[1] - Math.sqrt(Math.max(0, footLength * footLength - toeForward * toeForward))
  toe[2] = foot[2] - backZ * toeForward
}

function distance(a: Vec3, b: Vec3) {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const dz = b[2] - a[2]

  return Math.sqrt(dx * dx + dy * dy + dz * dz)
}

function jetpackBox(
  target: VertexWriter,
  instances: VertexWriter,
  from: Vec3,
  to: Vec3,
  width: number,
  depth: number,
  color: Vec3,
  glow: number,
  heading: number,
  local: boolean,
  light: CharacterLight,
  turn: TurnBasis
) {
  addCharacterBox(
    target,
    instances,
    from,
    to,
    width * characterDimensionScale,
    depth * characterDimensionScale,
    color,
    glow,
    heading,
    local,
    light,
    characterJetpackMaterial,
    turn.sin,
    turn.cos,
    boxBasis
  )
}
