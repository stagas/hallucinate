import { torsoEnd, torsoStart } from './character-body-profile.ts'
import {
  characterDimensionScale,
  characterGroundJoints,
  characterHeadSideJoint,
  characterShoeDepth,
  pants,
  shirt,
  shirtLight,
  shoe,
  skin
} from './character-data.ts'
import type { CharacterPart } from './types.ts'

const shoeStart = -0.08
const shoeEnd = 0.78
const lowerLegEnd = 0.9
// Extend lower segments into the joint so the outside of a bend stays closed.
const forearmStart = -0.16
const calfStart = -0.13
export const calfKneeHeight = -calfStart / (lowerLegEnd - calfStart)

export const hairScale = 1.24
export const hairFit = { width: 0.17 * characterDimensionScale, depth: 0.16 * characterDimensionScale }
export const characterHead = scalePart({
  from: 'mixamorig:Head',
  to: 'mixamorig:HeadTop_End',
  width: 0.17 * hairScale,
  depth: 0.16 * hairScale,
  color: skin,
  start: -0.085,
  end: 0.34
})

const parts: CharacterPart[] = [
  { from: 'mixamorig:Hips', to: 'mixamorig:Neck', width: 0.26, depth: 0.16, color: shirtLight, start: torsoStart, end: torsoEnd, top: 'torso' },
  { from: 'mixamorig:Neck', to: 'mixamorig:Head', width: 0.10, depth: 0.088, color: skin, start: -0.22, end: 1.02, top: 'neck' },
  { from: 'mixamorig:LeftArm', to: 'mixamorig:LeftForeArm', width: 0.07, depth: 0.065, color: shirt, top: 'sleeve', armOffset: 0.075, lift: 0.020 },
  {
    from: 'mixamorig:LeftForeArm',
    to: 'mixamorig:LeftHand',
    width: 0.055,
    depth: 0.05,
    color: skin,
    start: forearmStart,
    end: 1.30,
    top: 'forearm',
    armOffset: 0.075,
    lift: 0.020
  },
  { from: 'mixamorig:RightArm', to: 'mixamorig:RightForeArm', width: 0.07, depth: 0.065, color: shirt, top: 'sleeve', armOffset: 0.075, lift: 0.020 },
  {
    from: 'mixamorig:RightForeArm',
    to: 'mixamorig:RightHand',
    width: 0.055,
    depth: 0.05,
    color: skin,
    start: forearmStart,
    end: 1.30,
    top: 'forearm',
    armOffset: 0.075,
    lift: 0.020
  },
  { from: 'mixamorig:LeftUpLeg', to: 'mixamorig:LeftLeg', width: 0.1, depth: 0.085, color: pants, start: -0.16, bottom: 'thigh' },
  { from: 'mixamorig:LeftLeg', to: 'mixamorig:LeftFoot', width: 0.08, depth: 0.07, color: skin, start: calfStart, end: lowerLegEnd, bottom: 'calf' },
  { from: 'mixamorig:LeftFoot', to: 'mixamorig:LeftToe_End', width: 0.09, depth: characterShoeDepth, color: shoe, start: shoeStart, end: shoeEnd },
  { from: 'mixamorig:RightUpLeg', to: 'mixamorig:RightLeg', width: 0.1, depth: 0.085, color: pants, start: -0.16, bottom: 'thigh' },
  {
    from: 'mixamorig:RightLeg',
    to: 'mixamorig:RightFoot',
    width: 0.08,
    depth: 0.07,
    color: skin,
    start: calfStart,
    end: lowerLegEnd,
    bottom: 'calf'
  },
  { from: 'mixamorig:RightFoot', to: 'mixamorig:RightToe_End', width: 0.09, depth: characterShoeDepth, color: shoe, start: shoeStart, end: shoeEnd }
]

function scalePart(part: CharacterPart) {
  return {
    from: part.from,
    to: part.to,
    width: part.width * characterDimensionScale,
    depth: part.depth * characterDimensionScale,
    color: part.color,
    glow: part.glow,
    start: part.start,
    end: part.end,
    top: part.top,
    bottom: part.bottom,
    armOffset: part.armOffset === undefined ? undefined : part.armOffset * characterDimensionScale,
    lift: part.lift === undefined ? undefined : part.lift * characterDimensionScale
  }
}

export const characterParts = [characterHead, ...parts.map(scalePart)]

export const characterPoseJoints = [
  ...new Set([
    ...characterGroundJoints,
    ...characterParts.flatMap(part => [part.from, part.to]),
    'mixamorig:Spine2',
    'mixamorig:Neck',
    'mixamorig:Hips',
    'mixamorig:LeftUpLeg',
    'mixamorig:RightUpLeg',
    'mixamorig:LeftLeg',
    'mixamorig:RightLeg',
    'mixamorig:Head',
    'mixamorig:HeadTop_End',
    characterHeadSideJoint
  ])
]

export const characterPoseJointSet = new Set(characterPoseJoints)
