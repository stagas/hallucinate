import { characterFeet, characterGroundJoints, characterHeadSideJoint } from './character-data.ts'
import { identity, mix, nodeTransform, transformOrigin } from './math.ts'
import type {
  AssimpAnimation,
  AssimpChannel,
  AssimpNode,
  CharacterAnimationMode,
  CharacterClip,
  CharacterRig,
  Mat4,
  PoseBlendCache,
  Quat,
  RigNode,
  SampledPose,
  Vec3
} from './types.ts'

export type CharacterRigSource = { root: AssimpNode; clips: Record<CharacterAnimationMode, AssimpAnimation> }
export type CharacterFoot = 'left' | 'right'

// The run clip's toe joints first touch the floor at these ticks.
const runContacts = [['left', 8], ['right', 19]] as const

export function runFootContact(clip: CharacterClip, previousTime: number, time: number) {
  let next: { foot: CharacterFoot; time: number } | undefined
  for (const [foot, tick] of runContacts) {
    const cycle = Math.floor((time * clip.ticksPerSecond - tick) / clip.duration)
    const contact = (cycle * clip.duration + tick) / clip.ticksPerSecond
    if (contact > previousTime && (!next || contact < next.time)) next = { foot, time: contact }
  }
  return next
}

type ClipTimeline = { ticks: number[]; right: number; fraction: number }
type SampleTrack<T extends Vec3 | Quat> = { keys: [number, T][]; timeline?: ClipTimeline }
type RotationTrack = SampleTrack<Quat> & { arcs: Float64Array }
type JointChannel = { position?: SampleTrack<Vec3>; rotation?: RotationTrack; scale?: SampleTrack<Vec3> }
type ClipSamplePlan = {
  animated: (JointChannel | undefined)[]
  fixed: Mat4[]
  timelines: ClipTimeline[]
  tick: number
  duration: number
  ticksPerSecond: number
}
type PoseSamplePlan = {
  channels: WeakMap<CharacterClip, ClipSamplePlan>
  indices: number[]
  parents: Uint8Array
  local: Mat4[]
  poseSlots: number[]
  world: Mat4[]
}

type PoseRig = Pick<CharacterRig, 'nodes'>

const identityMatrix = identity()
const identityQuat: Quat = [1, 0, 0, 0]
const unitScale: Vec3 = [1, 1, 1]
const samplePosition: Vec3 = [0, 0, 0]
const sampleRotation: Quat = [1, 0, 0, 0]
const sampleScale: Vec3 = [1, 1, 1]
const groundSlots = new WeakMap<string[], { left: number; right: number; ground: number[] }>()
const poseSamplePlans = new WeakMap<PoseRig, WeakMap<Set<string>, PoseSamplePlan>>()
export function idleClip(rig: CharacterRig, index: number) {
  return index === 0 ? rig.clips.stand : rig.clips.stand
}

export function createCharacterClip(animation: AssimpAnimation | undefined, name: string): CharacterClip {
  if (!animation) {
    throw new Error(`${name} has no animation`)
  }

  return {
    duration: animation.duration ?? 1,
    ticksPerSecond: animation.tickspersecond ?? 30,
    channels: new Map(
      (animation.channels ?? []).map(
        channel => [channel.name, {
          ...channel,
          positionkeys: constantVec3Keys(channel.positionkeys),
          scalingkeys: constantVec3Keys(channel.scalingkeys)
        }]
      )
    )
  }
}

function constantVec3Keys(keys: AssimpChannel['positionkeys']) {
  if (!keys || keys.length < 2) return keys
  const first = keys[0], [x, y, z] = first[1]
  return keys.every(([, value]) => value[0] === x && value[1] === y && value[2] === z) ? [first] : keys
}

