import type { Frustum } from './camera-matrix.ts'
import type { CrowdBoxBatch } from './crowd-boxes.ts'
import { indoors } from './venue.ts'
import { sink, washroom } from './washroom.ts'

import { miniThighShadowEnd, miniThighStart, skirtWaistRise, torsoHemFloor, torsoWidthScale } from './character-body-profile.ts'
import { sampleDancePose } from './character-dances.ts'
import {
  characterDimensionScale,
  characterHeadSideJoint,
  characterScale,
  characterSoleHeight,
  picnicHipHeight,
  picnicSeatLift,
  picnicTorsoPitch,
  shoe,
  sitDownDuration,
  strollerHandle
} from './character-data.ts'
import { addWalkingDog } from './character-dog-mesh.ts'
import { addFacialHair } from './character-facial-hair.ts'
import { addFittedTop } from './character-fitted-top.ts'
import { drawBatchedGarment, drawGarment, type GarmentPart, GarmentPoseBatch } from './character-garment-mesh.ts'
import type { VertexWriter } from './character-geometry.ts'
import {
  addCharacterBox,
  addCharacterQuad,
  characterBoxBottom,
  characterMaterial,
  characterSurfaceMaterial,
  reserveFloats,
  vertexWriterData
} from './character-geometry.ts'
import { addCharacterHat } from './character-hat.ts'
import { addCharacterHood } from './character-hood.ts'
import { addJetpack, setJetpackArmPose, setJetpackLegPose } from './character-jetpack.ts'
import { jumpEndSpeed, landingBlendDuration } from './character-jump.ts'
import { calfKneeHeight, characterHead, characterParts, characterPoseJoints, characterPoseJointSet, hairScale } from './character-parts.ts'
import { placeCharacterPose, sampleBasePose, sampleCharacterPose, sampleClipPose, sampleStandingPose } from './character-rig.ts'
import { drawSprayer, poseSprayArm } from './character-sprayers.ts'
import { hasShavedSides } from './character-street-hair.ts'
import { addStroller } from './character-stroller.ts'
import {
  accessories,
  avatarAge,
  clubNeckwear,
  hasBareArms,
  hasJetpack,
  hasLongSleeves,
  hats,
  isFittedTop,
  isLingerieBottom,
  isTrackJacket,
  jewelryGold,
  resolvePlayerStyle,
  sockStyles,
  swimwearFor
} from './character-style.ts'
import { breakdanceClip, danceCount, danceFps, gestureDuration, waveClip, waveClipTime } from './dance-assets.ts'
import { createDancerBatch, createDancerClip, cullDancers, type DancerBatch } from './dancer-batch.ts'
import { beachWidth, shoreDistance, wadingDepth } from './island.ts'
import { add, cross, dot, lengthSq, lerpVec3, mix, normalize, scale, setVec3, smoothstep, subtract } from './math.ts'
import type { SprayPose, Sprays } from './sprays.ts'
import { swing, swingAngle } from './tree-swing.ts'
import type {
  CharacterAnimationMode,
  CharacterRig,
  HairMesh,
  PicnicPose,
  Player,
  PlayerStyle,
  PoseBlendCache,
  ResolvedPlayerStyle,
  SampledPose,
  Vec3
} from './types.ts'

export type CharacterInput = {
  seed?: number
  jumpPositionIncludesLift?: boolean
  animationTime?: Player['animationTime']
  gesture?: Player['gesture']
  jetpackFlight?: Player['jetpackFlight']
  travelJetpack?: boolean
  input?: Vec3
  position: Vec3
  turn: number
  motionBlend: number
  mode?: CharacterAnimationMode
  modeTime?: number
  ledge?: Player['ledge']
  waterEntrySpeed?: number
  handWashTime?: number
  seated?: boolean
  seatPose?: Player['seatPose']
  driving?: Player['driving']
  picnic?: Player['picnic']
  dog?: Player['dog']
  crowdDancer?: Player['crowdDancer']
  distance?: number
  idleClipIndex: number
  danceStartedAt?: number
  style: PlayerStyle
  resolvedStyle?: ResolvedPlayerStyle
}

type Garment = 'top' | 'bottom' | 'footwear'
type LimbBox = { start: number; end: number; color: Vec3; width: number; depth: number; garment?: Garment; skin: boolean }
export type CharacterPreviewItem = Garment | 'accessory' | 'face'
type TurnBasis = { cos: number; sin: number }
type BodyBasis = TurnBasis & { heading: number; side: Vec3; front: Vec3; jointAxes: Vec3[]; jointMask: number }
const renderBodyBasis: BodyBasis = {
  cos: 1,
  sin: 0,
  heading: 0,
  side: [1, 0, 0],
  front: [0, 0, 1],
  jointAxes: [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]],
  jointMask: 0
}
const bodyArmFix: Vec3 = [0, 0, 0]
const partJoint = { center: [0, 0, 0] as Vec3, axis: [0, 0, 0] as Vec3, across: [0, 0, 0] as Vec3, height: 0 }
const forearmJointCenter: Vec3 = [0, 0, 0]
const jointTip: Vec3 = [0, 0, 0]
const thighUp: Vec3 = [0, 0, 0]
const thighDirection: Vec3 = [0, 0, 0]
const thighStretch: Vec3 = [0, 0, 0]

type Placement = Pick<CharacterInput, 'position' | 'turn'>
type PoseTransition = Placement & {
  lastFrame: number
  mode: CharacterInput['mode'] | 'hang' | 'seated'
  dance?: Int16Array
  startedAt: number
  duration: number
  waterEntrySpeed: number
  seatFrom?: Placement
  from: Vec3[]
  pose: Vec3[]
}
const poseJointIndices = new Map(characterPoseJoints.map((name, index) => [name, index]))
function jointIndex(name: string) {
  const index = poseJointIndices.get(name)
  if (index === undefined) throw new Error(`Missing pose joint ${name}`)
  return index
}
const spine2Index = jointIndex('mixamorig:Spine2')
const neckIndex = jointIndex('mixamorig:Neck')
const hipsIndex = jointIndex('mixamorig:Hips')
const leftArmIndex = jointIndex('mixamorig:LeftArm')
const rightArmIndex = jointIndex('mixamorig:RightArm')
const leftUpLegIndex = jointIndex('mixamorig:LeftUpLeg')
const rightUpLegIndex = jointIndex('mixamorig:RightUpLeg')
const leftLegIndex = jointIndex('mixamorig:LeftLeg')
const rightLegIndex = jointIndex('mixamorig:RightLeg')
const leftFootIndex = jointIndex('mixamorig:LeftFoot')
const rightFootIndex = jointIndex('mixamorig:RightFoot')
const legChains = ['Left', 'Right'].map(side => ['UpLeg', 'Leg', 'Foot', 'ToeBase', 'Toe_End'].map(joint => jointIndex(`mixamorig:${side}${joint}`)))
const picnicArms = ['Left', 'Right'].map(side => ['ForeArm', 'Hand'].map(joint => jointIndex(`mixamorig:${side}${joint}`)))
const headTopIndex = jointIndex('mixamorig:HeadTop_End')
const headIndex = jointIndex('mixamorig:Head')
const headSideIndex = jointIndex(characterHeadSideJoint)
const arms = ['Left', 'Right'].map(side => ['Arm', 'ForeArm', 'Hand'].map(joint => jointIndex(`mixamorig:${side}${joint}`)))
const waveJoints = [...arms.flat(), neckIndex, headIndex, headTopIndex, headSideIndex]
const characterPartPlans = characterParts.map(part => {
  const sideIndex = part.from.startsWith('mixamorig:Left') ? 0 : 1
  const side = sideIndex === 0 ? 1 : -1
  return {
    part,
    sideIndex,
    side,
    endpoints: { a: [0, 0, 0] as Vec3, b: [0, 0, 0] as Vec3, draw: 0 },
    limbBoxes: new WeakMap<ResolvedPlayerStyle, LimbBox[]>(),
    fromIndex: jointIndex(part.from),
    toIndex: jointIndex(part.to),
    start: part.start ?? 0,
    end: part.end ?? 1,
    forearm: part.top === 'forearm',
    armOffset: part.armOffset ?? 0,
    lift: part.lift ?? 0,
    armSide: part.armOffset ? side : 0
  }
})
let endpointDraw = 0
function findPartPlan(test: (plan: (typeof characterPartPlans)[number]) => boolean) {
  const plan = characterPartPlans.find(test)
  if (!plan) throw new Error('Missing character part plan')
  return plan
}
const limbStart = characterPartPlans.findIndex(({ part }) => part.top === 'sleeve')
const torsoWidth = findPartPlan(({ part }) => part.top === 'torso').part.width
const upperSleeve = characterPartPlans[limbStart].part
const forearm = findPartPlan(plan => plan.forearm).part

function wearsJewelryOnSide(index: number, side: number) {
  return index === 0 || index === (side === 1 ? 1 : 2)
}
const hoodieSleeveScale = 1.12
const leashForearm = findPartPlan(({ part }) => part.to === 'mixamorig:LeftHand')
const shoePlans = characterPartPlans.filter(plan => plan.part.color === shoe)
const jumpStartBottoms = new WeakMap<CharacterRig, number>()
const poseOrigin: Vec3 = [0, 0, 0]
const unturnedPose: TurnBasis = { cos: 1, sin: 0 }
const takeoffBlendDuration = 0.12
const ledgeBlendDuration = 0.36
const danceEnterBlendDuration = 0.28
const danceExitBlendDuration = 0.20
const partA: Vec3 = [0, 0, 0]
const partB: Vec3 = [0, 0, 0]
const pieceA: Vec3 = [0, 0, 0]
const pieceB: Vec3 = [0, 0, 0]
const leather: Vec3 = [0.075, 0.048, 0.036]
const frames: Vec3 = [0.07, 0.075, 0.095]
const glassesLens: Vec3 = [0.035, 0.018, 0.01]
const glassesFrame: Vec3 = [0.07, 0.038, 0.018]
const skirtA: Vec3 = [0, 0, 0]
const skirtB: Vec3 = [0, 0, 0]
const skirtC: Vec3 = [0, 0, 0]
const skirtD: Vec3 = [0, 0, 0]
const skirtE: Vec3 = [0, 0, 0]
const skirtF: Vec3 = [0, 0, 0]
const skirtG: Vec3 = [0, 0, 0]
const skirtH: Vec3 = [0, 0, 0]
const crownBasis: { side: Vec3 } = { side: [0, 0, 0] }
const hairSide: Vec3 = [0, 0, 0]
const hairUp: Vec3 = [0, 0, 0]
const hairForward: Vec3 = [0, 0, 0]
const headBasis = { side: hairSide, up: hairUp, front: hairForward }
const danceArmBasis = { side: [0, 0, 0] as Vec3, front: [0, 0, 0] as Vec3 }
const fittingPairs = characterPoseJoints.flatMap((name, left) => name.includes(':Left') ? [[left, jointIndex(name.replace(':Left', ':Right'))]] : [])

function standForFitting(pose: Vec3[], origin: Vec3, turn: number) {
  // Mirror the standing clip about its hips so both sleeves and both hems can be inspected.
  const right: Vec3 = [Math.cos(turn), 0, -Math.sin(turn)]
  const forward: Vec3 = [Math.sin(turn), 0, Math.cos(turn)]
  const hipDepth = dot(subtract(pose[hipsIndex], origin), forward)
  const neckDepth = dot(subtract(pose[neckIndex], origin), forward)
  const footSpread = dot(subtract(pose[legChains[0][2]], pose[legChains[1][2]]), right) * 0.5
  for (const [left, other] of fittingPairs) {
    const l = pose[left], r = pose[other]
    const joint = characterPoseJoints[left]
    const foot = joint.includes('Toe')
    const width = dot(subtract(l, r), right) * 0.5
    const spread = foot ? mix(footSpread, width, 0.4) : width
    const center = scale(add(l, r), 0.5)
    const z = dot(subtract(center, origin), forward) - (joint.endsWith('Arm') || joint.endsWith('Hand') ? neckDepth : hipDepth)
    for (const [point, sign] of [[l, 1], [r, -1]] as const) {
      setPoint(point, origin[0] + right[0] * spread * sign + forward[0] * z, center[1], origin[2] + right[2] * spread * sign + forward[2] * z)
    }
  }
  for (const i of [hipsIndex, spine2Index, neckIndex, headIndex, headTopIndex]) {
    const p = pose[i]
    p[0] = origin[0]
    p[2] = origin[2]
  }
  setPointSum(pose[headSideIndex], pose[headIndex], right)
}

function walkPoseTime(character: CharacterInput) {
  return 0.47 + (character.distance ?? 0) * 0.61
}

