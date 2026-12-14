import type { CharacterBoxGeometry, Target, Vec3 } from './types.ts'

export function createSceneContext(
  canvas: HTMLCanvasElement,
  { capture = false, reuse = false, antialias = capture }: { capture?: boolean; reuse?: boolean; antialias?: boolean } = {}
) {
  // A hot restart reuses the live canvas and its existing drawing buffer.
  if (!reuse) {
    canvas.width = 1
    canvas.height = 1
  }
  const options: WebGLContextAttributes = {
    alpha: true, // Club screens composite video behind the scene.
    depth: true,
    stencil: false,
    antialias,
    preserveDrawingBuffer: capture,
    powerPreference: 'default'
  }
  let status = ''
  let attempt = 0
  const details = {
    canvas: canvas.id || 'offscreen preview',
    size: [canvas.width, canvas.height],
    layout: [canvas.clientWidth, canvas.clientHeight],
    pixelRatio: devicePixelRatio,
    visibility: document.visibilityState,
    capture,
    reuse
  }
  const creationError = (event: Event) => {
    status = (event as WebGLContextEvent).statusMessage
    console.error(
      `[webgl] Browser rejected WebGL2 attempt ${attempt} at ${canvas.width}×${canvas.height}: ${status || 'no reason reported'}`,
      { ...details, attempt, status }
    )
  }
  function request(attributes: WebGLContextAttributes) {
    attempt++
    const started = performance.now()
    console.info('[webgl] Requesting WebGL2 context', { ...details, attempt, attributes })
    const gl = canvas.getContext('webgl2', attributes)
    const result = { ...details, attempt, elapsedMs: performance.now() - started, status }
    if (gl) console.info('[webgl] WebGL2 context returned', { ...result, lost: gl.isContextLost() })
    else console.error('[webgl] WebGL2 context request returned null', result)
    return gl
  }

  canvas.addEventListener('webglcontextcreationerror', creationError)
  try {
    const gl = request(options) ?? (antialias && request({ ...options, antialias: false }))
    if (!gl) throw new Error(`Could not create a WebGL2 context at ${canvas.width}×${canvas.height}${status ? `: ${status}` : ''}`)
    return gl
  } finally {
    canvas.removeEventListener('webglcontextcreationerror', creationError)
  }
}

export const cityGeometryUploadBytes = 4 * 1024 * 1024
export const startupGeometryUploadBytes = 2 * 1024 * 1024
export const nextAnimationFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
let gpuFrame: Promise<void> | undefined

function nextGpuFrame() {
  return gpuFrame ??= nextAnimationFrame().then(() => {
    gpuFrame = undefined
  })
}

const recentGpuJobs = new WeakMap<WebGL2RenderingContext, { label: string; priority: number; started: number; submitted?: number }[]>()
const pendingGpuJobs = new WeakMap<WebGL2RenderingContext, number>()

type StartupUploads = { total: number; submitted: number; jobs: number; deadline: number; nextFrame?: Promise<void> }
const startupUploads = new WeakMap<WebGL2RenderingContext, StartupUploads>()

export function beginStartupUploads(gl: WebGL2RenderingContext, signal: AbortSignal) {
  const bytes: StartupUploads = { total: 0, submitted: 0, jobs: 0, deadline: 0 }
  startupUploads.set(gl, bytes)
  const finish = () => {
    if (startupUploads.get(gl) === bytes) startupUploads.delete(gl)
    signal.removeEventListener('abort', finish)
  }
  signal.addEventListener('abort', finish, { once: true })
  return { bytes, finish }
}

// Reserve the whole payload before its asynchronous preparation or chunk submissions.
export function trackStartupUpload<T>(gl: WebGL2RenderingContext, size: number, job: Promise<T>) {
  const bytes = startupUploads.get(gl)
  if (!bytes || !size) return job
  bytes.total += size
  return job.then(result => {
    bytes.submitted += size
    return result
  }, error => {
    bytes.total -= size
    throw error
  })
}

export function gpuUploadDiagnostics(gl: WebGL2RenderingContext) {
  return { pending: pendingGpuJobs.get(gl) ?? 0, recent: recentGpuJobs.get(gl) ?? [] }
}