export function createRigNodes(root: AssimpNode, bones: [string, string][] = []) {
  const nodes: RigNode[] = []
  const missing = new Set(bones.flat())
  const add = (node: AssimpNode, parent: number, synthetic = false) => {
    if (!synthetic) missing.delete(node.name)
    const transform = nodeTransform(node)
    const index = nodes.length
    const helper = isAssimpHelper(node)

    nodes.push({ name: node.name, parent, helper, transform, origin: transformOrigin(transform) })

    // The head tip captures tilt. A second point on the head bone preserves its twist.
    if (node.name === 'mixamorig:Head') {
      const transform = identity()
      transform[3] = 20
      add({ name: characterHeadSideJoint, transformation: transform }, index, true)
    }

    for (const child of node.children ?? []) {
      add(child, index)
    }
  }

  add(root, -1)
  for (const [from, to] of bones) {
    if (missing.has(from) || missing.has(to)) throw new Error(`Missing skeleton bone ${from} -> ${to}`)
  }

  return nodes
}

export function sampleCharacterPose(
  rig: CharacterRig,
  time: number,
  player: { position: Vec3; turn: number; motionBlend: number; idleClipIndex?: number; mode?: CharacterAnimationMode; modeTime?: number },
  characterPoseJoints: string[],
  characterPoseJointSet: Set<string>,
  characterScale: number,
  basePose?: SampledPose,
  blendCache?: PoseBlendCache,
  placedPose?: Vec3[],
  cacheFrame = 0
) {
  if (player.mode === 'jump' || player.mode === 'swimStand' || player.mode === 'swimMove') {
    const clipTime = player.mode === 'jump' ? player.modeTime ?? 0 : time
    const pose = sampleClipPose(rig, rig.clips[player.mode], clipTime, characterPoseJoints, characterPoseJointSet, placedPose)
    return placeCharacterPose(pose, player.position, player.turn, characterScale, placedPose)
  }

  const motionBlendKey = blendCache ? Math.round(player.motionBlend * 60) : 0
  const blendKey = cacheFrame * 100 + motionBlendKey
  const blend = blendCache ? motionBlendKey / 60 : player.motionBlend
  const cached = blendCache?.get(blendKey)

  if (cached) {
    return placeCharacterPose(cached, player.position, player.turn, characterScale, placedPose)
  }

  const { stand, motion } = basePose
    ?? sampleBasePose(
      rig,
      time,
      characterPoseJoints,
      characterPoseJointSet,
      player.idleClipIndex ?? 0,
      undefined,
      player.mode === 'walk' ? 'walk' : 'run',
      blend
    )
  if (blend === 0 || blend === 1) return placeCharacterPose(blend === 0 ? stand : motion, player.position, player.turn, characterScale, placedPose)

  if (!blendCache) {
    return placeBlendedCharacterPose(stand, motion, blend, player.position, player.turn, characterPoseJoints, characterScale, placedPose)
  }

  const pose = blendCharacterPose(stand, motion, blend, characterPoseJoints)

  blendCache?.set(blendKey, pose)

  return placeCharacterPose(pose, player.position, player.turn, characterScale, placedPose)
}

// Pose arrays are indexed per joint in every draw path. `new Array(n)` would make them holey,
// which slows those reads and mixes elements kinds with poses built elsewhere.
export function createPoseArray(length: number) {
  const pose: Vec3[] = []
  for (let i = 0; i < length; i++) pose.push([0, 0, 0])
  return pose
}

function blendCharacterPose(stand: Vec3[], motion: Vec3[], blend: number, characterPoseJoints: string[]) {
  const pose: Vec3[] = []

  for (let i = 0; i < characterPoseJoints.length; i++) {
    const point = stand[i]
    const next = motion[i]

    pose.push([mix(point[0], next[0], blend), mix(point[1], next[1], blend), mix(point[2], next[2], blend)])
  }

  return pose
}

