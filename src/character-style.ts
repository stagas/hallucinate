import { bagPatterns, fabricPatterns, faces, logos } from './character-artwork-layout.ts'
import { hairPalette, jewelPalette, skinPalette } from './character-data.ts'
import { streetHairCuts } from './character-street-hair.ts'
import { danceCount } from './dance-assets.ts'
import { deleteOldest, scale } from './math.ts'
import { activeProfileStorage, profileAvatarKey } from './profile-storage.ts'
import type { BottomCut, BottomMode, FittedTopMode, PantsLength, PlayerStyle, ResolvedPlayerStyle, TopMode, Vec3 } from './types.ts'
export { bagPatterns, fabricPatterns, faces, logos, renderedFaces } from './character-artwork-layout.ts'

export const footwear = ['Shoes', 'Boots', 'Court sneakers', 'Penny loafers'] as const
export const headphones = ['None', 'Over-ear headset', 'Wireless earpieces'] as const
// KitKat uses the headgear slot for a choker, independently of torso jewelry.
export const kitkatChokerIndex = headphones.length
export const earringStyles = ['Hoops', 'Silver studs', 'Gold drops'] as const
export const bagStyles = [
  { label: 'Backpack', mesh: 'backpack', yaw: 2.7, printable: false },
  { label: 'Crossbody', mesh: 'sling', yaw: -0.25, printable: false },
  { label: 'Waist bag', mesh: 'waist-bag', yaw: -0.25, printable: false },
  { label: 'Square shoulder bag', mesh: 'shoulder-bag', yaw: 1.05, printable: true },
  { label: 'Mini zip backpack', mesh: 'mini-backpack', yaw: 2.82, printable: true },
  { label: 'Drawstring backpack', mesh: 'drawstring-bag', yaw: 2.82, printable: true }
] as const

export function bagStyleForColor(index: number) {
  return bagStyles[Math.floor(index / jewelPalette.length)]
}

const sockCream: Vec3 = [0.88, 0.85, 0.79]
const sockInk = jewelPalette[0]
export const sockStyles: readonly { label: string; start: number; bands: Vec3[] }[] = [
  { label: 'None', start: 1, bands: [] },
  { label: 'Striped crew', start: 0.46, bands: [sockCream, sockInk, sockCream, sockInk, sockCream, sockCream] },
  { label: 'Black crew', start: 0.48, bands: [sockInk] },
  { label: 'Cream ankle', start: 0.79, bands: [sockCream] },
  { label: 'Knee-high sport', start: 0.18, bands: [sockCream, jewelPalette[3], sockCream, sockCream, sockCream, sockCream, sockCream, sockCream] }
]
const maleHaircuts = [1, 2, 3, 4, 5, 6, 12, 13, 14, 15, 17, 18, 24, 25, 26]
const femaleHaircuts = [7, 8, 9, 10, 11, 16, 19, 20, 21, 22, 23, 24, 25, 26]

export function haircutsForBody(bodyIndex: number) {
  return bodyIndex === 1 ? femaleHaircuts : maleHaircuts
}

export const topStyles: readonly { mode: TopMode; label: string; colorCount: number }[] = [
  { mode: 'shirt', label: 'Short sleeves', colorCount: jewelPalette.length },
  { mode: 'sleeveless', label: 'Shoulder cut', colorCount: jewelPalette.length },
  // Keep this legacy slot so existing outfit indices stay valid.
  { mode: 'chest', label: 'Bare torso (shaped)', colorCount: 1 },
  { mode: 'long-sleeve', label: 'Long sleeves', colorCount: jewelPalette.length },
  { mode: 'hoodie', label: 'Hoodie', colorCount: jewelPalette.length },
  { mode: 'tank', label: 'Scoop-neck tank', colorCount: jewelPalette.length },
  { mode: 'bra', label: 'Bra', colorCount: jewelPalette.length },
  { mode: 'bikini', label: 'Bikini top', colorCount: jewelPalette.length },
  { mode: 'pullover', label: 'Oversized hoodie', colorCount: jewelPalette.length },
  { mode: 'muscle-tee', label: 'Boxy sleeveless tee', colorCount: jewelPalette.length },
  { mode: 'crop-top', label: 'Crop top', colorCount: jewelPalette.length },
  { mode: 'skin', label: 'Bare torso', colorCount: 1 },
  { mode: 'track-jacket', label: 'Cropped track jacket', colorCount: jewelPalette.length },
  { mode: 'chore-jacket', label: 'Chore jacket', colorCount: jewelPalette.length },
  { mode: 'rugby', label: 'Rugby shirt', colorCount: jewelPalette.length },
  { mode: 'zip-track-jacket', label: 'Zip track jacket', colorCount: jewelPalette.length }
]

