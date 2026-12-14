import { buildCourtyard } from './courtyard-mesh.ts'
const mesh = buildCourtyard()
postMessage(mesh, { transfer: [mesh.data.buffer] })