// Berlin pedestrians step by distance and stagger their idle clip by seed.
function basePoseTime(rig: CharacterRig, actor: CharacterInput, time: number) {
  if (actor.modeTime !== undefined && (actor.mode === 'walk' || actor.mode === 'stand')) {
    if (actor.mode === 'walk') {
      const clip = rig.clips.walk
      return (Math.round(actor.modeTime * 64) % 64) / 64 * clip.duration / clip.ticksPerSecond
    }
    const clip = rig.clips.stand
    const duration = clip.duration / clip.ticksPerSecond
    const frames = Math.ceil(duration * 60)
    const cycle = time / duration + ((actor.seed ?? 0) % 127) / 127
    return (Math.floor(cycle * frames) % frames) / frames * duration
  }
  return actor.mode === 'walk' ? walkPoseTime(actor) : time
}

function idleClipIndex(character: CharacterInput) {
  return character.idleClipIndex
}

function characterDance(player: Pick<CharacterInput, 'idleClipIndex' | 'crowdDancer' | 'mode' | 'seated'>, options: BuildOptions) {
  if (player.seated || player.mode === 'jump' || player.mode === 'swimStand' || player.mode === 'swimMove') return undefined
  return options.dances?.[player.idleClipIndex] ?? (player.crowdDancer && player.idleClipIndex > 0 ? options.crowdDanceFallback : undefined)
}

const earringRing = Array.from({ length: 8 }, (_, i) => ({
  cos: Math.cos(i * Math.PI / 4),
  sin: Math.sin(i * Math.PI / 4),
  outer: [0, 0, 0] as Vec3,
  inner: [0, 0, 0] as Vec3
}))
const necklaceCurve = [-1, -0.5, 0, 0.5, 1].map(t => ({
  side: t * 0.26,
  sag: 1 - t * t,
  front: 0.586 - 0.09 * t * t,
  lower: [0, 0, 0] as Vec3,
  upper: [0, 0, 0] as Vec3
}))
const earringMetal: Vec3 = [0.79, 0.76, 0.73]
const jewelryMask = accessories.Bracelet | accessories.Necklace

function addRenderedCharacter(
  target: VertexWriter,
  boxInstances: VertexWriter,
  hairInstances: VertexWriter,
  player: CharacterInput,
  options: BuildOptions,
  pose: Vec3[],
  local: boolean,
  spray?: SprayPose
) {
  const style = player.resolvedStyle ?? resolvePlayerStyle(player.style)
  // Age scaling still adjusts interleaved vertices after fitting.
  target.packGarmentPose = !!(target.garmentColorBudget || player.crowdDancer) && style.age.size === 1
  const jewelry = player.style.accessoryIndex & jewelryMask
  const handsFixed = !!player.seated || style.age.stroller
  const garments = options.garments.begin(target, options.previewItem ? undefined : style)
  const partCount = characterPartPlans.length
  const washTime = player.handWashTime
  bodyArmFix.fill(handsFixed || washTime !== undefined ? 1 : 0)
  const item = local ? options.previewItem : undefined
  const travelJetpack = local && options.character.travelJetpack
  const jetpack = travelJetpack || hasJetpack(player.style)
  const flight = player.jetpackFlight ?? 'ground'
  const swimming = player.mode === 'swimStand' || player.mode === 'swimMove'
  const stroller = style.age.stroller && !swimming && !travelJetpack
  const seatPose = player.seatPose
  const dance = player.gesture || characterDance(player, options)
  const sleeping = seatPose === 'sleeping' && !!options.rig.seatedClips
  const armBasis = (sleeping || dance && !handsFixed) ? danceArmBasis : undefined
  const heading = player.turn
  const cos = Math.cos(heading), sin = Math.sin(heading)
  const turn = renderBodyBasis
  turn.heading = heading
  turn.cos = cos
  turn.sin = sin
  setPoint(turn.side, cos, 0, -sin)
  setPoint(turn.front, sin, 0, cos)
  turn.jointMask = 0
  const vertexStart = target.length, boxStart = boxInstances.length, hairStart = hairInstances.length
  if (stroller) {
    poseStrollerArms(pose, player.position, turn, style.female)
  } else if (jetpack && !player.seated && !swimming && !dance && !handsFixed) {
    setJetpackArmPose(pose, turn)
  }
  if (flight !== 'ground' && (travelJetpack || player.mode !== 'jump' && player.input && lengthSq(player.input) > 0)) {
    setJetpackLegPose(pose, turn)
  }
  if (washTime !== undefined && !handsFixed) {
    // Lift before reaching over the rim, then retract before lowering the arms.
    const phase = Math.min(washTime, sink.duration - washTime)
    const lift = smoothstep(0, .13, phase), extend = smoothstep(0, .28, phase)
    const rim = washroom.floor + sink.rim
    const stroke = Math.sin(washTime * 12)
    for (const [index, [arm, forearm, hand]] of arms.entries()) {
      const shoulder = pose[arm], elbow = pose[forearm], wrist = pose[hand]
      const side = index === 0 ? 1 : -1
      const rub = stroke * side
      const reach = sink.reach + rub * 0.045
      const offset = side * (0.036 + rub * 0.012)
      elbow[0] = mix(elbow[0], shoulder[0] + sin * .13, extend)
      elbow[1] = mix(elbow[1], rim + .14, lift)
      elbow[2] = mix(elbow[2], shoulder[2] + cos * .13, extend)
      wrist[0] = mix(wrist[0], player.position[0] + sin * reach + cos * offset, extend)
      wrist[1] = mix(wrist[1], rim + .068 + rub * .012, lift)
      wrist[2] = mix(wrist[2], player.position[2] + cos * reach - sin * offset, extend)
    }
  }
  const draw = ++endpointDraw
  updateHeadBasis(pose[headIndex], pose[headTopIndex], pose[headSideIndex])
  if (armBasis) {
    if (sleeping) {
      // Keep the shoulders level across the bench as the head turns independently.
      const spine = subtract(pose[neckIndex], pose[hipsIndex])
      setPoint(armBasis.side, ...normalize([-spine[2], 0, spine[0]]))
      setPoint(armBasis.front, ...normalize(cross(armBasis.side, spine)))
    } else updateDanceArmBasis(pose, armBasis)
  }
  if (spray) {
    for (let i = 0; i < arms.length; i++) {
      const hand = i === 0 ? spray.foam : spray.bubble
      if (!hand.weight) continue
      const [arm, forearm, wrist] = arms[i]
      poseSprayArm(pose[arm], pose[forearm], pose[wrist], armBasis?.side ?? turn.side, spray.angle, i === 0, hand.weight, options.time)
    }
  }

  const crossedLap = player.seated && seatPose === 'bench' && style.female
  const lapFloor = player.seated && (player.picnic || crossedLap) ? player.position[1] : undefined
  // The skirt shell and the clipped leg segments follow the same animated hem.
  const swinging = seatPose === 'swing'
  const fittedSkirt = style.bottomMode === 'skirt' && (!item || item === 'bottom')
    ? skirtFit(
      pose,
      style.bottomCut === 'pleated' ? 0.60 : 0.92,
      armBasis?.side ?? turn.side,
      lapFloor,
      crossedLap || swinging ? turn.side : undefined,
      swinging
    )
    : undefined
  const garmentHair = !item && !style.hoodUp && !style.hatIndex ? player.style.hairIndex : 0
  for (let index = 0; index < partCount; index++) {
    const part = characterPartPlans[index]
    const armFix = bodyArmFix[part.armSide + 1]
    addCharacterPart(
      garments,
      boxInstances,
      pose,
      part,
      player,
      seatPose,
      turn,
      style,
      options.light,
      local,
      false,
      armFix,
      draw,
      undefined,
      armBasis,
      undefined,
      item,
      garmentHair,
      false,
      jewelry,
      fittedSkirt
    )
    if (spray && part.forearm) {
      const left = part.sideIndex === 0
      const hand = left ? spray.foam : spray.bubble
      if (hand.weight > .01) {
        const { a, b } = part.endpoints
        drawSprayer(target, boxInstances, a, b, hand, spray.angle, left)
      }
    }
  }
  if (style.bottomMode === 'skirt' && (!item || item === 'bottom')) {
    addCharacterSkirt(garments, pose, style, options.light, local, false, undefined, false, fittedSkirt)
  }
  garments.finish()
  if (jetpack && (!item || item === 'accessory')) {
    addJetpack(
      target,
      boxInstances,
      pose,
      { turn: player.turn, female: style.female, jetpacking: flight === 'thrust' || flight === 'sputter' },
      turn,
      options.light,
      local
    )
  }

  if (item) return true

  const { hairIndex } = player.style
  if (hairIndex !== 0 && !style.hoodUp && !style.hatIndex) {
    const hair = options.hairStyles[hairIndex - 1]
    if (!hair) throw new Error(`Missing mesh for hairstyle ${hairIndex} (${options.hairStyles.length} available)`)
    const { b } = rawPartEndpoints(draw, pose, characterPartPlans[0])
    addHairInstance(hairInstances, hair.index, b, style.hairColor, style.tipColor, hasShavedSides(hairIndex) ? style.skin : undefined)
  }
  const size = style.age.size
  if (size !== 1) {
    const pivot: Vec3 = [player.position[0], player.position[1] - (player.seated ? 0 : characterSoleHeight), player.position[2]]
    scaleCharacterDraw(target, vertexStart, 11, 0, 1, 0, 0, pivot, size)
    scaleCharacterDraw(boxInstances, boxStart, 17, 0, 2, 6, 12, pivot, size)
    scaleCharacterDraw(hairInstances, hairStart, 19, 1, 1, 4, 13, pivot, size)
  }
  if (stroller) {
    addStroller(target, undefined, player.position, player.turn, player.distance ?? 0, style.skin)
  }
  return true
}

function addLeashedDog(
  target: VertexWriter,
  boxes: VertexWriter,
  shadow: VertexWriter | undefined,
  dog: NonNullable<Player['dog']>,
  player: CharacterInput,
  style: ResolvedPlayerStyle,
  pose: Vec3[],
  options: BuildOptions,
  local: boolean
) {
  let grip: Vec3 | undefined
  if (!options.previewItem) {
    const turn = { cos: Math.cos(player.turn), sin: Math.sin(player.turn) }
    setPartEndpoints(pose, leashForearm, turn, style.female)
    const { size } = style.age
    const ground = player.position[1] - (player.seated ? 0 : characterSoleHeight)
    grip = [mix(player.position[0], partB[0], size), mix(ground, partB[1], size), mix(player.position[2], partB[2], size)]
  }
  const [x, y, z] = dog.position
  const [eyeX, eyeY, eyeZ] = options.cameraPosition
  const simple = !local && (x - eyeX) ** 2 + (y - eyeY) ** 2 + (z - eyeZ) ** 2 > 18 ** 2
  addWalkingDog(target, boxes, shadow, dog, player.style.dogColorIndex, grip, options.time, local, options.light, simple)
}

// The square shell clears the brow and drops behind the cheeks.
function scaleCharacterDraw(
  writer: VertexWriter,
  start: number,
  stride: number,
  origin: number,
  points: number,
  firstAxis: number,
  endAxis: number,
  pivot: Vec3,
  size: number
) {
  const { data, length } = writer
  for (let i = start; i < length; i += stride) {
    for (let point = 0; point < points; point++) {
      for (let axis = 0; axis < 3; axis++) {
        const index = i + origin + point * 3 + axis
        data[index] = mix(pivot[axis], data[index], size)
      }
    }
    for (let axis = firstAxis; axis < endAxis; axis++) data[i + axis] *= size
  }
}

function poseStrollerArms(pose: Vec3[], position: Vec3, turn: TurnBasis, female: boolean) {
  const width = female ? 0.079 : 0.106
  const ground = position[1] - characterSoleHeight
  for (const [shoulderIndex, elbowIndex, handIndex] of arms) {
    const shoulder = pose[shoulderIndex], elbow = pose[elbowIndex], hand = pose[handIndex]
    const upper = separation(elbow, shoulder)
    const lower = separation(hand, elbow)
    const side = Math.sign(dot(subtract(shoulder, pose[spine2Index]), [turn.cos, 0, -turn.sin]))
    const shoulderShift = side * width
    shoulder[0] += shoulderShift * turn.cos
    shoulder[2] -= shoulderShift * turn.sin
    const grip = side * (strollerHandle.width / 2 - 0.02)
    setPoint(
      hand,
      position[0] + grip * turn.cos + strollerHandle.forward * turn.sin,
      ground + strollerHandle.height,
      position[2] - grip * turn.sin + strollerHandle.forward * turn.cos
    )
    const reach = subtract(hand, shoulder)
    const distance = Math.hypot(...reach)
    const axis = scale(reach, 1 / distance)
    const pole: Vec3 = [side * turn.cos * 0.24, -1, -side * turn.sin * 0.24]
    const bend = normalize(subtract(pole, scale(axis, dot(pole, axis))))
    const length = Math.min(distance, upper + lower)
    const along = (upper * upper - lower * lower + length * length) / (2 * length)
    const down = Math.sqrt(Math.max(0, upper * upper - along * along))
    setPoint(elbow, ...add(add(shoulder, scale(axis, along * distance / length)), scale(bend, down)))
  }
}

