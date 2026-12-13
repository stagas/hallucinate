import { ScratchArena } from './scratch-arena.ts'

const shortIndexTables = new ScratchArena(Uint16Array, 1024 * 1024)
const wideIndexTables = new ScratchArena(Uint32Array, 4 * 1024 * 1024)

// Index identical GPU inputs while retaining the original triangle order.
export function indexVertexStream(data: Float32Array, stride: number, indices: Uint16Array | Uint32Array, fields?: readonly number[]) {
  const bits = new Uint32Array(data.buffer, data.byteOffset, data.length)
  const size = 2 ** Math.ceil(Math.log2(Math.max(2, indices.length * 2)))
  // Slots store the source index plus one, reserving zero for an empty slot.
  const table = indices.length <= 0xffff ? shortIndexTables.acquire(size) : wideIndexTables.acquire(size)
  try {
    table.fill(0)
    const mask = size - 1
    const width = fields?.length ?? stride
    for (let index = 0; index < indices.length; index++) {
      const offset = index * stride
      let hash = 2166136261
      for (let field = 0; field < width; field++) {
        hash = Math.imul(hash ^ bits[offset + (fields?.[field] ?? field)], 16777619)
      }
      // Float bits often share low bits, so mix the upper bits before indexing the table.
      let slot = (hash ^ (hash >>> 16)) & mask
      while (table[slot]) {
        const candidate = (table[slot] - 1) * stride
        let field = 0
        for (; field < width; field++) {
          const component = fields?.[field] ?? field
          if (bits[offset + component] !== bits[candidate + component]) break
        }
        if (field === width) break
        slot = (slot + 1) & mask
      }
      if (!table[slot]) table[slot] = index + 1
      indices[index] = table[slot] - 1
    }
  } finally {
    if (table instanceof Uint16Array) shortIndexTables.release(table)
    else wideIndexTables.release(table)
  }
}

// The first stream names the first occurrence of each vertex, so it can be compacted in place.
// Later streams may reuse additional vertices but must reference entries in the first stream.
export function compactIndexedVertices(data: Float32Array, stride: number, indices: Uint16Array | Uint32Array, firstCount: number) {
  const words = new Uint32Array(data.buffer, data.byteOffset, data.length)
  let unique = 0
  for (let index = 0; index < firstCount; index++) {
    const source = indices[index]
    if (source === index) {
      const from = source * stride
      const to = unique * stride
      // These records do not overlap. Copy their words to preserve packed float bits.
      if (to !== from) {
        for (let component = 0; component < stride; component++) words[to + component] = words[from + component]
      }
      indices[index] = unique++
    } else {
      // The first occurrence always precedes its duplicates and already stores the compact index.
      indices[index] = indices[source]
    }
  }
  for (let index = firstCount; index < indices.length; index++) indices[index] = indices[indices[index]]
  return data.subarray(0, unique * stride)
}
