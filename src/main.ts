import { setupPassHud } from './render-passes.ts'
import { createPlayer, partyDancers, spawnOnRock } from './actors.ts'
import { createAdmin } from './admin.ts'
import { createAvatarDesigner } from './avatar-designer.ts'
import { createClubVideo, outsideMusic } from './berghain-video.ts'
import { doorX, hall } from './berghain.ts'
import { boundsInFrustum } from './camera-matrix.ts'
import { readAvatarSettings, resolvePlayerStyle, saveAvatarSettings } from './character-style.ts'
import { createChatBubbles, nicknameColor } from './chat-bubbles.ts'
import { chatHistoryMax, type ChatMessage, nicknameReply, normalizeChatText, normalizeNickname } from './chat-protocol.ts'
import { breakdanceEmoji, messageEmojis, reactionEmojis, waveEmoji } from './chat-reactions.ts'
import { createControls } from './controls.ts'
import { staffForBars, updateStaff } from './crowd-motion.ts'
import { danceCount } from './dance-assets.ts'
import { sweepBuilding } from './entrance-camera.ts'
import { createInteractionPrompt } from './interaction-prompt.ts'
import { connect } from './multiplayer.ts'
import { openAirScreen, stageLocal } from './open-air.ts'
import { createPhotoMode } from './photo-mode.ts'
import { chooseProfile } from './profile-setup.ts'
import { profileAvatarKey } from './profile-storage.ts'
import { adaptiveEconomy, graphicsPaused, pauseAwayKey, pauseWhenAway, reduceFlashing, renderRatio, saveEconomy } from './render-quality.ts'
import { createRenderer } from './render.ts'
import { restorePosition, trackPosition } from './saved-position.ts'
import { indoors, screen } from './venue.ts'
import { createWorldOverlay } from './world-overlay.ts'

function element<T extends HTMLElement = HTMLElement>(id: string) {
  const node = document.getElementById(id)
  if (!node) throw new Error('Missing ' + id)
  return node as T
}
const canvas = element<HTMLCanvasElement>('scene')
const loading = element('loading')
const lifetime = new AbortController()
const { signal } = lifetime
if (import.meta.hot) import.meta.hot.dispose(() => lifetime.abort())

function resizeCanvas(ratio: number) {
  const width = Math.round(innerWidth * ratio), height = Math.round(innerHeight * ratio)
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
  }
}