export async function scheduleGpuUpload<T>(
  gl: WebGL2RenderingContext,
  signal: AbortSignal,
  upload: () => T | Promise<T>,
  priority = 3,
  label?: string,
  paceStartup = true
) {
  signal.throwIfAborted()
  const caller = import.meta.env.DEV && !label
    ? new Error().stack?.split('\n').find(line => line.includes('/src/') && !line.includes('/src/webgl.ts'))?.trim()
    : undefined
  pendingGpuJobs.set(gl, (pendingGpuJobs.get(gl) ?? 0) + 1)
  try {
    await Promise.resolve()
    const startup = paceStartup ? startupUploads.get(gl) : undefined
    if (startup) {
      // Check and reserve in the same continuation, including when many worker
      // replies or shader sources become ready during the same frame.
      while (startup.nextFrame && (startup.jobs >= 4 || performance.now() >= startup.deadline)) {
        await startup.nextFrame
        signal.throwIfAborted()
      }
      if (!startup.nextFrame) {
        startup.deadline = performance.now() + 4
        startup.nextFrame = nextGpuFrame().then(() => {
          startup.jobs = 0
          startup.nextFrame = undefined
        })
      }
      startup.jobs++
    }
    signal.throwIfAborted()
    if (gl.isContextLost()) throw new Error('WebGL context lost before GPU upload')
    const recent = recentGpuJobs.get(gl) ?? []
    recentGpuJobs.set(gl, recent)
    const job: (typeof recent)[number] = { label: label ?? caller ?? 'GPU upload', priority, started: performance.now() }
    recent.push(job)
    if (recent.length > 12) recent.shift()
    const result = await upload()
    job.submitted = performance.now()
    return result
  } finally {
    pendingGpuJobs.set(gl, (pendingGpuJobs.get(gl) ?? 1) - 1)
  }
}

// Cells, skyline and horizon can all become ready together. Reserve their
// transfers against one frame allowance while preserving startup pacing.
const geometryUploads = new WeakMap<WebGL2RenderingContext, { bytes: number; jobs: number; next: Promise<void> }>()

export async function scheduleGeometryUpload(
  gl: WebGL2RenderingContext,
  signal: AbortSignal,
  bytes: number,
  upload: () => void,
  priority: number,
  label: string
) {
  signal.throwIfAborted()
  if (!startupUploads.has(gl)) {
    let frame = geometryUploads.get(gl)
    while (frame && (frame.jobs >= 8 || frame.bytes + bytes > cityGeometryUploadBytes)) {
      await frame.next
      signal.throwIfAborted()
      frame = geometryUploads.get(gl)
    }
    if (!frame) {
      frame = {
        bytes: 0,
        jobs: 0,
        next: nextGpuFrame().then(() => {
          geometryUploads.delete(gl)
        })
      }
      geometryUploads.set(gl, frame)
    }
    frame.bytes += bytes
    frame.jobs++
  }
  return scheduleGpuUpload(gl, signal, upload, priority, label)
}

export function uploadStaticBuffer(
  gl: WebGL2RenderingContext,
  signal: AbortSignal,
  buffer: WebGLBuffer,
  data: Uint8Array | Float32Array | Uint16Array | Uint32Array,
  priority: number,
  uploadBytes: number,
  label = 'static buffer'
) {
  uploadBytes = Math.min(uploadBytes, startupUploads.has(gl) ? startupGeometryUploadBytes : cityGeometryUploadBytes)
  return trackStartupUpload(gl, data.byteLength, submit())

  async function submit() {
    await scheduleGeometryUpload(
      gl,
      signal,
      data.byteLength <= uploadBytes ? data.byteLength : 0,
      () => {
        gl.bindBuffer(gl.COPY_WRITE_BUFFER, buffer)
        if (data.byteLength <= uploadBytes) gl.bufferData(gl.COPY_WRITE_BUFFER, data, gl.STATIC_DRAW)
        else gl.bufferData(gl.COPY_WRITE_BUFFER, data.byteLength, gl.STATIC_DRAW)
        gl.bindBuffer(gl.COPY_WRITE_BUFFER, null)
      },
      priority,
      `${label}: allocate ${data.byteLength} bytes`
    )
    if (data.byteLength <= uploadBytes) return
    const elements = Math.floor(uploadBytes / data.BYTES_PER_ELEMENT)
    for (let offset = 0; offset < data.length; offset += elements) {
      const length = Math.min(elements, data.length - offset)
      await scheduleGeometryUpload(
        gl,
        signal,
        length * data.BYTES_PER_ELEMENT,
        () => {
          gl.bindBuffer(gl.COPY_WRITE_BUFFER, buffer)
          gl.bufferSubData(gl.COPY_WRITE_BUFFER, offset * data.BYTES_PER_ELEMENT, data, offset, length)
          gl.bindBuffer(gl.COPY_WRITE_BUFFER, null)
        },
        priority,
        `${label}: chunk at byte ${offset * data.BYTES_PER_ELEMENT}`
      )
    }
  }
}

