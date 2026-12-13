export async function readBinaryResponse(response: Response) {
  return new Uint8Array(await (await decodedResponse(response)).arrayBuffer())
}

async function decodedResponse(response: Response) {
  if (!response.body) return response
  const reader = response.body.getReader()
  const prefix: Uint8Array<ArrayBuffer>[] = []
  let length = 0
  let ended = false
  try {
    while (length < 2) {
      const { value, done } = await reader.read()
      if (done) {
        ended = true
        break
      }
      if (value.length) {
        prefix.push(value)
        length += value.length
      }
    }
  } catch (error) {
    reader.releaseLock()
    throw error
  }
  const first = prefix[0]
  const gzip = first?.[0] === 0x1f && (first[1] ?? prefix[1]?.[0]) === 0x8b
  let cancelled = false
  const body = new ReadableStream<Uint8Array<ArrayBuffer>>({
    async pull(controller) {
      const chunk = prefix.shift()
      if (chunk) {
        controller.enqueue(chunk)
        return
      }
      try {
        if (!ended) {
          const { value, done } = await reader.read()
          if (cancelled) return
          if (!done) {
            controller.enqueue(value)
            return
          }
        }
        controller.close()
      } catch (error) {
        if (cancelled) return
        controller.error(error)
      }
      reader.releaseLock()
    },
    async cancel(reason) {
      cancelled = true
      try {
        await reader.cancel(reason)
      } finally {
        reader.releaseLock()
      }
    }
  })
  if (!gzip) return new Response(body)
  if (typeof DecompressionStream !== 'undefined') return new Response(body.pipeThrough(new DecompressionStream('gzip')))
  const { gunzipSync } = await import('fflate')
  return new Response(new Uint8Array(gunzipSync(new Uint8Array(await new Response(body).arrayBuffer()))))
}
