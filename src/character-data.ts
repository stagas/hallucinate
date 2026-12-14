import type { PicnicPose, Vec3 } from './types.ts'

export const characterHeadSideJoint = 'HeadSide'

export const characterBones: [string, string][] = [
  ['mixamorig:Hips', 'mixamorig:Spine'],
  ['mixamorig:Spine', 'mixamorig:Spine1'],
  ['mixamorig:Spine1', 'mixamorig:Spine2'],
  ['mixamorig:Spine2', 'mixamorig:Neck'],
  ['mixamorig:Neck', 'mixamorig:Head'],
  ['mixamorig:Head', 'mixamorig:HeadTop_End'],
  ['mixamorig:Spine2', 'mixamorig:LeftShoulder'],
  ['mixamorig:LeftShoulder', 'mixamorig:LeftArm'],
  ['mixamorig:LeftArm', 'mixamorig:LeftForeArm'],
  ['mixamorig:LeftForeArm', 'mixamorig:LeftHand'],
  ['mixamorig:Spine2', 'mixamorig:RightShoulder'],
  ['mixamorig:RightShoulder', 'mixamorig:RightArm'],
  ['mixamorig:RightArm', 'mixamorig:RightForeArm'],
  ['mixamorig:RightForeArm', 'mixamorig:RightHand'],
  ['mixamorig:Hips', 'mixamorig:LeftUpLeg'],
  ['mixamorig:LeftUpLeg', 'mixamorig:LeftLeg'],
  ['mixamorig:LeftLeg', 'mixamorig:LeftFoot'],
  ['mixamorig:LeftFoot', 'mixamorig:LeftToeBase'],
  ['mixamorig:LeftToeBase', 'mixamorig:LeftToe_End'],
  ['mixamorig:Hips', 'mixamorig:RightUpLeg'],
  ['mixamorig:RightUpLeg', 'mixamorig:RightLeg'],
  ['mixamorig:RightLeg', 'mixamorig:RightFoot'],
  ['mixamorig:RightFoot', 'mixamorig:RightToeBase'],
  ['mixamorig:RightToeBase', 'mixamorig:RightToe_End']
]

export const characterFeet = [
  ['mixamorig:LeftFoot', 'mixamorig:LeftToeBase', 'mixamorig:LeftToe_End'],
  ['mixamorig:RightFoot', 'mixamorig:RightToeBase', 'mixamorig:RightToe_End']
] as const
export const characterGroundJoints = characterFeet.flat()
export const pedestrianWalkStride = 1.2
export const characterHeight = 1.7
export const characterWaveSeconds = 1.7
export const picnicHipHeight = 0.14
export const picnicSeatLift = 0.04
export const picnicTorsoPitch = (pose: PicnicPose) => pose === 'leaning-back' ? -0.38 : pose === 'knees-up' ? 0.22 : 0.08
// Rest-pose mesh bounds, including the procedural head and soles, at the original rig scale.
export const characterDimensionScale = characterHeight / 1.0847924447152764
export const characterScale = 0.007 * characterDimensionScale
export const characterShoeDepth = 0.05
export const characterSoleHeight = characterShoeDepth * characterDimensionScale / 2
export const sitDownDuration = .62
export const characterFloor = characterSoleHeight
export const strollerHandle = { width: 0.50, height: 1.03, forward: 0.32 }
export const strollerLength = 1.25
export const characterRunSpeed = 5
export const strollerWalkSpeed = 1.65
export const shirt: Vec3 = [0.035, 0.04, 0.052]
export const shirtLight: Vec3 = [0.055, 0.07, 0.09]
export const pants: Vec3 = [0.035, 0.04, 0.052]
export const skin: Vec3 = [0.87, 0.57, 0.37]
export const shoe: Vec3 = [0.018, 0.018, 0.02]
export const skinPalette: Vec3[] = [
  [0.98, 0.81, 0.66],
  [0.95, 0.72, 0.53],
  skin,
  [0.76, 0.45, 0.28],
  [0.60, 0.34, 0.21],
  [0.42, 0.24, 0.16],
  [0.28, 0.16, 0.11],
  [0.17, 0.095, 0.07]
]
export const skinToneLabels = ['Porcelain', 'Sand', 'Peach', 'Honey', 'Bronze', 'Umber', 'Espresso', 'Deep espresso'] as const
export const jewelPalette: Vec3[] = [
  [0.105, 0.100, 0.112],
  [0.24, 0.244, 0.265],
  [0.78, 0.76, 0.72],
  [0.73, 0.24, 0.33],
  [0.29, 0.48, 0.71],
  [0.29, 0.53, 0.43],
  [0.65, 0.45, 0.70],
  [0.85, 0.64, 0.34],
  [0.39, 0.69, 0.68]
]
export const hairPalette: Vec3[] = [
  [0.108, 0.097, 0.106],
  [0.22, 0.13, 0.081],
  [0.81, 0.66, 0.47],
  [0.62, 0.12, 0.035],
  [0.86, 0.84, 0.78],
  ...jewelPalette.slice(3),
  [0.92, 0.80, 0.68]
]