function usesBasePose(player: CharacterInput, rig: CharacterRig) {
  return !player.ledge && player.mode !== 'jump' && player.mode !== 'swimStand' && player.mode !== 'swimMove'
    && !(player.seated && !player.picnic && seatedClip(rig, player))
}

function renderPose(
  rig: CharacterRig,
  time: number,
  player: CharacterInput,
  basePose: SampledPose | undefined,
  blendCache: PoseBlendCache | undefined,
  placedPose: Vec3[] | undefined,
  cacheFrame: number,
  transition: PoseTransition | undefined,
  dance?: Int16Array,
  clubTime?: number
) {
  const mode = player.seated ? 'seated' : player.ledge ? 'hang' : player.mode
  const jumping = mode === 'jump'
  const swimOffset = player.mode === 'swimStand' ? -0.92 : player.mode === 'swimMove' ? -0.34 : 0
  if (transition && (transition.mode !== mode || transition.dance !== dance)) {
    const previousMode = transition.mode
    const danceChanged = transition.dance !== dance
    transition.mode = mode
    transition.dance = dance
    const changingSeat = previousMode === 'seated' || mode === 'seated'
    const swimTransition = swimOffset !== 0 || previousMode === 'swimStand' || previousMode === 'swimMove'
    if (
      transition.pose.length
      && (changingSeat || danceChanged || swimTransition || jumping || previousMode === 'jump' || mode === 'hang' || previousMode === 'hang')
    ) {
      const previous = transition.pose
      transition.pose = transition.from
      transition.from = previous
      // Physics reserves or releases the seat immediately. Start the visual
      // motion at the last displayed position, even if a rise was interrupted.
      if (changingSeat || transition.seatFrom) {
        transition.seatFrom = { position: [...transition.position], turn: transition.turn }
      }
      transition.startedAt = time
      if (mode === 'seated') transition.duration = sitDownDuration
      else if (mode === 'hang') transition.duration = ledgeBlendDuration
      else if (swimTransition) transition.duration = 0.35
      else if (jumping) transition.duration = takeoffBlendDuration
      else if (changingSeat) transition.duration = mode === 'stand' ? .36 : .2
      else if (previousMode === 'jump' || previousMode === 'hang') transition.duration = landingBlendDuration
      else transition.duration = dance ? danceEnterBlendDuration : danceExitBlendDuration
      // A jump off the beach reaches the sea at the end of the jump arc.
      transition.waterEntrySpeed = swimOffset !== 0 ? player.waterEntrySpeed ?? (previousMode === 'jump' ? jumpEndSpeed : 0) : 0
    }
  }

  // Keep the source pose relative to the avatar as it moves and turns.
  const relative = !!transition || player.seated
  const position = relative ? poseOrigin : player.position
  const turn = relative ? 0 : player.turn
  const target = transition?.pose ?? placedPose
  const clip = player.seated && !player.picnic ? seatedClip(rig, player) : undefined
  let pose: Vec3[]
  if (clip) pose = sampleSeatedPose(clip, time, target ?? [], player, rig)
  else if (player.ledge) pose = hangCharacterPose(rig, player.ledge, avatarAge(player.style).size, target)
  else if (dance && clubTime !== undefined) {
    const sample = sampleClubDance(dance, clubClipTime(clubTime, player.idleClipIndex))
    // Only transitions edit the local pose. Placement writes to a separate buffer.
    pose = transition ? copyDancePoints(sample, transition.pose) : sample
  } else if (dance) pose = dancePose(dance, Math.max(0, time - (player.danceStartedAt ?? 0)), target ?? [])
  else {
    const sample = relative
      ? { position, turn, mode: player.mode, modeTime: player.modeTime, motionBlend: player.motionBlend, idleClipIndex: player.idleClipIndex }
      : player
    pose = sampleCharacterPose(
      rig,
      time,
      sample,
      characterPoseJoints,
      characterPoseJointSet,
      characterScale,
      basePose,
      blendCache,
      target,
      cacheFrame
    )
  }
  if (player.seated && !clip) {
    if (player.picnic) picnicCharacterPose(pose, player.picnic.pose, avatarAge(player.style).size)
    else seatCharacterPose(pose)
  }
  const height = position[1]
  // Network jumps carry a takeoff height. Local physics already includes the vertical displacement.
  // Blend the waterline offset together with the limbs so a stroke starts at the visible waterline.
  if (!player.seated && !dance && !player.ledge) {
    const waterline = height - characterSoleHeight + (swimOffset ? wadingDepth : 0)
    groundCharacterPose(pose, waterline + swimOffset, jumping && !player.jumpPositionIncludesLift ? height + jumpStartBottom(rig) : undefined)
    if (player.mode === 'swimMove') liftSwimHead(pose, waterline, turn)
  }

  if (transition) {
    // Include the on-foot jetpack arm position in the pose being blended.
    if (!player.seated && !dance && swimOffset === 0 && (player.travelJetpack || hasJetpack(player.style))) setJetpackArmPose(pose, unturnedPose)
    const elapsed = time - transition.startedAt
    let weight = 1 - smoothstep(0, transition.duration, elapsed)
    setVec3(transition.position, player.position)
    transition.turn = player.turn
    const from = transition.seatFrom
    if (from && weight > 0) {
      // Turn toward the seat's heading before bending the knees. Interpolate
      // the feet and cushion origins together with their respective poses.
      const delta = player.turn - from.turn
      const angle = Math.atan2(Math.sin(delta), Math.cos(delta))
      const lead = player.seated ? .22 * Math.abs(angle) / Math.PI : 0
      transition.turn = from.turn + angle * smoothstep(0, transition.duration - lead, elapsed)
      weight = 1 - smoothstep(lead, transition.duration, elapsed)
      lerpVec3(transition.position, from.position, weight)
    } else transition.seatFrom = undefined
    if (weight > 0) {
      // Preserve the impact velocity at contact and ease it to zero at the end of the blend.
      const remaining = 1 - elapsed / transition.duration
      const carry = transition.waterEntrySpeed * elapsed * remaining ** 2
      for (const [index, point] of pose.entries()) {
        lerpVec3(point, transition.from[index], weight)
        point[1] -= carry
      }
    }
    return placeCharacterPose(pose, transition.position, transition.turn, 1, placedPose)
  }

  return player.seated || dance || player.ledge ? placeCharacterPose(pose, player.position, player.turn, 1, placedPose) : pose
}

function hangCharacterPose(rig: CharacterRig, ledge: NonNullable<CharacterInput['ledge']>, size: number, target?: Vec3[]) {
  const pose = sampleStandingPose(rig, 0, characterPoseJoints, characterPoseJointSet, 0, target)
  placeCharacterPose(pose, poseOrigin, 0, characterScale, pose)

  const shoulders = arms.map(([shoulder]) => pose[shoulder])
  const shoulderY = (shoulders[0][1] + shoulders[1][1]) / 2
  const shoulderZ = (shoulders[0][2] + shoulders[1][2]) / 2
  let handY = 0, handZ = 0
  for (const [arm, forearm, hand] of arms) {
    const shoulder = pose[arm], elbow = pose[forearm], wrist = pose[hand]
    const upper = separation(elbow, shoulder)
    const lower = separation(wrist, elbow)
    setPoint(shoulder, shoulder[0], shoulderY, shoulderZ)
    // Nearly straight upper arms, with the forearms bent forward onto the ledge.
    setPoint(elbow, shoulder[0], shoulderY + upper * 0.89, shoulderZ + upper * 0.456)
    setPoint(wrist, elbow[0], elbow[1] + lower * 0.48, elbow[2] + lower * 0.877)
    handY += wrist[1] / arms.length
    handZ += wrist[2] / arms.length
  }

  for (const [side, [upper, knee, foot, toe, end]] of legChains.entries()) {
    const hip = pose[upper], joint = pose[knee], ankle = pose[foot]
    const thigh = separation(joint, hip)
    const shin = separation(ankle, joint)
    const toes = separation(pose[toe], ankle)
    const footLength = separation(pose[end], ankle)
    const lift = side === 0 ? 0.23 : 0.07, bend = side === 0 ? 0.45 : 0.20
    setPoint(joint, hip[0], hip[1] - thigh * Math.sqrt(1 - lift ** 2), hip[2] + thigh * lift)
    setPoint(ankle, joint[0], joint[1] - shin * Math.sqrt(1 - bend ** 2), joint[2] - shin * bend)
    setPoint(pose[toe], ankle[0], ankle[1] - toes * 0.88, ankle[2] + toes * 0.475)
    setPoint(pose[end], ankle[0], ankle[1] - footLength * 0.88, ankle[2] + footLength * 0.475)
  }

  // Anchor the rendered hands, including their extension beyond the wrist, after age scaling.
  const rise = (ledge.rise + characterSoleHeight) / size - characterSoleHeight - handY - 0.08
  const reach = ledge.distance / size - handZ - 0.045
  for (const point of pose) {
    point[1] += rise
    point[2] += reach
  }
  return pose
}

function liftSwimHead(pose: Vec3[], waterline: number, turn: number) {
  const head = pose[headIndex], top = pose[headTopIndex], side = pose[headSideIndex]
  const topLength = separation(top, head)
  const sideLength = separation(side, head)
  const sin = Math.sin(turn), cos = Math.cos(turn)
  const tilt = Math.PI / 24
  // Raise the neck with the head when the stroke would otherwise submerge the mouth.
  const lift = Math.max(0, waterline + 0.08 - head[1])
  head[1] += lift
  pose[neckIndex][1] += lift
  setPoint(top, head[0] - sin * Math.sin(tilt) * topLength, head[1] + Math.cos(tilt) * topLength, head[2] - cos * Math.sin(tilt) * topLength)
  setPoint(side, head[0] + cos * sideLength, head[1], head[2] - sin * sideLength)
}

function sampleSeatedPose(clip: Int16Array, time: number, target: Vec3[], player: CharacterInput, rig: CharacterRig) {
  const pose = sampleDancePose(clip, time, target)
  if (!fittedSeatedArms(player, rig)) return pose

  // Fit the sleeve roots to the shirt before placing the pose in world space.
  const female = player.resolvedStyle?.female ?? player.style.bodyIndex === 1
  const halfWidth = torsoWidth * torsoWidthScale(female) / 2
  const centerX = pose[neckIndex][0]
  for (const [side, [arm, forearm]] of arms.entries()) {
    const shoulder = pose[arm], elbow = pose[forearm]
    const shift = centerX + (side === 0 ? halfWidth : -halfWidth) - shoulder[0]
    shoulder[0] += shift
    shoulder[1] += upperSleeve.lift ?? 0
    elbow[0] += shift * 0.5
  }
  if (player.seatPose === 'swing') poseSwing(pose, swingAngle(...player.position), avatarAge(player.style).size)
  return pose
}

function poseSwing(pose: Vec3[], angle: number, size: number) {
  // Pose in the seat's frame so both grips stay on the ropes through the arc.
  for (const point of pose) point[2] -= .085
  for (const [side, [arm, forearm, hand]] of arms.entries()) {
    const sign = side ? -1 : 1
    const grip = sign * swing.halfWidth / size
    const shoulder = pose[arm]
    setPoint(pose[forearm], (shoulder[0] + grip) * .5 + sign * .055, shoulder[1] - .175, -.135)
    setPoint(pose[hand], grip, .69, 0)
  }
  // Extend the shins on the forward stroke and tuck them on the return.
  const kick = .22 + 1.48 * angle
  const c = Math.cos(kick), s = Math.sin(kick)
  for (const [, knee, foot, toe, end] of legChains) {
    const joint = pose[knee]
    for (const i of [foot, toe, end]) {
      const p = pose[i], y = p[1] - joint[1], z = p[2] - joint[2]
      p[1] = joint[1] + c * y + s * z
      p[2] = joint[2] - s * y + c * z
    }
  }
  const cos = Math.cos(angle), sin = Math.sin(angle)
  for (const p of pose) {
    const y = p[1], z = p[2]
    p[1] = cos * y + sin * z
    p[2] = -sin * y + cos * z
  }
}

function fittedSeatedArms(player: CharacterInput, rig: CharacterRig) {
  return !!player.seated && !player.picnic && !player.driving && !!rig.seatedClips && player.seatPose !== 'sleeping'
}