export async function waitForGpu(gl: WebGL2RenderingContext, signal?: AbortSignal) {
  signal?.throwIfAborted()
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
  if (!fence) throw new Error('Failed to fence WebGL commands')
  gl.flush()
  try {
    while (true) {
      signal?.throwIfAborted()
      const status = gl.clientWaitSync(fence, 0, 0)
      if (status === gl.WAIT_FAILED) throw new Error('Failed to wait for WebGL commands')
      if (status !== gl.TIMEOUT_EXPIRED) return
      await nextAnimationFrame()
    }
  } finally {
    gl.deleteSync(fence)
  }
}

type TextureOptions = {
  internalFormat?: GLenum
  format?: GLenum
  wrapS?: GLenum
  anisotropy?: { parameter: GLenum; value: number }
  priority?: number
}

type TextureImage = ImageBitmap | { width: number; height: number; pixels: Uint8Array; uploadBytes?: number }

export function uploadImageTexture(gl: WebGL2RenderingContext, signal: AbortSignal, image: TextureImage, options: TextureOptions = {}) {
  const channels = options.format === gl.RED ? 1 : options.format === gl.RG ? 2 : options.format === gl.RGB ? 3 : 4
  const bytes = 'pixels' in image ? image.pixels.byteLength : image.width * image.height * channels
  return trackStartupUpload(gl, bytes, submitImageTexture(gl, signal, image, options))
}

async function submitImageTexture(
  gl: WebGL2RenderingContext,
  signal: AbortSignal,
  image: TextureImage,
  { internalFormat = gl.RGBA8, format = gl.RGBA, wrapS = gl.CLAMP_TO_EDGE, anisotropy, priority }: TextureOptions = {}
) {
  const label = `texture ${image.width}×${image.height}`
  const target = gl.TEXTURE_2D
  const uploadBytes = 'pixels' in image ? image.uploadBytes : undefined
  function upload(texture: WebGLTexture, write: () => void) {
    // Keep the render texture bindings intact without a driver query.
    gl.activeTexture(gl.TEXTURE31)
    gl.bindTexture(target, texture)
    try {
      write()
    } finally {
      gl.bindTexture(target, null)
      gl.activeTexture(gl.TEXTURE0)
    }
  }
  const texture = await scheduleGpuUpload(
    gl,
    signal,
    () => {
      const texture = gl.createTexture()
      if (!texture) throw new Error('Failed to allocate image texture')
      try {
        upload(texture, () => {
          if (image instanceof ImageBitmap) gl.texImage2D(target, 0, internalFormat, format, gl.UNSIGNED_BYTE, image)
          else gl.texImage2D(target, 0, internalFormat, image.width, image.height, 0, format, gl.UNSIGNED_BYTE, uploadBytes ? null : image.pixels)
          gl.texParameteri(target, gl.TEXTURE_WRAP_S, wrapS)
          gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
          gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
          if (anisotropy) gl.texParameterf(target, anisotropy.parameter, anisotropy.value)
          if (!uploadBytes) gl.generateMipmap(target)
        })
        return texture
      } catch (error) {
        gl.deleteTexture(texture)
        throw error
      }
    },
    priority,
    `${label}: allocate and upload base level`
  )
  try {
    if (uploadBytes && 'pixels' in image) {
      const { width, height, pixels } = image
      const stride = pixels.byteLength / height
      const rows = Math.max(1, Math.floor(uploadBytes / stride))
      for (let row = 0; row < height; row += rows) {
        await scheduleGpuUpload(
          gl,
          signal,
          () => upload(texture, () => {
            gl.texSubImage2D(target, 0, 0, row, width, Math.min(rows, height - row), format, gl.UNSIGNED_BYTE, pixels, row * stride)
            if (row + rows >= height) gl.generateMipmap(target)
          }),
          priority,
          `${label}: upload rows from ${row}`
        )
      }
    }
    signal.throwIfAborted()
  } catch (error) {
    gl.deleteTexture(texture)
    throw error
  }
  return texture
}

