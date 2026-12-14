// Run with bun scripts/pack-buddha.ts [path to Club's public directory].
import { resolve } from 'node:path'

const source = resolve(process.argv[2] ?? resolve(import.meta.dir, '../../club/public'))
const target = resolve(import.meta.dir, '../src/assets')
const model = await Bun.file(resolve(source, 'packed/buddha.json')).json()
const [mesh] = model.meshes
const { vertices: points, normals, faces, texturecoords: [uv] } = mesh
const count = points.length / 3
if (model.meshes.length !== 1 || count > 65536 || normals.length !== points.length || uv.length !== count * 2
  || faces.some((face: number[]) => face.length !== 3)) throw new Error('Unexpected Buddha mesh layout')

// Club's static loader centres the footprint and converts Z-up to Y-up.
// Bake that once, at unit height. Each vertex is eight normalized shorts.
const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity]
for (let i = 0; i < points.length; i++) {
  const axis = i % 3
  min[axis] = Math.min(min[axis], points[i])
  max[axis] = Math.max(max[axis], points[i])
}
const cx = (min[0] + max[0]) / 2, cy = (min[1] + max[1]) / 2, h = max[2] - min[2]
const vertices: number[] = []
for (let i = 0; i < count; i++) {
  const p = i * 3, t = i * 2
  const values = [
    (points[p] - cx) / h, (points[p + 2] - min[2]) / h, (cy - points[p + 1]) / h,
    normals[p], normals[p + 2], -normals[p + 1],
    uv[t], 1 - uv[t + 1]
  ]
  for (const value of values) {
    if (!(Math.abs(value) <= 1)) throw new Error('Buddha attribute outside normalized range')
    vertices.push(Math.round(value * 32767))
  }
}

const json = JSON.stringify({ vertices, indices: faces.flat() })
const gzip = Bun.gzipSync(new TextEncoder().encode(json), { level: 9 })
await Bun.write(resolve(target, 'buddha.json.gz'), gzip)
await Bun.write(resolve(target, 'buddha.webp'), Bun.file(resolve(source, 'buddha.webp')))
console.log(`${count} vertices, ${faces.length} triangles, ${gzip.byteLength} bytes gzipped`)