function seatedClip(rig: CharacterRig, player: Pick<CharacterInput, 'seatPose' | 'style' | 'resolvedStyle'>) {
  if (player.seatPose === 'sleeping') return rig.seatedClips?.sleeping
  if (player.seatPose !== 'bench') return rig.seatedClips?.chair
  const female = player.resolvedStyle?.female ?? player.style.bodyIndex === 1
  return female ? rig.seatedClips?.benchFemale : rig.seatedClips?.benchMale
}

function seatCharacterPose(pose: Vec3[], driving = false) {
  const [, hipY, hipZ] = pose[hipsIndex]
  const rise = 0.10 - hipY
  for (const point of pose) {
    point[1] += rise
    point[2] -= hipZ
  }
  for (const [upper, knee, foot, toe, end] of legChains) {
    const [x, y, z] = pose[upper]
    pose[knee].splice(0, 3, x, y - 0.025, z + 0.36)
    pose[foot].splice(0, 3, x, -0.48, z + 0.37)
    pose[toe].splice(0, 3, x, -0.49, z + 0.46)
    pose[end].splice(0, 3, x, -0.49, z + 0.52)
  }
  if (driving) {
    for (const [elbow, hand] of picnicArms) {
      const side = Math.sign(pose[elbow][0])
      setPoint(pose[elbow], side * 0.24, 0.30, 0.19)
      setPoint(pose[hand], side * 0.175, 0.42, 0.46)
    }
  }
}

function picnicCharacterPose(pose: Vec3[], poseName: PicnicPose, size: number) {
  const [hipX, hipY, hipZ] = pose[hipsIndex]
  const pitch = picnicTorsoPitch(poseName)
  const cos = Math.cos(pitch), sin = Math.sin(pitch)
  for (const point of pose) {
    const y = point[1] - hipY, z = point[2] - hipZ
    setPoint(point, point[0] - hipX, picnicHipHeight + y * cos - z * sin, y * sin + z * cos)
  }
  for (const [index, [upper, knee, foot, toe, end]] of legChains.entries()) {
    const side = Math.sign(pose[upper][0])
    const [elbow, hand] = picnicArms[index]
    let ankle: Vec3, heading = 0, toePitch = 0, footLength = 0.16
    switch (poseName) {
      case 'cross-legged':
        setPoint(pose[knee], side * 0.35, 0.13, 0.26)
        ankle = [-side * 0.12, 0.055, 0.34 + side * 0.07]
        heading = -side * 1.05
        setPoint(pose[elbow], side * 0.23, 0.38, 0.13)
        setPoint(pose[hand], side * 0.25, 0.21, 0.29)
        break
      case 'knees-up':
        setPoint(pose[knee], side * 0.20, 0.43 + side * 0.05, 0.34)
        ankle = [side * 0.24, 0.051, 0.61 - side * 0.06]
        setPoint(pose[elbow], side * 0.20, 0.48, 0.30)
        setPoint(pose[hand], side * 0.12, 0.41, 0.52)
        break
      case 'side-sit':
        setPoint(pose[knee], 0.09 + side * 0.16, 0.10, 0.35 - side * 0.08)
        ankle = [0.50 + side * 0.07, 0.053, 0.15 - side * 0.14]
        heading = 1.95
        setPoint(pose[elbow], side * 0.24, 0.33, side < 0 ? -0.07 : 0.13)
        setPoint(pose[hand], side * 0.34, side < 0 ? 0.035 : 0.17, side < 0 ? -0.14 : 0.35)
        break
      case 'leaning-back': {
        const bent = side < 0
        setPoint(pose[knee], side * 0.23, bent ? 0.35 : 0.14, bent ? 0.35 : 0.42)
        // The seated pivot sits above the lawn and the shoes are scaled around it.
        const heelClearance = bent ? 0.008 : 0.013
        ankle = [side * 0.24, characterSoleHeight + (heelClearance - picnicSeatLift) / size, bent ? 0.55 : 0.77]
        heading = side * 0.16
        toePitch = bent ? 0 : 0.21
        footLength = 0.20
        setPoint(pose[elbow], side * 0.23, 0.36, -0.30)
        setPoint(pose[hand], side * 0.31, 0.036, -0.42)
        break
      }
    }
    pose[foot] = ankle
    const horizontal = Math.cos(toePitch)
    const footX = Math.sin(heading) * horizontal * footLength
    const footY = Math.sin(toePitch) * footLength
    const footZ = Math.cos(heading) * horizontal * footLength
    const toeFraction = 0.09 / 0.16
    setPoint(pose[toe], ankle[0] + footX * toeFraction, ankle[1] + footY * toeFraction, ankle[2] + footZ * toeFraction)
    setPoint(pose[end], ankle[0] + footX, ankle[1] + footY, ankle[2] + footZ)
  }
}

function clubClipOffset(index: number) {
  return (index * 7 % danceCount) / danceCount
}

function clubClipTime(time: number, index: number) {
  const offset = clubClipOffset(index)
  return Math.max(0, (Math.floor(time * danceFps + offset) - offset) / danceFps)
}

const clubSamples = new WeakMap<Int16Array, { time: number; pose: Vec3[] }>()

function sampleClubDance(clip: Int16Array, time: number) {
  let sample = clubSamples.get(clip)
  if (!sample) clubSamples.set(clip, sample = { time: -1, pose: [] })
  if (time !== sample.time) {
    dancePose(clip, time, sample.pose)
    sample.time = time
  }
  return sample.pose
}

function copyDancePoints(source: Vec3[], target: Vec3[]) {
  // Both clip formats emit the same joint layout into their pose buffers.
  for (let i = 0; i < characterPoseJoints.length; i++) setVec3(target[i] ??= [0, 0, 0], source[i])
  return target
}

function dancePose(clip: Int16Array, time: number, target: Vec3[]) {
  const pose = sampleDancePose(clip, time, target)
  groundCharacterPose(pose, -characterSoleHeight, Math.min(0, characterPoseBottom(pose)))
  return pose
}

function addHairInstance(hairInstances: VertexWriter, index: number, center: Vec3, color: Vec3, tipColor: Vec3, scalp?: Vec3) {
  reserveFloats(hairInstances, 19)

  const data = hairInstances.data
  let offset = hairInstances.length

  data[offset++] = index
  data[offset++] = center[0]
  data[offset++] = center[1]
  data[offset++] = center[2]
  data[offset++] = hairSide[0] * hairScale
  data[offset++] = hairSide[1] * hairScale
  data[offset++] = hairSide[2] * hairScale
  data[offset++] = hairUp[0] * hairScale
  data[offset++] = hairUp[1] * hairScale
  data[offset++] = hairUp[2] * hairScale
  data[offset++] = hairForward[0] * hairScale
  data[offset++] = hairForward[1] * hairScale
  data[offset++] = hairForward[2] * hairScale
  data[offset++] = color[0]
  data[offset++] = color[1]
  data[offset++] = color[2]
  // The clipped sides show scalp through the short, optionally dyed hair.
  for (let i = 0; i < 3; i++) data[offset++] = scalp ? mix(scalp[i], tipColor[i], 0.53) : tipColor[i]
  hairInstances.length = offset
}

function jumpStartBottom(rig: CharacterRig) {
  let bottom = jumpStartBottoms.get(rig)
  if (bottom === undefined) {
    const pose = sampleClipPose(rig, rig.clips.jump, 0, characterPoseJoints, characterPoseJointSet)
    for (const point of pose) {
      point[0] *= characterScale
      point[1] *= characterScale
      point[2] *= characterScale
    }
    bottom = characterPoseBottom(pose)
    jumpStartBottoms.set(rig, bottom)
  }
  return bottom
}

function characterPoseBottom(pose: Vec3[]) {
  let bottom = Infinity

  for (const plan of shoePlans) {
    setPartEndpoints(pose, plan)
    bottom = Math.min(bottom, characterBoxBottom(partA, partB, plan.part.depth))
  }
  return bottom
}

function groundCharacterPose(pose: Vec3[], ground: number, bottom = characterPoseBottom(pose)) {
  const offset = ground - bottom

  for (const point of pose) {
    point[1] += offset
  }
}

function rawPartEndpoints(
  draw: number,
  pose: Vec3[],
  plan: (typeof characterPartPlans)[number],
  turn?: TurnBasis,
  female = false,
  armFix = 0,
  armSide?: Vec3
) {
  const endpoints = plan.endpoints
  if (endpoints.draw !== draw) {
    setPartEndpoints(pose, plan, turn, female, armFix, armSide, endpoints.a, endpoints.b)
    endpoints.draw = draw
  }
  return endpoints
}

function setPartEndpoints(
  pose: Vec3[],
  plan: (typeof characterPartPlans)[number],
  turn?: TurnBasis,
  female = false,
  armFix = 0,
  armSide?: Vec3,
  a = partA,
  b = partB
) {
  const { start, forearm, armOffset, lift } = plan
  const from = pose[plan.fromIndex]
  const to = pose[plan.toIndex]
  const end = forearm ? mix(plan.end, 1, armFix) : plan.end
  const axisX = to[0] - from[0]
  const axisY = to[1] - from[1]
  const axisZ = to[2] - from[2]
  a[0] = from[0] + axisX * start
  a[1] = from[1] + axisY * start
  a[2] = from[2] + axisZ * start
  b[0] = from[0] + axisX * end
  b[1] = from[1] + axisY * end
  b[2] = from[2] + axisZ * end

  if (armOffset && armSide) {
    // Both segments share the same shoulder-relative offset, even when the hand crosses the torso.
    const amount = plan.armSide * armOffset * (female ? 0.75 : 1)
    for (let i = 0; i < 3; i++) {
      const offset = armSide[i] * amount
      a[i] += offset
      b[i] += offset
    }
  } else if (armOffset && turn && armFix < 1) {
    const sideX = turn.cos
    const sideZ = -turn.sin
    const amount = plan.armSide * armOffset * (female ? 0.75 : 1) * (1 - armFix)
    const offsetX = sideX * amount
    const offsetZ = sideZ * amount

    a[0] += offsetX
    a[2] += offsetZ
    b[0] += offsetX
    b[2] += offsetZ
  }

  if (lift && armFix < 1) {
    const offset = lift * (1 - armFix)
    a[1] += offset
    b[1] += offset
  }
}