export function createCharacterBoxGeometry(): CharacterBoxGeometry {
  const vertices: number[] = []
  const add = (a: Vec3, b: Vec3, c: Vec3, d: Vec3, top: number, bottom: number) => {
    for (const point of [a, b, c, a, c, d]) {
      vertices.push(...point, point[2] === 0 ? top : bottom)
    }
  }
  const a0: Vec3 = [-1, -1, 0]
  const a1: Vec3 = [1, -1, 0]
  const a2: Vec3 = [1, 1, 0]
  const a3: Vec3 = [-1, 1, 0]
  const b0: Vec3 = [-1, -1, 1]
  const b1: Vec3 = [1, -1, 1]
  const b2: Vec3 = [1, 1, 1]
  const b3: Vec3 = [-1, 1, 1]

  add(a0, a1, b1, b0, 0.92, 0.76)
  add(a1, a2, b2, b1, 1.08, 0.91)
  add(a2, a3, b3, b2, 1.02, 0.83)
  add(a3, a0, b0, b3, 0.86, 0.72)
  add(a3, a2, a1, a0, 1.10, 1.10)
  add(b0, b1, b2, b3, 0.70, 0.70)

  return { data: new Float32Array(vertices), count: vertices.length / 4 }
}

type ProgramLink = { program: WebGLProgram; vertexShader: WebGLShader; fragmentShader: WebGLShader; label: string }
type SamplerUnits = Readonly<Record<string, number>>
export type ProgramLoad = (vertex: string, fragment: string, priority?: number, label?: string, samplers?: SamplerUnits) => Promise<WebGLProgram>

const programUniforms = new WeakMap<WebGLProgram, Map<string, WebGLUniformLocation | null>>()

export function programUniformLocation(gl: WebGL2RenderingContext, program: WebGLProgram, name: string) {
  const locations = programUniforms.get(program)
  if (!locations) return gl.getUniformLocation(program, name)
  const cached = locations.get(name)
  if (cached !== undefined) return cached
  // Whole-array uploads use element zero. Preserve native lookup if a caller
  // addresses another element by name.
  if (!/\[[1-9]\d*\]/.test(name)) return null
  const location = gl.getUniformLocation(program, name)
  locations.set(name, location)
  return location
}

function prepareProgramUniforms(gl: WebGL2RenderingContext, program: WebGLProgram, samplers?: SamplerUnits) {
  const locations = new Map<string, WebGLUniformLocation | null>()
  const count: number = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS)
  for (let index = 0; index < count; index++) {
    const uniform = gl.getActiveUniform(program, index)
    if (!uniform) continue
    const { name, size } = uniform
    const location = gl.getUniformLocation(program, name)
    locations.set(name, location)
    if (name.endsWith('[0]')) locations.set(name.slice(0, -3), location)
    else if (size > 1 && !name.includes('[')) locations.set(`${name}[0]`, location)
  }
  programUniforms.set(program, locations)
  if (!samplers || !Object.keys(samplers).length) return
  const previous = gl.getParameter(gl.CURRENT_PROGRAM) as WebGLProgram | null
  gl.useProgram(program)
  try {
    for (const [name, unit] of Object.entries(samplers)) gl.uniform1i(locations.get(name) ?? null, unit)
  } finally {
    gl.useProgram(previous)
  }
}

function linkProgram(context: WebGL2RenderingContext, vertex: WebGLShader, fragment: WebGLShader) {
  const program = context.createProgram()
  if (!program) throw new Error('Failed to create WebGL program')
  try {
    context.attachShader(program, vertex)
    context.attachShader(program, fragment)
    context.linkProgram(program)
    return program
  } catch (error) {
    context.deleteProgram(program)
    throw error
  }
}

function compileShader(context: WebGL2RenderingContext, type: number, source: string) {
  const shader = context.createShader(type)

  if (!shader) {
    throw new Error('Failed to create WebGL shader')
  }

  try {
    context.shaderSource(shader, source)
    context.compileShader(shader)
    return shader
  } catch (error) {
    context.deleteShader(shader)
    throw error
  }
}

