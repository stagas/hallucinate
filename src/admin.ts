import { type AdminReply, adminReply } from './admin-protocol.ts'

type AdminConnection = { login: (password: string) => boolean; nextVideo: (videoId: string) => boolean }

export function createAdmin(dialog: HTMLDialogElement, connection: AdminConnection, currentVideo: () => string | undefined) {
  const login = dialog.querySelector<HTMLFormElement>('#admin-login')!
  const password = login.querySelector('input')!
  const unlock = login.querySelector('button')!
  const actions = dialog.querySelector<HTMLElement>('#admin-actions')!
  const stage = dialog.querySelector<HTMLElement>('#admin-stage')!
  const next = dialog.querySelector<HTMLButtonElement>('#next-video')!
  const status = dialog.querySelector<HTMLElement>('#admin-status')!
  let ready: boolean | undefined

  // Holding Enter to unlock must never skip one or more videos.
  dialog.onkeydown = event => {
    if (event.key === 'Enter' && event.repeat) event.preventDefault()
  }

  function report(message: string, error = false) {
    status.textContent = message
    status.classList.toggle('error', error)
  }
  function render() {
    login.hidden = ready !== false
    actions.hidden = !ready
    report(ready === undefined ? 'Connecting…' : '')
    if (dialog.open && ready !== undefined) (ready ? next : password).focus()
  }
  login.onsubmit = event => {
    event.preventDefault()
    if (unlock.disabled) return
    if (new TextEncoder().encode(password.value).length > 511) {
      report('Password is too long.', true)
      return
    }
    if (connection.login(password.value)) {
      password.value = ''
      unlock.disabled = true
      report('Checking password…')
    } else report('Reconnecting…')
  }
  next.onclick = () => {
    const videoId = currentVideo()
    if (!videoId) return report('No video is scheduled.')
    if (connection.nextVideo(videoId)) {
      next.disabled = true
      report('Switching video…')
    } else report('Reconnecting…')
  }
  dialog.onclose = () => {
    password.value = ''
  }

  return {
    show(outdoor: boolean) {
      stage.textContent = outdoor ? 'Open-air stage' : 'Main hall'
      dialog.showModal()
      render()
    },
    receive(reply?: AdminReply) {
      unlock.disabled = next.disabled = false
      if (reply === undefined) {
        ready = undefined
        password.value = ''
      } else if (reply === adminReply.ready) ready = true
      else if (reply === adminReply.locked || reply === adminReply.denied) ready = false
      render()
      if (reply === adminReply.denied) report('Incorrect password. Try again.', true)
      if (reply === adminReply.limited) report('Please wait a moment and try again.', true)
      if (reply === adminReply.failed) report('Could not advance the video. Try again.', true)
      if (reply === adminReply.changed) report('The video already changed. Nothing was blacklisted.')
      if (reply === adminReply.advanced) report('Video blacklisted. The next set has started.')
      if (reply === adminReply.empty) report('Video blacklisted. No videos remain.')
    }
  }
}
