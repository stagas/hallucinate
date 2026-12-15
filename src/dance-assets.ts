import { characterPoseJoints } from './character-parts.ts'
import type { Gesture } from './types.ts'

export const danceCount = 19
export const danceFps = 30
export const dancePositionScale = 1000
// Club gestures stay out of the selectable and crowd dance rotation.
export const breakdanceClip = danceCount + 1
export const waveClip = breakdanceClip + 1
export const breakdanceDuration = 201 / danceFps
export const waveDuration = 95 / danceFps
export const waveLoopStart = 28 / danceFps
const waveLoopEnd = 62 / danceFps

export function gestureDuration(gesture: Gesture) {
  return gesture.kind === 'breakdance' ? breakdanceDuration : gesture.releaseAfter + (waveDuration - waveLoopEnd)
}

export function waveClipTime(elapsed: number, releaseAfter: number) {
  if (elapsed >= releaseAfter) return waveLoopEnd + elapsed - releaseAfter
  if (elapsed < waveLoopStart) return elapsed
  return waveLoopStart + (elapsed - waveLoopStart) % (waveLoopEnd - waveLoopStart)
}

// Keep the URL and frame layout together so hot updates can't mix asset versions.
export const danceFormat = {
  clipCount: waveClip,
  frameSize: characterPoseJoints.length * 3,
  path(index: number) {
    const name = index === breakdanceClip ? 'breakdance' : index === waveClip ? 'wave' : 'dance' + index
    return `/data/${name}-v2.bin.gz`
  }
}