function addCharacterPart(
  garments: GarmentPoseBatch,
  boxInstances: VertexWriter,
  pose: Vec3[],
  plan: (typeof characterPartPlans)[number],
  player: CharacterInput,
  seatPose: CharacterInput['seatPose'],
  turn: BodyBasis,
  style: ResolvedPlayerStyle,
  light: (color: Vec3, point: Vec3, normal: Vec3) => Vec3,
  localReflection: boolean,
  simple: boolean,
  armFix: number,
  draw: number,
  bootBasis?: { side: Vec3 },
  armBasis?: typeof danceArmBasis,
  crowdGeometry?: CrowdBoxBatch,
  item?: CharacterPreviewItem,
  hair = 0,
  reducedGeometry: boolean | 'keepBevels' = false,
  jewelry = 0,
  fittedSkirt?: ReturnType<typeof skirtFit>
) {
  const target = garments.target
  const { part } = plan
  const glow = part.glow ?? 0.02
  if (simple && style.bottomMode === 'skirt' && part.bottom === 'thigh' && !fittedSkirt) return
  let { a: partA, b: partB } = rawPartEndpoints(draw, pose, plan, turn, style.female, armFix, armBasis?.side)
  // A collapsed pose segment has no axis for its garment or attachments.
  if (partA[0] === partB[0] && partA[1] === partB[1] && partA[2] === partB[2]) return

  const crossedFoot = plan.fromIndex === leftFootIndex && player.seated && seatPose === 'bench' && !style.female
  if (crossedFoot) {
    // Roll the raised shoe around its heel-to-toe axis so its opening faces the shin.
    const shin = subtract(pose[leftLegIndex], pose[leftFootIndex])
    bootBasis = { side: normalize(cross(shin, subtract(partB, partA))) }
    partA = [...partA]
    partB = [...partB]
    for (let i = 0; i < 3; i++) {
      const cuffOffset = shin[i] * 0.06
      partA[i] += cuffOffset
      partB[i] += cuffOffset
    }
  }

  const head = part === characterHead
  const torso = part.top === 'torso'
  const torsoAxis = torso ? normalize(subtract(partB, partA)) : undefined
  const across: Vec3 = crossedFoot && bootBasis ? bootBasis.side : armBasis?.side ?? turn.side
  const torsoFront = torsoAxis ? normalize(cross(across, torsoAxis)) : undefined
  if (torsoAxis && torsoFront) setPointCross(crownBasis.side, torsoAxis, torsoFront)
  const width = part.width * (torso ? torsoWidthScale(style.female) : 1)
  const depth = part.depth
  const simplified = simple || reducedGeometry
  const decorations = item && item !== 'accessory' ? 0 : (simple ? 0 : style.accessories & ~jewelryMask) | jewelry
  const showTop = !item || item === 'top'

  // One plain object per part replaces the closure context and six inner function objects.
  const scope: PartScope = {
    garments,
    target,
    boxInstances,
    pose,
    plan,
    part,
    player,
    turn,
    style,
    light,
    localReflection,
    simple,
    simplified,
    armFix,
    bootBasis,
    armBasis,
    item,
    fittedSkirt,
    glow,
    partA,
    partB,
    head,
    torso,
    torsoFront,
    across,
    width,
    depth,
    garmentSide: undefined
  }
  if (head) {
    if (!item || item === 'face') {
      const headKind = seatPose === 'sleeping' ? 'sleeping-head' : 'head'
      drawBatchedGarment(
        garments,
        headKind,
        partA,
        partB,
        headBasis.side,
        width,
        depth,
        style,
        0,
        false,
        simplified,
        false,
        player.style.hairIndex === 0 ? -1 : hair
      )
      if (style.facialHairIndex) {
        addFacialHair(target, partA, partB, headBasis, width, depth, style, simple, localReflection, light, simplified === true)
      }
    }
    if (decorations & accessories.Glasses) partGlasses(scope)
    const hat = hats[style.hatIndex]
    if (style.hoodUp && showTop) {
      addCharacterHood(
        target,
        partA,
        partB,
        headBasis.side,
        width,
        depth,
        style.shirtLight,
        true,
        localReflection,
        light,
        simple,
        crowdGeometry?.hood
      )
    } else if (hat && hat !== 'None' && (!item || item === 'accessory')) {
      if (crowdGeometry) crowdGeometry.hat(target, hat, partB, headBasis, width, depth, simple)
      else addCharacterHat(target, hat, partB, headBasis, width, depth, localReflection, light, simple)
    }
    if (!simple && style.headphoneIndex && (!item || item === 'accessory')) {
      drawBatchedGarment(garments, 'headphones', partA, partB, headBasis.side, width, depth, style, 0, false, simplified)
    }
    if (decorations & accessories.Earrings) {
      for (const side of [-1, 1]) {
        if (!wearsJewelryOnSide(style.earringSideIndex, side)) continue
        if (style.earringStyleIndex) {
          const drop = style.earringStyleIndex === 2
          const lateral = side * width * 0.54
          partPiece(scope, 0.22, 0.28, drop ? jewelryGold : earringMetal, width * 0.078, depth * 0.075, lateral, depth * 0.23)
          if (drop) {
            partPiece(scope, 0.065, 0.23, jewelryGold, width * 0.024, depth * 0.026, lateral, depth * 0.23)
            partPiece(scope, 0.015, 0.095, jewelryGold, width * 0.088, depth * 0.065, lateral, depth * 0.23)
          }
          continue
        }
        const center = 0.22, radius = width * 0.057
        const height = radius * 1.35 / separation(partB, partA)
        for (const { cos, sin, outer, inner } of earringRing) {
          const lateral = side * (width * 0.53 + (1 - cos) * radius * 0.45)
          const dx = sin * radius * 0.67, dy = cos * height, dz = sin * radius * 0.86
          partLocate(scope, outer, center + dy, lateral + dx, depth * 0.23 + dz)
          partLocate(scope, inner, center + dy * 0.55, lateral + dx * 0.55, depth * 0.23 + dz * 0.55)
        }
        for (let i = 0; i < earringRing.length; i++) {
          const a = earringRing[i], b = earringRing[(i + 1) % earringRing.length]
          addCharacterQuad(target, a.outer, b.outer, b.inner, a.inner, earringMetal, 0.02, localReflection, light)
        }
      }
    }
  } else if (part.top === 'neck') {
    if (!item) {
      if (simple) partBox(scope, partA, partB, width, depth, style.skin)
      else partGarment(scope, 'neck')
    }
    const legacyChoker = (decorations & accessories.Necklace) && style.necklaceLengthIndex === clubNeckwear.collar
    if ((!item || item === 'accessory') && (style.choker || legacyChoker)) {
      partPiece(scope, 0.26, 0.64, leather, width * 1.14, depth * 1.17)
      partPiece(scope, 0.34, 0.57, style.necklaceColor, width * 0.28, 0.010, 0, depth * 0.61)
    }
  } else if (torso) {
    const hasShirt = style.topMode !== 'skin' && style.topMode !== 'chest'
    const color = hasShirt ? style.shirtLight : style.skin
    if (showTop) {
      if (isFittedTop(style.topMode)) {
        addFittedTop(
          garments,
          partA,
          partB,
          crownBasis.side,
          width,
          depth,
          style,
          style.topMode,
          item === 'top',
          simple,
          localReflection,
          light,
          !!simplified,
          false
        )
      } else if (simple && hasShirt && !fittedSkirt && !style.untucked && !style.frontPrint && !style.backPrint) {
        const along = subtract(partB, partA)
        const hem = item ? partA : add(partA, scale(along, torsoHemFloor(Math.hypot(...along), style.bottomMode === 'skirt')))
        partBox(scope, hem, partB, width, depth, color, crownBasis)
      } else partGarment(scope, 'torso')
    }
    if (showTop && (style.topMode === 'hoodie' || style.topMode === 'pullover')) {
      if (!style.hoodUp) {
        addCharacterHood(
          target,
          partA,
          partB,
          crownBasis.side,
          width,
          depth,
          style.shirtLight,
          false,
          localReflection,
          light,
          simple,
          crowdGeometry?.hood
        )
      }
      const cord: Vec3 = [0.23 + style.shirt[0] * 0.35, 0.21 + style.shirt[1] * 0.35, 0.22 + style.shirt[2] * 0.35]
      if (!simplified && style.topMode === 'hoodie') {
        for (const side of [-1, 1]) {
          partLocate(scope, pieceA, 0.99, side * width * 0.19, depth * 0.508)
          partLocate(scope, pieceB, 0.83 + side * 0.024, side * width * 0.21, depth * 0.534)
          partBox(scope, pieceA, pieceB, width * 0.022, depth * 0.034, cord, crownBasis)
        }
      }
    }
    if (style.swimwear && !style.female) {
      partPiece(scope, -.075, .075, style.pants, width * 1.06, depth * 1.07)
      partPiece(scope, .035, .095, style.shirt, width * 1.07, depth * 1.08)
    }
    if ((!item || item === 'bottom') && isLingerieBottom(style.bottomCut)) {
      partPiece(scope, -0.075, 0.065, style.pants, width * 1.04, depth * 1.05)
      if (style.bottomCut === 'garter' && style.topMode === 'bra' && (decorations & accessories.Belt)) {
        partPiece(scope, 0.055, 0.25, leather, width * 1.045, depth * 1.075)
        partPiece(scope, 0.25, 0.41, leather, width * 1.08, depth * 1.09)
        for (const height of [0.14, 0.25, 0.36]) {
          for (const side of [-1, 1]) {
            partLocate(scope, pieceA, height - 0.045, side * width * 0.09, depth * 0.56)
            partLocate(scope, pieceB, height + 0.045, -side * width * 0.09, depth * 0.56)
            partBox(scope, pieceA, pieceB, 0.006, 0.006, style.necklaceColor)
          }
        }
      }
    }
    if ((decorations & accessories.Belt) && style.bottomMode !== 'skirt') {
      partPiece(scope, 0.04, 0.115, leather, width * 1.045, depth * 1.045)
      partPiece(scope, 0.045, 0.11, jewelryGold, width * 0.14, 0.015, 0, depth * 0.53)
    }
    if (decorations & accessories.Necklace) {
      const buckleCorset = style.necklaceLengthIndex === clubNeckwear.buckleCorset
      if (style.necklaceLengthIndex === 3 || buckleCorset) {
        // Leather shoulder straps meet the chest band at a metal keeper.
        partPiece(scope, 0.48, 0.55, leather, width * 1.055, depth * 1.10)
        for (const front of [-1, 1]) {
          for (const side of [-1, 1]) {
            partLocate(scope, pieceA, 0.99, side * width * 0.36, front * depth * 0.49)
            partLocate(scope, pieceB, 0.51, 0, front * depth * 0.565)
            partBox(scope, pieceA, pieceB, 0.034, 0.016, leather)
          }
        }
        for (const side of [-1, 1]) {
          partLocate(scope, pieceA, 0.46, 0, depth * 0.59)
          partLocate(scope, pieceB, 0.52, side * 0.023, depth * 0.59)
          partBox(scope, pieceA, pieceB, 0.008, 0.010, style.necklaceColor)
          partLocate(scope, pieceA, 0.58, 0, depth * 0.59)
          partBox(scope, pieceA, pieceB, 0.008, 0.010, style.necklaceColor)
        }
        if (buckleCorset || (style.bottomCut === 'garter' && (style.accessories & accessories.Belt))) {
          for (const height of [0.20, 0.34]) {
            partPiece(scope, height, height + 0.04, leather, width * 1.075, depth * 1.12)
            partPiece(scope, height - 0.01, height + 0.055, style.necklaceColor, 0.036, 0.012, 0, depth * 0.58)
          }
          partPiece(scope, 0.10, 0.49, leather, 0.023, 0.014, 0, depth * 0.57)
        } else if (!simplified && style.topMode === 'bra' && style.bottomCut === 'garter') {
          for (let strand = -3; strand <= 3; strand++) {
            const x = strand * width * 0.115
            partPiece(scope, 0.18 + Math.abs(strand) * 0.046, 0.50, style.necklaceColor, 0.008, 0.008, x, depth * 0.56)
          }
        }
      } else if (style.necklaceLengthIndex === clubNeckwear.crossedHarness) {
        const hem = 0.31
        for (const front of [-1, 1]) {
          for (const side of [-1, 1]) {
            const strapDepth = front * depth * (side > 0 ? 0.64 : 0.57)
            const endX = -side * width * 0.35
            partLocate(scope, pieceA, 0.98, side * width * 0.32, strapDepth)
            partLocate(scope, pieceB, hem, endX, strapDepth)
            partBox(scope, pieceA, pieceB, 0.035, 0.015, leather)
            if (front > 0) partPiece(scope, hem, hem + 0.06, style.necklaceColor, 0.020, 0.010, endX, strapDepth + 0.01)
          }
        }
        partPiece(scope, hem - 0.015, hem + 0.03, leather, width * 1.055, depth * 1.10)
      } else if (style.necklaceLengthIndex === 2) {
        for (const drop of [0.15, 0.25]) {
          for (let i = 0; i < necklaceCurve.length; i++) {
            const link = necklaceCurve[i], height = 0.985 - drop * link.sag
            partLocate(scope, link.lower, height, width * link.side, depth * link.front)
            partLocate(scope, link.upper, height + 0.014, width * link.side, depth * link.front)
            if (i > 0) {
              const previous = necklaceCurve[i - 1]
              addCharacterQuad(target, previous.lower, link.lower, link.upper, previous.upper, style.necklaceColor, 0.02, localReflection, light)
            }
          }
        }
        partPiece(scope, 0.692, 0.742, style.necklaceColor, 0.014, 0.012, 0, depth * 0.59)
      } else if (style.necklaceLengthIndex !== clubNeckwear.collar) {
        const drop = style.necklaceLengthIndex === 1 ? 0.26 : 0
        for (const side of [-1, 1]) {
          partLocate(scope, pieceA, 0.97, side * width * 0.24, depth * 0.52)
          partLocate(scope, pieceB, 0.74 - drop, 0, depth * 0.52)
          partBox(scope, pieceA, pieceB, 0.012, 0.012, style.necklaceColor)
        }
        partPiece(scope, 0.69 - drop, 0.76 - drop, style.necklaceColor, 0.03, 0.015, 0, depth * 0.54)
      }
    }
    if (showTop && style.torsoMeshColor) {
      const rows = style.topMode === 'crop-top' ? 3 : 6
      const x = width * 0.53, back = -depth * 0.56
      const chestEase = style.female && rows === 6 ? 0.22 : 0
      // Block-local copy keeps meshDepth from capturing the function-level depth.
      const meshFrontDepth = depth
      const color = style.torsoMeshColor
      for (const [ax, az, bx, bz, columns] of [
        [-x, 1, x, 1, 4],
        [x, 1, x, 0, 2],
        [x, 0, -x, 0, 4],
        [-x, 0, -x, 1, 2]
      ]) {
        for (let row = 0; row < rows; row++) {
          for (let column = 0; column < columns; column++) {
            const y = 0.075 + row * 0.14
            for (const side of [0, 1]) {
              const start = (column + side) / columns
              const end = (column + 1 - side) / columns
              partLocate(scope, pieceA, y, mix(ax, bx, start), meshDepth(y, mix(az, bz, start)))
              partLocate(scope, pieceB, y + 0.14, mix(ax, bx, end), meshDepth(y + 0.14, mix(az, bz, end)))
              partBox(scope, pieceA, pieceB, 0.008, 0.008, color)
            }
          }
        }
      }
      if (!(decorations & accessories.Belt)) partPiece(scope, 0.05, 0.09, color, width * 1.05, depth * 1.12)

      function meshDepth(height: number, front: number) {
        const bust = Math.max(0, 1 - Math.abs(height - 0.635) / 0.24)
        return mix(back, meshFrontDepth * (0.56 + chestEase * bust), front)
      }
    }
    if (style.backpackColor && (!item || item === 'accessory')) {
      if (style.bagStyle === 'backpack') partBackpack(scope, style.backpackColor)
      else if (!simple) partGarment(scope, style.bagStyle)
    }
  } else {
    const shapedSleeve = !simple && (style.topMode === 'pullover' || isTrackJacket(style.topMode)) && (part.top === 'sleeve' || plan.forearm)
    if (!simple && part.color === shoe) {
      if (!item || item === 'footwear') partGarment(scope, style.boots ? 'boot' : 'shoe')
    } else if (part.bottom === 'calf' && (!simple || style.bottomCut === 'pleated' || fittedSkirt?.lap)) {
      if (!item || item === 'bottom') partGarment(scope, 'calf')
      if ((style.boots || style.socks) && (item === 'footwear' || !item && style.pantsLength !== 'long')) partGarment(scope, 'boot-shaft')
    } else if (!simple && part.top === 'sleeve' && hasBareArms(style.topMode)) {
      if (!item) partGarment(scope, 'bare-arm')
    } else if (shapedSleeve) {
      if (showTop) partGarment(scope, plan.forearm ? 'forearm' : 'sleeve', upperSleeve.width * 1.30, upperSleeve.depth * 1.32)
      if (!item && plan.forearm) {
        partGarment(scope, 'hand')
      }
    } else if (!simple && plan.forearm) {
      if (hasLongSleeves(style.topMode) && showTop) {
        partGarment(
          scope,
          'plain-cuff',
          upperSleeve.width * (style.topMode === 'hoodie' ? hoodieSleeveScale : 1),
          upperSleeve.depth * (style.topMode === 'hoodie' ? hoodieSleeveScale : 1)
        )
      }
      if (!item) partGarment(scope, 'hand')
    } else if (!simple && part.top === 'sleeve') {
      if (showTop) {
        partGarment(
          scope,
          'plain-sleeve',
          width * (style.topMode === 'hoodie' ? hoodieSleeveScale : 1),
          depth * (style.topMode === 'hoodie' ? hoodieSleeveScale : 1)
        )
      }
    } else if (part.bottom === 'thigh' && (!simple || style.bottomMode === 'skirt' || armBasis && style.bottomMode === 'pants')) {
      if (!item || item === 'bottom') partGarment(scope, 'thigh')
    } else {
      for (const limb of limbBoxes(plan, style)) {
        if (item && item !== limb.garment) continue
        if (Number.isNaN(limb.start)) partBox(scope, partA, partB, limb.width, limb.depth, limb.color, undefined, limb.skin)
        else partPiece(scope, limb.start, limb.end, limb.color, limb.width, limb.depth, 0, 0, limb.skin)
      }
    }
    if (part.top === 'forearm' && decorations & accessories.Bracelet && wearsJewelryOnSide(style.braceletWristIndex, plan.armSide)) {
      if (style.wristCuffs === 'metal') {
        partPiece(scope, 0.70, 0.90, leather, width * 1.23, depth * 1.23)
        partPiece(scope, 0.75, 0.85, style.braceletColor, width * 1.29, depth * 1.29)
      } else if (style.wristCuffs === 'leather') {
        partPiece(scope, 0.62, 0.92, leather, width * 1.25, depth * 1.25)
        partPiece(scope, 0.73, 0.84, style.braceletColor, width * 0.36, 0.012, 0, depth * 0.65)
      } else {
        partPiece(
          scope,
          shapedSleeve ? 0.82 : 0.75,
          shapedSleeve ? 0.87 : 0.90,
          style.braceletColor,
          width * (shapedSleeve ? 1.25 : 1.11),
          depth * (shapedSleeve ? 1.25 : 1.11)
        )
      }
    }
  }
}