export function isFittedTop(mode: TopMode): mode is FittedTopMode {
  return mode === 'tank' || mode === 'bra' || mode === 'bikini' || mode === 'crop-top'
}

export function topPalette(_mode: TopMode) {
  return jewelPalette
}

export function hasBareArms(mode: TopMode) {
  return mode === 'muscle-tee' || mode === 'sleeveless' || mode === 'skin' || mode === 'chest' || isFittedTop(mode)
}

export function canUntuck(mode: TopMode) {
  return mode === 'shirt' || mode === 'long-sleeve' || mode === 'rugby'
}

export function isTrackJacket(mode: TopMode) {
  return mode === 'track-jacket' || mode === 'zip-track-jacket'
}

export function hasLongSleeves(mode: TopMode) {
  return mode === 'pullover' || isTrackJacket(mode) || mode === 'chore-jacket' || mode === 'rugby' || mode === 'long-sleeve' || mode === 'hoodie'
}

export const bottomStyles: readonly { mode: BottomMode; cut?: BottomCut; length: PantsLength; label: string }[] = [
  { mode: 'pants', length: 'short', label: 'Short pants' },
  { mode: 'skirt', length: 'short', label: 'Skirt' },
  { mode: 'pants', length: 'very-short', label: 'Very short pants' },
  { mode: 'pants', length: 'long', label: 'Long pants' },
  { mode: 'pants', cut: 'cargo', length: 'short', label: 'Cargo shorts' },
  { mode: 'skirt', cut: 'pleated', length: 'short', label: 'Pleated mini' },
  { mode: 'pants', cut: 'boxy', length: 'short', label: 'Boxy shorts' },
  { mode: 'pants', length: 'capri', label: 'Capri pants' },
  { mode: 'pants', cut: 'cargo', length: 'long', label: 'Cargo trousers' },
  { mode: 'pants', cut: 'briefs', length: 'very-short', label: 'High-cut briefs' },
  { mode: 'pants', cut: 'garter', length: 'very-short', label: 'Garter briefs' }
]
export const bottomPalette = (_style: { cut?: BottomCut }) => jewelPalette
export const facialHairStyles = [
  'None',
  'Stubble',
  'Mustache',
  'Handlebar',
  'Goatee',
  'Short beard',
  'Full beard',
  'Braided beard',
  'Twin braids'
] as const
export const clothingColors = ['Ink', 'Slate', 'Cream', 'Crimson', 'Azure', 'Jade', 'Orchid', 'Gold', 'Aqua'] as const
export const accessories = { Bracelet: 1, Belt: 2, Necklace: 4, Glasses: 8, Earrings: 16, Jetpack: 32, WalkingDog: 64, Backpack: 128 } as const
export const clubNeckwear = { collar: 4, crossedHarness: 5, buckleCorset: 6 } as const
export const kitkatColors = [{ label: 'Black', index: 0 }, { label: 'White', index: 2 }, { label: 'Red', index: 3 }] as const
const torsoMeshOffset = clubNeckwear.buckleCorset + 1

export function withTorsoMesh(neckwearIndex: number, meshIndex: number) {
  return neckwearIndex % torsoMeshOffset + meshIndex * torsoMeshOffset
}

export function torsoMeshIndex(neckwearIndex: number) {
  return Math.floor(neckwearIndex / torsoMeshOffset)
}
export const jewelryGold: Vec3 = [0.88, 0.65, 0.28]
export const jewelryColors: readonly { label: string; color: Vec3 }[] = [
  { label: 'Gold', color: jewelryGold },
  { label: 'Silver', color: [0.73, 0.77, 0.84] },
  { label: 'Rose gold', color: [0.76, 0.44, 0.37] },
  { label: 'Ink', color: jewelPalette[0] },
  { label: 'Crimson', color: jewelPalette[3] },
  { label: 'Azure', color: jewelPalette[4] },
  { label: 'Jade', color: jewelPalette[5] },
  { label: 'Orchid', color: jewelPalette[6] },
  { label: 'Aqua', color: jewelPalette[8] }
]
export const handcuffColorIndex = jewelryColors.length
export const leatherCuffColorIndex = handcuffColorIndex + 1
export const dogColors: readonly { label: string; coat: Vec3; trim: Vec3 }[] = [
  { label: 'White', coat: [0.95, 0.94, 0.90], trim: [0.86, 0.84, 0.79] },
  { label: 'Black', coat: [0.12, 0.115, 0.11], trim: [0.18, 0.17, 0.16] },
  { label: 'Brown', coat: [0.55, 0.32, 0.17], trim: [0.67, 0.44, 0.26] }
]
// Keep the retired hat slot so saved outfits and packed style IDs stay stable.
export const hats = ['None', 'Beanie', 'Baseball cap', 'Bucket hat', 'Beret', undefined, 'Baker boy cap'] as const
export const hatOptions = hats.flatMap((label, index) => label === undefined ? [] : [{ label, index }])
const retiredHatIndex = hats.indexOf(undefined)
export const characterAges = [
  { label: 'Child', size: 0.66, stroller: false },
  { label: 'Teen', size: 0.87, stroller: false },
  { label: 'Adult', size: 1, stroller: false },
  { label: 'Parent', size: 1, stroller: true }
] as const
export const characterAgeIndex = { child: 0, teen: 1, adult: 2, parent: 3 } as const

