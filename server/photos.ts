import { Database } from 'bun:sqlite'
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { rm, writeFile } from 'node:fs/promises'
import { BlockList, isIP } from 'node:net'
import { join } from 'node:path'
import { maxPhotoBytes, maxPhotoPixels, type Photo, type PhotoChange, photoLimit, photoPageSize, validPhotoSize } from '../src/photo-protocol.ts'
import { cacheDirectory } from './local-paths.ts'
import { moderatePhoto } from './moderation.ts'

const directory = join(cacheDirectory, 'photos')
const hour = 3600_000
const keyPattern = /^[a-f0-9]{64}$/
const digest = (key: string) => createHash('sha256').update(key).digest('hex')
const filename = (id: string, thumb = false) => join(directory, id + (thumb ? '.thumb.webp' : '.webp'))
const fail = (status: number) => new Response(null, { status })
const json = (value: unknown) => Response.json(value, { headers: { 'Cache-Control': 'no-store' } })

// Cloudflare can route the WebSocket and HTTP upload through different edges.
// Keep in sync with https://www.cloudflare.com/ips-v4 and https://www.cloudflare.com/ips-v6.
const cloudflare = new BlockList()
for (const cidr of [
  '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18', '108.162.192.0/18',
  '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13',
  '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
  '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32', '2a06:98c0::/29', '2c0f:f248::/32'
]) {
  const [address, prefix] = cidr.split('/')
  cloudflare.addSubnet(address, Number(prefix), isIP(address) === 6 ? 'ipv6' : 'ipv4')
}

// Trust only the last hop supplied by local Caddy. A direct visitor can forge CF-Connecting-IP.
export function photoAddress(request: Request, remote: string) {
  if (remote !== '127.0.0.1' && remote !== '::1') return remote
  const last = request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim()
  if (!last || !isIP(last)) return remote
  const visitor = request.headers.get('cf-connecting-ip')
  if (visitor && isIP(visitor) && cloudflare.check(last, isIP(last) === 6 ? 'ipv6' : 'ipv4')) return visitor
  return last
}

type Ticket = { address: string; expires: number; admin: boolean; signal: AbortSignal }
type Limits = { attempts: number[]; posts: number[]; busy: boolean }
function prune(limits: Limits, now: number) {
  while (limits.posts.length && limits.posts[0] <= now - hour) limits.posts.shift()
  while (limits.attempts.length && limits.attempts[0] <= now - 60_000) limits.attempts.shift()
}

async function normalize(bytes: Uint8Array, format: string) {
  const input = new Bun.Image(bytes, { maxPixels: maxPhotoPixels })
  const info = await input.metadata()
  if (info.format !== format || !validPhotoSize(info.width, info.height)) return
  const full = await input.webp({ quality: 94 }).bytes()
  if (full.length > maxPhotoBytes) return
  const thumb = await new Bun.Image(full).resize(480, 480, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 83 }).bytes()
  return { full, thumb }
}

async function removeFiles(id: string) {
  await Promise.all([rm(filename(id), { force: true }), rm(filename(id, true), { force: true })])
}

