import { type PackArtworkBox, type VertexWriter } from './character-geometry.ts'
import { type Hat } from './character-hat.ts'
import { type BuildCharacterHood } from './character-hood.ts'
import type { Player, ResolvedPlayerStyle, Vec3 } from './types.ts'
export type CrowdBoxBatch = {
  build(target: VertexWriter, clip: Int16Array, time: number, player: Player): void
  limbs(
    target: VertexWriter,
    plan: Float64Array,
    pose: Vec3[],
    arm: { side: Vec3; front: Vec3 } | undefined,
    sin: number,
    cos: number,
    female: boolean,
    simple: boolean,
    shadow: VertexWriter | undefined,
    headSide: Vec3
  ): void
  hat(target: VertexWriter, name: Hat, crown: Vec3, basis: { side: Vec3; up: Vec3; front: Vec3 }, width: number, depth: number, simple: boolean): void
  hood: BuildCharacterHood
  artwork: PackArtworkBox
  skirt(
    target: VertexWriter,
    tx: number,
    ty: number,
    tz: number,
    bx: number,
    by: number,
    bz: number,
    sx: number,
    sz: number,
    topWidth: number,
    topDepth: number,
    bottomWidth: number,
    bottomDepth: number,
    style: ResolvedPlayerStyle,
    material: number
  ): void
  append(target: VertexWriter, source: VertexWriter): void
  flush(): void
}
export type GarmentSections = {
  section(
    coordinates: Float64Array,
    start: number,
    end: number,
    target: Float64Array,
    cx: number,
    cy: number,
    cz: number,
    rx: number,
    ry: number,
    rz: number,
    fx: number,
    fy: number,
    fz: number
  ): void
  finish(): void
}
export type CrowdBoxes = { beginBatch(): CrowdBoxBatch; garmentSections: GarmentSections }