type PartScope = {
  garments: GarmentPoseBatch
  target: VertexWriter
  boxInstances: VertexWriter
  pose: Vec3[]
  plan: (typeof characterPartPlans)[number]
  part: (typeof characterPartPlans)[number]['part']
  player: CharacterInput
  turn: BodyBasis
  style: ResolvedPlayerStyle
  light: (color: Vec3, point: Vec3, normal: Vec3) => Vec3
  localReflection: boolean
  simple: boolean
  simplified: boolean | 'keepBevels'
  armFix: number
  bootBasis: { side: Vec3 } | undefined
  armBasis: typeof danceArmBasis | undefined
  item: CharacterPreviewItem | undefined
  fittedSkirt: ReturnType<typeof skirtFit> | undefined
  glow: number
  partA: Vec3
  partB: Vec3
  head: boolean
  torso: boolean
  torsoFront: Vec3 | undefined
  across: Vec3
  width: number
  depth: number
  garmentSide: Vec3 | undefined
}

function partGarment(s: PartScope, kind: GarmentPart, w = s.width, d = s.depth) {
  const { turn, armBasis, across, partA, partB, style, item, plan, pose, armFix, fittedSkirt } = s
  const front = armBasis?.front ?? turn.front
  if (!s.garmentSide) s.garmentSide = useLimbSide(across, partA, partB) ? across : front
  const leg = kind === 'thigh' || kind === 'calf'
  const arm = kind === 'bare-arm' || kind === 'plain-sleeve' || kind === 'plain-cuff'
    || kind === 'sleeve' || kind === 'forearm' || kind === 'hand' && !hasLongSleeves(style.topMode)
  let joint: typeof partJoint | undefined
  if (!item && (leg || arm)) {
    joint = limbJoint(turn, pose, plan, arm, partA, partB, armFix, across, front)
    joint.height = arm ? (plan.forearm ? 0 : 1) : kind === 'thigh' ? 1 : calfKneeHeight
  }
  const clip = leg && !item && !(kind === 'calf' && fittedSkirt?.lap) ? fittedSkirt : undefined
  let stretch: Vec3 | undefined
  if (kind === 'thigh' && style.bottomMode === 'pants' && armBasis && !item) {
    const hips = pose[hipsIndex]
    const neck = pose[neckIndex]
    setUnitPoint(thighUp, neck[0] - hips[0], neck[1] - hips[1], neck[2] - hips[2])
    setUnitPoint(thighDirection, partB[0] - partA[0], partB[1] - partA[1], partB[2] - partA[2])
    const bend = smoothstep(-0.94, -0.35, dot(thighUp, thighDirection))
    setPoint(thighDirection, hips[0] - partA[0], hips[1] - partA[1], hips[2] - partA[2])
    const lift = Math.max(0, dot(thighDirection, thighUp) + 0.018) * bend
    const inward = dot(thighDirection, across) * bend * 0.25
    for (let axis = 0; axis < 3; axis++) thighStretch[axis] = thighUp[axis] * lift + across[axis] * inward
    stretch = thighStretch
  }
  drawBatchedGarment(
    s.garments,
    kind,
    partA,
    partB,
    s.garmentSide,
    w,
    d,
    style,
    plan.side,
    s.simple && kind !== 'torso',
    s.simplified,
    !!item,
    0,
    undefined,
    clip,
    stretch,
    joint
  )
}

// The elbow or knee plane shared by every layer on both segments of a limb.
function limbJoint(
  turn: BodyBasis,
  pose: Vec3[],
  plan: (typeof characterPartPlans)[number],
  arm: boolean,
  partA: Vec3,
  partB: Vec3,
  armFix: number,
  across: Vec3,
  front: Vec3
) {
  const [upper, middle, lower] = (arm ? arms : legChains)[plan.sideIndex]
  const index = plan.sideIndex + (arm ? 0 : 2), bit = 1 << index
  const axis = turn.jointAxes[index]
  if (!(turn.jointMask & bit)) {
    const a = pose[upper], b = pose[middle], c = pose[lower]
    setUnitPoint(jointTip, c[0] - b[0], c[1] - b[1], c[2] - b[2])
    setUnitPoint(axis, b[0] - a[0], b[1] - a[1], b[2] - a[2])
    setPoint(axis, axis[0] + jointTip[0], axis[1] + jointTip[1], axis[2] + jointTip[2])
    if (lengthSq(axis) > 1e-6) setUnitPoint(axis, axis[0], axis[1], axis[2])
    else setVec3(axis, jointTip)
    turn.jointMask |= bit
  }
  let center = arm ? partB : pose[middle]
  if (arm && plan.forearm) {
    const t = -plan.start / (mix(plan.end, 1, armFix) - plan.start)
    setPoint(forearmJointCenter, partA[0] + (partB[0] - partA[0]) * t, partA[1] + (partB[1] - partA[1]) * t, partA[2] + (partB[2] - partA[2]) * t)
    center = forearmJointCenter
  }
  partJoint.center = center
  partJoint.axis = axis
  partJoint.across = crossLengthSq(across, axis[0], axis[1], axis[2]) > 1e-6 ? across : front
  return partJoint
}

// Only immutable locomotion samples are shared. Arm offsets depend on body shape.
function partGlasses(s: PartScope) {
  const { depth, partA, partB } = s
  const lensHalfHeight = 0.037
  const lensDepth = 0.026
  const size = characterDimensionScale * 0.8
  const front = depth * 0.5 + (lensDepth * 0.5 + 0.001) * size
  // Center Club's frames on the eyes painted on CityVibe's head box.
  const eyeLevel = 0.58
  const upScale = size / Math.sqrt(lengthSq(subtract(partB, partA)))
  const crossbarBasis = { side: hairUp }

  for (const sign of [-1, 1]) {
    const side = sign * 0.052
    glassesBox([side, -lensHalfHeight, 0], [side, lensHalfHeight, 0], 0.082, lensDepth, glassesLens, 0.04, headBasis)
    glassesBox([sign * 0.099, 0.01, 0], [sign * 0.132, 0.015, -0.13], 0.016, 0.016, glassesFrame, 0.04, crossbarBasis)
  }
  glassesBox([-0.03, 0, 0.006], [0.03, 0, 0.006], 0.018, 0.018, glassesFrame, 0.06, crossbarBasis)
  glassesBox([-0.104, lensHalfHeight, 0.006], [0.104, lensHalfHeight, 0.006], 0.018, 0.018, glassesFrame, 0.06, crossbarBasis)

  function glassesBox(from: Vec3, to: Vec3, width: number, depth: number, color: Vec3, glow: number, basis: { side: Vec3 }) {
    partLocate(s, pieceA, eyeLevel + from[1] * upScale, from[0] * size, front + from[2] * size)
    partLocate(s, pieceB, eyeLevel + to[1] * upScale, to[0] * size, front + to[2] * size)
    addCharacterBox(
      s.target,
      s.boxInstances,
      pieceA,
      pieceB,
      width * size,
      depth * size,
      color,
      glow,
      s.player.turn,
      s.localReflection,
      s.light,
      characterSurfaceMaterial,
      s.turn.sin,
      s.turn.cos,
      basis
    )
  }
}

function partBackpack(s: PartScope, color: Vec3) {
  const { partA, partB, width, depth } = s
  const axis = normalize(subtract(partB, partA))
  const side = normalize(subtract(crownBasis.side, scale(axis, dot(crownBasis.side, axis))))
  const front = cross(side, axis)
  const basis = { side }

  packPiece(0.19, 0.78, -0.77, color, 0.81, 0.60)
  if (s.simple) return

  packPiece(0.73, 0.86, -0.74, color, 0.73, 0.57)
  packPiece(0.24, 0.53, -1.12, scale(color, 1.35), 0.65, 0.24)
  packPiece(0.48, 0.50, -1.24, frames, 0.60, 0.04)
  packPiece(0.44, 0.50, -1.27, frames, 0.04, 0.04, 0.24)

  function packPiece(start: number, end: number, offset: number, tint: Vec3, w: number, d: number, lateral = 0) {
    for (let i = 0; i < 3; i++) {
      const shift = front[i] * depth * offset + side[i] * width * lateral
      pieceA[i] = mix(partA[i], partB[i], start) + shift
      pieceB[i] = mix(partA[i], partB[i], end) + shift
    }
    partBox(s, pieceA, pieceB, width * w, depth * d, tint, basis)
  }
}

function partLocate(s: PartScope, point: Vec3, along: number, side: number, front: number) {
  const { partA, partB } = s
  if (s.head) {
    for (let i = 0; i < 3; i++) point[i] = mix(partA[i], partB[i], along) + side * hairSide[i] + front * hairForward[i]
    return
  }
  const torsoFront = s.torsoFront
  if (torsoFront) {
    for (let i = 0; i < 3; i++) point[i] = mix(partA[i], partB[i], along) + side * crownBasis.side[i] + front * torsoFront[i]
    return
  }
  const turn = s.turn
  setPoint(
    point,
    mix(partA[0], partB[0], along) + side * turn.cos + front * turn.sin,
    mix(partA[1], partB[1], along),
    mix(partA[2], partB[2], along) - side * turn.sin + front * turn.cos
  )
}