export function openPhotos(notify: (change: PhotoChange) => void) {
  mkdirSync(directory, { recursive: true })
  const db = new Database(join(directory, 'gallery.sqlite'))
  db.exec(`CREATE TABLE IF NOT EXISTS photos (
    sequence INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, owner TEXT UNIQUE NOT NULL
  )`)
  const list = db.query<Photo, [number]>('SELECT sequence, id FROM photos WHERE sequence < ? ORDER BY sequence DESC LIMIT ' + photoPageSize)
  const byId = db.query<{ owner: string }, [string]>('SELECT owner FROM photos WHERE id = ?')
  const byOwner = db.query<Photo, [string]>('SELECT sequence, id FROM photos WHERE owner = ?')
  const tickets = new Map<string, Ticket>()
  const limits = new Map<string, Limits>()
  let active = 0

  setInterval(() => {
    const now = Date.now()
    for (const [key, ticket] of tickets) if (now >= ticket.expires || ticket.signal.aborted) tickets.delete(key)
    for (const [address, limit] of limits) {
      prune(limit, now)
      if (!limit.busy && !limit.posts.length && !limit.attempts.length) limits.delete(address)
    }
  }, 60_000).unref()

  function issue(address: string, signal: AbortSignal, admin: boolean) {
    // At most one outstanding capability per live connection.
    for (const [key, ticket] of tickets) if (ticket.signal === signal) tickets.delete(key)
    const key = randomBytes(32).toString('hex')
    tickets.set(key, { address, signal, admin, expires: Date.now() + 30_000 })
    return key
  }

  function consume(request: Request, address: string) {
    const key = request.headers.get('x-photo-ticket') ?? ''
    const ticket = tickets.get(key)
    if (!ticket || ticket.address !== address) return
    tickets.delete(key)
    if (ticket.expires > Date.now() && !ticket.signal.aborted) return ticket
  }

  async function publish(request: Request, address: string, owner: string) {
    const ticket = consume(request, address)
    if (!ticket || !owner) return fail(403)
    // The browser keeps the same private key across retries after a lost response.
    const existing = byOwner.get(owner)
    if (existing) return json(existing)
    const now = Date.now()
    const limit = limits.get(address) ?? { attempts: [], posts: [], busy: false }
    limits.set(address, limit)
    prune(limit, now)
    if (limit.busy || limit.attempts.length >= 10 || limit.posts.length >= photoLimit) return fail(429)
    limit.attempts.push(now)
    if (active >= 3) return fail(503)
    const type = request.headers.get('content-type')
    if (type !== 'image/webp' && type !== 'image/jpeg') return fail(415)
    const length = Number(request.headers.get('content-length'))
    if (!length || length > maxPhotoBytes) return fail(413)
    active++
    limit.busy = true
    try {
      const bytes = await request.bytes()
      if (bytes.length !== length) return fail(400)
      const image = await normalize(bytes, type.slice(6)).catch(() => undefined)
      if (!image) return fail(415)
      const result = await moderatePhoto(image.full, ticket.signal)
      if (result !== 'allowed' || ticket.signal.aborted) return fail(result === 'flagged' ? 422 : 503)
      const id = randomBytes(16).toString('hex')
      let photo: Photo
      try {
        await writeFile(filename(id), image.full, { flag: 'wx' })
        await writeFile(filename(id, true), image.thumb, { flag: 'wx' })
        const row = db.query('INSERT INTO photos (id, owner) VALUES (?, ?)').run(id, owner)
        photo = { id, sequence: Number(row.lastInsertRowid) }
      } catch (error) {
        await removeFiles(id)
        const duplicate = byOwner.get(owner)
        if (duplicate) return json(duplicate)
        throw error
      }
      limit.posts.push(Date.now())
      notify({ added: photo })
      return json(photo)
    } finally {
      limit.busy = false
      active--
    }
  }

  async function handle(request: Request, url: URL, address: string) {
    const route = url.pathname.slice('/api/photos'.length)
    const read = request.method === 'GET' || request.method === 'HEAD'
    if (read && !route) {
      const cursor = Number(url.searchParams.get('before') ?? Number.MAX_SAFE_INTEGER)
      return Number.isSafeInteger(cursor) && cursor > 0 ? json(list.all(cursor)) : fail(400)
    }
    const match = /^\/([a-f0-9]{32})(\.thumb)?\.webp$/.exec(route)
    if (read) {
      if (!match || !byId.get(match[1])) return fail(404)
      return new Response(Bun.file(filename(match[1], !!match[2])), {
        headers: { 'Content-Type': 'image/webp', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' }
      })
    }
    const origin = request.headers.get('origin')
    if (origin && URL.parse(origin)?.host !== request.headers.get('host')) return fail(403)
    const key = request.headers.get('x-photo-key') ?? ''
    const owner = keyPattern.test(key) ? digest(key) : ''
    if (!route && request.method === 'POST') return publish(request, address, owner)
    if (request.method !== 'DELETE' || !match || match[2]) return fail(405)
    const id = match[1]
    const row = byId.get(id)
    if (!row) return fail(404)
    if (row.owner !== owner && !consume(request, address)?.admin) return fail(403)
    db.query('DELETE FROM photos WHERE id = ?').run(id)
    notify({ removed: id })
    await removeFiles(id)
    return new Response(null, { status: 204 })
  }
  return { issue, handle }
}