export function isRevealingTop(mode: TopMode) {
  return mode === 'skin' || mode === 'chest' || mode === 'bra' || mode === 'bikini'
}

export function canWearTop(ageIndex: number, bodyIndex: number, mode: TopMode, kitkat = false) {
  if (kitkat && mode === 'crop-top' && ageIndex >= characterAgeIndex.adult) return true
  return (bodyIndex === 1 || (!isFittedTop(mode) && mode !== 'track-jacket')) && (ageIndex >= characterAgeIndex.adult || !isRevealingTop(mode))
}

export function hasWalkingDog(style: PlayerStyle) {
  return Boolean(style.accessoryIndex & accessories.WalkingDog)
}

export function avatarAge(style: PlayerStyle) {
  const age = characterAges[style.ageIndex]
  return age.stroller && hasWalkingDog(style) ? { ...age, stroller: false } : age
}

export function hasJetpack(style: PlayerStyle) {
  return Boolean(style.accessoryIndex & accessories.Jetpack) && !characterAges[style.ageIndex].stroller && !hasWalkingDog(style)
}

function createColorStyles<T>(styles: readonly T[], count: (style: T) => number) {
  let start = 0
  return styles.flatMap(style => {
    const firstIndex = start
    const colorCount = count(style)
    start += colorCount
    return Array.from({ length: colorCount }, (_, colorIndex) => ({ ...style, firstIndex, colorIndex, colorCount }))
  })
}

export const topColors = createColorStyles(topStyles, style => style.colorCount)
export const bottomColors = createColorStyles(bottomStyles, () => jewelPalette.length)
const skirtIndex = bottomColors.findIndex(bottom => bottom.mode === 'skirt' && !bottom.cut)

export function isLingerieBottom(cut?: BottomCut) {
  return cut === 'briefs' || cut === 'garter'
}

export function canWearBottom(bodyIndex: number, cut: BottomCut | undefined, ageIndex: number, kitkat = false) {
  if (isLingerieBottom(cut)) return ageIndex >= characterAgeIndex.adult
  return cut !== 'pleated' || bodyIndex === 1 || (kitkat && ageIndex >= characterAgeIndex.adult)
}

function normalizedBottomIndex(style: PlayerStyle) {
  const bottom = bottomColors[style.bottomStyleIndex]
  return canWearBottom(style.bodyIndex, bottom.cut, style.ageIndex, true)
    ? style.bottomStyleIndex
    : (isLingerieBottom(bottom.cut) ? 0 : skirtIndex) + bottom.colorIndex
}
const shirtIndex = topColors.findIndex(top => top.mode === 'shirt')
const zipJacketIndex = topColors.findIndex(top => top.mode === 'zip-track-jacket')
const bareTorsoIndex = topColors.findIndex(top => top.mode === 'skin')
export const defaultPlayerStyle: PlayerStyle = {
  topStyleIndex: 0,
  bottomStyleIndex: 0,
  hairIndex: 1,
  hairColorIndex: 0,
  skinColorIndex: 2,
  accessoryIndex: 0,
  bodyIndex: 0,
  hoodIndex: 0,
  footwearIndex: 0,
  sockIndex: 0,
  headphoneIndex: 0,
  earringStyleIndex: 0,
  untuckedIndex: 0,
  bagPatternIndex: 0,
  bagLogoIndex: 0,
  shoeColorIndex: 0,
  bootColorIndex: 0,
  faceIndex: 0,
  facialHairIndex: 0,
  patternIndex: 0,
  frontLogoIndex: 0,
  backLogoIndex: 0,
  ageIndex: characterAgeIndex.adult,
  hatIndex: 0,
  dogColorIndex: 0,
  backpackColorIndex: 0,
  braceletColorIndex: 0,
  braceletWristIndex: 0,
  necklaceColorIndex: 0,
  necklaceLengthIndex: 0,
  earringSideIndex: 0,
  tipColorIndex: 3,
  tipColorEnabled: 0
}
type ClothColor = (typeof clothingColors)[number]
type Print = (typeof logos)[number]
type FabricPattern = (typeof fabricPatterns)[number]
type LookDetails = Partial<PlayerStyle> & { pattern?: FabricPattern; front?: Print; back?: Print }

