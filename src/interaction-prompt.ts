import { mobileActionSymbols } from './mobile-controls.ts'

function action(label: string) {
  return { label, actionable: true }
}

function status(label: string) {
  return { label, actionable: false }
}

export const prompts = {
  photos: action('Photos'),
  leavePhotos: action('Back'),
  sit: action('Sit down'),
  stand: action('Stand up'),
  lap: action('Sit on lap'),
  swing: action('Sit on swing'),
  getOff: action('Get off'),
  swingOccupied: status('Swing occupied'),
  toilet: action('Use toilet'),
  flush: action('Flush toilet'),
  wash: action('Wash hands'),
  flushing: status('Flushing…'),
  washing: status('Washing hands…'),
  running: status('Tap running…'),
  occupied: status('Occupied')
}

type Prompt = typeof prompts[keyof typeof prompts]

export function createInteractionPrompt(button: HTMLButtonElement, interact: () => void) {
  const key = button.querySelector('kbd')!
  const label = button.querySelector('span')!
  let previous: Prompt | undefined, touch = false
  button.onclick = interact
  return (prompt: Prompt | undefined, mobile: boolean) => {
    if (previous === prompt && touch === mobile) return
    previous = prompt
    touch = mobile
    button.hidden = !prompt
    if (!prompt) return
    button.disabled = !prompt.actionable
    key.hidden = !prompt.actionable
    key.textContent = mobile ? mobileActionSymbols.interact : 'E'
    key.classList.toggle('touch', mobile)
    label.textContent = prompt.label
  }
}
