// Preloaded in the test server only. Never send test chat or a real key to OpenAI.
process.env.OPENAI_API_KEY = 'test-key'
const originalFetch = globalThis.fetch
globalThis.fetch = Object.assign(async (url: string | Request | URL, init?: RequestInit) => {
  if (url !== 'https://api.openai.com/v1/moderations') return originalFetch(url, init)
  const { model, input } = JSON.parse(String(init?.body)) as { model: string; input: string[] }
  if (init?.method !== 'POST' || new Headers(init.headers).get('authorization') !== 'Bearer test-key'
    || model !== 'omni-moderation-latest' || !Array.isArray(input)) throw new Error('Invalid moderation request')
  if (input[0] === 'Outage') return new Response(null, { status: 503 })
  if (input[0] === 'Incomplete') return Response.json({ results: [] })
  if (input[0] === 'Slow') await Bun.sleep(100)
  return Response.json({
    results: input.map(text => ({ flagged: text === 'Blocked' || text === 'One\nTwo\nThree\nFour' }))
  })
}, originalFetch)
