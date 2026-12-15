// Run with bun scripts/pack-gestures.ts [path to Club's public directory].
import { resolve } from 'node:path'
import { characterBones, characterGroundJoints, characterScale } from '../src/character-data.ts'
import { characterPoseJoints, characterPoseJointSet } from '../src/character-parts.ts'
import { createCharacterClip, createRigNodes, sampleClipPose } from '../src/character-rig.ts'
import { breakdanceClip, breakdanceDuration, danceFormat, danceFps, dancePositionScale, waveClip, waveDuration } from '../src/dance-assets.ts'

const source = resolve(process.argv[2] ?? resolve(import.meta.dir, '../../club/public'))
// Club applies both animations to its standing rig, including the head and toe tips.
const { rootnode } = await Bun.file(resolve(source, 'packed/stand.json')).json()
const rig = { nodes: createRigNodes(rootnode, characterBones) }

for (const [name, index, duration] of [['breakdance', breakdanceClip, breakdanceDuration], ['wave', waveClip, waveDuration]] as const) {
  const { animations } = await Bun.file(resolve(source, 'packed/' + name + '.json')).json()
  const clip = createCharacterClip(animations[0], name)
  if (clip.duration / clip.ticksPerSecond !== duration) throw new Error('Unexpected ' + name + ' duration')

  // Keep Club's root motion and initial floor height through the handstands and flip.
  const frames = Math.round(duration * danceFps)
  const data = new Int16Array(frames * danceFormat.frameSize)
  const scale = characterScale * dancePositionScale
  let ground = 0, offset = 0
  for (let frame = 0; frame < frames; frame++) {
    const pose = sampleClipPose(rig, clip, frame / danceFps, characterPoseJoints, characterPoseJointSet)
    if (!frame) ground = Math.min(...characterGroundJoints.map(name => pose[characterPoseJoints.indexOf(name)][1]))
    for (const [x, y, z] of pose) {
      data[offset++] = Math.round(x * scale)
      data[offset++] = Math.round((y - ground) * scale)
      data[offset++] = Math.round(z * scale)
    }
  }
  await Bun.write(resolve(import.meta.dir, '../public' + danceFormat.path(index)), Bun.gzipSync(new Uint8Array(data.buffer)))
}
