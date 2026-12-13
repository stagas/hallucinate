import { characterPoseJoints } from './character-parts.ts'

export const danceCount = 19
export const danceFps = 30
export const dancePositionScale = 1000

// Keep the URL and frame layout together so hot updates can't mix asset versions.
export const danceFormat = { frameSize: characterPoseJoints.length * 3, path: (index: number) => `/data/dance${index}-v2.bin.gz` }
