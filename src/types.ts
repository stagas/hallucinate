import type { WalkingDog } from './character-dog.ts'
import type { NumberBufferCache } from './character-gpu.ts'
import type { bagStyles } from './character-style.ts'

export type Vec3 = [number, number, number]
export type Quat = [number, number, number, number]
export type Mat4 = [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number]

export type AssimpNode = { name: string; transformation?: number[]; meshes?: number[]; children?: AssimpNode[] }

export type AssimpChannel = { name: string; positionkeys?: [number, Vec3][]; rotationkeys?: [number, Quat][]; scalingkeys?: [number, Vec3][] }

export type AssimpAnimation = { duration?: number; tickspersecond?: number; channels?: AssimpChannel[] }

export type CharacterClip = { duration: number; ticksPerSecond: number; channels: Map<string, AssimpChannel> }

export type HairMesh = { index: number; name: string; localTriangles: Float32Array; crownShading: Float32Array }

export type CharacterRig = {
  root: AssimpNode
  nodes: RigNode[]
  clips: Record<CharacterAnimationMode, CharacterClip>
  seatedClips?: Record<SeatedClip, Int16Array>
}

export type RigNode = { name: string; parent: number; helper: boolean; transform: Mat4; origin: Vec3 }

export type CharacterMode = 'stand' | 'run'
export type SwimMode = 'swimStand' | 'swimMove'
export type JetpackFlight = 'ground' | 'airborne' | 'thrust' | 'sputter'
export type CharacterAnimationMode = CharacterMode | SwimMode | 'jump' | 'walk'
export type BottomMode = 'pants' | 'skirt'
export type BottomCut = 'boxy' | 'cargo' | 'pleated' | 'briefs' | 'garter'
export type FittedTopMode = 'tank' | 'bra' | 'bikini' | 'crop-top'
export type StreetTop = 'pullover' | 'muscle-tee' | 'track-jacket' | 'zip-track-jacket' | 'chore-jacket' | 'rugby'
export type TopMode = StreetTop | 'shirt' | 'sleeveless' | 'skin' | 'chest' | 'long-sleeve' | 'hoodie' | FittedTopMode
export type PantsLength = 'short' | 'very-short' | 'long' | 'capri'
export type CharacterPart = {
  from: string
  to: string
  width: number
  depth: number
  color: Vec3
  glow?: number
  start?: number
  end?: number
  top?: 'torso' | 'neck' | 'sleeve' | 'forearm'
  armOffset?: number
  lift?: number
  bottom?: 'thigh' | 'calf'
}

export type PlayerStyle = {
  topStyleIndex: number
  bottomStyleIndex: number
  hairIndex: number
  hairColorIndex: number
  skinColorIndex: number
  accessoryIndex: number
  bodyIndex: number
  hoodIndex: number
  footwearIndex: number
  sockIndex: number
  headphoneIndex: number
  earringStyleIndex: number
  untuckedIndex: number
  bagPatternIndex: number
  bagLogoIndex: number
  shoeColorIndex: number
  bootColorIndex: number
  faceIndex: number
  facialHairIndex: number
  patternIndex: number
  frontLogoIndex: number
  backLogoIndex: number
  ageIndex: number
  hatIndex: number
  dogColorIndex: number
  backpackColorIndex: number
  braceletColorIndex: number
  braceletWristIndex: number
  necklaceColorIndex: number
  necklaceLengthIndex: number
  earringSideIndex: number
  tipColorIndex: number
  tipColorEnabled: number
}

export type ResolvedPlayerStyle = {
  swimwear?: boolean
  topMode: TopMode
  bottomMode: BottomMode
  bottomCut?: BottomCut
  pantsLength: PantsLength
  female: boolean
  hoodUp: boolean
  hatIndex: number
  boots: boolean
  footwearIndex: number
  untucked: boolean
  headphoneIndex: number
  earringStyleIndex: number
  bagPrint: number
  socks: number
  choker: boolean
  faceIndex: number
  facialHairIndex: number
  fabricPrint: number
  frontPrint: number
  backPrint: number
  accessories: number
  age: { label: string; size: number; stroller: boolean }
  walkingDog: boolean
  shirt: Vec3
  shirtLight: Vec3
  pants: Vec3
  pantsDark: Vec3
  pantsDim: Vec3
  pantsLight: Vec3
  shoe: Vec3
  hairColor: Vec3
  tipColor: Vec3
  bagStyle: (typeof bagStyles)[number]['mesh']
  backpackColor?: Vec3
  braceletColor: Vec3
  braceletWristIndex: number
  wristCuffs?: 'metal' | 'leather'
  necklaceColor: Vec3
  necklaceLengthIndex: number
  torsoMeshColor?: Vec3
  earringSideIndex: number
  skin: Vec3
}

export type SeatPose = 'bench' | 'chair' | 'sleeping' | 'dining' | 'swing'
export type SeatedClip = 'benchFemale' | 'benchMale' | 'chair' | 'sleeping'

export type PicnicPose = 'cross-legged' | 'knees-up' | 'side-sit' | 'leaning-back'

export type Gesture =
  | { kind: 'breakdance'; startedAt: number }
  | { kind: 'wave'; startedAt: number; releaseAfter: number }

export type Player = {
  position: Vec3
  animationTime?: number
  gesture?: Gesture
  crowdDancer?: boolean
  roaming?: boolean
  blendSwimPose?: boolean
  turn: number
  motionBlend: number
  mode?: CharacterAnimationMode
  modeTime?: number
  jumpPositionIncludesLift?: true
  ledge?: { rise: number; distance: number }
  handWashTime?: number
  seated?: boolean
  seatPose?: SeatPose
  driving?: true
  staticPlatformWaiter?: true
  picnic?: { pose: PicnicPose; blanket?: { corners: [Vec3, Vec3, Vec3, Vec3]; color: Vec3 } }
  jetpackFlight?: JetpackFlight
  distance?: number
  idleClipIndex: number
  danceStartedAt?: number
  input: Vec3
  style: PlayerStyle
  resolvedStyle: ResolvedPlayerStyle
  seed: number
  dog?: WalkingDog
}

export type SampledPose = { stand: Vec3[]; motion: Vec3[] }

export type PoseBlendCache = Map<number, Vec3[]>

export type CharacterBoxGeometry = { data: Float32Array; count: number }

export type Vertex = [
  x: number,
  y: number,
  z: number,
  r: number,
  g: number,
  b: number,
  glow: number,
  marker: number,
  u: number,
  v: number,
  haze: number
]

export type Target = {
  frame: WebGLFramebuffer
  color: WebGLTexture
  depth: WebGLRenderbuffer | null
  depthTexture: WebGLTexture | null
  width: number
  height: number
}

export type Bounds = { x: number; z: number; width: number; depth: number }

export type CircleBounds = { x: number; z: number; radius: number; y?: number; halfHeight?: number }

export type Point = [number, number]
export type MeshBounds = { min: Vec3; max: Vec3 }
export type HairRenderMesh = {
  first: number
  inspectionArray?: WebGLVertexArrayObject
  inspectionFirst?: number
  surfaceOffset: number
  array: WebGLVertexArrayObject
  shadowArray: WebGLVertexArrayObject
  shadowIndexBuffer: WebGLBuffer
  shadowFirst: number
  localExtent: Vec3
  shadowBounds: Float32Array
  vertexBuffer: WebGLBuffer
  instanceBuffer: WebGLBuffer
  indexBuffer?: WebGLBuffer
  indexType: number
  count: number
  instanceCount: number
  instances: NumberBufferCache & { length: number; dirtyStart: number; dirtyEnd: number }
}
