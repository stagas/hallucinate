import { expect, test } from 'bun:test'
import { characterSoleHeight } from '../src/character-data.ts'
import { fallPoseEnd, gravity, jumpApex, jumpDuration, jumpEndSpeed, jumpOffset } from '../src/character-jump.ts'
import { receiveJump, updatePeerHeight } from '../src/peer-jump.ts'
import { createPlayerMotion } from '../src/player-motion.ts'
import { decodeServerMotion, encodeServerMotion, protocolToScene, sceneToProtocol } from '../src/protocol.ts'
import type { Vec3 } from '../src/types.ts'
import { stageFront, stageTop } from '../src/venue.ts'

function peerAt(height = characterSoleHeight, time = 0) {
  const position: Vec3 = [0, height, stageFront + 5]
  return { position, goal: [...position] as Vec3, jump: receiveJump(undefined, time, height) }
}

test('one takeoff packet plays the full local arc and pose through landing', () => {
  const peer = peerAt()
  const local: Vec3 = [...peer.position]
  const motion = createPlayerMotion(local)
  motion.jump()
  for (let frame = 0; frame <= 50; frame++) {
    if (frame) motion.move(1 / 60, 0, 0)
    const time = updatePeerHeight(peer, 10 + frame / 60, .25)
    expect(peer.position[1]).toBeCloseTo(local[1], 6)
    if (motion.airTime === undefined) expect(time).toBeUndefined()
    else expect(time).toBeCloseTo(motion.airTime, 6)
  }
})

test('delayed and clamped motion samples cannot rewind or relaunch a jump', () => {
  const peer = peerAt()
  function receive(elapsed: number) {
    const bytes = encodeServerMotion({
      id: 2,
      x: 0,
      y: sceneToProtocol(peer.goal[2]),
      height: sceneToProtocol(characterSoleHeight + jumpOffset(elapsed)),
      angle: 0,
      moving: false,
      idleClipIndex: 0,
      jetpackFlight: 'ground',
      jumpTime: Math.min(elapsed, fallPoseEnd)
    })
    const packet = decodeServerMotion(new DataView(bytes))
    peer.goal[1] = protocolToScene(packet.height)
    peer.jump = receiveJump(peer.jump, packet.jumpTime, peer.goal[1])
  }
  updatePeerHeight(peer, 0, .25)
  receive(.1)
  expect(updatePeerHeight(peer, jumpApex, .25)).toBeCloseTo(jumpApex)
  expect(peer.position[1]).toBeCloseTo(characterSoleHeight + jumpOffset(jumpApex))
  receive(.73)
  expect(updatePeerHeight(peer, .77, .25)).toBe(fallPoseEnd)
  expect(peer.position[1]).toBeCloseTo(characterSoleHeight + jumpOffset(.77))
  receive(.79)
  expect(updatePeerHeight(peer, .85, .25)).toBeUndefined()
  expect(peer.position[1]).toBeCloseTo(characterSoleHeight)
  receive(.03)
  expect(updatePeerHeight(peer, .9, .25)).toBeCloseTo(.03)
  expect(peer.position[1]).toBeCloseTo(characterSoleHeight + jumpOffset(.03))
})

test('a jump off the stage keeps falling past the clip and a jump onto it lands early', () => {
  const top = stageTop + characterSoleHeight
  const down = peerAt(top)
  updatePeerHeight(down, 0, .25)
  expect(updatePeerHeight(down, jumpDuration + .05, .25)).toBe(fallPoseEnd)
  expect(down.position[1]).toBeCloseTo(top - jumpEndSpeed * .05 - gravity * .05 ** 2 / 2)
  expect(updatePeerHeight(down, jumpDuration + .1, .25)).toBeUndefined()
  expect(down.position[1]).toBeCloseTo(characterSoleHeight)

  const up = peerAt()
  updatePeerHeight(up, 0, .25)
  up.goal[2] = stageFront - .4
  expect(updatePeerHeight(up, .75, .25)).toBeUndefined()
  expect(up.position[1]).toBeCloseTo(top)
})

test('ledge falls and ceiling hits follow the received height without adding jump lift', () => {
  for (const peer of [peerAt(1, jumpApex), peerAt()]) {
    updatePeerHeight(peer, 0, .25)
    peer.goal[1] = .8
    peer.jump = receiveJump(peer.jump, .45, peer.goal[1])
    updatePeerHeight(peer, .1, 1)
    expect(peer.position[1]).toBe(.8)
    peer.jump = receiveJump(peer.jump, undefined, characterSoleHeight)
    expect(updatePeerHeight(peer, .2, .25)).toBeUndefined()
  }
})