function placeBlendedCharacterPose(
  stand: Vec3[],
  motion: Vec3[],
  blend: number,
  position: Vec3,
  turn: number,
  characterPoseJoints: string[],
  characterScale: number,
  target = createPoseArray(characterPoseJoints.length)
) {
  const sin = Math.sin(turn)
  const cos = Math.cos(turn)

  for (let i = 0; i < characterPoseJoints.length; i++) {
    const point = stand[i]
    const next = motion[i]
    const x = mix(point[0], next[0], blend) * characterScale
    const y = mix(point[1], next[1], blend) * characterScale
    const z = mix(point[2], next[2], blend) * characterScale
    const placed = target[i]
    const px = position[0] + x * cos + z * sin
    const py = position[1] + y
    const pz = position[2] - x * sin + z * cos

    if (placed) {
      placed[0] = px
      placed[1] = py
      placed[2] = pz
    } else {
      target[i] = [px, py, pz]
    }
  }

  return target
}

export function sampleBasePose(
  rig: CharacterRig,
  time: number,
  characterPoseJoints: string[],
  characterPoseJointSet: Set<string>,
  idleClipIndex = 0,
  target?: SampledPose,
  motion: 'walk' | 'run' = 'run',
  blend?: number
): SampledPose {
  const pose = target ?? { stand: [], motion: [] }
  if (blend !== 1) sampleStandingPose(rig, time, characterPoseJoints, characterPoseJointSet, idleClipIndex, pose.stand)
  if (blend !== 0) sampleClipPose(rig, rig.clips[motion], time, characterPoseJoints, characterPoseJointSet, pose.motion)
  return pose
}

export function sampleStandingPose(
  rig: CharacterRig,
  time: number,
  characterPoseJoints: string[],
  characterPoseJointSet: Set<string>,
  idleClipIndex = 0,
  target?: Vec3[]
) {
  const stand = sampleClipPose(rig, idleClip(rig, idleClipIndex), time, characterPoseJoints, characterPoseJointSet, target)
  const { left, right, ground } = standingGroundSlots(characterPoseJoints)
  const ankleHeight = Math.min(stand[left][1], stand[right][1])

  // The shoe boxes start at the ankles, while the clip places its toe joints near the floor.
  for (let i = 0; i < ground.length; i++) stand[ground[i]][1] = ankleHeight

  return stand
}

function standingGroundSlots(characterPoseJoints: string[]) {
  let slots = groundSlots.get(characterPoseJoints)
  if (!slots) {
    const [left, right] = characterFeet
    slots = {
      left: characterPoseJoints.indexOf(left[0]),
      right: characterPoseJoints.indexOf(right[0]),
      ground: characterGroundJoints.map(name => characterPoseJoints.indexOf(name))
    }
    groundSlots.set(characterPoseJoints, slots)
  }
  return slots
}

export function sampleClipPose(
  rig: PoseRig,
  clip: CharacterClip,
  time: number,
  characterPoseJoints: string[],
  characterPoseJointSet: Set<string>,
  target?: Vec3[]
) {
  const plan = getPoseSamplePlan(rig, characterPoseJoints, characterPoseJointSet)
  const channels = getPoseSampleChannels(rig, clip, plan)
  const tick = (time * channels.ticksPerSecond) % channels.duration
  if (channels.tick !== tick) {
    for (const timeline of channels.timelines) advanceTimeline(timeline, tick)
    channels.tick = tick
  }
  const pose = target ?? createPoseArray(characterPoseJoints.length)

  for (const i of plan.indices) {
    const node = rig.nodes[i]
    const parent = node.parent < 0 ? identityMatrix : plan.world[node.parent]
    if (node.helper) {
      plan.world[i] = parent
      continue
    }
    const channel = channels.animated[i]
    const poseSlot = plan.poseSlots[i]
    if (!plan.parents[i] && poseSlot >= 0) {
      // A leaf contributes its origin only. Its own rotation and scale cannot move that point.
      const offset = channel ? sampleVec3Into(channel.position, node.origin, samplePosition) : undefined
      const x = offset?.[0] ?? node.transform[3], y = offset?.[1] ?? node.transform[7], z = offset?.[2] ?? node.transform[11]
      const w = channel ? 1 : node.transform[15]
      const point = pose[poseSlot] ??= [0, 0, 0]
      point[0] = parent[0] * x + parent[1] * y + parent[2] * z + parent[3] * w
      point[1] = parent[4] * x + parent[5] * y + parent[6] * z + parent[7] * w
      point[2] = parent[8] * x + parent[9] * y + parent[10] * z + parent[11] * w
      continue
    }
    const local = channel ? sampleChannelTransform(node, channel, plan.local[i]) : channels.fixed[i]
    const matrix = multiplyInto(parent, local, plan.world[i])

    if (poseSlot >= 0) {
      setTransformOrigin(matrix, pose, poseSlot)
    }
  }

  return pose
}

