import { growTree } from './tree-geometry.ts'

const mesh = growTree()
postMessage(mesh, { transfer: [mesh.vertices.buffer, mesh.indices.buffer] })
