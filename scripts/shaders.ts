import glsl from 'vite-plugin-glsl'
import {
  artworkWidth,
  bagPatterns,
  chinHeight,
  fabricPatterns,
  faceCount,
  hairShadowSize,
  headSideMaterial,
  logoCount,
  logos,
  renderedFaces,
  speechFaceColumn,
  tile
} from '../src/character-artwork-layout.ts'
import {
  baldCrownDetail,
  characterFaceMaterial,
  characterJetpackMaterial,
  characterLogoMaterial,
  characterSkinMaterial,
  characterSpeechDetailStep,
  characterSpeechMouthSteps
} from '../src/character-geometry.ts'
const constants: Record<string, string> = {
  AVATAR_JETPACK: characterJetpackMaterial.toFixed(1),
  AVATAR_CHEST_LABEL: (characterLogoMaterial + 1 - logos.indexOf('Chest label')).toFixed(1),
  AVATAR_CHEST_STAR: (characterLogoMaterial + 1 - logos.indexOf('Chest star')).toFixed(1),
  AVATAR_LOGO_LIMIT: (characterLogoMaterial + 1 - logos.length * bagPatterns.length).toFixed(1),
  AVATAR_LOGO_ORIGIN: (characterLogoMaterial + 1).toFixed(1),
  AVATAR_LOGO_LAYER_ORIGIN: (characterLogoMaterial + faceCount).toFixed(1),
  AVATAR_ROWS: (faceCount + logoCount).toFixed(1),
  AVATAR_SHADOW_LAST_TEXEL: (hairShadowSize - 0.5).toFixed(1),
  AVATAR_WIDTH: String(artworkWidth),
  AVATAR_SCALLOP: bagPatterns.indexOf('Scallop fans').toFixed(1),
  AVATAR_WOVEN: bagPatterns.indexOf('Woven diamonds').toFixed(1),
  AVATAR_BALD: baldCrownDetail.toFixed(1),
  AVATAR_FACE: characterFaceMaterial.toFixed(1),
  AVATAR_LOGO: characterLogoMaterial.toFixed(1),
  AVATAR_SKIN: characterSkinMaterial.toFixed(1),
  AVATAR_SPEECH_STEP: String(characterSpeechDetailStep),
  AVATAR_SPEECH_THRESHOLD: String(characterSpeechDetailStep / 2),
  AVATAR_SPEECH_MOUTH_STEPS: String(characterSpeechMouthSteps),
  AVATAR_CHIN: String(chinHeight),
  AVATAR_FLOWERS: fabricPatterns.indexOf('Flowers').toFixed(1),
  AVATAR_SHADOW_SIZE: hairShadowSize.toFixed(1),
  AVATAR_HEAD_SIDE: headSideMaterial.toFixed(1),
  AVATAR_LOGOS: logos.length.toFixed(1),
  AVATAR_BEAUTY: String(renderedFaces.indexOf('Beauty mark')),
  AVATAR_FRECKLES: String(renderedFaces.indexOf('Freckles')),
  AVATAR_FROWN: String(renderedFaces.indexOf('Frown')),
  AVATAR_LAUGH: String(renderedFaces.indexOf('Laugh')),
  AVATAR_RAISED_BROW: String(renderedFaces.indexOf('Raised brow')),
  AVATAR_RELAXED: String(renderedFaces.indexOf('Relaxed')),
  AVATAR_SMILEY: String(renderedFaces.indexOf('Smiley')),
  AVATAR_SPEECH_COLUMN: String(speechFaceColumn),
  AVATAR_TILE: String(tile),
  AVATAR_TILE_LAST_TEXEL: String(tile - 0.5),
  AVATAR_TILE_FLOAT: tile.toFixed(1)
}
export function cityShaderPlugin(watch = true) {
  return glsl({
    watch,
    onComplete: source => source.replace(/\bCITY_CONST_(\w+)\b/g, (_, key: string) => {
      if (!Object.hasOwn(constants, key)) throw new Error(`Unknown city shader constant ${key}`)
      return constants[key]
    })
  })
}
