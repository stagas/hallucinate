import { skinPalette, skinToneLabels } from './character-data.ts'
import { bottomColors, defaultPlayerStyle, haircutsForBody } from './character-style.ts'
import { nicknameMaxLength, normalizeNickname } from './chat-protocol.ts'
import { phosphorIcon } from './phosphor-icons.ts'
import type { PlayerStyle } from './types.ts'

type Profile = { nickname: string; style: PlayerStyle }

function startingStyle(bodyIndex: number, skinColorIndex: number): PlayerStyle {
  return {
    ...defaultPlayerStyle,
    bodyIndex,
    skinColorIndex,
    hairIndex: haircutsForBody(bodyIndex)[0],
    bottomStyleIndex: bottomColors.findIndex(bottom => bottom.colorIndex === 0 &&
      (bodyIndex === 1 ? bottom.cut === 'pleated' : bottom.mode === 'pants' && bottom.length === 'short' && !bottom.cut))
  }
}

export function chooseProfile(signal: AbortSignal): Promise<Profile> {
  const dialog = document.createElement('dialog')
  dialog.id = 'profile-setup'
  dialog.setAttribute('aria-labelledby', 'profile-heading')
  dialog.innerHTML = `
    <form>
      <header>
        <div class="brand"><img src="/party.svg" alt="">PARTY</div>
        <h1 id="profile-heading">Who's dancing?</h1>
      </header>
      <label>Nickname
        <input name="nickname" autofocus autocomplete="nickname" maxlength="${nicknameMaxLength}" required
          placeholder="Your name in Party" enterkeyhint="next">
      </label>
      <fieldset><legend>Body type</legend><div class="choices"></div></fieldset>
      <fieldset><legend>Skin tone</legend><div class="choices tones"></div></fieldset>
      <button type="submit">Design avatar</button>
    </form>`
  const form = dialog.querySelector('form')!
  const nickname = form.querySelector('input')!
  const [bodies, tones] = form.querySelectorAll('.choices')
  function choice(group: Element, name: string, index: number, title: string) {
    const label = document.createElement('label')
    const radio = document.createElement('input')
    radio.type = 'radio'
    radio.name = name
    radio.value = String(index)
    radio.required = true
    radio.setAttribute('aria-label', title)
    const face = document.createElement('span')
    label.append(radio, face)
    group.append(label)
    return face
  }
  for (const [index, title] of ['Male', 'Female'].entries()) {
    choice(bodies, 'body', index, title).append(phosphorIcon(index ? '♀' : '♂'), title)
  }
  for (const [index, color] of skinPalette.entries()) {
    const face = choice(tones, 'skin', index, skinToneLabels[index])
    face.title = skinToneLabels[index]
    face.style.backgroundColor = `rgb(${color.map(channel => Math.round(channel * 255)).join(' ')})`
    face.append(phosphorIcon('✓'))
  }
  form.querySelector('button')!.append(phosphorIcon('→'))
  nickname.oninput = () => nickname.setCustomValidity('')
  dialog.oncancel = event => event.preventDefault()
  document.body.append(dialog)
  dialog.showModal()

  return new Promise<Profile>((resolve, reject) => {
    const abort = () => {
      dialog.remove()
      reject(signal.reason)
    }
    signal.addEventListener('abort', abort, { once: true })
    form.onsubmit = event => {
      event.preventDefault()
      let name: string
      try {
        name = normalizeNickname(nickname.value)
      } catch {
        nickname.setCustomValidity('Enter a nickname without angle brackets or control characters.')
        nickname.reportValidity()
        return
      }
      const data = new FormData(form)
      const style = startingStyle(Number(data.get('body')), Number(data.get('skin')))
      signal.removeEventListener('abort', abort)
      dialog.close()
      dialog.remove()
      resolve({ nickname: name, style })
    }
  })
}
