import {
  artworkWidth,
  chinHeight,
  faceCount,
  hairShadowSize,
  logoCount,
  logos,
  renderedFaces,
  speechFaceColumn,
  tile
} from './character-artwork-layout.ts'
import { programUniformLocation, scheduleGpuUpload, trackStartupUpload } from './webgl.ts'

const textureUnit = 2

function drawCharacterArtwork(canvas: HTMLCanvasElement | OffscreenCanvas, readback = false) {
  canvas.width = artworkWidth
  canvas.height = tile * (faceCount + logoCount)
  const ctx = canvas.getContext('2d', { willReadFrequently: readback })
  if (!ctx) throw new Error('Cannot draw avatar artwork')

  const circle = (x: number, y: number, width: number, height: number) => {
    ctx.beginPath()
    ctx.ellipse(x, y, width, height, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  const polygon = (points: [number, number][]) => {
    ctx.beginPath()
    ctx.moveTo(...points[0])
    for (const point of points.slice(1)) ctx.lineTo(...point)
    ctx.closePath()
    ctx.fill()
  }

  const stroke = (x: number, y: number, controlX: number, controlY: number, endX: number, endY: number) => {
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.quadraticCurveTo(controlX, controlY, endX, endY)
    ctx.stroke()
  }

  for (const [index, face] of renderedFaces.entries()) {
    ctx.save()
    // Atlas rows start at the chin in texture coordinates. Alpha scales the chosen skin tone.
    const bottom = tile * index
    const chin = ctx.createLinearGradient(0, bottom, 0, bottom + tile * chinHeight)
    chin.addColorStop(0, 'rgba(0,0,0,0.16)')
    chin.addColorStop(0.30, 'rgba(0,0,0,0.035)')
    chin.addColorStop(1, 'transparent')
    ctx.fillStyle = chin
    ctx.fillRect(0, bottom, tile, tile * chinHeight)
    ctx.translate(0, tile * (index + 1))
    ctx.scale(1, -1)
    ctx.translate(0, 7)
    ctx.fillStyle = ctx.strokeStyle = '#251c25'
    ctx.lineWidth = 4
    ctx.lineCap = 'round'
    const closed = face === 'Laugh' || face === 'Relaxed'
    const asymmetric = face === 'Raised brow' || face === 'Beauty mark'
    for (const x of [44, 84]) {
      if (face === 'Sleeping') stroke(x - 7, 54, x, 54, x + 7, 54)
      else if (closed) {
        const bend = face === 'Laugh' ? 40 : 61
        stroke(x - 7, 54, x, bend, x + 7, 54)
      } else circle(x, 54, 4.0, 5.0)
    }
    if (face === 'Raised brow') {
      stroke(36, 45, 43, 39, 51, 43)
      stroke(77, 47, 84, 45, 91, 46)
    }
    if (face === 'Frown') {
      stroke(36, 44, 44, 45, 51, 49)
      stroke(77, 49, 84, 45, 92, 44)
    }

    if (face === 'Freckles') {
      polygon([[32, 45], [53, 49], [53, 53], [32, 50]])
      polygon([[75, 49], [96, 45], [96, 50], [75, 53]])
      ctx.globalAlpha = 0.38
      for (const [x, y] of [[34, 66], [40, 70], [46, 65], [82, 65], [88, 70], [94, 66]]) circle(x, y, 1.65, 1.65)
    }
    if (face === 'Beauty mark') circle(84, 70, 2, 2)

    // Copy the chin shading, eyes, and other features before painting the resting mouth.
    ctx.save()
    ctx.resetTransform()
    ctx.globalAlpha = 1
    ctx.drawImage(canvas, 0, bottom, tile, tile, speechFaceColumn, bottom, tile, tile)
    ctx.restore()

    ctx.globalAlpha = 1
    if (face === 'Laugh') {
      ctx.beginPath()
      ctx.moveTo(48, 77)
      ctx.lineTo(80, 77)
      ctx.quadraticCurveTo(64, 107, 48, 77)
      ctx.fill()
      ctx.fillStyle = '#c97076'
      circle(64, 86, 5.5, 2.5)
    } else {
      const bend = face === 'Frown' ? 69 : (face === 'Neutral' || face === 'Sleeping') ? 77 : face === 'Relaxed' ? 85 : 92
      stroke(49, 77, 64, bend, 79, asymmetric ? 73 : 77)
    }

    ctx.restore()
  }

  for (let index = 1; index < logos.length; index++) {
    ctx.save()
    ctx.translate(0, tile * (faceCount + index))
    ctx.scale(1, -1)
    ctx.fillStyle = '#fcf1d6'
    switch (logos[index]) {
      case 'City skyline':
        ctx.fillRect(22, 86, 84, 5)
        ctx.fillRect(27, 58, 17, 28)
        ctx.fillRect(48, 43, 18, 43)
        ctx.fillRect(70, 64, 12, 22)
        ctx.fillRect(86, 52, 15, 34)
        ctx.fillRect(93, 37, 3, 15)
        break
      case 'Ringbahn':
        ctx.strokeStyle = '#202831'
        ctx.lineWidth = 16
        ctx.beginPath()
        ctx.ellipse(64, 64, 42, 25, -0.24, 0, Math.PI * 2)
        ctx.stroke()
        ctx.lineWidth = 8
        ctx.strokeStyle = '#b2e1ac'
        ctx.stroke()
        for (const [x, y] of [[24, 74], [104, 54], [58, 40]]) {
          ctx.fillStyle = '#202831'
          circle(x, y, 7, 7)
          ctx.fillStyle = '#fff2cc'
          circle(x, y, 3.5, 3.5)
        }
        break
      case 'Spree Records':
        ctx.fillStyle = '#242032'
        circle(64, 64, 47, 47)
        ctx.strokeStyle = '#a799ab'
        ctx.lineWidth = 2
        for (const radius of [33, 39]) {
          ctx.beginPath()
          ctx.arc(64, 64, radius, 2.9, 5.1)
          ctx.stroke()
        }
        ctx.fillStyle = '#f3907e'
        circle(64, 64, 20, 20)
        ctx.fillStyle = '#242032'
        polygon([[48, 66], [58, 55], [69, 66], [80, 57], [70, 74], [58, 64]])
        break
      case 'Mountain':
        polygon([[20, 87], [53, 36], [67, 58], [77, 46], [108, 87], [94, 87], [77, 63], [67, 74], [53, 55], [33, 87]])
        break
      case 'Bolt':
        polygon([[67, 20], [36, 66], [61, 66], [53, 107], [95, 54], [69, 54], [79, 20]])
        break
      case 'Chest label':
        ctx.fillStyle = '#cbc3c8'
        ctx.fillRect(22, 52, 84, 25)
        break
      case 'Chest star':
        polygon(Array.from({ length: 12 }, (_, i) => {
          const a = i * Math.PI / 6 - 1.65, r = i % 2 ? 14 : 55
          return [64 + Math.cos(a) * r, 64 + Math.sin(a) * r]
        }))
        break
      case 'Star':
        polygon(Array.from({ length: 10 }, (_, n) => {
          const angle = n * Math.PI / 5 - Math.PI / 2
          const radius = n % 2 ? 18 : 42
          return [64 + Math.cos(angle) * radius, 64 + Math.sin(angle) * radius]
        }))
        break
    }
    ctx.restore()
  }
  return ctx
}

let studioArtwork: HTMLCanvasElement | undefined

export function artworkThumbnail(group: 'face' | 'logo', index: number) {
  if (!studioArtwork) {
    studioArtwork = document.createElement('canvas')
    drawCharacterArtwork(studioArtwork)
  }
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = tile
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not create character artwork canvas')
  const row = group === 'face' ? index : faceCount + index - 1
  // The atlas stores bottom-up texture coordinates. Picker thumbnails face the viewer.
  ctx.translate(0, tile)
  ctx.scale(1, -1)
  ctx.drawImage(studioArtwork, 0, row * tile, tile, tile, 0, 0, tile, tile)
  return canvas
}

export function prepareCharacterArtwork() {
  if (typeof OffscreenCanvas === 'undefined') return
  const canvas = new OffscreenCanvas(artworkWidth, tile * (faceCount + logoCount))
  return drawCharacterArtwork(canvas, true).getImageData(0, 0, canvas.width, canvas.height)
}

export function createCharacterArtwork(
  gl: WebGL2RenderingContext,
  signal: AbortSignal,
  artwork: Promise<ImageData | undefined>,
  hairShadows: Promise<Uint8Array<ArrayBuffer>[]> = Promise.resolve([])
) {
  const texture = gl.createTexture()
  if (!texture) throw new Error('Cannot create avatar artwork texture')
  const uniforms = new WeakMap<WebGLProgram, WebGLUniformLocation | null>()
  let uploaded = false
  function upload(write: () => void) {
    return scheduleGpuUpload(gl, signal, () => {
      gl.activeTexture(gl.TEXTURE0 + textureUnit)
      gl.bindTexture(gl.TEXTURE_2D, texture)
      try {
        write()
      } finally {
        gl.activeTexture(gl.TEXTURE0)
      }
    }, 0)
  }
  const height = tile * (faceCount + logoCount)
  const allocated = upload(() => {
    // The middle column is reserved for hairstyle shadow tiles.
    gl.texStorage2D(gl.TEXTURE_2D, 5, gl.RGBA8, artworkWidth, height)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 4)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  })
  const baseUpload = trackStartupUpload(
    gl,
    artworkWidth * height * 4,
    Promise.all([artwork, allocated]).then(async ([pixels]) => {
      const image = pixels ?? drawCharacterArtwork(document.createElement('canvas'), true).getImageData(0, 0, artworkWidth, height)
      const rows = 4 * tile
      for (let y = 0; y < height; y += rows) {
        await upload(() =>
          gl.texSubImage2D(
            gl.TEXTURE_2D,
            0,
            0,
            y,
            artworkWidth,
            Math.min(rows, height - y),
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            image.data,
            y * artworkWidth * 4
          )
        )
      }
    })
  )
  const ready = Promise.allSettled([baseUpload, hairShadows]).then(async ([base, hair]) => {
    if (hair.status === 'rejected') throw hair.reason
    const shadows = hair.value
    try {
      if (base.status === 'rejected') throw base.reason
      const bytes = shadows.length * hairShadowSize * hairShadowSize * 4
      await trackStartupUpload(
        gl,
        bytes,
        upload(() => {
          for (const [cut, shadow] of shadows.entries()) {
            gl.texSubImage2D(
              gl.TEXTURE_2D,
              0,
              tile + (cut % 2) * hairShadowSize,
              Math.floor(cut / 2) * hairShadowSize,
              hairShadowSize,
              hairShadowSize,
              gl.RGBA,
              gl.UNSIGNED_BYTE,
              shadow
            )
          }
          gl.generateMipmap(gl.TEXTURE_2D)
        })
      )
      uploaded = true
    } finally {
      shadows.length = 0
    }
  })

  return {
    ready,
    bind(program: WebGLProgram) {
      if (!uploaded) return
      let uniform = uniforms.get(program)
      if (uniform === undefined) {
        uniform = programUniformLocation(gl, program, 'avatarArtwork')
        uniforms.set(program, uniform)
        if (uniform !== null) gl.uniform1i(uniform, textureUnit)
      }
      if (uniform === null) return
      // The city and parade atlases share a texture unit but have separate lifetimes.
      gl.activeTexture(gl.TEXTURE0 + textureUnit)
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.activeTexture(gl.TEXTURE0)
    },
    close() {
      gl.deleteTexture(texture)
    }
  }
}
