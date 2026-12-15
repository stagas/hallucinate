import { buildGrassField, courtyardMap } from './grass-field.ts'
import { buildIsland } from './island-mesh.ts'
import type { placed } from './layout.ts'

onmessage = ({ data }: MessageEvent<{ tile: Uint8Array; sites: typeof placed } | null>) => {
  if (data) {
    const map = courtyardMap(data.tile, data.sites)
    postMessage(map, { transfer: [map.buffer] })
    return
  }
  const field = buildGrassField()
  const mesh = buildIsland()
  postMessage({ field, mesh }, { transfer: [field.tile.buffer, field.map.buffer, mesh.vertices.buffer, mesh.indices.buffer] })
}
