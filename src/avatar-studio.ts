import { createCameraMatrix, updateCameraMatrix } from './camera-matrix.ts'
import { characterSoleHeight } from './character-data.ts'
import type { CharacterPreviewItem } from './character-draw.ts'
import { accessories, avatarAge, bagStyleForColor, defaultPlayerStyle, streetLooks, wearStreetOutfit } from './character-style.ts'
import { dot } from './math.ts'
import type { PlayerStyle, Target, Vec3 } from './types.ts'
import { createTarget, deleteTarget, programUniformLocation, resizeTarget } from './webgl.ts'

const tileSize = 160
const tilePosition: Vec3 = [0, characterSoleHeight, 0]
const tileStyle: PlayerStyle = { ...defaultPlayerStyle, hairIndex: 0, hairColorIndex: 3, topStyleIndex: 4 }

type View = { center: Vec3; span: number; yaw?: number; lift?: number }
const head: View = { center: [0, 1.66, 0], span: 0.86 }
const face: View = { center: [0, 1.49, 0], span: 0.50, yaw: Math.PI / 14, lift: 0.14 }
const front: View = { center: [0, 0, 0], span: 2 }
const full: View = { center: [0, 0.94, 0], span: 2.13, yaw: -0.22, lift: 0.11 }

type ThumbnailField =
  | 'look'
  | 'hairIndex'
  | 'facialHairIndex'
  | 'hatIndex'
  | 'bottomStyleIndex'
  | 'topStyleIndex'
  | 'footwearIndex'
  | 'sockIndex'
  | 'patternIndex'
  | 'headphoneIndex'
  | 'earringStyleIndex'
  | 'backpackColorIndex'
  | 'bagPatternIndex'
export type AvatarThumbnail = { canvas: HTMLCanvasElement; field: ThumbnailField; style: PlayerStyle }

export function thumbnailStyle(field: ThumbnailField, value: number, current: PlayerStyle) {
  if (field === 'look') {
    const outfit = streetLooks[value].style
    return { ...wearStreetOutfit(current, outfit), ageIndex: outfit.ageIndex }
  }
  if (field === 'bagPatternIndex' || field === 'backpackColorIndex') {
    return {
      ...tileStyle,
      bodyIndex: current.bodyIndex,
      accessoryIndex: accessories.Backpack,
      backpackColorIndex: current.backpackColorIndex,
      bagPatternIndex: current.bagPatternIndex,
      bagLogoIndex: current.bagLogoIndex,
      [field]: value
    }
  }
  if (field === 'sockIndex' || field === 'footwearIndex') {
    return {
      ...tileStyle,
      footwearIndex: current.footwearIndex,
      sockIndex: current.sockIndex,
      shoeColorIndex: current.shoeColorIndex,
      bootColorIndex: current.bootColorIndex,
      bottomStyleIndex: current.bottomStyleIndex,
      [field]: value
    }
  }
  return {
    ...tileStyle,
    bodyIndex: current.bodyIndex,
    topStyleIndex: current.topStyleIndex,
    patternIndex: current.patternIndex,
    untuckedIndex: current.untuckedIndex,
    accessoryIndex: field === 'earringStyleIndex' ? accessories.Earrings : 0,
    skinColorIndex: current.skinColorIndex,
    faceIndex: field === 'hairIndex' || field === 'facialHairIndex' ? current.faceIndex : tileStyle.faceIndex,
    hairColorIndex: current.hairColorIndex,
    tipColorIndex: current.tipColorIndex,
    tipColorEnabled: current.tipColorEnabled,
    [field]: value
  }
}