function setTransformOrigin(matrix: Mat4, target: Vec3[], index: number) {
  const point = target[index]

  if (point) {
    point[0] = matrix[3]
    point[1] = matrix[7]
    point[2] = matrix[11]
  } else {
    target[index] = [matrix[3], matrix[7], matrix[11]]
  }
}

function sampleChannelTransform(node: RigNode, channel: JointChannel, target: Mat4) {
  return composeInto(
    sampleVec3Into(channel.position, node.origin, samplePosition),
    sampleQuatInto(channel.rotation),
    sampleVec3Into(channel.scale, unitScale, sampleScale),
    target
  )
}

function composeInto(position: Vec3, rotation: Quat, nextScale: Vec3, target: Mat4) {
  const length = Math.hypot(rotation[0], rotation[1], rotation[2], rotation[3])
  const w = rotation[0] / length
  const x = rotation[1] / length
  const y = rotation[2] / length
  const z = rotation[3] / length
  const xx = x * x
  const yy = y * y
  const zz = z * z
  const xy = x * y
  const xz = x * z
  const yz = y * z
  const wx = w * x
  const wy = w * y
  const wz = w * z

  target[0] = (1 - 2 * (yy + zz)) * nextScale[0]
  target[1] = 2 * (xy - wz) * nextScale[1]
  target[2] = 2 * (xz + wy) * nextScale[2]
  target[3] = position[0]
  target[4] = 2 * (xy + wz) * nextScale[0]
  target[5] = (1 - 2 * (xx + zz)) * nextScale[1]
  target[6] = 2 * (yz - wx) * nextScale[2]
  target[7] = position[1]
  target[8] = 2 * (xz - wy) * nextScale[0]
  target[9] = 2 * (yz + wx) * nextScale[1]
  target[10] = (1 - 2 * (xx + yy)) * nextScale[2]
  target[11] = position[2]
  target[12] = 0
  target[13] = 0
  target[14] = 0
  target[15] = 1

  return target
}

function multiplyInto(a: Mat4, b: Mat4, target: Mat4) {
  const a0 = a[0]
  const a1 = a[1]
  const a2 = a[2]
  const a3 = a[3]
  const a4 = a[4]
  const a5 = a[5]
  const a6 = a[6]
  const a7 = a[7]
  const a8 = a[8]
  const a9 = a[9]
  const a10 = a[10]
  const a11 = a[11]
  const a12 = a[12]
  const a13 = a[13]
  const a14 = a[14]
  const a15 = a[15]
  const b0 = b[0]
  const b1 = b[1]
  const b2 = b[2]
  const b3 = b[3]
  const b4 = b[4]
  const b5 = b[5]
  const b6 = b[6]
  const b7 = b[7]
  const b8 = b[8]
  const b9 = b[9]
  const b10 = b[10]
  const b11 = b[11]
  const b12 = b[12]
  const b13 = b[13]
  const b14 = b[14]
  const b15 = b[15]

  target[0] = a0 * b0 + a1 * b4 + a2 * b8 + a3 * b12
  target[1] = a0 * b1 + a1 * b5 + a2 * b9 + a3 * b13
  target[2] = a0 * b2 + a1 * b6 + a2 * b10 + a3 * b14
  target[3] = a0 * b3 + a1 * b7 + a2 * b11 + a3 * b15
  target[4] = a4 * b0 + a5 * b4 + a6 * b8 + a7 * b12
  target[5] = a4 * b1 + a5 * b5 + a6 * b9 + a7 * b13
  target[6] = a4 * b2 + a5 * b6 + a6 * b10 + a7 * b14
  target[7] = a4 * b3 + a5 * b7 + a6 * b11 + a7 * b15
  target[8] = a8 * b0 + a9 * b4 + a10 * b8 + a11 * b12
  target[9] = a8 * b1 + a9 * b5 + a10 * b9 + a11 * b13
  target[10] = a8 * b2 + a9 * b6 + a10 * b10 + a11 * b14
  target[11] = a8 * b3 + a9 * b7 + a10 * b11 + a11 * b15
  target[12] = a12 * b0 + a13 * b4 + a14 * b8 + a15 * b12
  target[13] = a12 * b1 + a13 * b5 + a14 * b9 + a15 * b13
  target[14] = a12 * b2 + a13 * b6 + a14 * b10 + a15 * b14
  target[15] = a12 * b3 + a13 * b7 + a14 * b11 + a15 * b15

  return target
}