function partPiece(
  s: PartScope,
  start: number,
  end: number,
  color: Vec3,
  w = s.width,
  d = s.depth,
  side = 0,
  front = 0,
  skin = color === s.style.skin
) {
  partLocate(s, pieceA, start, side, front)
  partLocate(s, pieceB, end, side, front)
  partBox(s, pieceA, pieceB, w, d, color, s.head ? headBasis : s.torso ? crownBasis : undefined, skin)
}

function partBox(
  s: PartScope,
  a: Vec3,
  b: Vec3,
  w: number,
  d: number,
  color: Vec3,
  basis?: { side: Vec3; front?: Vec3 },
  skin = color === s.style.skin
) {
  const { part, plan, armBasis, turn } = s
  let orientation = part.bottom === 'calf' || part.color === shoe ? s.bootBasis : basis
  if (plan.armSide && armBasis) orientation = useLimbSide(armBasis.side, a, b) ? armBasis : { side: armBasis.front }
  addCharacterBox(
    s.target,
    s.boxInstances,
    a,
    b,
    w,
    d,
    color,
    s.glow,
    turn.heading,
    s.localReflection,
    s.light,
    characterMaterial(skin, s.simple),
    turn.sin,
    turn.cos,
    orientation
  )
}

function limbBoxes(plan: typeof characterPartPlans[number], style: ResolvedPlayerStyle) {
  const cached = plan.limbBoxes.get(style)
  if (cached) return cached
  const boxes: LimbBox[] = []
  const { part } = plan
  function add(start: number, end: number, color: Vec3, width: number, depth: number, garment?: Garment, tone = 1) {
    boxes.push({ start, end, color: tone === 1 ? color : scale(color, tone), width, depth, garment, skin: color === style.skin })
  }
  const { width, depth } = part
  const sleeves = hasLongSleeves(style.topMode)
  const sleeveScale = style.topMode === 'hoodie' ? hoodieSleeveScale : 1
  if (part.top === 'forearm') {
    if (sleeves) {
      add(0, 0.8, style.shirt, upperSleeve.width * sleeveScale, upperSleeve.depth * sleeveScale, 'top')
      add(0.8, 1, style.skin, width, depth, undefined, 0.94)
    } else add(NaN, NaN, style.skin, width, depth)
  } else if (part.top === 'sleeve') {
    if (hasBareArms(style.topMode)) add(NaN, NaN, style.skin, forearm.width, forearm.depth)
    else add(NaN, NaN, style.shirt, width * sleeveScale, depth * sleeveScale, 'top')
  } else if (part.bottom === 'thigh' && style.bottomCut === 'pleated') {
    add(miniThighStart, miniThighShadowEnd, style.skin, width * 0.87, depth * 0.85, undefined, 0.78)
    add(miniThighShadowEnd, 1.02, style.skin, width * 0.87, depth * 0.85)
  } else if (part.bottom === 'thigh' && isLingerieBottom(style.bottomCut)) {
    add(0, 0.21, style.pants, width, depth, 'bottom')
    add(0.21, 1, style.skin, width * 0.81, depth * 0.83)
    if (style.bottomCut === 'garter') add(0.49, 0.55, style.pants, width * 0.85, depth * 0.87, 'bottom')
  } else if (part.bottom === 'thigh' && style.pantsLength === 'very-short') {
    add(0, 0.43, style.pants, width, depth, 'bottom')
    add(0.43, 1, style.skin, width * 0.81, depth * 0.83, undefined, 0.94)
  } else if (part.bottom === 'thigh' && style.pantsLength === 'capri') {
    add(0, 1.035, style.pants, width, depth, 'bottom')
  } else if (part.bottom === 'calf') {
    const long = style.bottomMode === 'pants' && style.pantsLength === 'long'
    const capri = style.bottomMode === 'pants' && style.pantsLength === 'capri'
    if (capri) add(0, 0.33, style.pants, width, depth, 'bottom')
    const color = long ? style.pants : style.skin
    const size = long ? 1.16 : 1
    const start = capri ? 0.33 : 0
    add(start, 1, color, width * size, depth * size, long ? 'bottom' : undefined)
    if (!long) {
      const sock = sockStyles[style.socks]
      const end = style.boots ? 0.68 : 1.06
      for (const [i, stripe] of sock.bands.entries()) {
        const step = (1.06 - sock.start) / sock.bands.length
        const start = sock.start + i * step
        if (start >= end) break
        add(start, Math.min(end, start + step), stripe, width * 1.05, depth * 1.07, 'footwear')
      }
      if (style.boots) add(end, 1.09, style.shoe, width * 1.23, depth * 1.23, 'footwear')
    }
  } else {
    const color = part.bottom ? style.pants : part.color === shoe ? style.shoe : part.color
    const garment = part.bottom ? 'bottom' : part.color === shoe ? 'footwear' : undefined
    add(NaN, NaN, color, width, depth, garment)
  }
  plan.limbBoxes.set(style, boxes)
  return boxes
}

function skirtFit(pose: Vec3[], length: number, waistAcross: Vec3, lapFloor?: number, benchAcross?: Vec3, swinging = false) {
  const hips = pose[hipsIndex]
  const left = pose[leftLegIndex], right = pose[rightLegIndex]
  const waistAxis = normalize(subtract(pose[neckIndex], hips))
  const lapUp: Vec3 = swinging ? waistAxis : [0, 1, 0]
  const lapAxis = benchAcross && normalize(cross(lapUp, benchAcross))
  // During a dance-to-seat blend the thighs can still run parallel to the
  // lap opening. Only project along them once both legs extend through it.
  const onLap = (lapFloor !== undefined || swinging) && (!lapAxis || (
    dot(subtract(pose[leftUpLegIndex], left), lapAxis) > .15 && dot(subtract(pose[rightUpLegIndex], right), lapAxis) > .15
  ))
  // A wide stance pulls the fabric up the thighs. Move the leg clipping
  // plane with the hem so the knees can emerge outside the skirt.
  const spread = onLap ? 0 : smoothstep(.34, .68, Math.hypot(left[0] - right[0], left[2] - right[2]))
  length = mix(length, .52, spread)
  const leftHem = add(scale(pose[leftUpLegIndex], 1 - length), scale(left, length))
  const rightHem = add(scale(pose[rightUpLegIndex], 1 - length), scale(right, length))
  const hem = scale(add(leftHem, rightHem), 0.5)
  const waistband = add(hips, scale(waistAxis, skirtWaistRise))
  // Let the fabric between the thighs hang down in a deep squat.
  const kick = smoothstep(.06, .30, Math.abs(left[1] - right[1]))
  hem[1] -= (1 - kick) * spread * Math.max(0, .22 - (waistband[1] - hem[1]))
  // Crossed knees can tilt the line between the thighs. Keep the opening level with the bench.
  const lap = !onLap ? undefined : {
    across: benchAcross ?? normalize(subtract(leftHem, rightHem)),
    floor: lapFloor ?? -Infinity,
    supportedHalfWidth: benchAcross ? Math.abs(dot(subtract(leftHem, hem), benchAcross)) + 0.055 : undefined
  }
  // A swinging lap tilts with the plank. Fit the hem to the thighs rather
  // than the moving calves, and leave the world-space floor clamp disabled.
  const axis = lap ? lapAxis ?? normalize(cross(lapUp, lap.across)) : normalize(subtract(waistband, hem))
  // Keep the bent knee just beneath the fabric on high kicks. Projecting
  // an entire raised joint onto the hem would leave a flat spike.
  if (!lap && kick) {
    const knee = left[1] > right[1] ? left : right
    const lift = dot(subtract(knee, hem), axis) + .025
    if (lift > 0) knee[1] -= kick * lift / Math.max(.6, axis[1])
  }
  return { leftHem, rightHem, hem, waistAxis, waistAcross, waistband, axis, lap }
}

function addCharacterSkirt(
  output: VertexWriter | GarmentPoseBatch,
  pose: Vec3[],
  style: ResolvedPlayerStyle,
  light: (color: Vec3, point: Vec3, normal: Vec3) => Vec3,
  localReflection: boolean,
  simple: boolean,
  packSkirt?: CrowdBoxBatch['skirt'],
  reduced = simple,
  fittedSkirt?: ReturnType<typeof skirtFit>
) {
  const target = output instanceof GarmentPoseBatch ? output.target : output
  const hips = pose[hipsIndex]
  const leftUp = pose[leftUpLegIndex]
  const rightUp = pose[rightUpLegIndex]
  const leftLeg = pose[leftLegIndex]
  const rightLeg = pose[rightLegIndex]
  const topX = (hips[0] + leftUp[0] + rightUp[0]) / 3
  const topY = (hips[1] + leftUp[1] + rightUp[1]) / 3
  const topZ = (hips[2] + leftUp[2] + rightUp[2]) / 3
  const bottomX = (leftLeg[0] + rightLeg[0]) * 0.5
  const bottomY = (leftLeg[1] + rightLeg[1]) * 0.5
  const bottomZ = (leftLeg[2] + rightLeg[2]) * 0.5
  const leftArm = pose[leftArmIndex]
  const rightArm = pose[rightArmIndex]
  const shoulderX = leftArm[0] - rightArm[0]
  const shoulderZ = leftArm[2] - rightArm[2]
  const shoulderWidth = Math.hypot(shoulderX, shoulderZ)
  if (shoulderWidth === 0) throw new Error('Cannot orient skirt with coincident shoulders')
  const sideX = shoulderX / shoulderWidth
  const sideZ = shoulderZ / shoulderWidth
  const pleated = style.bottomCut === 'pleated'
  if (fittedSkirt) {
    const { leftHem, rightHem, hem, waistAxis, waistAcross, waistband, axis, lap } = fittedSkirt
    const waist = torsoWidth * (style.female ? 0.99 : 1.07)
    const depth = 0.262
    const across: Vec3 = [sideX, 0, sideZ]
    const hemAcross = lap?.across ?? across
    const side = normalize(subtract(hemAcross, scale(axis, dot(hemAcross, axis))))
    const forward = cross(side, axis)
    // Leave room around the thighs even when they spread diagonally across the pleats.
    const clearance = pleated ? 0.105 : 0.083
    const spread = subtract(leftHem, hem)
    const halfSpread = Math.abs(dot(spread, side))
    let hemWidth = halfSpread + clearance
    let hemDepth = Math.abs(dot(spread, forward)) + clearance
    if (lap) {
      fitThigh(leftUp, leftLeg)
      fitThigh(rightUp, rightLeg)
    } else {
      fitCalf(leftLeg, pose[leftFootIndex])
      fitCalf(rightLeg, pose[rightFootIndex])
    }
    // A calf almost parallel to the hem can extend all the way to the
    // ankle inside the fitting slice. Limit the stretch of the actual cloth.
    const widthEase = Math.max(0, Math.min(hemWidth, .30) / (waist * 0.49) - 1)
    const depthEase = Math.max(Math.min(hemDepth, .19), lap ? 0 : depth * 0.50) / (depth * 0.50) - 1
    const rearEase = lap ? 0 : Math.min(.07, Math.max(0, rearClearance(leftUp, leftHem), rearClearance(rightUp, rightHem)))
    drawGarment(output, 'skirt', hem, waistband, hemAcross, waist, depth, style, 0, simple, reduced, false, 0, {
      width: widthEase,
      depth: depthEase,
      rearEase,
      waistAxis,
      waistAcross,
      lap: lap && { axis, floor: lap.floor, supportedHalfWidth: lap.supportedHalfWidth }
    })
    return

    function fitThigh(hip: Vec3, knee: Vec3) {
      const thigh = subtract(knee, hip)
      const normal = Math.max(.10, Math.abs(dot(thigh, axis)))
      // A diagonal thigh needs a wider opening where it crosses the hem plane.
      hemWidth = Math.max(hemWidth, halfSpread + clearance * Math.hypot(1, dot(thigh, side) / normal))
      hemDepth = Math.max(hemDepth, clearance * Math.hypot(1, dot(thigh, forward) / normal))
    }

    function fitCalf(knee: Vec3, foot: Vec3) {
      const start = subtract(knee, hem), end = subtract(foot, hem)
      const low = dot(start, axis), high = dot(end, axis)
      const radius = 0.065
      if (Math.min(low, high) > radius || Math.max(low, high) < -radius) return
      // Fit the portion of the calf within one leg radius of the opening.
      const slope = high - low
      const first = slope === 0 ? 0 : Math.max(0, Math.min(1, (-radius - low) / slope))
      const last = slope === 0 ? 1 : Math.max(0, Math.min(1, (radius - low) / slope))
      for (const at of [first, last]) {
        const point = add(scale(start, 1 - at), scale(end, at))
        hemWidth = Math.max(hemWidth, Math.abs(dot(point, side)) + radius)
        hemDepth = Math.max(hemDepth, Math.abs(dot(point, forward)) + radius)
      }
    }

    function rearClearance(thigh: Vec3, legHem: Vec3) {
      const upper = add(scale(thigh, 0.75), scale(legHem, 0.25))
      const along = subtract(waistband, hem)
      const height = Math.max(0, Math.min(1, dot(subtract(upper, hem), axis) / Math.hypot(...along)))
      const center = add(hem, scale(along, height))
      return -dot(subtract(upper, center), forward) + clearance - depth * 0.40
    }
  }
  const forwardX = -sideZ
  const forwardZ = sideX
  const topWidth = 0.09 * characterDimensionScale
  const bottomWidth = 0.15 * characterDimensionScale
  const topDepth = 0.11 * characterDimensionScale
  const bottomDepth = 0.14 * characterDimensionScale
  const material = characterMaterial(false, simple)
  if (packSkirt && !localReflection) {
    packSkirt(target, topX, topY, topZ, bottomX, bottomY, bottomZ, sideX, sideZ, topWidth, topDepth, bottomWidth, bottomDepth, style, material)
    return
  }
  setPoint(skirtA, topX - sideX * topWidth - forwardX * topDepth, topY, topZ - sideZ * topWidth - forwardZ * topDepth)
  setPoint(skirtB, topX + sideX * topWidth - forwardX * topDepth, topY, topZ + sideZ * topWidth - forwardZ * topDepth)
  setPoint(skirtC, topX + sideX * topWidth + forwardX * topDepth, topY, topZ + sideZ * topWidth + forwardZ * topDepth)
  setPoint(skirtD, topX - sideX * topWidth + forwardX * topDepth, topY, topZ - sideZ * topWidth + forwardZ * topDepth)
  setPoint(skirtE, bottomX - sideX * bottomWidth - forwardX * bottomDepth, bottomY, bottomZ - sideZ * bottomWidth - forwardZ * bottomDepth)
  setPoint(skirtF, bottomX + sideX * bottomWidth - forwardX * bottomDepth, bottomY, bottomZ + sideZ * bottomWidth - forwardZ * bottomDepth)
  setPoint(skirtG, bottomX + sideX * bottomWidth + forwardX * bottomDepth, bottomY, bottomZ + sideZ * bottomWidth + forwardZ * bottomDepth)
  setPoint(skirtH, bottomX - sideX * bottomWidth + forwardX * bottomDepth, bottomY, bottomZ - sideZ * bottomWidth + forwardZ * bottomDepth)

  addCharacterQuad(target, skirtA, skirtB, skirtF, skirtE, style.pants, 0.02, localReflection, light, material)
  addCharacterQuad(target, skirtB, skirtC, skirtG, skirtF, style.pantsLight, 0.02, localReflection, light, material)
  addCharacterQuad(target, skirtC, skirtD, skirtH, skirtG, style.pantsDim, 0.02, localReflection, light, material)
  addCharacterQuad(target, skirtD, skirtA, skirtE, skirtH, style.pantsLight, 0.02, localReflection, light, material)
  addCharacterQuad(target, skirtA, skirtD, skirtC, skirtB, style.pants, 0.02, localReflection, light, material)
  addCharacterQuad(target, skirtE, skirtF, skirtG, skirtH, style.pantsDark, 0.02, localReflection, light, material)
}

