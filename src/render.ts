import type { createAvatarDesigner } from './avatar-designer.ts'
import { avatarBackdropFragment, avatarThumbnailScene, createAvatarStudio, fitAvatarThumbnail } from './avatar-studio.ts'
import { drinks, menuArtwork, tileTextureSize } from './bars.ts'
import { createBallRenderer } from './beach-ball-render.ts'
import type { VisibleBall } from './beach-balls.ts'
import { createBerghainDoors } from './berghain-doors.ts'
import { createBerghainEffects } from './berghain-effects.ts'
import { createClubFixtures } from './berghain-lighting.ts'
import { clubMirrorRadius, hall, mirrorCenter } from './berghain.ts'
import { createBuddha } from './buddha-render.ts'
import { boundsInFrustum, type CameraMatrix, type Frustum } from './camera-matrix.ts'
import { createCharacterArtwork, prepareCharacterArtwork } from './character-artwork.ts'
import { loadCharacterAssets, prepareHairMeshes } from './character-assets.ts'
import { createCharacterDances } from './character-dances.ts'
import { type CharacterInput, type CharacterPreviewItem, createPartyDraw } from './character-draw.ts'
import { drawCharacterBoxes, drawCharacterHair, uploadFloatBuffer } from './character-gpu.ts'
import { createHairRenderMesh, updateHairInstances } from './character-hair.ts'
import { createCourtyard } from './courtyard-render.ts'
import { onDeck } from './courtyard.ts'
import { danceFormat } from './dance-assets.ts'
import { createDancerBuffer, type DancerBatch } from './dancer-batch.ts'
import { createExterior } from './exterior.ts'
import bodyVertex from './glsl/avatar-surface.vert'
import hairVertex from './glsl/hair.vert'
import hallFragment from './glsl/hall.frag'
import hallVertex from './glsl/hall.vert'
import stageFragment from './glsl/open-air.frag'
import stageVertex from './glsl/open-air.vert'
import bodyFragment from './glsl/studio-body.frag'
import hairFragment from './glsl/studio-hair.frag'
import { local, placed, preview, world } from './layout.ts'
import { backdropVertex, marquee } from './marquee.ts'
import { buildOpenAirStage } from './open-air-mesh.ts'
import { openAirPlacement, openAirScreen, stageFrame } from './open-air.ts'
import { createPhotoGallery } from './photo-gallery.ts'
import { passes } from './render-passes.ts'
import { createSprayRenderer } from './spray-render.ts'
import type { Sprays } from './sprays.ts'
import { createTree, treeUniforms } from './tree.ts'
import { createTripRenderer } from './trip-render.ts'
import type { HairRenderMesh, Player, Vec3 } from './types.ts'
import { indoors, interior, screen } from './venue.ts'
import { setupCharacterBoxArray, setupVertexArray } from './vertex-array-setup.ts'
import type { WaterRuns } from './washroom-actions.ts'
import type { createStallDoors } from './washroom-doors.ts'
import { inWashroom, washroom } from './washroom.ts'
import { createCharacterBoxGeometry, createProgram, createSceneContext, programUniformLocation } from './webgl.ts'