function streetLook(label: string, top: TopMode, topColor: ClothColor, bottom: string, bottomColor: ClothColor, details: LookDetails) {
  const { pattern = 'Solid', front = 'None', back = 'None', ...styling } = details
  const shirt = topColors.find(item => item.mode === top && item.colorIndex === clothingColors.indexOf(topColor))
  const pants = bottomColors.find(item => item.label === bottom && item.colorIndex === clothingColors.indexOf(bottomColor))
  if (!shirt || !pants) throw new Error(`Unknown garment in ${label}`)
  return {
    label,
    outfit: `${shirt.label} & ${pants.label.toLowerCase()}`,
    style: {
      ...defaultPlayerStyle,
      ...styling,
      topStyleIndex: shirt.firstIndex + shirt.colorIndex,
      bottomStyleIndex: pants.firstIndex + pants.colorIndex,
      patternIndex: fabricPatterns.indexOf(pattern),
      frontLogoIndex: logos.indexOf(front),
      backLogoIndex: logos.indexOf(back)
    }
  }
}

const { Belt, Bracelet, Earrings, Glasses, Necklace, Backpack } = accessories
const bakerCap = hats.indexOf('Baker boy cap')
const waistBag = jewelPalette.length * 2
export const streetLooks = [
  streetLook('Ringbahn Relay', 'zip-track-jacket', 'Jade', 'Cargo trousers', 'Slate', {
    front: 'Ringbahn',
    hairIndex: 17,
    faceIndex: 1,
    accessoryIndex: Bracelet,
    braceletColorIndex: 1,
    shoeColorIndex: 3
  }),
  streetLook('Wedding Workshop', 'chore-jacket', 'Azure', 'Long pants', 'Cream', {
    back: 'Chest label',
    hatIndex: bakerCap,
    hairIndex: 18,
    accessoryIndex: Belt,
    footwearIndex: 1,
    bootColorIndex: 1
  }),
  streetLook('Späti League', 'rugby', 'Crimson', 'Boxy shorts', 'Slate', {
    pattern: 'Breton stripe',
    front: 'Chest star',
    hairIndex: 3,
    footwearIndex: 2,
    sockIndex: 1,
    shoeColorIndex: 1
  }),
  streetLook('Kotti Courier', 'pullover', 'Slate', 'Cargo shorts', 'Jade', {
    back: 'Ringbahn',
    hairIndex: 4,
    faceIndex: 3,
    headphoneIndex: 2,
    accessoryIndex: Backpack,
    backpackColorIndex: waistBag + 7,
    hatIndex: 2
  }),
  streetLook('Canal Press', 'chore-jacket', 'Cream', 'Capri pants', 'Ink', {
    pattern: 'Windowpane',
    hairIndex: 14,
    hairColorIndex: 2,
    accessoryIndex: Glasses,
    shoeColorIndex: 4
  }),
  streetLook('Tempelhof Track', 'zip-track-jacket', 'Azure', 'Short pants', 'Cream', {
    front: 'Chest label',
    back: 'Bolt',
    hairIndex: 5,
    faceIndex: 1,
    footwearIndex: 2,
    sockIndex: 1,
    shoeColorIndex: 5
  }),
  streetLook('Sunday Flohmarkt', 'rugby', 'Cream', 'Long pants', 'Gold', {
    pattern: 'Flowers',
    untuckedIndex: 1,
    hairIndex: 2,
    hatIndex: bakerCap,
    accessoryIndex: Backpack,
    backpackColorIndex: jewelPalette.length,
    shoeColorIndex: 3
  }),
  streetLook('Basement Dub', 'muscle-tee', 'Ink', 'Cargo trousers', 'Slate', {
    front: 'Spree Records',
    headphoneIndex: 1,
    hairIndex: 15,
    hairColorIndex: 3,
    footwearIndex: 1,
    bootColorIndex: 1,
    accessoryIndex: Necklace | Earrings,
    necklaceColorIndex: 1
  }),
  streetLook('Night Tram', 'chore-jacket', 'Ink', 'Cargo trousers', 'Ink', {
    back: 'City skyline',
    hairIndex: 12,
    accessoryIndex: Backpack | Glasses,
    backpackColorIndex: waistBag + 1,
    footwearIndex: 1,
    bootColorIndex: 2
  }),
  streetLook('Rollfeld Check', 'shirt', 'Orchid', 'Boxy shorts', 'Cream', {
    pattern: 'Checkerboard',
    hairIndex: 13,
    hairColorIndex: 1,
    accessoryIndex: Backpack,
    backpackColorIndex: waistBag,
    shoeColorIndex: 7
  }),
  streetLook('Mitte Matinee', 'rugby', 'Cream', 'Long pants', 'Slate', {
    pattern: 'Windowpane',
    footwearIndex: 3,
    hairIndex: 1,
    accessoryIndex: Belt | Glasses,
    shoeColorIndex: 1
  }),
  streetLook('Open Decks', 'zip-track-jacket', 'Gold', 'Cargo shorts', 'Ink', {
    back: 'Spree Records',
    hairIndex: 6,
    hairColorIndex: 4,
    hatIndex: 3,
    accessoryIndex: Earrings,
    earringStyleIndex: 1,
    footwearIndex: 2,
    sockIndex: 2
  }),
  streetLook('Spree Promenade', 'rugby', 'Aqua', 'Pleated mini', 'Cream', {
    bodyIndex: 1,
    pattern: 'Breton stripe',
    hairIndex: 7,
    hairColorIndex: 2,
    accessoryIndex: Earrings,
    shoeColorIndex: 3
  }),
  streetLook('U8 Transfer', 'crop-top', 'Crimson', 'Cargo trousers', 'Ink', {
    bodyIndex: 1,
    front: 'Ringbahn',
    hairIndex: 8,
    accessoryIndex: Backpack,
    backpackColorIndex: waistBag + 1,
    footwearIndex: 1
  }),
  streetLook('Print Studio', 'chore-jacket', 'Orchid', 'Capri pants', 'Slate', {
    bodyIndex: 1,
    pattern: 'Windowpane',
    accessoryIndex: Backpack,
    backpackColorIndex: 3 * jewelPalette.length + 2,
    bagPatternIndex: fabricPatterns.indexOf('Flowers'),
    bagLogoIndex: logos.indexOf('Chest star'),
    hairIndex: 9,
    hairColorIndex: 1,
    hatIndex: bakerCap,
    shoeColorIndex: 3
  }),
  streetLook('Plänterwald Picnic', 'tank', 'Jade', 'Skirt', 'Cream', {
    bodyIndex: 1,
    pattern: 'Flowers',
    hairIndex: 10,
    hairColorIndex: 5,
    accessoryIndex: Backpack,
    backpackColorIndex: waistBag + 2
  }),
  streetLook('Listening Bar', 'track-jacket', 'Ink', 'Pleated mini', 'Crimson', {
    bodyIndex: 1,
    back: 'Spree Records',
    hairIndex: 11,
    hairColorIndex: 3,
    footwearIndex: 1,
    bootColorIndex: 1,
    accessoryIndex: Earrings
  }),
  streetLook('Gallery Shift', 'chore-jacket', 'Slate', 'Long pants', 'Orchid', {
    bodyIndex: 1,
    front: 'Chest label',
    hairIndex: 19,
    accessoryIndex: Glasses | Belt,
    shoeColorIndex: 2
  }),
  streetLook('Field Day', 'rugby', 'Gold', 'Boxy shorts', 'Azure', {
    bodyIndex: 1,
    pattern: 'Breton stripe',
    back: 'Ringbahn',
    hairIndex: 20,
    footwearIndex: 2,
    sockIndex: 4,
    shoeColorIndex: 3
  }),
  streetLook('Booth Monitor', 'muscle-tee', 'Cream', 'Cargo trousers', 'Jade', {
    bodyIndex: 1,
    front: 'Spree Records',
    hairIndex: 16,
    hairColorIndex: 1,
    accessoryIndex: Bracelet | Earrings,
    braceletColorIndex: 1,
    footwearIndex: 1
  }),
  streetLook('Cinema Late Show', 'long-sleeve', 'Ink', 'Skirt', 'Gold', {
    bodyIndex: 1,
    pattern: 'Windowpane',
    untuckedIndex: 1,
    earringStyleIndex: 2,
    hairIndex: 21,
    hatIndex: bakerCap,
    accessoryIndex: Earrings,
    footwearIndex: 1,
    bootColorIndex: 1
  }),
  streetLook('Poolside Radio', 'track-jacket', 'Aqua', 'Very short pants', 'Slate', {
    bodyIndex: 1,
    back: 'Spree Records',
    hairIndex: 22,
    hairColorIndex: 2,
    accessoryIndex: Glasses,
    shoeColorIndex: 3
  }),
  streetLook('Afterhours Check', 'pullover', 'Crimson', 'Pleated mini', 'Ink', {
    bodyIndex: 1,
    pattern: 'Checkerboard',
    hairIndex: 23,
    hoodIndex: 1,
    accessoryIndex: Backpack,
    backpackColorIndex: waistBag,
    footwearIndex: 1
  }),
  streetLook('Record Fair', 'crop-top', 'Azure', 'Cargo trousers', 'Cream', {
    bodyIndex: 1,
    pattern: 'Breton stripe',
    front: 'Chest star',
    hairIndex: 19,
    hairColorIndex: 5,
    accessoryIndex: Necklace | Earrings,
    necklaceColorIndex: 1
  })
]
// Outfit sets can also be worn with the player's own face, hair and body.
export function wearStreetOutfit(body: PlayerStyle, outfit: PlayerStyle): PlayerStyle {
  const { ageIndex, bodyIndex, skinColorIndex, faceIndex, facialHairIndex, hairIndex, hairColorIndex, tipColorIndex, tipColorEnabled } = body
  return { ...outfit, ageIndex, bodyIndex, skinColorIndex, faceIndex, facialHairIndex, hairIndex, hairColorIndex, tipColorIndex, tipColorEnabled }
}
const accessoryDetailLimits = {
  sockIndex: sockStyles.length,
  headphoneIndex: kitkatChokerIndex + 1,
  earringStyleIndex: earringStyles.length,
  untuckedIndex: 2,
  bagPatternIndex: bagPatterns.length,
  bagLogoIndex: logos.length,
  facialHairIndex: facialHairStyles.length,
  backpackColorIndex: jewelPalette.length * bagStyles.length,
  braceletColorIndex: leatherCuffColorIndex + 1,
  necklaceColorIndex: jewelryColors.length,
  // The upper range adds torso mesh while retaining the existing neckwear and wire field.
  braceletWristIndex: 3,
  necklaceLengthIndex: torsoMeshOffset * (kitkatColors.length + 1),
  earringSideIndex: 3
}
export const styleLimits: Record<keyof PlayerStyle, number> = {
  topStyleIndex: topColors.length,
  bottomStyleIndex: bottomColors.length,
  hairIndex: streetHairCuts.length + 1,
  hairColorIndex: hairPalette.length,
  tipColorIndex: hairPalette.length,
  tipColorEnabled: 2,
  skinColorIndex: skinPalette.length,
  accessoryIndex: 2 ** Object.keys(accessories).length,
  bodyIndex: 2,
  hoodIndex: 2,
  footwearIndex: footwear.length,
  shoeColorIndex: jewelPalette.length + 1,
  bootColorIndex: jewelPalette.length + 1,
  faceIndex: faces.length,
  frontLogoIndex: logos.length,
  backLogoIndex: logos.length,
  ageIndex: characterAges.length,
  hatIndex: hats.length,
  dogColorIndex: dogColors.length,
  patternIndex: fabricPatterns.length,
  ...accessoryDetailLimits
}
const outfitDetailLimits = {
  patternIndex: fabricPatterns.length,
  frontLogoIndex: logos.length,
  backLogoIndex: logos.length,
  faceIndex: faces.length,
  ...accessoryDetailLimits,
  tipColorIndex: hairPalette.length,
  tipColorEnabled: 2
}
export const styleFields = Object.keys(styleLimits) as (keyof PlayerStyle)[]
export const outfitFields = styleFields.filter(field => !(field in outfitDetailLimits))
export const outfitDetailFields = Object.keys(outfitDetailLimits) as (keyof typeof outfitDetailLimits)[]
const resolvedOutfitFields = outfitFields.filter(field => field !== 'hairIndex')

