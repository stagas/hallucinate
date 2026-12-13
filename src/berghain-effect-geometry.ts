// Adapted from Club's strobe meshes and smoke texture (MIT).
import { clamp } from './math.ts'

export function createClubBeamGeometry() {
  const vertices: number[] = []
  const add = (localX: number, localZ: number, localY: number, kind: number, u: number, v: number, glow: number, haze: number) => {
    vertices.push(localX, localZ, localY, kind, u, v, glow, haze)
  }
  const addBeam = (a: number, b: number, uA: number, uB: number) => {
    add(Math.cos(a), Math.sin(a), 0, 0, uA, 0, 0.18, 1)
    add(Math.cos(b), Math.sin(b), 0, 0, uB, 0, 0.18, 1)
    add(Math.cos(b), Math.sin(b), 1, 0, uB, 1, 1, 1)
    add(Math.cos(a), Math.sin(a), 0, 0, uA, 0, 0.18, 1)
    add(Math.cos(b), Math.sin(b), 1, 0, uB, 1, 1, 1)
    add(Math.cos(a), Math.sin(a), 1, 0, uA, 1, 1, 1)
  }
  const addPool = (x: number, z: number, glow: number) => add(x, z, 0, 1, 0, 0, glow, 0)
  const beamSegments = 12
  const poolSegments = 16
  const innerRadius = 0.82
  const outerRadiusX = 1.75
  const outerRadiusZ = 2.2

  for (let i = 0; i < beamSegments; i++) {
    addBeam((i / beamSegments) * Math.PI * 2, ((i + 1) / beamSegments) * Math.PI * 2, i / beamSegments, (i + 1) / beamSegments)
  }

  for (let i = 0; i < poolSegments; i++) {
    const a = (i / poolSegments) * Math.PI * 2
    const b = ((i + 1) / poolSegments) * Math.PI * 2
    const innerAX = Math.cos(a) * innerRadius
    const innerAZ = Math.sin(a) * innerRadius
    const innerBX = Math.cos(b) * innerRadius
    const innerBZ = Math.sin(b) * innerRadius
    const edgeAX = Math.cos(a) * outerRadiusX
    const edgeAZ = Math.sin(a) * outerRadiusZ
    const edgeBX = Math.cos(b) * outerRadiusX
    const edgeBZ = Math.sin(b) * outerRadiusZ

    addPool(0, 0, 1.08)
    addPool(innerAX, innerAZ, 0.9)
    addPool(innerBX, innerBZ, 0.9)
    addPool(innerAX, innerAZ, 0.34)
    addPool(edgeAX, edgeAZ, 0)
    addPool(edgeBX, edgeBZ, 0)
    addPool(innerAX, innerAZ, 0.34)
    addPool(edgeBX, edgeBZ, 0)
    addPool(innerBX, innerBZ, 0.34)
  }

  return { data: new Float32Array(vertices), count: vertices.length / 8 }
}

export function createClubSmokeMap(context: WebGL2RenderingContext) {
  const width = 128
  const height = 256
  const texture = context.createTexture()
  const data = new Uint8Array(width * height * 4)
  const fade = (value: number) => value * value * (3 - 2 * value)
  const random = (x: number, y: number, seed: number) => {
    const value = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123

    return value - Math.floor(value)
  }
  const noise = (x: number, y: number, cellsX: number, cellsY: number, seed: number) => {
    const gx = (x / width) * cellsX
    const gy = (y / height) * cellsY
    const x0 = Math.floor(gx)
    const y0 = Math.floor(gy)
    const x1 = (x0 + 1) % cellsX
    const y1 = (y0 + 1) % cellsY
    const tx = fade(gx - x0)
    const ty = fade(gy - y0)
    const a = random(x0 % cellsX, y0 % cellsY, seed)
    const b = random(x1, y0 % cellsY, seed)
    const c = random(x0 % cellsX, y1, seed)
    const d = random(x1, y1, seed)
    const top = a + (b - a) * tx
    const bottom = c + (d - c) * tx

    return top + (bottom - top) * ty
  }

  if (!texture) {
    throw new Error('Failed to create smoke texture')
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const cloud = noise(x, y, 4, 8, 1) * 0.5 + noise(x, y, 8, 16, 2) * 0.32 + noise(x, y, 16, 32, 3) * 0.18
      const soft = clamp((cloud - 0.22) / 0.78, 0, 1)
      const value = Math.floor((0.32 + soft * 0.68) * 255)
      const index = (y * width + x) * 4

      data[index] = value
      data[index + 1] = value
      data[index + 2] = value
      data[index + 3] = 255
    }
  }

  context.bindTexture(context.TEXTURE_2D, texture)
  context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MIN_FILTER, context.LINEAR)
  context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MAG_FILTER, context.LINEAR)
  context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_S, context.REPEAT)
  context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_T, context.REPEAT)
  context.texImage2D(context.TEXTURE_2D, 0, context.RGBA, width, height, 0, context.RGBA, context.UNSIGNED_BYTE, data)

  return texture
}
