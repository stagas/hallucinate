import { setTimeout as sleep } from 'node:timers/promises'

const apiKey = process.env.OPENAI_API_KEY?.trim()
const offlineDev = !apiKey && process.env.NODE_ENV === 'development'
if (!apiKey) console.warn('[hallucinate] OPENAI_API_KEY is unset.', offlineDev ? 'Text moderation disabled for development. Photos cannot be published.' : 'Cannot approve nicknames, chat or photos.')

const maxAttempts = 4
const maxCheckMs = 20_000
const quotaErrors = new Set(['insufficient_quota', 'credit_balance_exhausted', 'project_spend_limit_exceeded', 'organization_spend_limit_exceeded'])
let nextWarning = 0, nextRetryWarning = 0

function unavailable(reason: string) {
  if (Date.now() >= nextWarning) {
    nextWarning = Date.now() + 30000
    console.warn('[hallucinate] Moderation unavailable', reason)
  }
  return 'unavailable' as const
}

function retryDelay(headers: Headers | undefined, attempt: number) {
  const ms = headers?.get('retry-after-ms')
  const after = headers?.get('retry-after')
  let delay = 500 * 2 ** attempt
  if (ms && Number(ms) >= 0) delay = Number(ms)
  else if (after) {
    if (Number(after) >= 0) delay = Number(after) * 1000
    else {
      const wait = Date.parse(after) - Date.now()
      if (wait > 0) delay = wait
    }
  }
  // Spread retries out when many players reconnect together.
  return Math.ceil(delay + Math.random() * 150)
}

async function retryable(response: Response) {
  if (response.headers.get('x-should-retry') === 'false') return false
  if (response.status !== 429) return response.status === 408 || response.status >= 500
  // Billing failures can also be 429s. A retry won't replenish the account.
  const data = await response.json().catch(() => null) as { error?: { code?: string; type?: string } } | null
  return !quotaErrors.has(data?.error?.code ?? data?.error?.type ?? '')
}

export async function moderate(text: string, history: string[] = [], signal?: AbortSignal) {
  if (!apiKey) return offlineDev ? 'allowed' : 'unavailable'
  // Classify the new text on its own as well as in context, in one request.
  const input = history.length ? [text, [...history, text].join('\n')] : [text]
  return check(input, signal)
}

export function moderatePhoto(image: Uint8Array, signal: AbortSignal) {
  if (!apiKey) return 'unavailable'
  const url = 'data:image/webp;base64,' + Buffer.from(image).toString('base64')
  return check([{ type: 'image_url', image_url: { url } }], signal)
}

async function check(input: unknown[], signal?: AbortSignal) {
  const body = JSON.stringify({ model: 'omni-moderation-latest', input })
  const deadline = Date.now() + maxCheckMs
  let reason = 'Timeout'
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (signal?.aborted) return 'unavailable'
    const remaining = deadline - Date.now()
    if (remaining <= 0) break
    const timeout = AbortSignal.timeout(Math.min(5000, remaining))
    let response: Response | undefined
    try {
      response = await fetch('https://api.openai.com/v1/moderations', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
        body,
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        redirect: 'error'
      })
      if (response.ok) {
        const data = await response.json() as { results?: { flagged: boolean }[] }
        if (!Array.isArray(data?.results) || data.results.length !== input.length || data.results.some(result => typeof result?.flagged !== 'boolean')) {
          return unavailable('Invalid response')
        }
        return data.results.some(result => result.flagged) ? 'flagged' : 'allowed'
      }
      reason = 'HTTP ' + response.status
      if (!await retryable(response)) break
    } catch (error) {
      if (signal?.aborted) return 'unavailable'
      reason = error instanceof Error ? error.name : 'Request failed'
    }
    const delay = retryDelay(response?.headers, attempt)
    if (attempt + 1 === maxAttempts || Date.now() + delay >= deadline) break
    if (Date.now() >= nextRetryWarning) {
      nextRetryWarning = Date.now() + 30000
      console.warn('[hallucinate] Retrying moderation', reason, 'in', delay, 'ms')
    }
    try {
      await sleep(delay, undefined, { signal })
    } catch {
      return 'unavailable'
    }
  }
  return unavailable(reason)
}
