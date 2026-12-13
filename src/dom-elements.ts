export function createHudMusicButton() {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'tool'
  button.innerHTML =
    `<svg viewBox="0 0 24 24"><path d="M3 9h4l5-4v14l-5-4H3Z"/><path class="sound" d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5a10 10 0 0 1 0 14"/><path class="silent" d="m16 10 5 5m0-5-5 5"/></svg>`
  return button
}