function setPoint(target: Vec3, x: number, y: number, z: number) {
  target[0] = x
  target[1] = y
  target[2] = z
}

// Scalar forms of the spread helpers: same arithmetic without a temporary array or spread call.
function separation(a: Vec3, b: Vec3) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

function setPointSum(target: Vec3, a: Vec3, b: Vec3) {
  setPoint(target, a[0] + b[0], a[1] + b[1], a[2] + b[2])
}

function setPointCross(target: Vec3, a: Vec3, b: Vec3) {
  setPoint(target, a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])
}

function setUnitPoint(target: Vec3, x: number, y: number, z: number) {
  const length = Math.hypot(x, y, z)
  if (length === 0) throw new Error('Cannot normalize zero vector')
  setPoint(target, x / length, y / length, z / length)
}

function setUnitCross(target: Vec3, x: number, y: number, z: number, axis: Vec3) {
  setUnitPoint(target, y * axis[2] - z * axis[1], z * axis[0] - x * axis[2], x * axis[1] - y * axis[0])
}

function updateHeadBasis(head: Vec3, top: Vec3, side: Vec3) {
  setUnitPoint(hairUp, top[0] - head[0], top[1] - head[1], top[2] - head[2])
  setUnitCross(hairForward, side[0] - head[0], side[1] - head[1], side[2] - head[2], hairUp)
  setPoint(
    hairSide,
    hairUp[1] * hairForward[2] - hairUp[2] * hairForward[1],
    hairUp[2] * hairForward[0] - hairUp[0] * hairForward[2],
    hairUp[0] * hairForward[1] - hairUp[1] * hairForward[0]
  )
}

function updateDanceArmBasis(pose: Vec3[], basis: typeof danceArmBasis) {
  const left = pose[leftArmIndex], right = pose[rightArmIndex], neck = pose[neckIndex], hips = pose[hipsIndex]
  setUnitPoint(basis.side, left[0] - right[0], left[1] - right[1], left[2] - right[2])
  setUnitCross(basis.front, hips[0] - neck[0], hips[1] - neck[1], hips[2] - neck[2], basis.side)
}

function useLimbSide(side: Vec3, from: Vec3, to: Vec3) {
  const x = to[0] - from[0], y = to[1] - from[1], z = to[2] - from[2]
  // The shoulder axis is parallel to the arm when the dancer reaches straight out sideways.
  return crossLengthSq(side, x, y, z) > (x * x + y * y + z * z) * 1e-6
}

function crossLengthSq(side: Vec3, x: number, y: number, z: number) {
  const cx = y * side[2] - z * side[1], cy = z * side[0] - x * side[2], cz = x * side[1] - y * side[0]
  return cx * cx + cy * cy + cz * cz
}

type BuildOptions = {
  rig: CharacterRig
  character: CharacterInput
  cameraPosition: Vec3
  hairStyles: Pick<HairMesh, 'index'>[]
  light: (color: Vec3, point: Vec3, normal: Vec3) => Vec3
  dances: (Int16Array | undefined)[]
  crowdDanceFallback?: Int16Array
  time: number
  garments: GarmentPoseBatch
  previewItem?: CharacterPreviewItem
}

export function createPartyDraw(rig: CharacterRig, hairStyles: HairMesh[], dances: (Int16Array | undefined)[], gpuGarments = false) {
  const game = createDancerBatch(gpuGarments)
  const preview = createDancerBatch()
  const garments = new GarmentPoseBatch()
  const crowdBatches = new Map<number, ReturnType<typeof createDancerClip>>()
  const activeBatches: DancerBatch[] = []
  let frame = 0
  const transitions = new WeakMap<CharacterInput, PoseTransition>()
  const bases = new WeakMap<CharacterInput, SampledPose>()
  const points: Vec3[] = []
  const gesturePose: Vec3[] = []
  const light = (color: Vec3) => color

  return (
    character: CharacterInput,
    players: Player[],
    cameraPosition: Vec3,
    time: number,
    songTime: number,
    studio = false,
    previewItem?: CharacterPreviewItem,
    stageTime = songTime,
    sprays?: Sprays,
    frustum?: Frustum
  ) => {
    const options: BuildOptions = {
      rig,
      hairStyles,
      dances,
      character,
      cameraPosition,
      light,
      time,
      garments,
      previewItem,
      crowdDanceFallback: dances[1]
    }
    if (!studio) frame++
    // Thumbnail fitting reads actual vertex positions on the CPU.
    const live = studio ? preview : game
    const { vertices, boxes, hair } = live
    live.begin()

    function atStage(actor: CharacterInput) {
      return !indoors(actor.position[0], actor.position[2])
    }
    function drawActor(actor: CharacterInput, batch: DancerBatch, local = false) {
      const spray = !studio && !actor.crowdDancer ? sprays?.pose(actor) : undefined
      const dance = characterDance(actor, options)
      const walking = actor.mode === 'walk'
      let base: SampledPose | undefined
      if (!dance && usesBasePose(actor, rig)) {
        base = sampleBasePose(
          rig,
          basePoseTime(rig, actor, time),
          characterPoseJoints,
          characterPoseJointSet,
          idleClipIndex(actor),
          bases.get(actor),
          walking ? 'walk' : 'run',
          actor.motionBlend
        )
        bases.set(actor, base)
      }
      // A culled guest may have crossed the room before taking or leaving a seat.
      // Only blend from a pose displayed in the preceding game frame.
      let transition = studio ? undefined : transitions.get(actor)
      if (transition && transition.lastFrame !== frame - 1) transition = undefined
      if (!transition && !studio && !actor.crowdDancer) {
        transition = {
          lastFrame: frame, mode: actor.mode, startedAt: -Infinity, duration: 0, waterEntrySpeed: 0, from: [], pose: [],
          position: [...actor.position], turn: actor.turn
        }
        transitions.set(actor, transition)
      } else if (transition) transition.lastFrame = frame
      // Keep the animation cache keyed by the actual actor. The beach look
      // is temporary and never enters the designer, storage or motion packets.
      if (!studio && !actor.crowdDancer && shoreDistance(actor.position[0], actor.position[2]) >= -beachWidth) {
        actor = { ...actor, ...swimwearFor(actor.style) }
      }
      const pose = renderPose(rig, time, actor, base, undefined, points, 0, transition, dance, atStage(actor) ? stageTime : songTime)
      const gesture = actor.gesture
      const clip = gesture && dances[gesture.kind === 'wave' ? waveClip : breakdanceClip]
      if (gesture && clip) {
        // Blend over the running song or idle pose so the return stays on beat.
        const elapsed = Math.max(0, time - gesture.startedAt)
        const waving = gesture.kind === 'wave'
        const weight = smoothstep(0, waving ? .2 : .5, Math.min(elapsed, gestureDuration(gesture) - elapsed))
        sampleDancePose(clip, waving ? waveClipTime(elapsed, gesture.releaseAfter) : elapsed, gesturePose)
        placeCharacterPose(gesturePose, actor.position, actor.turn, 1, gesturePose)
        if (waving) {
          // Club anchors the arms and head to the current upper spine so the legs keep moving.
          const anchor = pose[spine2Index], source = gesturePose[spine2Index]
          for (const i of waveJoints) {
            for (let axis = 0; axis < 3; axis++) gesturePose[i][axis] += anchor[axis] - source[axis]
            lerpVec3(pose[i], gesturePose[i], weight)
          }
        } else {
          for (let i = 0; i < pose.length; i++) lerpVec3(pose[i], gesturePose[i], weight)
        }
      }
      if (local && studio) standForFitting(pose, actor.position, actor.turn)
      const model = transition?.seatFrom ? { ...actor, position: transition.position, turn: transition.turn } : actor
      addRenderedCharacter(batch.vertices, batch.boxes, batch.hair, model, options, pose, local, spray)
      if (actor.dog) {
        addLeashedDog(batch.vertices, batch.boxes, undefined, actor.dog, model, actor.resolvedStyle ?? resolvePlayerStyle(actor.style), pose, options, local)
      }
    }
    drawActor(character, live, true)
    activeBatches.length = 0
    for (const batch of crowdBatches.values()) batch.actors.length = 0
    for (const actor of players) {
      if (actor.crowdDancer) {
        // Identical clips at the two stages advance on different song clocks.
        const key = atStage(actor) ? -actor.idleClipIndex : actor.idleClipIndex
        let batch = crowdBatches.get(key)
        if (!batch) crowdBatches.set(key, batch = createDancerClip(gpuGarments))
        batch.actors.push(actor)
        continue
      }
      drawActor(actor, live)
    }
    if (vertices.length) activeBatches.push(live)
    for (const [key, batch] of crowdBatches) {
      if (!batch.actors.length) continue
      const index = Math.abs(key)
      const sample = clubClipTime(key < 0 ? stageTime : songTime, index)
      const clip = dances[index] ?? options.crowdDanceFallback
      if (frustum && clip) cullDancers(batch.actors, frustum, sampleClubDance(clip, sample))
      if (batch.actors.length) batch.prepare(sample, clip, drawActor, live, activeBatches)
    }
    return { batches: activeBatches, vertices: vertexWriterData(vertices), boxes: vertexWriterData(boxes), hair: vertexWriterData(hair) }
  }
}