function validateProgram(gl: WebGL2RenderingContext, program: WebGLProgram) {
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const logs = gl.getAttachedShaders(program)?.map(shader => gl.getShaderInfoLog(shader)).filter(Boolean) ?? []
    throw new Error([gl.getProgramInfoLog(program), ...logs].filter(Boolean).join('\n') || 'Failed to link WebGL program')
  }
}

const parallelShaderCompile = new WeakMap<WebGL2RenderingContext, KHR_parallel_shader_compile | null>()
let programPoll: Promise<void> | undefined

function parallelShaderExtension(gl: WebGL2RenderingContext) {
  let parallel = parallelShaderCompile.get(gl)
  if (parallel === undefined) {
    parallel = gl.getExtension('KHR_parallel_shader_compile')
    parallelShaderCompile.set(gl, parallel)
  }
  return parallel
}

const nextProgramTask = () => new Promise<void>(resolve => setTimeout(resolve, 0))

async function waitForProgramCompletion(
  gl: WebGL2RenderingContext,
  { program }: ProgramLink,
  parallel: KHR_parallel_shader_compile | null,
  signal: AbortSignal
) {
  for (;;) {
    signal.throwIfAborted()
    if (gl.isContextLost()) throw new Error('WebGL context lost during program linking')
    if (!parallel || gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) return
    await (programPoll ??= new Promise<void>(resolve => setTimeout(resolve, 16)).then(() => {
      programPoll = undefined
    }))
  }
}

export function createProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
  const key = programKey(vertex, fragment)
  const resident = linkedPrograms.get(gl)?.get(key)
  if (resident) return resident
  const link = compileProgram(gl, vertex, fragment, 'shader program')
  const { program } = link
  try {
    validateProgram(gl, program)
    prepareProgramUniforms(gl, program)
    releaseProgramShaders(gl, link)
    const cache = linkedPrograms.get(gl) ?? new Map<string, WebGLProgram>()
    cache.set(key, program)
    linkedPrograms.set(gl, cache)
    return program
  } catch (error) {
    gl.deleteProgram(program)
    throw error
  }
}

const linkedPrograms = new WeakMap<WebGL2RenderingContext, Map<string, WebGLProgram>>()
type PendingLink = { signal: AbortSignal; program: Promise<WebGLProgram> }
const pendingLinks = new WeakMap<WebGL2RenderingContext, Map<string, PendingLink>>()
type LinkQueue = { active: number; waiting: (() => void)[] }
const linkQueues = new WeakMap<WebGL2RenderingContext, LinkQueue>()

async function withProgramLinkSlot<T>(gl: WebGL2RenderingContext, limit: number, work: () => Promise<T>) {
  const queue: LinkQueue = linkQueues.get(gl) ?? { active: 0, waiting: [] }
  linkQueues.set(gl, queue)
  if (queue.active < limit) queue.active++
  else await new Promise<void>(resolve => queue.waiting.push(resolve))
  try {
    return await work()
  } finally {
    const next = queue.waiting.shift()
    if (next) next()
    else queue.active--
  }
}

const programKey = (vertex: string, fragment: string) => vertex.length + ':' + vertex + fragment

function compileProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string, label: string): ProgramLink {
  const vertexShader = compileShader(gl, gl.VERTEX_SHADER, vertex)
  let fragmentShader: WebGLShader | undefined
  try {
    fragmentShader = compileShader(gl, gl.FRAGMENT_SHADER, fragment)
    const program = linkProgram(gl, vertexShader, fragmentShader)
    return { program, vertexShader, fragmentShader, label }
  } finally {
    gl.deleteShader(vertexShader)
    if (fragmentShader) gl.deleteShader(fragmentShader)
  }
}

function releaseProgramShaders(gl: WebGL2RenderingContext, { program, vertexShader, fragmentShader }: ProgramLink) {
  gl.detachShader(program, vertexShader)
  gl.detachShader(program, fragmentShader)
}

function shaderError(label: string, error: unknown) {
  const detail = error instanceof Error ? error.message : String(error)
  return new Error(`${label}: ${detail}`, { cause: error })
}

