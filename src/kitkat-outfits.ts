import { clubNeckwear, topColors } from './character-style.ts'
import type { PlayerStyle } from './types.ts'

type ClubLook = {
  label: string
  top: typeof topColors[number]['mode']
  bottom: string
  necklace: number
  belt?: boolean
  mesh?: boolean
}
const lingerieLooks: ClubLook[] = [
  { label: 'Layered silver', top: 'bra', bottom: 'High-cut briefs', necklace: 2 },
  { label: 'Buckle bikini', top: 'bikini', bottom: 'High-cut briefs', necklace: 3 },
  { label: 'Laced corset', top: 'bra', bottom: 'Garter briefs', necklace: 0, belt: true },
  { label: 'Silver garters', top: 'bikini', bottom: 'Garter briefs', necklace: 2 },
  { label: 'Chain fringe', top: 'bra', bottom: 'Garter briefs', necklace: 3 },
  { label: 'Cropped leather', top: 'crop-top', bottom: 'High-cut briefs', necklace: 0, belt: true },
  { label: 'Diamond mesh', top: 'crop-top', bottom: 'Garter briefs', necklace: 3, mesh: true },
  { label: 'Ladder corset', top: 'bra', bottom: 'Garter briefs', necklace: 3, belt: true }
]
const leatherLooks: ClubLook[] = [
  { label: 'Layered silver', top: 'skin', bottom: 'High-cut briefs', necklace: 2 },
  { label: 'Leather shorts', top: 'skin', bottom: 'Boxy shorts', necklace: 0, belt: true },
  { label: 'Mesh and boots', top: 'skin', bottom: 'High-cut briefs', necklace: 3, belt: true, mesh: true },
  { label: 'Buckle corset', top: 'skin', bottom: 'High-cut briefs', necklace: clubNeckwear.buckleCorset, belt: true },
  { label: 'Cross harness and mini', top: 'skin', bottom: 'Pleated mini', necklace: clubNeckwear.crossedHarness },
  { label: 'Collar and cuffs', top: 'skin', bottom: 'Very short pants', necklace: clubNeckwear.collar }
]

export const kitkatLooks = (bodyIndex: number) => bodyIndex === 1 ? lingerieLooks : leatherLooks
export const kitkatTops: readonly ClubLook['top'][] = ['bra', 'bikini', 'crop-top', 'skin']
export const kitkatBottoms = ['High-cut briefs', 'Garter briefs', 'Very short pants', 'Boxy shorts', 'Pleated mini']
export const kitkatFootwear = [{ label: 'Boots', index: 1 }, { label: 'Dress shoes', index: 0 }]
export const kitkatSocks = [{ label: 'None', index: 0 }, { label: 'Black crew', index: 2 }]
export const kitkatNeckwear = [
  { label: 'Off', index: -1 },
  { label: 'Short necklace', index: 0 },
  { label: 'Long necklace', index: 1 },
  { label: 'Layered chains', index: 2 },
  { label: 'Ring harness', index: 3 },
  { label: 'Cross harness', index: clubNeckwear.crossedHarness },
  { label: 'Buckle corset', index: clubNeckwear.buckleCorset }
]

export const kitkatWardrobeFields = [
  'topStyleIndex',
  'bottomStyleIndex',
  'footwearIndex',
  'sockIndex',
  'bootColorIndex',
  'shoeColorIndex',
  'accessoryIndex',
  'headphoneIndex',
  'earringStyleIndex',
  'earringSideIndex',
  'necklaceLengthIndex',
  'necklaceColorIndex',
  'braceletColorIndex',
  'braceletWristIndex'
] as const satisfies readonly (keyof PlayerStyle)[]