function sampleVec3Into(track: SampleTrack<Vec3> | undefined, fallback: Vec3, target: Vec3): Vec3 {
  if (!track) return fallback
  const { keys, timeline } = track
  if (!timeline?.right) return keys[0][1]
  const { right, fraction: t } = timeline
  if (right < 0) return keys[keys.length - 1][1]
  const from = keys[right - 1][1], to = keys[right][1]
  target[0] = mix(from[0], to[0], t)
  target[1] = mix(from[1], to[1], t)
  target[2] = mix(from[2], to[2], t)
  return target
}

function sampleQuatInto(track: RotationTrack | undefined): Quat {
  if (!track) return identityQuat
  const { keys, timeline } = track
  if (!timeline || timeline.right === 0) return keys[0][1]
  if (timeline.right < 0) return keys[keys.length - 1][1]
  const right = timeline.right, t = timeline.fraction
  const a = keys[right - 1][1], b = keys[right][1]
  const offset = (right - 1) * 3
  const sign = track.arcs[offset], theta = track.arcs[offset + 1]
  if (theta === 0) {
    for (let i = 0; i < 4; i++) sampleRotation[i] = mix(a[i], sign * b[i], t)
  } else {
    const sine = track.arcs[offset + 2]
    const from = Math.sin((1 - t) * theta) / sine, to = sign * Math.sin(t * theta) / sine
    for (let i = 0; i < 4; i++) sampleRotation[i] = a[i] * from + b[i] * to
  }
  return sampleRotation
}

export function placeCharacterPose(pose: Vec3[], position: Vec3, turn: number, characterScale: number, target = createPoseArray(pose.length)) {
  const sin = Math.sin(turn), cos = Math.cos(turn)
  const [ox, oy, oz] = position
  for (let i = 0; i < pose.length; i++) {
    const point = pose[i]
    // Read the joint before writing because grounding also transforms poses in place.
    const x = point[0] * characterScale, y = point[1] * characterScale, z = point[2] * characterScale
    const next = target[i] ??= [0, 0, 0]
    next[0] = ox + x * cos + z * sin
    next[1] = oy + y
    next[2] = oz - x * sin + z * cos
  }

  return target
}

function getPoseSamplePlan(rig: PoseRig, characterPoseJoints: string[], characterPoseJointSet: Set<string>) {
  let bySet = poseSamplePlans.get(rig)

  if (!bySet) {
    bySet = new WeakMap()
    poseSamplePlans.set(rig, bySet)
  }

  let plan = bySet.get(characterPoseJointSet)

  if (!plan) {
    const needed = new Set<number>()

    for (let i = 0; i < rig.nodes.length; i++) {
      if (characterPoseJointSet.has(rig.nodes[i].name)) {
        let index = i

        while (index >= 0 && !needed.has(index)) {
          needed.add(index)
          index = rig.nodes[index].parent
        }
      }
    }

    const indices = [...needed].sort((a, b) => a - b)
    const poseSlots = new Array<number>(rig.nodes.length).fill(-1)
    const parents = new Uint8Array(rig.nodes.length)

    for (const index of indices) {
      const node = rig.nodes[index]

      if (node.parent >= 0) parents[node.parent] = 1
      if (!node.helper && characterPoseJointSet.has(node.name)) {
        poseSlots[index] = characterPoseJoints.indexOf(node.name)
      }
    }

    plan = {
      channels: new WeakMap(),
      indices,
      parents,
      local: Array.from({ length: rig.nodes.length }, identity),
      poseSlots,
      world: Array.from({ length: rig.nodes.length }, identity)
    }
    bySet.set(characterPoseJointSet, plan)
  }

  return plan
}