export type StartupShaderTiming = { program: string; totalMs: number; status: 'ready' | 'failed' | 'aborted' }

// The submit callback collects program handles. They become usable when the full batch resolves.
export async function linkStartupPrograms<T>(
  gl: WebGL2RenderingContext,
  lifetime: AbortSignal,
  submit: (load: ProgramLoad) => Promise<T>,
  onStatus?: (status: string) => void,
  onTiming?: (timing: StartupShaderTiming) => void
) {
  lifetime.throwIfAborted()
  const controller = new AbortController()
  const signal = AbortSignal.any([lifetime, controller.signal])
  const parallel = parallelShaderExtension(gl)
  const vertexShaders = new Map<string, WebGLShader>()
  const links: { link: ProgramLink; priority: number; samplers?: SamplerUnits; timing: StartupShaderTiming; started: number }[] = []
  const cache = linkedPrograms.get(gl) ?? new Map<string, WebGLProgram>()
  const submissions = new Map<string, Promise<WebGLProgram>>()
  const { port1, port2 } = new MessageChannel()
  let queue = Promise.resolve()

  function schedule<T>(label: string, priority: number, work: () => T) {
    const job = queue.then(async () => {
      signal.throwIfAborted()
      onStatus?.(label)
      // Some drivers do work in compileShader or linkProgram itself. Give
      // each submission its own task, even when animation frames are paused.
      await new Promise<void>(resolve => {
        port1.onmessage = () => resolve()
        port2.postMessage(null)
      })
      return scheduleGpuUpload(gl, signal, work, priority, label, false)
    })
    queue = job.then(() => {}, () => {})
    return job
  }

  function startupVertexShader(source: string) {
    const cached = vertexShaders.get(source)
    if (cached) return cached
    const shader = compileShader(gl, gl.VERTEX_SHADER, source)
    vertexShaders.set(source, shader)
    return shader
  }

  const load: ProgramLoad = async (vertex, fragment, priority = 1, label = 'shader program', samplers) => {
    signal.throwIfAborted()
    const key = programKey(vertex, fragment)
    const resident = cache.get(key)
    if (resident) return resident
    try {
      let pending = submissions.get(key)
      if (!pending) {
        pending = schedule(`Compiling and linking ${label}`, priority, () => {
          const started = performance.now()
          let fragmentShader: WebGLShader | undefined
          try {
            const vertexShader = startupVertexShader(vertex)
            fragmentShader = compileShader(gl, gl.FRAGMENT_SHADER, fragment)
            const program = linkProgram(gl, vertexShader, fragmentShader)
            const link = { program, vertexShader, fragmentShader, label }
            links.push({ link, priority, samplers, started, timing: { program: label, totalMs: 0, status: 'aborted' } })
            return program
          } catch (error) {
            if (fragmentShader) gl.deleteShader(fragmentShader)
            onTiming?.({ program: label, totalMs: performance.now() - started, status: 'failed' })
            throw error
          }
        })
        submissions.set(key, pending)
      }
      return await pending
    } catch (error) {
      signal.throwIfAborted()
      throw shaderError(label, error)
    }
  }
  try {
    const result = await submit(load)
    const programs = await Promise.all([...submissions].map(async ([key, pending]) => ({ key, program: await pending })))
    signal.throwIfAborted()
    if (links.length) {
      // Dispatch the full set before any link-status or uniform query can block the driver.
      onStatus?.(parallel ? 'Waiting for shader links' : 'Checking shader links')
      gl.flush()
      if (parallel) {
        await Promise.all(links.map(async ({ link, timing }) => {
          try {
            await waitForProgramCompletion(gl, link, parallel, signal)
          } catch (error) {
            if (!signal.aborted || gl.isContextLost()) timing.status = 'failed'
            signal.throwIfAborted()
            throw shaderError(link.label, error)
          }
        }))
      } else {
        await nextProgramTask()
      }
      for (const { link, priority, samplers, timing, started } of links) {
        try {
          await schedule(`Preparing uniforms for ${link.label}`, priority, () => {
            validateProgram(gl, link.program)
            prepareProgramUniforms(gl, link.program, samplers)
            if (gl.isContextLost()) throw new Error('WebGL context lost while preparing program uniforms')
            releaseProgramShaders(gl, link)
          })
          timing.status = 'ready'
          timing.totalMs = performance.now() - started
        } catch (error) {
          if (!signal.aborted || gl.isContextLost()) timing.status = 'failed'
          signal.throwIfAborted()
          throw shaderError(link.label, error)
        }
      }
    }
    signal.throwIfAborted()
    // Publish the linked programs together before callers look up uniforms.
    for (const { key, program } of programs) cache.set(key, program)
    linkedPrograms.set(gl, cache)
    return result
  } catch (error) {
    controller.abort()
    await Promise.allSettled(submissions.values())
    await queue
    for (const { link } of links) gl.deleteProgram(link.program)
    throw error
  } finally {
    port1.close()
    port2.close()
    for (const { link, timing, started } of links) {
      gl.deleteShader(link.fragmentShader)
      if (timing.status !== 'ready') timing.totalMs = performance.now() - started
      onTiming?.(timing)
    }
    for (const shader of vertexShaders.values()) gl.deleteShader(shader)
  }
}