export function avatarThumbnailScene({ field, style }: Omit<AvatarThumbnail, 'field'> & { field: ThumbnailField | 'profile' | 'portrait' }, size = tileSize) {
  let view = front
  let previewItem: CharacterPreviewItem | undefined
  switch (field) {
    case 'look':
      view = full
      break
    case 'profile': {
      const ageScale = avatarAge(style).size
      view = { ...full, center: [0, full.center[1] * ageScale, 0], span: full.span * ageScale }
      break
    }
    case 'portrait':
      view = { center: [0, 1.54, 0], span: .70 }
      break
    case 'hairIndex':
      view = head
      break
    case 'facialHairIndex':
      view = face
      previewItem = 'face'
      break
    case 'earringStyleIndex':
    case 'headphoneIndex':
      view = { ...face, yaw: 0.78 }
      break
    case 'backpackColorIndex':
    case 'bagPatternIndex':
      view = { ...front, yaw: bagStyleForColor(style.backpackColorIndex).yaw }
      previewItem = 'accessory'
      break
    case 'hatIndex':
      previewItem = 'accessory'
      break
    case 'bottomStyleIndex':
      previewItem = 'bottom'
      break
    case 'sockIndex':
    case 'footwearIndex':
      previewItem = 'footwear'
      break
    case 'patternIndex':
    case 'topStyleIndex':
      previewItem = 'top'
      break
    default:
      throw new Error(`No avatar thumbnail for ${field}`)
  }

  const target = view.center
  const yaw = view.yaw ?? -0.25
  const eye: Vec3 = [target[0] + Math.sin(yaw) * Math.SQRT2, target[1] + (view.lift ?? 0.19), target[2] + Math.cos(yaw) * Math.SQRT2]
  const matrix = orthographicThumbnail(eye, target, view.span)
  const character = { position: tilePosition, turn: 0, motionBlend: 0, idleClipIndex: 0, style }
  return { matrix, scene: { character, camera: { position: eye, target }, players: [], width: size, height: size, previewItem } }
}

export function orthographicThumbnail(eye: Vec3, target: Vec3, span: number) {
  const camera = createCameraMatrix()
  updateCameraMatrix(camera, eye, target, tileSize, tileSize)
  const { right, up, forward } = camera
  const scale = 2 / span
  // Use the view axes with an orthographic projection for a true isometric tile.
  camera.viewProjection.set([
    right[0] * scale,
    up[0] * scale,
    forward[0] / 4,
    0,
    right[1] * scale,
    up[1] * scale,
    forward[1] / 4,
    0,
    right[2] * scale,
    up[2] * scale,
    forward[2] / 4,
    0,
    -dot(right, target) * scale,
    -dot(up, target) * scale,
    -dot(forward, target) / 4,
    1
  ])
  return camera.viewProjection
}

export function fitAvatarThumbnail(matrix: Float32Array, vertices: Float32Array) {
  if (!vertices.length) return
  const min = [Infinity, Infinity]
  const max = [-Infinity, -Infinity]
  for (let i = 0; i < vertices.length; i += 11) {
    for (let axis = 0; axis < 2; axis++) {
      const point = vertices[i] * matrix[axis] + vertices[i + 1] * matrix[4 + axis] + vertices[i + 2] * matrix[8 + axis] + matrix[12 + axis]
      min[axis] = Math.min(min[axis], point)
      max[axis] = Math.max(max[axis], point)
    }
  }
  const scale = 1.68 / Math.max(max[0] - min[0], max[1] - min[1])
  for (let axis = 0; axis < 2; axis++) {
    const center = (min[axis] + max[axis]) / 2
    matrix[axis] *= scale
    matrix[4 + axis] *= scale
    matrix[8 + axis] *= scale
    matrix[12 + axis] = (matrix[12 + axis] - center) * scale
  }
}

export const avatarBackdropShader = `
uniform vec4 floorShadow;
uniform sampler2D avatarImage;
uniform vec4 avatarBounds;
uniform float avatarOpacity;
void drawAvatarBackdrop() {
  vec2 uv = screen * 0.5 + 0.5;
  float edge = smoothstep(0.08, 0.82, length((uv - vec2(0.40, 0.54)) * vec2(1.15, 1.0)));
  vec3 wall = mix(vec3(0.30, 0.13, 0.27), vec3(0.075, 0.035, 0.105), edge);
  vec2 ground = (uv - floorShadow.xy) / max(floorShadow.zw, vec2(0.000001));
  float contact = floorShadow.z > 0.0 ? exp(-2.2 * dot(ground, ground)) : 0.0;
  vec3 background = wall * (1.0 - 0.22 * contact);
  if (avatarOpacity > 0.0) {
    vec2 avatarUv = (gl_FragCoord.xy - avatarBounds.xy) / avatarBounds.zw;
    if (all(greaterThanEqual(avatarUv, vec2(0.0))) && all(lessThan(avatarUv, vec2(1.0)))) {
      vec4 avatar = texture(avatarImage, avatarUv);
      background = mix(background, avatar.rgb, avatar.a * avatarOpacity);
    }
  }
  pixel = vec4(background, 1.0);
}
`