export async function createRenderer(canvas: HTMLCanvasElement, signal: AbortSignal) {
  const gl = createSceneContext(canvas)
  const assets = loadCharacterAssets()
  const hair = prepareHairMeshes(['pants', 'skirt', 'modern'])
  const dances = createCharacterDances(signal)
  // Preload the full rotation and both gestures before joining the room.
  const clips = Promise.all(Array.from({ length: danceFormat.clipCount }, (_, i) => dances.load(i + 1)))
  const artwork = createCharacterArtwork(gl, signal, Promise.resolve(prepareCharacterArtwork()), hair.then(h => h.shadows))
  const tree = createTree(gl, signal)
  const statue = createBuddha(gl, signal)
  const effects = createBerghainEffects(gl)
  const landscape = createExterior(gl, effects.texture, signal)
  const drawBalls = createBallRenderer(gl)
  const drawSprays = createSprayRenderer(gl)
  const drawTrip = createTripRenderer(gl, signal)
  const doors = createBerghainDoors(gl)
  const fixtures = createClubFixtures()
  const studio = createAvatarStudio(gl)
  function pass(vertex: string, fragment: string) {
    const program = createProgram(gl, vertex, fragment)
    const uniform = (name: string) => programUniformLocation(gl, program, name)
    const vp = uniform('viewProjection'), clock = uniform('time'), position = uniform('eye'), studio = uniform('inStudio')
    return {
      program,
      uniform,
      use(matrix: Float32Array, time: number, eye: Vec3, preview = false) {
        gl.useProgram(program)
        gl.uniformMatrix4fv(vp, false, matrix)
        gl.uniform1f(clock, time)
        gl.uniform3fv(position, eye)
        gl.uniform1i(studio, Number(preview))
      }
    }
  }
  const room = pass(hallVertex, hallFragment), body = pass(bodyVertex, bodyFragment), hairPass = pass(hairVertex, hairFragment)
  const backdrop = pass(backdropVertex, avatarBackdropFragment)
  const floorShadow = backdrop.uniform('floorShadow')
  if (!floorShadow) throw new Error('Missing floor shadow')
  const previewPass = { program: backdrop.program, floorShadow }
  const title = marquee(gl)
  function menuTexture(framed: boolean) {
    const texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, menuArtwork(drinks, 6, 4, framed))
    gl.generateMipmap(gl.TEXTURE_2D)
    return texture
  }
  const menu = menuTexture(false)
  const gallery = createPhotoGallery(signal)
  const courtyard = createCourtyard(gl, menuTexture(true), effects.texture, signal, gallery)
  const poster = gl.createTexture()
  function screenTexture(shader: typeof room, thumbnail?: HTMLImageElement) {
    gl.activeTexture(gl.TEXTURE0)
    // Smaller YouTube posters are letterboxed in a 4:3 image.
    gl.uniform1f(shader.uniform('posterHeight'), thumbnail ? Math.min(1, thumbnail.naturalWidth * 9 / (thumbnail.naturalHeight * 16)) : 0)
    gl.bindTexture(gl.TEXTURE_2D, thumbnail ? poster : title)
    if (thumbnail) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, thumbnail)
      gl.generateMipmap(gl.TEXTURE_2D)
    }
  }
  const fireLamp = new Float32Array(3)
  const roomArray = gl.createVertexArray()
  setupVertexArray({ gl, array: roomArray, buffer: gl.createBuffer(), data: interior, stride: 44, usage: gl.STATIC_DRAW })
  const stage = pass(stageVertex, stageFragment)
  const stageArray = gl.createVertexArray(), mesh = buildOpenAirStage()
  setupVertexArray({ gl, array: stageArray, buffer: gl.createBuffer(), data: mesh.data, stride: 44, usage: gl.STATIC_DRAW })
  for (const shader of [stage, body, hairPass]) {
    gl.useProgram(shader.program)
    gl.uniform4f(shader.uniform('stageFrame'), ...stageFrame)
  }
  let lightsLayout = preview
  function placeLights() {
    lightsLayout = preview
    const { bar, wc, tree, fireLounge } = preview
    fireLamp[0] = fireLounge.x
    fireLamp[1] = fireLounge.z
    for (const shader of [body, hairPass]) {
      gl.useProgram(shader.program)
      treeUniforms(gl, shader.program, tree)
      gl.uniform4f(shader.uniform('washroomFrame'), wc.x, wc.z, wc.c, wc.s)
      gl.uniform4f(shader.uniform('kioskFrame'), bar.x, bar.z, bar.c, bar.s)
    }
  }
  placeLights()
  const draftGuests = new WeakMap<Player, Player>()
  function previewGuest(actor: Player) {
    if (!onDeck(placed.bar, actor.position[0], actor.position[2])) return actor
    const [u, v] = local(placed.bar, actor.position[0], actor.position[2])
    let guest = draftGuests.get(actor)
    if (!guest) draftGuests.set(actor, guest = { ...actor })
    const [x, z] = world(preview.bar, u, v)
    Object.assign(guest, actor)
    guest.position = [x, actor.position[1], z]
    guest.turn += preview.bar.turn - placed.bar.turn
    return guest
  }
  gl.useProgram(stage.program)
  gl.uniform3f(stage.uniform('screen'), openAirScreen.half, openAirScreen.bottom, openAirScreen.top)
  const boxArray = gl.createVertexArray(), instances = gl.createBuffer()
  const geometry = createCharacterBoxGeometry()
  setupCharacterBoxArray({
    gl,
    array: boxArray,
    geometry,
    geometryBuffer: gl.createBuffer(),
    indexBuffer: gl.createBuffer(),
    instanceBuffer: instances,
    instanceStride: 68
  })
  gl.useProgram(room.program)
  gl.uniform1i(room.uniform('menu'), 1)
  gl.uniform1f(room.uniform('menuSize'), tileTextureSize)
  gl.uniform4f(room.uniform('mirror'), ...mirrorCenter, clubMirrorRadius)
  const mode = body.uniform('avatarSurfaceMode'), dancerOffset = body.uniform('dancerOffset')
  const visible: Player[] = [], activeHair: HairRenderMesh[] = []
  const [{ rig }, { meshes }, drawTree, drawYard, exterior, drawBuddha] = await Promise.all([
    assets,
    hair,
    tree,
    courtyard,
    landscape,
    statue,
    artwork.ready,
    clips
  ])
  const hairGpu = meshes.map(mesh => createHairRenderMesh(gl, mesh))
  const gpuGarments = gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS) > 0
  const atmosphere = gl.createBuffer()
  let night = false
  const poseSampler = body.uniform('garmentPose')
  const draw = createPartyDraw(rig, meshes, dances.clips, gpuGarments)
  const dancerBuffers = new Map<DancerBatch, ReturnType<typeof createDancerBuffer>>()

  function people(
    matrix: Float32Array,
    eye: Vec3,
    character: CharacterInput,
    players: Player[],
    time: number,
    songTime: number,
    steady: boolean,
    preview = false,
    item?: CharacterPreviewItem,
    exteriorVisible = false,
    stageTime = songTime,
    sprays?: Sprays,
    frustum?: Frustum
  ) {
    const data = draw(character, players, eye, time, songTime, preview, item, stageTime, sprays, frustum)
    if (item) fitAvatarThumbnail(matrix, data.vertices)
    if (preview || passes.bodies) {
      body.use(matrix, songTime, eye, preview)
      gl.uniform1i(body.uniform('steady'), Number(steady))
      gl.uniform1i(body.uniform('exteriorVisible'), Number(exteriorVisible))
      if (exteriorVisible) {
        gl.uniform1f(body.uniform('stageTime'), stageTime)
        gl.uniform3fv(body.uniform('fireLamp'), fireLamp)
      }
      artwork.bind(body.program)
      gl.uniform1i(mode, 2)
      // Keep an ordinary texture bound for the preview shader's unused sampler.
      if (gpuGarments && !preview) gl.activeTexture(gl.TEXTURE3)
      gl.uniform1i(poseSampler, gpuGarments && !preview ? 3 : 2)
      for (const batch of data.batches) {
        let drawBatch = dancerBuffers.get(batch)
        if (!drawBatch) dancerBuffers.set(batch, drawBatch = createDancerBuffer(gl, dancerOffset, !!batch.vertices.garmentColorBudget))
        drawBatch(batch)
      }
      if (gpuGarments && !preview) gl.activeTexture(gl.TEXTURE0)
      if (data.boxes.length) {
        gl.uniform1i(mode, 1)
        uploadFloatBuffer(gl, instances, data.boxes)
        drawCharacterBoxes(gl, boxArray, geometry.count, data.boxes.length / 17, 0)
      }
    }
    if (!preview && !passes.hair) return
    updateHairInstances(gl, hairGpu, data.hair, undefined, activeHair, undefined, frustum)
    hairPass.use(matrix, songTime, eye, preview)
    gl.uniform1i(hairPass.uniform('steady'), Number(steady))
    gl.uniform1i(hairPass.uniform('exteriorVisible'), Number(exteriorVisible))
    if (exteriorVisible) {
      gl.uniform1f(hairPass.uniform('stageTime'), stageTime)
      gl.uniform3fv(hairPass.uniform('fireLamp'), fireLamp)
    }
    drawCharacterHair(gl, activeHair)
  }

  return {
    meshes,
    dances,
    gallery,
    setNight(enabled: boolean) {
      night = enabled
      // All outdoor shaders share the default uniform block binding. Change it only on a toggle.
      gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, atmosphere)
      gl.bufferData(gl.UNIFORM_BUFFER, new Int32Array([Number(night), 0, 0, 0]), gl.STATIC_DRAW)
    },
    portrait(canvas: HTMLCanvasElement, player: Player) {
      const tile = { canvas, style: player.style, field: 'portrait' as const }
      const { matrix, scene } = avatarThumbnailScene(tile, 96)
      gl.enable(gl.DEPTH_TEST)
      studio.thumbnail(canvas, () => people(matrix, scene.camera.position, scene.character, [], 0, 0, false, true), 96)
    },
    design(designer: ReturnType<typeof createAvatarDesigner>, time: number) {
      const { viewport, floorShadow, scene, matrix } = designer.preview(canvas)
      studio.preview(canvas, previewPass, viewport, floorShadow, designer.previewOpacity, () => {
        people(matrix, scene.camera.position, scene.character, [], time, 0, false, true)
      })
      const tile = designer.nextThumbnail()
      if (tile) {
        const { matrix, scene } = avatarThumbnailScene(tile)
        gl.enable(gl.DEPTH_TEST)
        studio.thumbnail(tile.canvas, () => people(matrix, scene.camera.position, scene.character, [], 0, 0, false, true, scene.previewItem))
      }
    },
    party(
      camera: CameraMatrix,
      eye: Vec3,
      player: Player,
      others: Iterable<Player>,
      crowd: Player[],
      time: number,
      songTime: number,
      stageTime: number,
      playing: 'openAir' | 'club' | undefined,
      reduced: boolean,
      turns: number[] | undefined,
      outside: boolean,
      throughDoor: boolean,
      swings: readonly { angle: number }[],
      balls: readonly VisibleBall[],
      sprays: Sprays,
      dt: number,
      stallDoors: ReturnType<typeof createStallDoors>,
      water: WaterRuns,
      viewingWall: boolean,
      photo?: { outdoor: boolean; thumbnail?: HTMLImageElement }
    ) {
      const { viewProjection: matrix, frustum } = camera
      if (lightsLayout !== preview) placeLights()
      // When the porch is outside the frustum, the opaque walls hide the entire garden.
      const { x: wx, z: wz, opening, depth, ceiling, floor } = washroom
      const inWC = preview === placed && inWashroom(eye[0], eye[2], -.05) && eye[1] < floor + ceiling
      const porchX = wx + washroom.s * (depth + .1), porchZ = wz + washroom.c * (depth + .1)
      const w = Math.abs(washroom.c) * opening + .1, d = Math.abs(washroom.s) * opening + .1
      const enclosed = inWC && !boundsInFrustum(frustum, porchX - w, floor, porchZ - d, porchX + w, floor + 2.65, porchZ + d)
      const showRoom = !enclosed && (!outside || throughDoor)
      const { x, z } = openAirPlacement
      const showStage = !enclosed && (outside || throughDoor) && boundsInFrustum(frustum, x - 54, 0, z - 54, x + 54, 40, z + 54)
      visible.length = 0
      function include(actor: Player) {
        const [x, y, z] = actor.position
        if (enclosed && !inWashroom(x, z, .6)) return
        if (inWC && !washroom.turn && z > wz + depth + 1.65) {
          // A distant actor has to fit through the doorway's sight lines.
          const near = wz + depth - eye[2], far = z - eye[2]
          const side = (eye[0] - wx) * (far - near) + (x - wx) * near
          if (Math.abs(side) > opening * far + 1.65 * (near + Math.abs(eye[0] - wx) + opening)) return
        }
        // Cull only outside the view, with room for outstretched limbs and accessories.
        if (!boundsInFrustum(frustum, x - 1.65, y - .7, z - 1.65, x + 1.65, y + 2.8, z + 1.65)) return
        visible.push(actor)
      }
      for (const actor of others) {
        if (throughDoor || indoors(actor.position[0], actor.position[2]) !== outside) include(actor)
      }
      if (enclosed) {
        for (const actor of crowd) if (actor.roaming) include(actor)
      } else {
        for (const actor of crowd) {
          if (indoors(actor.position[0], actor.position[2]) ? showRoom : outside || throughDoor) {
            include(preview.bar === placed.bar ? actor : previewGuest(actor))
          }
        }
      }
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.enable(gl.DEPTH_TEST)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      const lights = reduced ? undefined : fixtures(hall, songTime)
      if (!enclosed && (outside || throughDoor)) {
        gl.activeTexture(gl.TEXTURE0)
        gl.bindTexture(gl.TEXTURE_2D, effects.texture)
        if (outside && passes.facade) exterior.building(camera, eye, songTime, lights)
        if (passes.tree) drawTree(camera, swings)
      }
      if (showStage && (passes.stage || passes.stageHalos)) {
        stage.use(matrix, stageTime, eye)
        gl.uniform1i(stage.uniform('steady'), Number(reduced))
        gl.uniform1i(stage.uniform('playing'), Number(playing === 'openAir'))
        screenTexture(stage, photo?.outdoor ? photo.thumbnail : undefined)
        gl.bindVertexArray(stageArray)
        if (passes.stage) gl.drawArrays(gl.TRIANGLES, 0, mesh.opaque)
      }
      if (outside || throughDoor) {
        if (!enclosed) {
          if (passes.statue) drawBuddha(camera)
          if (passes.balls) drawBalls(camera, eye, balls)
          if (passes.grass || passes.ground || passes.sky) exterior.ground(camera, eye, time, player.position, balls, night, reduced)
        }
        // One intensity sample per frame for the hearth, furniture, bodies and hair.
        fireLamp[2] = reduced ? 1 : 1 + .064 * Math.sin(time * 5.7) + .043 * Math.sin(time * 9.3 + .8 * Math.sin(time * 3.1))
        if (passes.yard || passes.yardHalos || passes.water) drawYard(camera, eye, stageTime, reduced, fireLamp, stallDoors, water, enclosed)
      }
      if (turns && passes.doors) doors(matrix, turns, eye, night ? 1 : .63, !showRoom)
      // Let opaque dancers occlude the more expensive mirror reflections.
      // Keep dancers in the narrow gap between the couch and the display out of the focused view.
      if (!viewingWall && (passes.bodies || passes.hair)) {
        people(matrix, eye, player, visible, time, songTime, reduced, false, undefined, outside || throughDoor, stageTime, sprays, frustum)
      }
      // The current pose supplies both tips, including the first frame of a tap.
      sprays.update(dt, player)
      if (showStage && passes.stageHalos) {
        gl.useProgram(stage.program)
        gl.bindVertexArray(stageArray)
        gl.enable(gl.BLEND)
        gl.depthMask(false)
        gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
        gl.drawArrays(gl.TRIANGLES, mesh.opaque, mesh.halos)
        gl.depthMask(true)
        gl.disable(gl.BLEND)
      }
      if (showStage && (passes.stageBeams || passes.stageLasers)) effects.outdoor(camera, eye, stageTime, reduced)
      if (showRoom && passes.hall) {
        room.use(matrix, songTime, eye)
        gl.uniform1i(room.uniform('steady'), Number(reduced))
        gl.uniform3f(room.uniform('screen'), screen.half, screen.bottom, screen.top)
        gl.uniform1i(room.uniform('playing'), Number(playing === 'club'))
        gl.activeTexture(gl.TEXTURE1)
        gl.bindTexture(gl.TEXTURE_2D, menu)
        screenTexture(room, photo?.outdoor ? undefined : photo?.thumbnail)
        gl.bindVertexArray(roomArray)
        gl.drawArrays(gl.TRIANGLES, 0, interior.length / 11)
      }
      if (showRoom && (passes.smoke || passes.clubBeams || passes.clubLasers)) effects.draw(hall, camera, eye, songTime, lights)
      if (passes.bubbles || passes.foam) drawSprays(camera, sprays)
      drawTrip(player, time, reduced || viewingWall)
    }
  }
}