export function createProgramLoader(gl: WebGL2RenderingContext, lifetime?: AbortSignal) {
  const controller = new AbortController()
  const signal = lifetime ? AbortSignal.any([lifetime, controller.signal]) : controller.signal

  async function link(vertex: string, fragment: string, priority: number, label: string, samplers?: SamplerUnits) {
    const parallel = parallelShaderExtension(gl)
    // Without a completion query LINK_STATUS can block on earlier submissions.
    const limit = parallel ? 3 : 1
    return withProgramLinkSlot(gl, limit, async () => {
      signal.throwIfAborted()
      return submitAndValidate(vertex, fragment, priority, label, parallel, samplers)
    })
  }

  async function submitAndValidate(
    vertex: string,
    fragment: string,
    priority: number,
    label: string,
    parallel: KHR_parallel_shader_compile | null,
    samplers?: SamplerUnits
  ) {
    const link = await scheduleGpuUpload(
      gl,
      signal,
      () => compileProgram(gl, vertex, fragment, label),
      priority,
      `${label}: compile and link shader program`
    )
    const { program } = link
    try {
      if (!parallel) await nextProgramTask()
      await waitForProgramCompletion(gl, link, parallel, signal)
      validateProgram(gl, program)
      prepareProgramUniforms(gl, program, samplers)
      releaseProgramShaders(gl, link)
    } catch (error) {
      gl.deleteProgram(program)
      throw error
    }
    if (import.meta.env.DEV) console.info(`[webgl] Linked ${label}`, { parallel: !!parallel })
    return program
  }

  return {
    signal,
    async load(vertex: string, fragment: string, priority = 1, label = 'shader program', samplers?: SamplerUnits) {
      const key = programKey(vertex, fragment)
      const cache = linkedPrograms.get(gl) ?? new Map<string, WebGLProgram>()
      linkedPrograms.set(gl, cache)
      const pending = pendingLinks.get(gl) ?? new Map<string, PendingLink>()
      pendingLinks.set(gl, pending)
      try {
        while (true) {
          signal.throwIfAborted()
          const existing = cache.get(key)
          if (existing) return existing
          const shared = pending.get(key)
          if (shared && !shared.signal.aborted) {
            try {
              const program = await shared.program
              signal.throwIfAborted()
              return program
            } catch (error) {
              if (!shared.signal.aborted) throw error
              continue
            }
          }
          const entry = { signal, program: link(vertex, fragment, priority, label, samplers) }
          pending.set(key, entry)
          try {
            const program = await entry.program
            cache.set(key, program)
            return program
          } finally {
            if (pending.get(key) === entry) pending.delete(key)
          }
        }
      } catch (error) {
        signal.throwIfAborted()
        throw shaderError(label, error)
      }
    },
    close() {
      controller.abort()
    }
  }
}

