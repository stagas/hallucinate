const apiKey = process.env.OPENAI_API_KEY?.trim()
const offlineDev = !apiKey && process.env.NODE_ENV === 'development'
if (!apiKey) console.warn('[hallucinate] OPENAI_API_KEY is unset.', offlineDev ? 'Moderation disabled for development.' : 'Cannot approve nicknames or chat.')

let nextWarning = 0

function unavailable(reason: string) {
  if (Date.now() >= nextWarning) {
    nextWarning = Date.now() + 30000
    console.warn('[hallucinate] Moderation unavailable', reason)
  }
  return 'unavailable' as const
}

export async function moderate(text: string, history: string[] = []) {
  if (!apiKey) return offlineDev ? 'allowed' : 'unavailable'
  // Classify the new text on its own as well as in context, in one request.
  const input = history.length ? [text, [...history, text].join('\n')] : [text]
  try {
    const response = await fetch('https://api.openai.com/v1/moderations', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'omni-moderation-latest', input }),
      signal: AbortSignal.timeout(5000),
      redirect: 'error'
    })
    if (!response.ok) return unavailable('HTTP ' + response.status)
    const data = await response.json() as { results?: { flagged: boolean }[] }
    if (!Array.isArray(data?.results) || data.results.length !== input.length || data.results.some(result => typeof result?.flagged !== 'boolean')) {
      return unavailable('Invalid response')
    }
    return data.results.some(result => result.flagged) ? 'flagged' : 'allowed'
  } catch (error) {
    return unavailable(error instanceof Error ? error.name : 'Request failed')
  }
}