export const avatarBackdropFragment = `#version 300 es
precision highp float;
in vec2 screen;
out vec4 pixel;
${avatarBackdropShader}
void main() { drawAvatarBackdrop(); }
`

export function createAvatarStudio(gl: WebGL2RenderingContext) {
  let tile: { target: Target; pixels: Uint8Array<ArrayBuffer>; image: ImageData; row: Uint8Array } | undefined

  let previewTarget: Target | undefined
  const compositeUniforms = new WeakMap<WebGLProgram, { bounds: WebGLUniformLocation | null; opacity: WebGLUniformLocation | null }>()

  return {
    preview(
      canvas: HTMLCanvasElement,
      pass: { program: WebGLProgram; floorShadow: WebGLUniformLocation },
      viewport: { x: number; y: number; width: number; height: number },
      floorShadow: readonly [number, number, number, number],
      opacity: number,
      draw: () => void
    ) {
      const { x, y, width, height } = viewport
      const fading = opacity > 0 && opacity < 1
      gl.disable(gl.SCISSOR_TEST)
      gl.disable(gl.BLEND)
      gl.depthMask(true)
      if (fading) {
        // Resolve depth for the complete avatar before blending its silhouette.
        gl.activeTexture(gl.TEXTURE0)
        previewTarget ??= createTarget(gl, width, height)
        resizeTarget(gl, previewTarget, width, height)
        gl.bindFramebuffer(gl.FRAMEBUFFER, previewTarget.frame)
        gl.viewport(0, 0, width, height)
        gl.enable(gl.DEPTH_TEST)
        gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0])
        gl.clear(gl.DEPTH_BUFFER_BIT)
        draw()
      }

      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.bindVertexArray(null)
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.disable(gl.DEPTH_TEST)
      gl.useProgram(pass.program)

      const [shadowX, shadowY, shadowWidth, shadowHeight] = floorShadow
      gl.uniform4f(pass.floorShadow, shadowX, shadowY, shadowWidth * opacity, shadowHeight * opacity)
      let uniforms = compositeUniforms.get(pass.program)
      if (!uniforms) {
        uniforms = {
          bounds: programUniformLocation(gl, pass.program, 'avatarBounds'),
          opacity: programUniformLocation(gl, pass.program, 'avatarOpacity')
        }
        compositeUniforms.set(pass.program, uniforms)
      }
      gl.uniform1f(uniforms.opacity, fading ? opacity : 0)
      if (fading && previewTarget) {
        gl.activeTexture(gl.TEXTURE0)
        gl.bindTexture(gl.TEXTURE_2D, previewTarget.color)
        gl.uniform4f(uniforms.bounds, x, y, width, height)
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3)

      if (opacity === 1) {
        gl.viewport(x, y, width, height)
        gl.enable(gl.DEPTH_TEST)
        gl.enable(gl.SCISSOR_TEST)
        gl.scissor(x, y, width, height)
        gl.clear(gl.DEPTH_BUFFER_BIT)
        draw()
        gl.disable(gl.SCISSOR_TEST)
      }
    },
    thumbnail(canvas: HTMLCanvasElement, draw: () => void, size = tileSize) {
      gl.activeTexture(gl.TEXTURE0)
      if (!tile || tile.image.width !== size) {
        const image = new ImageData(size, size)
        const pixels = new Uint8Array(image.data.buffer, image.data.byteOffset, image.data.byteLength)
        const target = createTarget(gl, size, size)
        if (tile) deleteTarget(gl, tile.target)
        tile = { target, pixels, image, row: new Uint8Array(size * 4) }
      }
      const { target, pixels, image, row } = tile
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.frame)
      gl.viewport(0, 0, size, size)
      gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0])
      gl.clear(gl.DEPTH_BUFFER_BIT)
      draw()
      gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
      const stride = row.length
      for (let y = 0; y < Math.floor(size / 2); y++) {
        const bottom = y * stride, top = (size - 1 - y) * stride
        row.set(pixels.subarray(bottom, bottom + stride))
        pixels.copyWithin(bottom, top, top + stride)
        pixels.set(row, top)
      }
      canvas.width = canvas.height = size
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('Could not draw avatar thumbnail')
      ctx.putImageData(image, 0, 0)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    },
    close() {
      if (tile) deleteTarget(gl, tile.target)
      if (previewTarget) deleteTarget(gl, previewTarget)
      tile = previewTarget = undefined
    }
  }
}