export function createDeferredRenderer<T extends { close(): void }>(
  gl: WebGL2RenderingContext,
  sources: () => Promise<[string, string]>,
  setup: (program: WebGLProgram) => T,
  label = 'Deferred renderer'
) {
  const programs = createProgramLoader(gl)
  let renderer: T | undefined
  let ready: Promise<WebGLProgram> | undefined
  let lastUsed = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  // Reclaim the renderer's buffers and textures while its program stays resident.
  function expire() {
    const remaining = lastUsed + 5000 - performance.now()
    if (remaining > 0) timer = setTimeout(expire, remaining)
    else {
      timer = undefined
      renderer?.close()
      renderer = undefined
    }
  }

  return {
    get() {
      if (programs.signal.aborted) return
      lastUsed = performance.now()
      if (!timer) {
        timer = setTimeout(expire, 5000)
        ready ??= sources().then(([vertex, fragment]) => programs.load(vertex, fragment, 4, label))
        void ready.then(program => {
          if (!programs.signal.aborted && timer && !renderer) renderer = setup(program)
        }).catch(error => {
          ready = undefined
          if (!programs.signal.aborted) console.error(`[city] Could not initialize ${label}`, error)
        })
      }
      return renderer
    },
    close() {
      programs.close()
      clearTimeout(timer)
      renderer?.close()
      renderer = undefined
    }
  }
}

export function createTarget(context: WebGL2RenderingContext, width: number, height: number, sampleDepth = false): Target {
  const frame = context.createFramebuffer()
  const color = context.createTexture()
  const depth = sampleDepth ? null : context.createRenderbuffer()
  const depthTexture = sampleDepth ? context.createTexture() : null

  if (!frame || !color || !(depth || depthTexture)) {
    context.deleteFramebuffer(frame)
    context.deleteTexture(color)
    context.deleteRenderbuffer(depth)
    context.deleteTexture(depthTexture)
    throw new Error('Failed to create render target')
  }

  for (const texture of depthTexture ? [color, depthTexture] : [color]) {
    context.bindTexture(context.TEXTURE_2D, texture)
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MIN_FILTER, context.NEAREST)
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MAG_FILTER, context.NEAREST)
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_S, context.CLAMP_TO_EDGE)
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_T, context.CLAMP_TO_EDGE)
  }

  context.bindFramebuffer(context.FRAMEBUFFER, frame)
  context.framebufferTexture2D(context.FRAMEBUFFER, context.COLOR_ATTACHMENT0, context.TEXTURE_2D, color, 0)
  if (depthTexture) context.framebufferTexture2D(context.FRAMEBUFFER, context.DEPTH_ATTACHMENT, context.TEXTURE_2D, depthTexture, 0)
  else {
    // WebGL requires a first bind before a new renderbuffer can be attached.
    context.bindRenderbuffer(context.RENDERBUFFER, depth)
    context.framebufferRenderbuffer(context.FRAMEBUFFER, context.DEPTH_ATTACHMENT, context.RENDERBUFFER, depth)
  }
  const target = { frame, color, depth, depthTexture, width: 0, height: 0 }
  try {
    resizeTarget(context, target, width, height)
    return target
  } catch (error) {
    deleteTarget(context, target)
    throw error
  } finally {
    context.bindFramebuffer(context.FRAMEBUFFER, null)
  }
}

export function resizeTarget(context: WebGL2RenderingContext, target: Target, width: number, height: number) {
  if (target.width === width && target.height === height) {
    return
  }

  context.bindTexture(context.TEXTURE_2D, target.color)
  context.texImage2D(context.TEXTURE_2D, 0, context.RGBA, width, height, 0, context.RGBA, context.UNSIGNED_BYTE, null)
  if (target.depthTexture) {
    context.bindTexture(context.TEXTURE_2D, target.depthTexture)
    context.texImage2D(context.TEXTURE_2D, 0, context.DEPTH_COMPONENT24, width, height, 0, context.DEPTH_COMPONENT, context.UNSIGNED_INT, null)
  } else {
    context.bindRenderbuffer(context.RENDERBUFFER, target.depth)
    context.renderbufferStorage(context.RENDERBUFFER, context.DEPTH_COMPONENT24, width, height)
  }
  context.bindFramebuffer(context.FRAMEBUFFER, target.frame)

  if (context.checkFramebufferStatus(context.FRAMEBUFFER) !== context.FRAMEBUFFER_COMPLETE) {
    throw new Error('Render target is incomplete')
  }
  target.width = width
  target.height = height
}

export function deleteTarget(context: WebGL2RenderingContext, target: Target) {
  context.deleteFramebuffer(target.frame)
  context.deleteTexture(target.color)
  context.deleteRenderbuffer(target.depth)
  context.deleteTexture(target.depthTexture)
}
