import { decodeSeatedClips } from '../src/character-assets.ts'
import { characterBones } from '../src/character-data.ts'
import { type CharacterRigSource, createCharacterClip, createRigNodes } from '../src/character-rig.ts'
import type { CharacterRig } from '../src/types.ts'

export async function testRig(): Promise<CharacterRig> {
  const file = Bun.file(new URL('../src/assets/character-rig-v2.json.gz', import.meta.url))
  const seating = Bun.file(new URL('../src/assets/character-seating.bin.gz', import.meta.url))
  const { root, clips } = JSON.parse(new TextDecoder().decode(Bun.gunzipSync(await file.bytes()))) as CharacterRigSource
  return {
    root,
    nodes: createRigNodes(root, characterBones),
    clips: Object.fromEntries(Object.entries(clips).map(([name, clip]) => [name, createCharacterClip(clip, name)])) as CharacterRig['clips'],
    seatedClips: decodeSeatedClips(Bun.gunzipSync(await seating.bytes()))
  }
}
