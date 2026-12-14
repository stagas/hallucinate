import { buildGrassField } from './grass-field.ts'

const field = buildGrassField()
postMessage(field, { transfer: [field.tile.buffer, field.map.buffer] })
