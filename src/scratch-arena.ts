type ScratchArray =
  | Uint8Array<ArrayBuffer>
  | Int16Array<ArrayBuffer>
  | Uint16Array<ArrayBuffer>
  | Int32Array<ArrayBuffer>
  | Uint32Array<ArrayBuffer>
  | Float32Array<ArrayBuffer>
  | Float64Array<ArrayBuffer>
  | unknown[]

const scratchGraceMs = 30_000

// Scratch arrays stay with their owner. Callers must release them after the last
// read, and clear the active prefix when the algorithm requires zeroed storage.
export class ScratchArena<T extends ScratchArray> {
  private readonly free: T[] = []
  private readonly expiries: number[] = []
  private readonly bytesPerElement: number
  private retainedBytes = 0
  private expiryTimer: ReturnType<typeof setTimeout> | undefined

  constructor(
    private readonly ArrayType: { new(length: number): T; readonly BYTES_PER_ELEMENT?: number },
    private readonly maxBytes: number
  ) {
    // Budget one native word per ordinary array slot.
    this.bytesPerElement = ArrayType.BYTES_PER_ELEMENT ?? 8
  }

  acquire(length: number): T {
    // Integer bit math for the usual sizes; NaN and huge requests keep the float path.
    const whole = Math.ceil(length)
    const capacity = whole <= 1 ? 1 : whole <= 0x40000000 ? 2 ** (32 - Math.clz32(whole - 1)) : 2 ** Math.ceil(Math.log2(Math.max(1, length)))
    const free = this.free
    const expiries = this.expiries
    for (let i = free.length - 1; i >= 0; i--) {
      const array = free[i]
      if (array.length !== capacity) continue
      const expiresAt = expiries[i]
      // Preserve release order so the timer can expire the oldest buffers first.
      if (i < free.length - 1) {
        free.copyWithin(i, i + 1)
        expiries.copyWithin(i, i + 1)
      }
      free.pop()
      expiries.pop()
      this.retainedBytes -= capacity * this.bytesPerElement
      if (expiresAt > performance.now()) return array
      break
    }
    return new this.ArrayType(capacity)
  }

  release(array: T) {
    const bytesPerElement = this.bytesPerElement
    const length = array.length
    const bytes = length * bytesPerElement
    const remaining = this.maxBytes - bytes
    if (remaining < 0) return
    const free = this.free
    while (free.length && (free.length >= 8 || this.retainedBytes > remaining)) {
      this.discardOldest()
    }
    if (Array.isArray(array)) array.fill(undefined)
    const now = performance.now()
    free.push(array)
    this.expiries.push(now + scratchGraceMs)
    this.retainedBytes += bytes
    this.scheduleExpiry(now)
  }

  private discardOldest() {
    const oldest = this.free.shift()
    if (!oldest) return
    this.retainedBytes -= oldest.length * this.bytesPerElement
    this.expiries.shift()
  }

  private scheduleExpiry(now: number) {
    if (this.expiryTimer !== undefined || !this.free.length) return
    this.expiryTimer = setTimeout(() => {
      this.expiryTimer = undefined
      const now = performance.now()
      while (this.free.length && this.expiries[0] <= now) this.discardOldest()
      this.scheduleExpiry(now)
    }, Math.ceil(this.expiries[0] - now))
  }
}