// Pack appearance details separately to keep both codes exact in a Float64Array.
for (const fields of [outfitFields, outfitDetailFields]) {
  if (!Number.isSafeInteger(fields.reduce((size, field) => size * styleLimits[field], 1))) {
    throw new Error('Avatar style indices exceed the outfit encoding')
  }
}

export function packStyleFields(style: PlayerStyle, fields: readonly (keyof PlayerStyle)[]) {
  let code = 0
  for (const field of fields) code = code * styleLimits[field] + style[field]
  return code
}

export function outfitCacheKey(outfit: number, details: number) {
  return details === 0 ? outfit : `${outfit}:${details}`
}

export function validatePlayerStyle(style: PlayerStyle) {
  for (const field of styleFields) {
    const value = style[field]
    if (!Number.isInteger(value) || value < 0 || value >= styleLimits[field]) {
      throw new Error(`Invalid avatar setting ${field}: ${value}`)
    }
  }
}

export const defaultDanceIndex = 1
const resolvedStyles = new Map<number | string, ResolvedPlayerStyle>()

function normalizedTopIndex(style: PlayerStyle) {
  const { topStyleIndex } = style
  const top = topColors[topStyleIndex]
  // Club outfits also arrive through multiplayer and need the same fit as in the wardrobe.
  if (canWearTop(style.ageIndex, style.bodyIndex, top.mode, true)) return top.mode === 'chest' ? bareTorsoIndex : topStyleIndex
  if (top.mode === 'track-jacket') return zipJacketIndex + top.colorIndex
  return shirtIndex + top.colorIndex
}

