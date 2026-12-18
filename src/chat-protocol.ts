export const C_CHAT = 5
export const S_CHAT = 6
export const C_NICKNAME = 11
export const S_NICKNAME = 12
export const S_CHAT_HISTORY = 13
export const S_NICKNAME_RESULT = 28
export const nicknameReply = { allowed: 0, flagged: 1, unavailable: 2 } as const

export const nicknameMaxLength = 32
export const chatMaxLength = 120
export const chatHistoryMax = 100

export type ChatMessage = { id: number; nickname: string; text: string }

const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })

export function normalizeNickname(value: string) {
  const nickname = value.trim()
  if (!nickname || nickname.length > nicknameMaxLength || /[<>\p{Cc}\u2028\u2029]/u.test(nickname)) {
    throw new Error('Invalid nickname')
  }
  return nickname
}

export function normalizeChatText(value: string) {
  const text = value.trim()
  if (!text || text.length > chatMaxLength || /[\p{Cc}\u2028\u2029]/u.test(text)) {
    throw new Error('Invalid chat message')
  }
  return text
}

function decodeText(view: DataView, start: number, length: number, maxBytes: number) {
  if (length < 1 || length > maxBytes || start + length > view.byteLength) {
    throw new Error('Invalid chat packet size')
  }
  try {
    return decoder.decode(new Uint8Array(view.buffer, view.byteOffset + start, length))
  } catch {
    throw new Error('Invalid chat packet encoding')
  }
}

export function encodeClientChat(type: typeof C_CHAT | typeof C_NICKNAME, value: string) {
  const payload = encoder.encode(type === C_CHAT ? normalizeChatText(value) : normalizeNickname(value))
  const data = new Uint8Array(1 + payload.length)
  data[0] = type
  data.set(payload, 1)
  return data.buffer
}

export function decodeClientChat(view: DataView, type: typeof C_CHAT | typeof C_NICKNAME) {
  const text = decodeText(view, 1, view.byteLength - 1, (type === C_CHAT ? chatMaxLength : nicknameMaxLength) * 3)
  return type === C_CHAT ? normalizeChatText(text) : normalizeNickname(text)
}

export function encodeNickname(id: number, nickname: string) {
  const name = encoder.encode(nickname)
  const data = new Uint8Array(3 + name.length)
  const view = new DataView(data.buffer)
  view.setUint8(0, S_NICKNAME)
  view.setUint16(1, id)
  data.set(name, 3)
  return data.buffer
}

export function decodeNickname(view: DataView) {
  const nickname = normalizeNickname(decodeText(view, 3, view.byteLength - 3, nicknameMaxLength * 3))
  return { id: view.getUint16(1), nickname }
}

export function encodeChatMessage(message: ChatMessage, history = false) {
  const name = encoder.encode(message.nickname)
  const text = encoder.encode(message.text)
  const data = new Uint8Array(4 + name.length + text.length)
  const view = new DataView(data.buffer)
  view.setUint8(0, history ? S_CHAT_HISTORY : S_CHAT)
  view.setUint16(1, message.id)
  view.setUint8(3, name.length)
  data.set(name, 4)
  data.set(text, 4 + name.length)
  return data.buffer
}

export function decodeChatMessage(view: DataView): ChatMessage {
  if (view.byteLength < 4) throw new Error('Invalid chat packet size')
  const nameLength = view.getUint8(3)
  const nickname = normalizeNickname(decodeText(view, 4, nameLength, nicknameMaxLength * 3))
  const textStart = 4 + nameLength
  const text = normalizeChatText(decodeText(view, textStart, view.byteLength - textStart, chatMaxLength * 3))
  return { id: view.getUint16(1), nickname, text }
}
