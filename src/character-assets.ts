import characterRigUrl from './assets/character-rig-v2.json.gz?url'
import characterSeatingUrl from './assets/character-seating.bin.gz?url'
import { readBinaryResponse } from './binary-response.ts'
import { characterBones } from './character-data.ts'
import { bakeHairShadow } from './character-hair-shadow.ts'
import type { HairRenderSource } from './character-hair.ts'
import { type CharacterRigSource, createCharacterClip, createRigNodes } from './character-rig.ts'
import { type HairMeshPack, streetHairMeshes } from './character-street-hair.ts'
import { danceFormat } from './dance-assets.ts'
import type { CharacterRig, SeatedClip } from './types.ts'
import { indexVertexStream } from './vertex-indices.ts'

export async function loadCharacterAssets() {
  const preparedRig = loadRigSource().then(({ root, clips }) => {
    return {
      root,
      nodes: createRigNodes(root, characterBones),
      clips: {
        stand: createCharacterClip(clips.stand, 'stand'),
        run: createCharacterClip(clips.run, 'run'),
        jump: createCharacterClip(clips.jump, 'jump'),
        walk: createCharacterClip(clips.walk, 'walk'),
        swimStand: createCharacterClip(clips.swimStand, 'swimStand'),
        swimMove: createCharacterClip(clips.swimMove, 'swimMove')
      }
    }
  })
  const [base, seatedClips] = await Promise.all([preparedRig, loadSeatedClips()])
  const rig: CharacterRig = { ...base, seatedClips }
  return { rig }
}

async function loadRigSource() {
  const response = await fetch(characterRigUrl)
  const contentType = response.headers.get('content-type')
  if (!response.ok || contentType?.includes('text/html')) {
    throw new Error(`Character rig download failed: ${response.status} ${contentType ?? ''}`.trim())
  }
  return JSON.parse(new TextDecoder().decode(await readBinaryResponse(response))) as CharacterRigSource
}

async function loadSeatedClips() {
  // Vite serves this pack at a stable URL in development, even after it is repacked.
  const response = await fetch(characterSeatingUrl, { cache: import.meta.env.DEV ? 'no-cache' : 'default' })
  if (!response.ok || response.headers.get('content-type')?.includes('text/html')) {
    throw new Error(`Character seating download failed: ${response.status}`)
  }
  return decodeSeatedClips(await readBinaryResponse(response))
}

export function decodeSeatedClips(data: Uint8Array) {
  const names = ['benchFemale', 'benchMale', 'chair', 'sleeping'] as const
  if (data.byteLength < names.length * 2 || data.byteLength % 2) throw new Error('Invalid character seating data')
  const samples = new Int16Array(data.buffer, data.byteOffset, data.byteLength / 2)
  const clips = {} as Record<SeatedClip, Int16Array>
  // The frame counts precede the same millimetre-quantized joint samples used by dance clips.
  let offset: number = names.length
  for (const [index, name] of names.entries()) {
    const end = offset + samples[index] * danceFormat.frameSize
    if (end <= offset || end > samples.length) throw new Error(`Invalid character seating clip ${name}`)
    clips[name] = samples.subarray(offset, end)
    offset = end
  }
  if (offset !== samples.length) throw new Error('Unexpected character seating samples')
  return clips
}

export async function prepareHairMeshes(groups: HairMeshPack[]) {
  const meshes: HairRenderSource[] = []
  for (const group of groups) meshes.push(...streetHairMeshes(group, meshes.length))
  const shadows = meshes.map(mesh => bakeHairShadow(mesh.localTriangles))
  for (const mesh of meshes) indexHairMesh(mesh)
  return { meshes, shadows }
}

function indexHairMesh(mesh: HairRenderSource) {
  const positions = mesh.localTriangles, shading = mesh.crownShading
  const count = positions.length / 3
  const indices = count <= 0xffff ? new Uint16Array(count) : new Uint32Array(count)
  indexVertexStream(positions, 3, indices)
  // Hair faces have one normal and dye tone. With flat varyings WebGL takes
  // both from the last corner. Keep that corner unique and let the other
  // two reuse any vertex at the same position, even across a hard edge.
  const shared = new Int32Array(indices.length).fill(-1)
  const sources: number[] = []
  for (let i = 2; i < indices.length; i += 3) {
    shared[indices[i]] = sources.length
    indices[i] = sources.length
    sources.push(i)
  }
  for (let i = 0; i < indices.length; i++) {
    if (i % 3 === 2) continue
    const point = indices[i]
    if (shared[point] < 0) {
      shared[point] = sources.length
      sources.push(i)
    }
    indices[i] = shared[point]
  }
  if (sources.length * 7 + indices.length >= indices.length * 7) return
  // Lay out indexed hair in GPU upload order so the renderer can use the
  // transferred buffer without copying positions and shading again.
  const packed = new Float32Array(sources.length * 7)
  const packedPositions = packed.subarray(0, sources.length * 3)
  const packedShading = packed.subarray(sources.length * 3)
  for (let target = 0; target < sources.length; target++) {
    const source = sources[target]
    const fromPosition = source * 3, toPosition = target * 3
    const fromShading = source * 4, toShading = target * 4
    packedPositions[toPosition] = positions[fromPosition]
    packedPositions[toPosition + 1] = positions[fromPosition + 1]
    packedPositions[toPosition + 2] = positions[fromPosition + 2]
    packedShading[toShading] = shading[fromShading]
    packedShading[toShading + 1] = shading[fromShading + 1]
    packedShading[toShading + 2] = shading[fromShading + 2]
    packedShading[toShading + 3] = shading[fromShading + 3]
  }
  mesh.localTriangles = packedPositions
  mesh.crownShading = packedShading
  mesh.indices = indices
}
