import { passes } from './render-passes.ts'
import { createClubBeamGeometry, createClubSmokeMap, outerRadiusX, outerRadiusZ } from './berghain-effect-geometry.ts'
import { type BerghainHall, clubLights, clubScreen } from './berghain.ts'
import { boundsInFrustum, type CameraMatrix } from './camera-matrix.ts'
import { packSmoke } from './geometry.ts'
import sceneEffectsFragment from './glsl/effects.frag'
import sceneEffectsVertex from './glsl/effects.vert'
import { clamp, mix, smoothstep } from './math.ts'
import { stageLamps } from './open-air-mesh.ts'
import { stageFrame } from './open-air.ts'
import type { Vec3 } from './types.ts'
import { setupVertexArray } from './vertex-array-setup.ts'
import { createProgram, programUniformLocation } from './webgl.ts'
const effectTextureUnit = 1

const laserRays = 21
const beamInstanceSize = 12
const [stageX, stageZ, stageCos, stageSin] = stageFrame
const quad = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]

function random(seed: number) {
  const value = Math.sin(seed * 127.1) * 43758.5453123
  return value - Math.floor(value)
}

// Write straight into the instance buffer. The pool extends beyond the cone
// at its foot, so keep both shapes in the conservative visibility test.
function writeBeam(
  camera: CameraMatrix,
  data: Float32Array,
  count: number,
  top: Vec3,
  x: number,
  y: number,
  z: number,
  start: number,
  rx: number,
  rz: number,
  id: number,
  glow: number,
  fade: number
) {
  if (
    !boundsInFrustum(
      camera.frustum,
      Math.min(top[0] - start, x - outerRadiusX * rx),
      Math.min(top[1], y),
      Math.min(top[2] - start, z - outerRadiusZ * rz),
      Math.max(top[0] + start, x + outerRadiusX * rx),
      Math.max(top[1], y + .025),
      Math.max(top[2] + start, z + outerRadiusZ * rz)
    )
  ) return count
  const i = count * beamInstanceSize
  data[i] = top[0]
  data[i + 1] = top[1]
  data[i + 2] = top[2]
  data[i + 3] = x
  data[i + 4] = y
  data[i + 5] = z
  data[i + 6] = start
  data[i + 7] = rx
  data[i + 8] = rz
  data[i + 9] = id
  data[i + 10] = glow
  data[i + 11] = fade
  return count + 1
}