export function canWearFacialHair(bodyIndex: number, ageIndex: number) {
  return bodyIndex === 0 && ageIndex >= characterAgeIndex.adult
}

export function normalizePlayerStyle(style: PlayerStyle): PlayerStyle {
  // Retire dog and stroller gear from saved avatars and outfits.
  if (style.ageIndex !== characterAgeIndex.adult || hasWalkingDog(style)) {
    style = { ...style, ageIndex: characterAgeIndex.adult, accessoryIndex: style.accessoryIndex & ~accessories.WalkingDog }
  }
  const topStyleIndex = normalizedTopIndex(style)
  const bottomStyleIndex = normalizedBottomIndex(style)
  const facialHairIndex = canWearFacialHair(style.bodyIndex, style.ageIndex) ? style.facialHairIndex : 0
  const hatIndex = style.hatIndex === retiredHatIndex ? 0 : style.hatIndex
  return topStyleIndex === style.topStyleIndex && bottomStyleIndex === style.bottomStyleIndex && facialHairIndex === style.facialHairIndex
      && hatIndex === style.hatIndex
    ? style
    : { ...style, topStyleIndex, bottomStyleIndex, facialHairIndex, hatIndex }
}

export function restoreOutfit(saved: Partial<PlayerStyle>): PlayerStyle {
  const style = { ...defaultPlayerStyle, ...saved }
  // Older saves encoded the two crew socks as footwear variants worn with boots.
  if (saved.sockIndex === undefined && (style.footwearIndex === 2 || style.footwearIndex === 3)) {
    style.sockIndex = style.footwearIndex - 1
    style.footwearIndex = 1
  }
  validatePlayerStyle(style)
  // Profile saves and saved wardrobe slots from before KitKat had its own wardrobe.
  const top = topColors[style.topStyleIndex]
  const bottom = bottomColors[style.bottomStyleIndex]
  if (top.mode === 'bra') style.topStyleIndex = shirtIndex + top.colorIndex
  if (isLingerieBottom(bottom.cut)) style.bottomStyleIndex = bottom.colorIndex
  if (style.necklaceLengthIndex === 3) style.necklaceLengthIndex = 0
  return normalizePlayerStyle(style)
}

