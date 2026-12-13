import { characterFaceMaterial } from './character-geometry.ts'

export const faces = ['Neutral', 'Smiley', 'Frown', 'Laugh', 'Relaxed', 'Raised brow', 'Freckles', 'Beauty mark'] as const
export const renderedFaces = [...faces, 'Sleeping'] as const
export const logos = ['None', 'City skyline', 'Mountain', 'Bolt', 'Star', 'Chest label', 'Chest star', 'Ringbahn', 'Spree Records'] as const
export const fabricPatterns = ['Solid', 'Breton stripe', 'Windowpane', 'Checkerboard', 'Flowers'] as const
export const bagPatterns = [...fabricPatterns, 'Woven diamonds', 'Scallop fans'] as const

export const hairShadowSize = 64
export const tile = 128
export const speechFaceColumn = 2 * tile
export const artworkWidth = 3 * tile
export const faceCount = renderedFaces.length
export const headSideMaterial = characterFaceMaterial - faceCount
export const chinHeight = 0.125
export const logoCount = logos.length - 1