export function createBerghainEffects(gl: WebGL2RenderingContext) {
  const texture = createClubSmokeMap(gl)
  const program = createProgram(gl, sceneEffectsVertex, sceneEffectsFragment)
  const beamArray = gl.createVertexArray(), beamBuffer = gl.createBuffer(), instanceBuffer = gl.createBuffer()
  const smokeArray = gl.createVertexArray(), smokeBuffer = gl.createBuffer()
  const geometry = createClubBeamGeometry()
  gl.bindVertexArray(beamArray)
  gl.bindBuffer(gl.ARRAY_BUFFER, beamBuffer)
  gl.bufferData(gl.ARRAY_BUFFER, geometry.data, gl.STATIC_DRAW)
  for (const [slot, offset] of [[0, 0], [1, 16], [5, 32]]) {
    gl.enableVertexAttribArray(slot)
    gl.vertexAttribPointer(slot, 4, gl.FLOAT, false, 48, offset)
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, instanceBuffer)
  for (const [slot, size, offset] of [[2, 3, 0], [3, 3, 12], [4, 3, 24], [6, 3, 36]]) {
    gl.enableVertexAttribArray(slot)
    gl.vertexAttribPointer(slot, size, gl.FLOAT, false, beamInstanceSize * Float32Array.BYTES_PER_ELEMENT, offset)
    gl.vertexAttribDivisor(slot, 1)
  }
  gl.bindVertexArray(null)
  const uniform = (name: string) => programUniformLocation(gl, program, name)
  const steady = uniform('steady')
  const projection = uniform('viewProjection'), effectTime = uniform('time')
  const map = uniform('effectTexture'), beamEye = uniform('beamEye'), beamFloor = uniform('beamFloor')
  const right = uniform('cameraRight'), up = uniform('cameraUp')
  const mode = uniform('effectMode')
  let room: BerghainHall | undefined
  let smokeCount = 0
  let lights: { x: number; z: number; top: Vec3 }[] = []
  let instances = new Float32Array(0)
  const xs = new Float64Array(3), zs = new Float64Array(3)

  function setRoom(hall: BerghainHall) {
    room = hall
    const count = Math.round(hall.width * hall.depth / 30)
    smokeCount = count * quad.length
    const patches = new Float32Array(smokeCount * 11)
    let offset = 0
    for (let seed = 1; seed <= count; seed++) {
      const x = mix(-0.41, 0.41, random(seed * 11.7)) * hall.width
      const z = mix(-hall.depth + 5.4, -3.7, random(seed * 31.3))
      const center = hall.point(x, mix(0.35, 2.1, random(seed * 19.1) ** 1.8), z)
      const width = mix(2.2, 6.8, random(seed * 47.9)), height = mix(0.95, 3.4, random(seed * 61.5))
      const opacity = mix(0.10, 0.26, random(seed * 73.3))
      for (const [u, v] of quad) {
        patches.set(packSmoke(center, u * width / 2, v * height / 2, opacity, seed, (u + 1) / 2, (v + 1) / 2), offset)
        offset += 11
      }
    }
    setupVertexArray({ gl, array: smokeArray, buffer: smokeBuffer, data: patches, stride: 44, usage: gl.STATIC_DRAW })
    lights = clubLights(hall)
    instances = new Float32Array((lights.length + 2 * laserRays) * beamInstanceSize)
  }

  function begin(camera: CameraMatrix, eye: Vec3, time: number, reduced: boolean) {
    gl.useProgram(program)
    gl.uniformMatrix4fv(projection, false, camera.viewProjection)
    gl.uniform1f(effectTime, time)
    gl.uniform1i(steady, Number(reduced))
    gl.uniform1i(map, effectTextureUnit)
    gl.uniform3fv(beamEye, eye)
    gl.activeTexture(gl.TEXTURE0 + effectTextureUnit)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.activeTexture(gl.TEXTURE0)
    gl.enable(gl.BLEND)
    gl.depthMask(false)
  }

  function drawBeams(data: Float32Array, activeInstances: number, outdoor = false) {
    // Keep additive light over opaque geometry and write coverage over
    // the transparent video aperture so the compositor preserves the beams.
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.uniform1i(mode, outdoor ? 2 : 0)
    gl.uniform1f(beamFloor, 0)
    gl.bindVertexArray(beamArray)
    gl.bindBuffer(gl.ARRAY_BUFFER, instanceBuffer)
    if (activeInstances) {
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW, 0, activeInstances * beamInstanceSize)
      gl.drawArraysInstanced(gl.TRIANGLES, 0, geometry.count, activeInstances)
    }
    gl.bindVertexArray(null)
    gl.depthMask(true)
    gl.disable(gl.BLEND)
  }

  const fanSize = 9
  const outdoorBeams = new Float32Array((stageLamps.length + 2 * fanSize) * beamInstanceSize)

  function outdoor(camera: CameraMatrix, eye: Vec3, time: number, reduced: boolean) {
    let count = 0
    function beam(source: Vec3, u: number, y: number, v: number, radius: number, id: number, glow: number) {
      if (id < 0 ? !passes.stageLasers : !passes.stageBeams) return
      const hitX = stageX + stageCos * u + stageSin * v, hitZ = stageZ - stageSin * u + stageCos * v
      const dx = hitX - source[0], dy = y - source[1], dz = hitZ - source[2]
      const x = eye[0] - source[0], ey = eye[1] - source[1], z = eye[2] - source[2]
      const t = clamp((x * dx + ey * dy + z * dz) / (dx * dx + dy * dy + dz * dz), 0, 1)
      const distance = (x - dx * t) ** 2 + (ey - dy * t) ** 2 + (z - dz * t) ** 2
      const fade = smoothstep(.55, 4, distance)
      if (!fade) return
      count = writeBeam(camera, outdoorBeams, count, source, hitX, y, hitZ, id < 0 ? .028 : .15, radius, radius * 1.35, id, glow, fade)
    }
    const sway = reduced ? 0 : Math.sin(time * .83)
    for (const { u, y, id, direction, source } of stageLamps) {
      const side = Math.sign(u)
      if (direction === 'sky') {
        if (!reduced) beam(source, side * (21 + 6 * sway), 37, 5, 1.8, id, .31)
      } else if (direction === 'down') {
        const shift = reduced ? 0 : Math.sin(time * 1.07 + u * .31)
        beam(source, u * 1.28 + shift * 6, 0, 16 + shift * 6, 1.1, id, .32)
      } else {
        beam(source, side * (reduced ? 12 : 7 + 9 * Math.sin(time * .94 + y * .29)), 0, 7 + y * 1.22, 1.25, id, .34)
        if (passes.stageLasers && !reduced && direction === 'fan') {
          const pulse = smoothstep(.05, .4, Math.sin(time * .93 + side * .4))
          if (pulse > 0) {
            for (let j = 0; j < fanSize; j++) {
              const t = j / (fanSize - 1)
              beam(source, side * (16 - 32 * t), 3 + 2 * sway + 2 * t, 30, .065, side < 0 ? -2 : -3, .63 * pulse)
            }
          }
        }
      }
    }
    if (!count) return
    begin(camera, eye, time, reduced)
    drawBeams(outdoorBeams, count, true)
  }

  return {
    texture,
    outdoor,
    draw(hall: BerghainHall, camera: CameraMatrix, eye: Vec3, time: number, fixtures?: Float32Array) {
      if (room !== hall) setRoom(hall)
      begin(camera, eye, time, !fixtures)
      if (passes.smoke) {
        gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
        gl.uniform1i(mode, 1)
        gl.uniform3fv(right, camera.right)
        gl.uniform3fv(up, camera.up)
        gl.bindVertexArray(smokeArray)
        gl.drawArrays(gl.TRIANGLES, 0, smokeCount)
      }

      let activeInstances = 0
      for (let index = 0; passes.clubBeams && index < lights.length; index++) {
        const light = lights[index]
        const offset = index * 3
        const level = fixtures?.[offset + 2] ?? 1
        if (level === 0) continue
        const x = !fixtures ? light.x : clamp(light.x + fixtures[offset], -hall.width * 0.43, hall.width * 0.43)
        const z = !fixtures ? light.z : clamp(light.z + fixtures[offset + 1], -hall.depth + 3.6, -2.8)
        const y = z > hall.stage - 3.3 && z < hall.stage + 3.3 && Math.abs(x) < hall.width * 0.38 ? 0.66 : 0
        // Fade fixtures that would cover the entire view when the camera enters the cone.
        const t = clamp((eye[1] - y) / (light.top[1] - y), 0, 1)
        const d2 = (eye[0] - mix(x, light.x, t)) ** 2 + (eye[2] - mix(z, light.z, t)) ** 2
        if (d2 < 1.5) continue
        const fade = smoothstep(1.5, 6, d2)
        activeInstances = writeBeam(camera, instances, activeInstances, light.top, x, y, z, .105, .8, .98, index + 1, .25, level * fade)
      }
      const screen = clubScreen(hall)
      for (let projectorIndex = 0; passes.clubLasers && fixtures && projectorIndex < 2; projectorIndex++) {
        const side = projectorIndex * 2 - 1
        const projectorTime = time + projectorIndex * 4.5
        // Seed each time slot so the bursts are independent of frame rate.
        const slot = Math.floor(projectorTime / 5)
        const seed = slot * 19.73 + projectorIndex * 83.19 + 1
        const start = random(seed) * 1.4
        const duration = mix(1.2, 3.2, random(seed + 7.31))
        const age = projectorTime % 5 - start
        if (age <= 0 || age >= duration) continue
        const intensity = smoothstep(0, 0.12, age) * smoothstep(0, 0.18, duration - age)
        const projector = hall.point(side * (screen.half + 0.45), screen.top + 0.45, screen.z + 0.36)
        const cue = projectorTime / 3
        const shape = Math.floor(cue) % 3
        const nextShape = (shape + 1) % 3
        const morph = smoothstep(0.64, 1, cue % 1)
        const spread = 0.59 + 0.31 * Math.sin(projectorTime * 1.45)
        const centerX = hall.width * 0.075 * Math.sin(projectorTime * 0.72)
        const centerZ = -hall.depth * (0.25 + 0.055 * Math.cos(projectorTime * 0.83))
        const dipTime = projectorTime % 12
        const dip = smoothstep(9.0, 10.0, dipTime) * (1 - smoothstep(10.4, 11.5, dipTime))
        // The near dance floor sits under the long rear-wall sweeps. Swing one
        // projector down across the stage on alternating bursts as well.
        const progress = age / duration
        const cross = (slot + projectorIndex) % 2 === 0
          ? smoothstep(.04, .35, progress) * (1 - smoothstep(.65, .96, progress))
          : 0
        const height = 4.8 + 0.65 * Math.sin(projectorTime * 0.9)
        const radius = 0.035 + 0.055 * spread
        const laserId = -1 - Math.floor(projectorTime / 2.25) % 4
        for (let ray = 0; ray < laserRays; ray++) {
          const across = 2 * ray / (laserRays - 1) - 1
          const angle = Math.PI * across + projectorTime * 0.8
          const star = 0.73 + 0.27 * Math.cos(5 * Math.PI * across)
          xs[0] = across
          zs[0] = .24 * Math.sin(across * 3 + projectorTime * 2)
          xs[1] = Math.cos(angle)
          zs[1] = Math.sin(angle)
          xs[2] = xs[1] * star
          zs[2] = zs[1] * star
          const x = side * (centerX + hall.width * .36 * spread * mix(xs[shape], xs[nextShape], morph))
          const z = centerZ + hall.depth * .135 * spread * mix(zs[shape], zs[nextShape], morph)
          const dx = mix(x, x * .55 - side * 4, cross) - projector[0]
          const dz = mix(z, screen.z + 14 + (z - centerZ) * .32, cross) - projector[2]
          // The local hall is axis-aligned and the projector faces the rear wall.
          const sideWall = dx === 0 ? Infinity : (Math.sign(dx) * hall.width * .5 - projector[0]) / dx
          const wall = Math.min(sideWall, -projector[2] / dz)
          const rise = hall.floor - projector[1]
          const slope = mix((rise + height) / wall, rise, Math.max(dip, cross))
          const floor = rise / slope
          // Put wall-bound tips behind the wall so the depth test clips the full beam.
          const end = Math.min(wall + 0.15 / Math.hypot(dx, dz), floor)
          activeInstances = writeBeam(
            camera,
            instances,
            activeInstances,
            projector,
            projector[0] + dx * end,
            projector[1] + slope * end,
            projector[2] + dz * end,
            radius * .25,
            radius,
            radius * 1.2,
            laserId,
            .62 * intensity,
            1
          )
        }
      }
      drawBeams(instances, activeInstances)
    },
    close() {
      gl.deleteTexture(texture)
      gl.deleteVertexArray(beamArray)
      gl.deleteVertexArray(smokeArray)
      gl.deleteBuffer(beamBuffer)
      gl.deleteBuffer(smokeBuffer)
      gl.deleteBuffer(instanceBuffer)
    }
  }
}