export function readAvatarSettings(storage = activeProfileStorage()): { style: PlayerStyle; danceIndex: number } {
  try {
    const saved = storage.getItem(profileAvatarKey)
    if (saved !== null) {
      const { danceIndex, ...outfit } = JSON.parse(saved)
      const style = restoreOutfit(outfit)
      return { style, danceIndex: Number.isInteger(danceIndex) && danceIndex >= 0 && danceIndex <= danceCount ? danceIndex : defaultDanceIndex }
    }
  } catch (error) {
    console.error('[avatar] Could not restore the saved outfit', error)
  }
  return { style: streetLooks[0].style, danceIndex: defaultDanceIndex }
}

export function saveAvatarSettings(style: PlayerStyle, danceIndex: number, storage = activeProfileStorage()) {
  validatePlayerStyle(style)
  storage.setItem(profileAvatarKey, JSON.stringify({ ...normalizePlayerStyle(style), danceIndex }))
}

export function resolvePlayerStyle(style: PlayerStyle): ResolvedPlayerStyle {
  const key = outfitCacheKey(packStyleFields(style, resolvedOutfitFields), packStyleFields(style, outfitDetailFields))
  const cached = resolvedStyles.get(key)
  if (cached) return cached

  const top = topColors[normalizedTopIndex(style)]
  const female = style.bodyIndex === 1
  const bottom = bottomColors[normalizedBottomIndex(style)]
  const shirt = topPalette(top.mode)[top.colorIndex]
  const pants = bottomPalette(bottom)[bottom.colorIndex]
  const boots = style.footwearIndex === 1
  const footwearColor = boots ? style.bootColorIndex : style.shoeColorIndex
  const mesh = style.ageIndex >= characterAgeIndex.adult ? kitkatColors[torsoMeshIndex(style.necklaceLengthIndex) - 1] : undefined
  const wristCuffs = style.braceletColorIndex === handcuffColorIndex
    ? 'metal'
    : style.braceletColorIndex === leatherCuffColorIndex
    ? 'leather'
    : undefined
  const clubChoker = style.headphoneIndex === kitkatChokerIndex
  const hatIndex = style.hatIndex === retiredHatIndex ? 0 : style.hatIndex
  const resolved: ResolvedPlayerStyle = {
    topMode: top.mode === 'skin' && female ? 'chest' : top.mode,
    bottomMode: bottom.mode,
    bottomCut: bottom.cut,
    pantsLength: bottom.length,
    female,
    hoodUp: (top.mode === 'hoodie' || top.mode === 'pullover') && style.hoodIndex === 1 && !hatIndex,
    hatIndex,
    boots,
    footwearIndex: style.footwearIndex,
    socks: style.sockIndex,
    headphoneIndex: clubChoker ? 0 : style.headphoneIndex,
    choker: clubChoker && style.ageIndex >= characterAgeIndex.adult,
    earringStyleIndex: style.earringStyleIndex,
    untucked: canUntuck(top.mode) && style.untuckedIndex === 1,
    bagPrint: style.bagPatternIndex * logos.length + style.bagLogoIndex,
    faceIndex: style.faceIndex,
    facialHairIndex: canWearFacialHair(style.bodyIndex, style.ageIndex) ? style.facialHairIndex : 0,
    fabricPrint: style.patternIndex * logos.length,
    frontPrint: style.patternIndex * logos.length + style.frontLogoIndex,
    backPrint: style.patternIndex * logos.length + style.backLogoIndex,
    accessories: style.accessoryIndex,
    age: avatarAge(style),
    walkingDog: hasWalkingDog(style),
    shirt,
    shirtLight: scale(shirt, 1.35),
    pants,
    pantsDark: scale(pants, 0.68),
    pantsDim: scale(pants, 0.78),
    pantsLight: scale(pants, 0.88),
    shoe: footwearColor === 0 ? scale(pants, 0.72) : jewelPalette[footwearColor - 1],
    hairColor: hairPalette[style.hairColorIndex],
    tipColor: style.tipColorEnabled ? hairPalette[style.tipColorIndex] : hairPalette[style.hairColorIndex],
    bagStyle: bagStyleForColor(style.backpackColorIndex).mesh,
    backpackColor: (style.accessoryIndex & accessories.Backpack) && !hasJetpack(style)
      ? jewelPalette[style.backpackColorIndex % jewelPalette.length]
      : undefined,
    braceletColor: jewelryColors[wristCuffs ? 1 : style.braceletColorIndex].color,
    braceletWristIndex: style.braceletWristIndex,
    wristCuffs,
    necklaceColor: jewelryColors[style.necklaceColorIndex].color,
    necklaceLengthIndex: withTorsoMesh(style.necklaceLengthIndex, 0),
    torsoMeshColor: mesh && jewelPalette[mesh.index],
    earringSideIndex: style.earringSideIndex,
    skin: skinPalette[style.skinColorIndex]
  }
  if (resolvedStyles.size >= 1024) deleteOldest(resolvedStyles)
  resolvedStyles.set(key, resolved)
  return resolved
}

