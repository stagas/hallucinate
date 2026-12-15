export const breakdanceEmoji = '🤸'
export const waveEmoji = '🙌'
export const reactionEmojis = ['❤️', '🤩', '🔥', '🥳', breakdanceEmoji, waveEmoji] as const
// dprint-ignore-line
export const pickerEmojis = [
  '😀', '😃', '😄', '😁', '😆', '😂', '🤣', '🙂', '🙃', '😉', '😊', '😇',
  '😍', '🥰', '😘', '😋', '😛', '😜', '🤪', '🤩', '🥳', '😎', '🥺', '😭',
  '😤', '😡', '🤬', '😱', '😳', '🥶', '😈', '💀', '🤡', '👻', '🤖', '🤮',
  '❤️', '🩷', '🧡', '💛', '💚', '💙', '💜', '🖤', '💔', '💕', '💖', '💘',
  '🔥', '✨', '💫', '⭐', '🌟', '💥', '💯', '💦', '🫧', '🎉', '🎊', '🎵',
  '👍', '👎', '👏', '👋', '🙌', '🫶', '🤝', '🙏', '💪', '🖖', '🤘', '✌️', '👌', '🖕',
  '🌈', '☀️', '🌙', '⚡', '🍄', '🌴', '🌺', '🍭', '🍌', '🥝', '🍉',  '🍕', '🍦', '🍨',
  '🍺', '🍻', '🍷', '☕', '💊', '🚀',
] as const

const emojiPattern =
  /^(?:[\p{Extended_Pictographic}\p{Emoji_Presentation}](?:\p{Emoji_Modifier}|\uFE0E|\uFE0F)*(?:\u200D[\p{Extended_Pictographic}\p{Emoji_Presentation}](?:\p{Emoji_Modifier}|\uFE0E|\uFE0F)*)*|\p{Regional_Indicator}{2}|[#*0-9]\uFE0F?\u20E3)$/u

const graphemes = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter() : undefined

export function messageEmojis(text: string) {
  if (!graphemes) {
    const words = text.trim().split(/\s+/)
    return words.every(word => emojiPattern.test(word)) ? words : undefined
  }
  const emojis: string[] = []
  for (const { segment } of graphemes.segment(text)) {
    if (!segment.trim()) continue
    if (!emojiPattern.test(segment)) return
    emojis.push(segment)
  }
  return emojis.length ? emojis : undefined
}
