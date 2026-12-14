import { buildGrassField } from './grass-field.ts'
import { buildIsland } from './island-mesh.ts'

const field = buildGrassField()
const mesh = buildIsland()
postMessage({ field, mesh }, { transfer: [field.tile.buffer, field.map.buffer, mesh.vertices.buffer, mesh.indices.buffer] })