const beachLooks = new WeakMap<PlayerStyle, { style: PlayerStyle; resolvedStyle: ResolvedPlayerStyle }>()

// Reuse the outfit's actual fabric colours, including both colours on the
// trunks. Cache separately so the original garment meshes stay untouched.
export function swimwearFor(outfit: PlayerStyle) {
  const cached = beachLooks.get(outfit)
  if (cached) return cached
  const original = resolvePlayerStyle(outfit)
  const style = {
    ...outfit,
    accessoryIndex: outfit.accessoryIndex & (accessories.Glasses | accessories.Earrings),
    footwearIndex: 0, sockIndex: 0, hoodIndex: 0, headphoneIndex: 0, hatIndex: 0,
    necklaceLengthIndex: 0, patternIndex: 0, frontLogoIndex: 0, backLogoIndex: 0, untuckedIndex: 0
  }
  const resolvedStyle: ResolvedPlayerStyle = {
    ...resolvePlayerStyle(style),
    swimwear: true,
    topMode: original.female ? 'bikini' : 'skin',
    bottomMode: 'pants',
    bottomCut: original.female ? 'briefs' : undefined,
    pantsLength: 'very-short',
    shoe: original.skin
  }
  const look = { style, resolvedStyle }
  beachLooks.set(outfit, look)
  return look
}