function getPoseSampleChannels(rig: PoseRig, clip: CharacterClip, plan: PoseSamplePlan) {
  let channels = plan.channels.get(clip)

  if (!channels) {
    const timelines = new Map<string, ClipTimeline>()
    // Packed arrays of undefined, not holey ones: these are read per joint on every pose sample.
    channels = {
      animated: Array.from({ length: rig.nodes.length }, (): JointChannel | undefined => undefined),
      fixed: Array.from({ length: rig.nodes.length }, () => identityMatrix),
      timelines: [],
      tick: NaN,
      duration: clip.duration,
      ticksPerSecond: clip.ticksPerSecond
    }
    for (const index of plan.indices) {
      const node = rig.nodes[index]
      const source = clip.channels.get(node.name)
      if (!source || node.helper) {
        channels.fixed[index] = node.transform
        continue
      }
      // All fields declared up front so every channel shares one hidden class.
      const channel: JointChannel = { position: track(source.positionkeys), rotation: undefined, scale: undefined }
      if (plan.parents[index]) {
        channel.scale = track(source.scalingkeys)
        const rotation = track(source.rotationkeys)
        if (rotation) channel.rotation = { ...rotation, arcs: quaternionArcs(rotation.keys) }
        if (!channel.position?.timeline && !channel.rotation?.timeline && !channel.scale?.timeline) {
          channels.fixed[index] = sampleChannelTransform(node, channel, identity())
          continue
        }
      }
      channels.animated[index] = channel
    }
    channels.timelines = [...timelines.values()]
    plan.channels.set(clip, channels)

    function track<T extends Vec3 | Quat>(keys: [number, T][] | undefined): SampleTrack<T> | undefined {
      if (!keys?.length) return
      if (keys.length === 1) return { keys }
      const ticks = keys.map(key => key[0])
      const id = ticks.join(',')
      let timeline = timelines.get(id)
      if (!timeline) timelines.set(id, timeline = { ticks, right: 0, fraction: 0 })
      return { keys, timeline }
    }
  }
  return channels
}

// An arc belongs to two clip keys. Only the interpolation weights change with the sample time.
function quaternionArcs(keys: [number, Quat][]) {
  const arcs = new Float64Array((keys.length - 1) * 3)
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1][1], b = keys[i][1]
    const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]
    const at = (i - 1) * 3
    arcs[at] = dot < 0 ? -1 : 1
    if (Math.abs(dot) <= 0.9995) {
      const theta = Math.acos(Math.abs(dot))
      arcs[at + 1] = theta
      arcs[at + 2] = Math.sin(theta)
    }
  }
  return arcs
}

function advanceTimeline(timeline: ClipTimeline, tick: number) {
  const { ticks } = timeline
  if (tick <= ticks[0]) {
    timeline.right = 0
    return
  }
  if (!(tick <= ticks[ticks.length - 1])) {
    timeline.right = -1
    return
  }
  let right = timeline.right
  if (!(right > 0 && ticks[right - 1] < tick && tick <= ticks[right])) {
    let low = 1, high = ticks.length - 1
    while (low < high) {
      const middle = (low + high) >> 1
      if (tick <= ticks[middle]) high = middle
      else low = middle + 1
    }
    right = low
  }
  timeline.right = right
  timeline.fraction = (tick - ticks[right - 1]) / (ticks[right] - ticks[right - 1])
}

function isAssimpHelper(node: AssimpNode) {
  return node.name.includes('$AssimpFbx$')
}
