// Preloaded in the test server only. Never send test chat or a real key to OpenAI.
process.env.OPENAI_API_KEY = 'test-key'
const originalFetch = globalThis.fetch
const attempts = new Map<string, number>()
globalThis.fetch = Object.assign(async (url: string | Request | URL, init?: RequestInit) => {
  if (url !== 'https://api.openai.com/v1/moderations') return originalFetch(url, init)
  const { model, input } = JSON.parse(String(init?.body)) as { model: string; input: string[] }
  if (init?.method !== 'POST' || new Headers(init.headers).get('authorization') !== 'Bearer test-key'
    || model !== 'omni-moderation-latest' || !Array.isArray(input)) throw new Error('Invalid moderation request')
  if (typeof input[0] === 'object') {
    const [image] = input as unknown as [{ type: string; image_url: { url: string } }]
    if (image.type !== 'image_url' || !image.image_url.url.startsWith('data:image/webp;base64,')) throw new Error('Bad image')
    const { width } = await new Bun.Image(Buffer.from(image.image_url.url.split(',')[1], 'base64')).metadata()
    if (width === 802) return new Response(null, { status: 401 })
    return Response.json({ results: [{ flagged: width === 801 }] })
  }
  const text = input[0]
  const attempt = (attempts.get(text) ?? 0) + 1
  attempts.set(text, attempt)
  if (text === 'Outage') return new Response(null, { status: 503, headers: { 'Retry-After': '0.01' } })
  if (text === 'RetryGuest' && attempt === 1) return new Response(null, { status: 429, headers: { 'Retry-After': '0.1' } })
  if (text === 'RetryChat' && attempt === 2) throw new TypeError('Connection reset')
  if (text === 'RetryChat' && attempt === 3) return new Response(null, { status: 503, headers: { 'Retry-After': '0.01' } })
  if ((text === 'RetryChat' || text === 'RetryBlocked') && attempt === 1 || text === 'Exhausted' && attempt <= 4) {
    return Response.json({ error: { code: 'rate_limit_exceeded' } }, { status: 429, headers: { 'retry-after-ms': '10' } })
  }
  if (text === 'Quota' && attempt === 1) return Response.json({ error: { code: 'insufficient_quota' } }, { status: 429 })
  if (text === 'Unauthorized' && attempt === 1) return new Response(null, { status: 401 })
  if (text === 'Incomplete') return Response.json({ results: [] })
  if (text === 'Slow') await Bun.sleep(100)
  return Response.json({
    results: input.map(text => ({ flagged: text === 'Blocked' || text === 'RetryBlocked' || text === 'One\nTwo\nThree\nFour' }))
  })
}, originalFetch)