export async function start() {
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault()
    loading.textContent = 'Restoring graphics…'
    loading.hidden = false
    lifetime.abort()
  })
  canvas.addEventListener('webglcontextrestored', () => location.reload())
  const firstVisit = !localStorage.getItem(profileAvatarKey)
  // Warm the outdoor set silently while new players create their avatar.
  const setupVideo = firstVisit ? createClubVideo(canvas, signal) : undefined
  const [profile, renderer] = await Promise.all([
    firstVisit ? chooseProfile(signal) : undefined,
    createRenderer(canvas, signal)
  ]).catch(error => {
    lifetime.abort()
    setupVideo?.close()
    throw error
  })
  const hud = element('hud'), online = element('online')
  const settings = element<HTMLDialogElement>('settings')
  const adminDialog = element<HTMLDialogElement>('admin')
  const photoDialog = element<HTMLDialogElement>('photo-dialog')
  const pause = element<HTMLDialogElement>('pause')
  const pauseAway = element<HTMLInputElement>('pause-away')
  pauseAway.checked = pauseWhenAway()
  const night = element<HTMLButtonElement>('night')
  function setNight(enabled: boolean) {
    renderer.setNight(enabled)
    night.setAttribute('aria-pressed', String(enabled))
    night.title = enabled ? 'Switch to dusk' : 'Switch to night'
  }
  setNight(localStorage.getItem('party-night') === 'true')
  night.onclick = event => {
    const enabled = night.getAttribute('aria-pressed') !== 'true'
    setNight(enabled)
    localStorage.setItem('party-night', String(enabled))
    if (event.detail) canvas.focus({ preventScroll: true })
  }
  const reduced = element<HTMLInputElement>('reduced')
  const fps = element('fps'), counter = element<HTMLInputElement>('counter')
  const fpsLabel = fps.appendChild(document.createTextNode(''))
  const portrait = element<HTMLCanvasElement>('portrait')
  const avatar = element<HTMLButtonElement>('avatar')
  const chatRoot = element('chat')
  const panel = element('chat-window'), log = element('messages'), chatToggle = element('chat-toggle')
  const unread = chatToggle.querySelector('i')
  const message = element<HTMLInputElement>('message')
  const overlay = createWorldOverlay(element('overlay'))
  const bubbles = createChatBubbles(overlay)
  const saved = readAvatarSettings()
  const seed = Math.floor(Math.random() * 9000) + 1000
  let nickname = profile?.nickname || localStorage.getItem('party-name') || 'Dancer ' + seed
  const player = createPlayer(profile?.style ?? saved.style, [0, 0, 0], seed)
  const restored = restorePosition(player)
  if (!restored) spawnOnRock(player)
  const video = setupVideo ?? createClubVideo(canvas, signal, player.position)
  signal.addEventListener('abort', () => video.close())
  signal.addEventListener('abort', () => overlay.close())

  let dance = saved.danceIndex, lastDance = dance || 1
  let creating = firstVisit, editedName: string | undefined
  const designer = createAvatarDesigner({
    signal,
    trigger: avatar,
    scene: canvas,
    getStyle: () => player.style,
    getHair: () => renderer.meshes,
    getNickname: () => nickname,
    onOpen() {
      if (creating) return
      editedName = undefined
      controls.reset()
      showChat(false)
    },
    onNicknameChange(name) {
      if (creating) nickname = name
      else editedName = name
    },
    onChange(style) {
      player.style = style
      player.resolvedStyle = resolvePlayerStyle(style)
      if (!creating) saveAvatarSettings(style, dance)
    },
    onClose() {
      if (creating) return
      renderer.portrait(portrait, player)
      canvas.focus()
      if (editedName && editedName !== nickname) requestName(editedName)
      else if (nameStatus.textContent) showChat(true)
    }
  })
  signal.addEventListener('abort', () => designer.close())

  // Keep the first outfit local until the player enters the club.
  if (profile) {
    designer.open(true)
    loading.hidden = true
    const economy = adaptiveEconomy()
    while (designer.active && !signal.aborted) {
      if (!graphicsPaused(pauseAway.checked)) {
        resizeCanvas(renderRatio(economy))
        renderer.design(designer, performance.now() * .001)
      }
      await new Promise(requestAnimationFrame)
    }
    if (signal.aborted) return
    creating = false
  }
  const staff = staffForBars()
  const crowd = [...partyDancers(), ...staff]

  // Safari's on-screen keyboard moves the visual viewport without resizing the layout.
  const viewport = window.visualViewport
  if (viewport) {
    function keyboardInset() {
      const covered = innerHeight - viewport!.height - viewport!.offsetTop
      chatRoot.style.setProperty('--keyboard', Math.max(0, covered) + 'px')
    }
    viewport.addEventListener('resize', keyboardInset, { signal })
    viewport.addEventListener('scroll', keyboardInset, { signal })
  }
  const send = element<HTMLFormElement>('send')
  const join = element<HTMLFormElement>('join-chat')
  const chatName = element<HTMLInputElement>('chat-name')
  const nameStatus = element('nickname-status')
  // Older profiles saved the automatically generated name on first load.
  let confirmed = !!profile || !/^Dancer [0-9]{4}$/.test(nickname) || localStorage.getItem('party-confirmed-name') === nickname
  let named = confirmed
  function requestName(name: string) {
    confirmed = true
    nameStatus.textContent = ''
    network.rename(name)
  }
  chatName.oninput = () => chatName.setCustomValidity('')
  join.onsubmit = event => {
    event.preventDefault()
    let name: string
    try {
      name = normalizeNickname(chatName.value)
    } catch {
      chatName.setCustomValidity('Enter a nickname without angle brackets.')
      chatName.reportValidity()
      return
    }
    requestName(name)
  }
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  let chatReveal: Animation | undefined
  function collapseChat() {
    panel.hidden = join.hidden = send.hidden = true
    chatToggle.hidden = chatRoot.inert = false
    chatReveal = undefined
  }
  function showChat(open: boolean) {
    chatToggle.setAttribute('aria-expanded', String(open))
    if (!open) {
      canvas.focus()
      if (panel.hidden || chatRoot.inert) return
      if (!chatReveal || reducedMotion.matches) {
        chatReveal?.cancel()
        collapseChat()
        return
      }
      // Keep the full layout until the reveal has played back to the portrait.
      chatRoot.inert = true
      chatReveal.reverse()
      return
    }

    const opening = panel.hidden
    panel.hidden = false
    chatToggle.hidden = true
    reactions.hidden = !named
    join.hidden = named
    log.hidden = send.hidden = !named
    if (chatRoot.inert) {
      chatRoot.inert = false
      chatReveal?.reverse()
    } else if (opening && !reducedMotion.matches) {
      chatReveal = chatRoot.animate([
        { clipPath: 'inset(calc(100% - var(--bar-height)) calc(100% - var(--compact-width)) 0 0 round 13px)' },
        { clipPath: 'inset(0 round 13px)' }
      ], { duration: 160, easing: 'ease-out' })
      chatReveal.onfinish = () => {
        if (chatRoot.inert) collapseChat()
      }
    }
    if (!named) {
      chatName.focus({ preventScroll: true })
      return
    }
    if (unread) unread.hidden = true
    log.scrollTop = log.scrollHeight
    message.focus({ preventScroll: true })
  }
  chatToggle.onclick = () => showChat(true)
  element('close-chat').onclick = () => showChat(false)
  let lastEmoji: ChatMessage | undefined
  let messageCount = 0
  const network = connect(player, nickname, crowd, !!restored, {
    nickname(name, result) {
      if (result === nicknameReply.allowed) {
        nickname = name
        named = confirmed
        localStorage.setItem('party-name', name)
        if (confirmed) localStorage.setItem('party-confirmed-name', name)
        nameStatus.textContent = ''
        if (named && !join.hidden && !chatRoot.inert) showChat(true)
        return
      }
      named = false
      nameStatus.textContent = result === nicknameReply.flagged
        ? 'Please pick another nickname.'
        : 'Could not check your nickname. Try again.'
      chatName.value = name
      if (!designer.active) {
        showChat(true)
        chatName.select()
      }
    },
    admin(reply) {
      admin.receive(reply)
    },
    playback: video.receive,
    photo: renderer.gallery.change,
    rejoin() {
      renderer.gallery.reset()
      video.refresh()
    },
    pushDoor(index, angle) {
      if (index < 2) controls.hinges.receivePush(index, angle, player.position)
      else controls.stallDoors.receive(index - 2, angle)
    },
    order(index, actor, drink) {
      bubbles.order(index, actor, drink)
    },
    useWater(fixture, peer) {
      controls.restroom.start(fixture, peer)
    },
    status(count) {
      online.textContent = count ? count + ' online' : 'Reconnecting…'
      online.classList.toggle('offline', !count)
      message.placeholder = count ? 'Message everyone...' : 'Reconnecting…'
    },
    reset() {
      log.replaceChildren()
      lastEmoji = undefined
      messageCount = 0
      bubbles.reset()
    },
    leave: bubbles.remove,
    message(chat, history) {
      const scroll = history || log.scrollTop + log.clientHeight + 20 >= log.scrollHeight || chat.id === network.self
      const emojis = messageEmojis(chat.text)
      if (emojis && lastEmoji?.id === chat.id && lastEmoji.nickname === chat.nickname && log.lastElementChild) {
        log.lastElementChild.append(' ' + chat.text)
      } else {
        const line = document.createElement('li'), name = document.createElement('b')
        name.textContent = chat.nickname
        name.style.color = nicknameColor(chat.nickname)
        line.append(name, '  ' + chat.text)
        log.append(line)
      }
      lastEmoji = emojis ? chat : undefined
      // Each message has its own text node after the name, even in a shared row.
      if (++messageCount > chatHistoryMax) {
        const first = log.firstElementChild!
        if (first.childNodes.length > 2) first.childNodes[1].remove()
        else first.remove()
        messageCount--
      }
      if (scroll) log.scrollTop = log.scrollHeight
      if (!history) {
        bubbles.show(chat, emojis)
        if (unread && (panel.hidden || chatRoot.inert) && chat.id !== network.self) unread.hidden = false
      }
    }
  }, signal)
  const admin = createAdmin(adminDialog, network, video.currentVideo)
  message.onkeydown = event => {
    if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return
    event.preventDefault()
    if (!event.repeat && message.value.trim()) send.requestSubmit()
  }
  send.onsubmit = event => {
    event.preventDefault()
    if (!named || !message.value.trim()) return
    try {
      if (network.chat(normalizeChatText(message.value))) message.value = ''
    } catch {
      message.setCustomValidity('Use one line of text.')
      message.reportValidity()
    }
    message.focus()
  }
  const reactions = element('chat-reactions')
  for (const emoji of reactionEmojis) {
    const button = document.createElement('button')
    button.textContent = emoji
    button.setAttribute('aria-label', emoji === breakdanceEmoji ? 'Breakdance' : emoji === waveEmoji ? 'Wave' : 'Send ' + emoji)
    button.onmousedown = event => event.preventDefault()
    if (emoji === waveEmoji) {
      button.onpointerdown = event => {
        if (event.button !== 0 || !event.isPrimary) return
        event.preventDefault()
        button.setPointerCapture(event.pointerId)
        controls.wave(true)
      }
      button.onpointerup = button.onpointercancel = button.onlostpointercapture = () => controls.releaseWave()
      button.oncontextmenu = event => event.preventDefault()
    }
    button.onclick = event => {
      if (emoji === breakdanceEmoji) controls.breakdance()
      if (emoji === waveEmoji && !event.detail) controls.wave()
      network.chat(emoji, 'reaction')
    }
    reactions.append(button)
  }
  message.oninput = () => message.setCustomValidity('')
  const danceButton = element('dance')
  function select(index: number) {
    dance = index
    if (dance) {
      lastDance = dance
      renderer.dances.load(dance, 'high')
    }
    danceButton.setAttribute('aria-pressed', String(!!dance))
    danceButton.setAttribute('aria-label', dance ? 'Stop dancing' : 'Start dancing')
    danceButton.dataset.dance = String(dance)
    saveAvatarSettings(player.style, dance)
  }
  const next = () => select(dance % danceCount + 1)
  select(dance)
  element('next').onclick = next
  element('previous').onclick = () => select(dance <= 1 ? danceCount : dance - 1)
  danceButton.onclick = () => select(dance ? 0 : lastDance)
  const sceneEnabled = () => !pause.open && !settings.open && !adminDialog.open && !photoDialog.open && !designer.active
    && document.activeElement !== message && document.activeElement !== chatName
  const controls = createControls(
    canvas,
    player,
    crowd,
    {
      ...network,
      muted: video.muted,
      chat(drink) {
        if (!named) {
          showChat(true)
          return false
        }
        return network.chat(drink, 'drink')
      }
    },
    element('player-controls'),
    element('destination-controls'),
    sceneEnabled,
    next,
    signal,
    restored?.view
  )
  const photos = createPhotoMode(canvas, controls, renderer.gallery, network, sceneEnabled, signal)
  const updatePrompt = createInteractionPrompt(element<HTMLButtonElement>('prompt'), controls.interact)
  const savePosition = trackPosition(player, signal, controls.readView)
  renderer.portrait(portrait, player)
  reduced.checked = reduceFlashing()
  reduced.onchange = () => localStorage.setItem('party-reduced', String(reduced.checked))
  const togglePassHud = setupPassHud(canvas, fps, counter)
  element('help').onclick = () => {
    controls.reset()
    settings.showModal()
  }
  const full = element('fullscreen')
  full.hidden = !document.fullscreenEnabled
  full.onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()
  let animation: number | undefined
  function syncGraphics() {
    if (pause.open || graphicsPaused(pauseAway.checked)) {
      if (animation !== undefined) cancelAnimationFrame(animation)
      animation = undefined
      if (!pause.open) video.hide()
    } else if (animation === undefined) {
      last = performance.now()
      sampled = frames = smoothFrames = 0
      animation = requestAnimationFrame(frame)
    }
  }
  pauseAway.onchange = () => {
    localStorage.setItem(pauseAwayKey, String(pauseAway.checked))
    syncGraphics()
  }
  window.addEventListener('blur', syncGraphics, { signal })
  window.addEventListener('focus', syncGraphics, { signal })
  document.addEventListener('visibilitychange', () => {
    sampled = frames = 0
    syncGraphics()
  }, { signal })
  function resume() {
    if (!pause.open) return
    pause.close()
    video.setPaused(false)
    controls.restroom.pause(false)
    syncGraphics()
    canvas.focus()
  }
  pause.querySelector('button')!.onclick = resume
  pause.oncancel = event => {
    event.preventDefault()
    resume()
  }
  window.addEventListener('keydown', event => {
    if (photoDialog.open || settings.open || designer.active || event.repeat || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return
    const backtick = event.key === '`' || event.code === 'Backquote' && !event.shiftKey
    if (adminDialog.open) {
      if (backtick && !(event.target instanceof HTMLInputElement)) {
        event.preventDefault()
        adminDialog.close()
      }
      return
    }
    if (event.key === 'Escape' && !pause.open) {
      if (panel.hidden && controls.viewingWall) controls.leaveWall()
      showChat(false)
    }
    if (event.target === message || event.target === chatName) return
    if (event.code === 'KeyP') {
      event.preventDefault()
      if (pause.open) return resume()
      controls.reset()
      video.setPaused(true)
      controls.restroom.pause(true)
      pause.showModal()
      syncGraphics()
      return
    }
    if (pause.open) return
    if (event.code === 'F2') {
      event.preventDefault()
      togglePassHud()
      canvas.focus({ preventScroll: true })
      return
    }
    if (backtick) {
      event.preventDefault()
      controls.reset()
      showChat(false)
      admin.show(outsideMusic(player.position))
      return
    }
    if (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement || event.target instanceof HTMLAnchorElement)) {
      event.preventDefault()
      showChat(true)
    }
  }, { signal })
  window.addEventListener('pointerdown', event => {
    if (event.target === canvas || event.target === canvas.parentElement) {
      if (controls.mobile.visible && !panel.hidden) showChat(false)
      canvas.focus({ preventScroll: true })
    }
  }, { signal, capture: true })

  let frameRate = 0, nextHudUpdate = 0, staffTime = 0
  let last = 0, sampled = 0, frames = 0, scale = 1, smoothFrames = 0
  const economy = element<HTMLInputElement>('economy')
  economy.checked = adaptiveEconomy()
  economy.onchange = () => {
    scale = 1
    sampled = frames = smoothFrames = 0
    saveEconomy(economy.checked)
  }
  function frame(stamp: number) {
    if (signal.aborted) return
    // The first animation timestamp can predate our synchronous frame or resume.
    stamp = Math.max(last, stamp)
    const dt = Math.min(.05, (stamp - last) / 1000)
    last = stamp
    if (!sampled) sampled = stamp
    if (stamp - sampled >= 1200) {
      const rate = frames * 1000 / (stamp - sampled)
      frameRate = Math.round(rate)
      if (economy.checked && !designer.active && !document.hidden) {
        smoothFrames = rate > 57 ? smoothFrames + 1 : 0
        if (rate < 49) scale = Math.max(.65, scale - .1)
        if (smoothFrames >= 5) {
          scale = Math.min(1, scale + .05)
          smoothFrames = 0
        }
      }
      sampled = stamp
      frames = 0
    }
    frames++
    const w = innerWidth, h = innerHeight
    const capturing = photos.queued && !designer.active
    const ratio = renderRatio(economy.checked && !capturing, designer.active ? 1 : scale)
    resizeCanvas(ratio)
    staffTime += dt
    updateStaff(staff, staffTime)
    const action = controls.update(dt, dance, stamp * .001)
    savePosition(stamp)
    updatePrompt(action, controls.mobile.visible)
    network.update(stamp, dt)
    const opening = controls.hinges.opening(hall)
    const openAir = video.update(player.position)
    if (designer.active) {
      network.sprays.update(dt, player)
      video.hide()
      renderer.design(designer, stamp * .001)
    } else {
      const { camera, eye } = controls
      const matrix = camera.viewProjection
      const outside = !indoors(eye[0], eye[2]) || eye[1] > hall.height
      const entranceInView = boundsInFrustum(camera.frustum, doorX - 2.5, 0, -2.4, doorX + 2.5, 4, 2.4)
      const throughDoor = entranceInView && opening > .015 && (!outside || eye[2] >= 0)
      const visible = openAir
        ? outside && stageLocal(eye[0], eye[2])[1] > 0
        : (!outside || throughDoor) && eye[2] > screen.z
      const playing = visible && video.project(matrix, openAir ? openAirScreen.corners : screen.corners)
      if (!visible) video.hide()
      for (const actor of network.peers.values()) if (actor.idleClipIndex) renderer.dances.load(actor.idleClipIndex)
      renderer.party(
        camera,
        eye,
        player,
        network.peers.values(),
        crowd,
        stamp * .001,
        video.danceTime(stamp),
        video.danceTime(stamp, true),
        playing && !capturing ? openAir ? 'openAir' : 'club' : undefined,
        reduced.checked,
        entranceInView ? controls.hinges.turns() : undefined,
        outside,
        throughDoor,
        network.swings,
        network.balls,
        network.sprays,
        dt,
        controls.stallDoors,
        controls.restroom.water,
        controls.viewingWall,
        capturing ? video.photo() : undefined
      )
      // Snapshot before the browser discards the drawing buffer. The next frame restores economy.
      if (capturing) {
        photos.capture()
        sampled = frames = 0
      }
      bubbles.update(matrix, stamp, w, h, network.self, player, network.self ? nickname : '', true, network.peers, network.names, ({ position: [x, y, z] }) => {
        if (!outside && z < -3 && eye[2] < -3 && indoors(x, z)) return true
        const head: [number, number, number] = [x, y + 1.6, z]
        return sweepBuilding(eye, head, 0) === 1 && controls.hinges.sweepLeaves(eye, head, .01) === 1
          && controls.stallDoors.sweep(eye, head, .01) === 1
      })
      overlay.paint(w, h, economy.checked ? Math.min(devicePixelRatio, 2) : devicePixelRatio)
    }
    // Finish viewport reads before changing the header's text metrics.
    if (!fps.hidden && stamp >= nextHudUpdate) {
      nextHudUpdate = stamp + 100
      const [x, , z] = player.position
      const position = Math.round(x * 10) / 10 + ',' + Math.round(z * 10) / 10
      const label = (frameRate || '–') + ' FPS · ' + canvas.width + '×' + canvas.height + ' · ' + position
      if (fpsLabel.data !== label) fpsLabel.data = label
    }
    animation = requestAnimationFrame(frame)
  }
  frame(performance.now())
  syncGraphics()
  loading.hidden = true
  hud.hidden = false
  video.enter(element('audio'))
  canvas.focus()
}
