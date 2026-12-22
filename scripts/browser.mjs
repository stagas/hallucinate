import { strict as assert } from 'node:assert'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { spawnZ } from '../src/actors.ts'
import { streetLooks } from '../src/character-style.ts'
import { C_NICKNAME, encodeClientChat } from '../src/chat-protocol.ts'
import { stagePoint, stageYaw } from '../src/open-air.ts'
import { angleToProtocol, decodeGesture, encodeClientMotion, gesturePacket, protocolVersion, sceneToProtocol } from '../src/protocol.ts'
import { crowdPacket } from '../src/world-sync.ts'

const openAir = process.env.STAGE === 'open-air'
const store = mkdtempSync(join(tmpdir(), 'party-browser-'))
const adminPassword = 'party test password'
const server = Bun.spawn([process.execPath, '--no-env-file', '--preload', './tests/mock-moderation.ts', 'server.ts'], {
  env: { ...process.env, HOST: '127.0.0.1', PORT: '0', PARTY_STORAGE: store, ADMIN_PASSWORD: adminPassword },
  stdout: 'pipe',
  stderr: 'inherit'
})
let browser
const guests = []
function addGuest(url, i) {
  const socket = new WebSocket('ws://' + new URL(url).host + '/ws?protocol=' + protocolVersion)
  guests.push(socket)
  socket.onopen = () => {
    socket.send(encodeClientChat(C_NICKNAME, 'Guest ' + (i + 1)))
    const u = (i % 8 - 3.5) * 1.5, row = Math.floor(i / 8) * 1.5
    const [x, , z] = openAir ? stagePoint(u, 0, 25 - row) : [u, 0, spawnZ - 1.6 - row]
    socket.send(encodeClientMotion({
      x: sceneToProtocol(x),
      y: sceneToProtocol(z),
      height: 8,
      angle: openAir ? angleToProtocol(stageYaw - Math.PI) : 128,
      moving: false,
      idleClipIndex: i % 19 + 1,
      jetpackFlight: 'ground',
      style: streetLooks[i % streetLooks.length].style
    }))
  }
}
try {
  const { value } = await server.stdout.getReader().read()
  const url = new TextDecoder().decode(value).trim().split(' ').at(-1).replace('127.0.0.1', 'localhost')
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--enable-gpu', '--use-angle=gl', '--ignore-gpu-blocklist', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding']
  })
  const errors = []
  const gestures = []
  async function enter(mobile) {
    const context = await browser.newContext({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 768 },
      isMobile: mobile,
      hasTouch: mobile,
      deviceScaleFactor: mobile ? 2 : 1
    })
    const page = await context.newPage()
    page.setDefaultTimeout(12000)
    page.on('pageerror', error => {
      console.error(error)
      errors.push(error.message)
    })
    if (!process.env.LIVE_MUSIC) await page.route('https://www.youtube.com/**', route => route.abort())
    const [x, , z] = openAir ? stagePoint(0, 0, 30) : [0, 0, spawnZ]
    await page.addInitScript(position => {
      localStorage.setItem('party-position', sessionStorage.getItem('bench-spawn') ?? JSON.stringify(position))
    }, { x, z, turn: openAir ? stageYaw - Math.PI : Math.PI })
    let joined = false
    page.on('websocket', socket => {
      if (socket.url().includes('/ws?')) joined = true
      if (mobile) socket.on('framereceived', ({ payload }) => {
        if (payload[0] === gesturePacket) gestures.push(decodeGesture(new DataView(payload.buffer, payload.byteOffset, payload.byteLength), 3))
      })
    })
    await page.goto(url + (mobile ? '?fps' : '?fps&native'), { waitUntil: 'domcontentloaded' })
    const setup = page.locator('#profile-setup')
    const press = locator => mobile ? locator.tap() : locator.click()
    await setup.waitFor()
    assert.ok(await setup.getByLabel('Nickname').evaluate(input => document.activeElement === input))
    assert.equal(await page.locator('#avatar-designer').count(), 0)
    await snapshot(page, mobile ? 'setup-phone' : 'setup')
    const name = mobile ? 'Blocked' : 'Alex'
    await setup.getByLabel('Nickname').fill(name)
    await press(setup.getByRole('radio', { name: mobile ? 'Female' : 'Male', exact: true }))
    await press(setup.getByLabel('Honey'))
    await press(setup.getByRole('button', { name: 'Design avatar' }))
    const studio = page.locator('#avatar-designer')
    await studio.waitFor()
    assert.equal(await studio.getByLabel('Nickname').inputValue(), name)
    assert.equal(await page.locator('#hud').isVisible(), false)
    assert.equal(await page.evaluate(() => localStorage.getItem('party-avatar')), null)
    assert.equal(joined, false)
    if (process.env.SHOTS) await studio.evaluate(dialog => Promise.all(dialog.getAnimations({ subtree: true }).map(animation => animation.finished)))
    await snapshot(page, mobile ? 'design-phone' : 'design')
    await press(studio.getByRole('button', { name: 'Enter hallucinate' }))
    await page.waitForSelector('#hud:visible')
    if (mobile) {
      await page.getByText('Please pick another nickname.').waitFor()
      assert.equal(await page.evaluate(() => localStorage.getItem('party-name')), null)
      await page.locator('#chat-name').fill('Iris')
      await page.locator('#join-chat button').tap()
      await page.locator('#message').waitFor()
      await page.locator('#close-chat').tap()
      await page.locator('#chat-toggle').waitFor()
    }
    const profile = await page.evaluate(() => JSON.parse(localStorage.getItem('party-avatar')))
    assert.equal(profile.skinColorIndex, 3)
    assert.equal(profile.bodyIndex, Number(mobile))
    return page
  }
  async function snapshot(page, file) {
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, file + '.jpg'), quality: 90, scale: 'css' })
  }
  const desktop = await enter(false)
  const phone = await enter(true)
  for (const page of [desktop, phone]) await page.getByText('2 online').waitFor()
  await desktop.keyboard.press('F2')
  const passes = desktop.locator('#passes')
  await passes.waitFor()
  const total = await passes.locator('input').count()
  assert.equal(await passes.locator(':checked').count(), total)
  await passes.getByText('None', { exact: true }).click()
  assert.equal(await passes.locator(':checked').count(), 0)
  await passes.getByLabel('Stage halos').check()
  assert.equal(await passes.locator(':checked').count(), 1)
  await desktop.keyboard.press('F2')
  await passes.waitFor({ state: 'hidden' })
  await desktop.keyboard.press('F2')
  assert.ok(await passes.getByLabel('Stage halos').isChecked())
  await passes.getByText('All', { exact: true }).click()
  assert.equal(await passes.locator(':checked').count(), total)
  await snapshot(desktop, 'passes')
  await passes.getByLabel('Close render passes').click()
  await desktop.keyboard.press('Backquote')
  const admin = desktop.locator('#admin')
  const password = admin.getByLabel('Password')
  await password.waitFor()
  assert.ok(await password.evaluate(input => document.activeElement === input))
  await desktop.keyboard.type('wrong')
  await desktop.keyboard.press('Enter')
  await admin.getByText(/Incorrect password/).waitFor()
  await desktop.keyboard.type(adminPassword)
  await desktop.keyboard.press('Enter')
  await admin.getByText(openAir ? 'Open-air stage' : 'Main hall').waitFor()
  await snapshot(desktop, 'admin')
  await admin.getByRole('button', { name: 'Next video' }).click()
  await admin.getByText(/Video blacklisted/).waitFor()
  await desktop.keyboard.press('Escape')
  await admin.waitFor({ state: 'hidden' })
  await phone.locator('#mobile-joystick').waitFor()
  const night = phone.getByRole('button', { name: 'Night mode' })
  assert.equal(await night.getAttribute('aria-pressed'), 'false')
  await night.tap()
  assert.equal(await night.getAttribute('title'), 'Switch to dusk')
  assert.equal(await phone.evaluate(() => localStorage.getItem('party-night')), 'true')
  assert.equal(await desktop.getByLabel('Night mode').getAttribute('aria-pressed'), 'false')
  await phone.locator('#help').tap()
  const pauseAway = phone.getByLabel('Pause graphics when away')
  assert.equal(await pauseAway.isChecked(), false)
  const economy = phone.getByLabel('Adaptive Economy')
  assert.ok(await economy.isChecked())
  await economy.tap()
  await phone.waitForFunction(() => document.querySelector('#scene').width === innerWidth * devicePixelRatio)
  assert.equal(await phone.evaluate(() => localStorage.getItem('party-adaptive-economy')), 'false')
  await economy.tap()
  await phone.waitForFunction(() => document.querySelector('#scene').width < innerWidth * devicePixelRatio)
  await phone.locator('#show-passes').tap()
  await phone.getByLabel('Close settings').tap()
  const mobilePasses = phone.locator('#passes')
  await mobilePasses.getByLabel('Grass blades').tap()
  assert.ok(!(await mobilePasses.getByLabel('Grass blades').isChecked()))
  await snapshot(phone, 'passes-mobile')
  await mobilePasses.getByText('All', { exact: true }).tap()
  await mobilePasses.getByLabel('Close render passes').tap()
  assert.equal(await phone.locator('#dance').innerText(), '')
  assert.ok(!(await desktop.locator('#chat-toggle').innerText()).includes('Global chat'))
  assert.ok(!(await desktop.locator('#avatar').innerText()).includes('Avatar'))
  const desktopPortrait = await desktop.locator('#portrait').boundingBox()
  const phonePortrait = await phone.locator('#portrait').boundingBox()
  await snapshot(desktop, 'chat-closed')
  await snapshot(phone, 'touch')
  await phone.locator('[data-symbol=x]').tap()
  await phone.locator('#dance[data-dance="2"]').waitFor()
  await phone.locator('[data-symbol=triangle]').tap()
  await phone.locator('#chat-controls #avatar').tap()
  await phone.locator('[autocomplete=nickname]').fill('Kira')
  assert.equal(await phone.locator('[data-setting=ageIndex]').count(), 0)
  assert.ok(await phone.locator('#avatar-designer svg.phosphor-icon:visible').count() >= 4)
  await snapshot(phone, 'profile')
  await phone.getByText('Wardrobe', { exact: true }).tap()
  await phone.waitForTimeout(1000)
  await snapshot(phone, 'wardrobe')
  await phone.getByText('Done', { exact: true }).tap()
  await phone.locator('#chat-toggle').tap()
  await phone.locator('#message').waitFor()
  assert.deepEqual(await phone.locator('#portrait').boundingBox(), phonePortrait)
  assert.ok(await phone.locator('#media-controls').isHidden())
  await phone.locator('#message').fill('See you by the booth')
  await phone.locator('#send button[type=submit]').tap()
  await desktop.locator('#chat-toggle i:visible').waitFor()
  await desktop.keyboard.press('Enter')
  await desktop.locator('#message').waitFor()
  assert.ok(await desktop.locator('#chat-name').isHidden())
  assert.deepEqual(await desktop.locator('#portrait').boundingBox(), desktopPortrait)
  await desktop.locator('#messages li').filter({ hasText: /Kira\s+See you by the booth/ }).waitFor()
  await desktop.locator('#message').fill('On my way!')
  await desktop.keyboard.press('Enter')
  await phone.getByText('On my way!', { exact: false }).waitFor()
  assert.equal(await desktop.locator('#message').inputValue(), '')
  await phone.locator('#message').fill('See you there!')
  await phone.locator('#message').press('Enter')
  await desktop.locator('#messages li').filter({ hasText: 'See you there!' }).waitFor()
  assert.equal(await phone.locator('#message').inputValue(), '')
  await snapshot(desktop, 'global-chat')
  await snapshot(phone, 'phone-chat')
  async function sendChat(sender, receiver, text) {
    await sender.locator('#message').fill(text)
    await sender.locator('#message').press('Enter')
    await receiver.locator('#messages li').last().filter({ hasText: text }).waitFor()
  }
  await desktop.locator('#message').fill('draft')
  await desktop.getByRole('button', { name: 'Send ❤️' }).click()
  await phone.locator('#messages li').last().filter({ hasText: '❤️' }).waitFor()
  assert.equal(await desktop.locator('#message').inputValue(), 'draft')
  await sendChat(desktop, phone, '👍🏽🪩')
  await phone.getByRole('button', { name: 'Send 🔥' }).tap()
  await desktop.locator('#messages li').last().filter({ hasText: '🔥' }).waitFor()
  await sendChat(desktop, phone, '🥳')
  await sendChat(desktop, phone, 'hello 👋')
  await sendChat(desktop, phone, '🎵')
  for (const page of [desktop, phone]) {
    const rows = await page.locator('#messages li').allTextContents()
    assert.equal(rows.length, 8)
    assert.deepEqual(rows.slice(3).map(row => row.split('  ')[1]), ['❤️ 👍🏽🪩', '🔥', '🥳', 'hello 👋', '🎵'])
  }
  await desktop.getByRole('button', { name: 'Breakdance' }).waitFor()
  assert.equal(gestures.length, 0)
  await desktop.locator('#message').fill('keep this draft')
  await desktop.getByRole('button', { name: 'Wave', exact: true }).click()
  await phone.locator('#messages li').last().filter({ hasText: '🎵 🙌' }).waitFor()
  assert.equal(await desktop.locator('#message').inputValue(), 'keep this draft')
  assert.deepEqual(gestures.map(g => g.kind), ['wave', 'wave'])
  assert.equal(gestures[0].startedAt, gestures[1].startedAt)
  assert.equal(gestures[0].releaseAfter, Infinity)
  assert.ok(Number.isFinite(gestures[1].releaseAfter))
  const burst = ['❤️', '🤩', '🔥', '🥳', '🤸', '🙌', '❤️', '🤩', '🔥', '🥳', '🤸', '🙌']
  let reconnected = false
  desktop.on('websocket', socket => {
    if (socket.url().includes('/ws?')) reconnected = true
  })
  const immediate = await desktop.locator('#chat-reactions').evaluate((bar, emojis) => {
    const row = document.querySelector('#messages li:last-child')
    const buttons = [...bar.children]
    return emojis.map(emoji => {
      const before = row.textContent
      buttons.find(button => button.textContent === emoji).click()
      return row.textContent === before + ' ' + emoji
    })
  }, burst)
  assert.ok(immediate.every(Boolean))
  for (const page of [phone, desktop]) {
    const row = page.locator('#messages li').last()
    await row.filter({ hasText: '🎵 🙌 ' + burst.join(' ') }).waitFor()
    assert.equal((await row.textContent()).split('  ')[1], '🎵 🙌 ' + burst.join(' '))
  }
  assert.equal(reconnected, false)
  assert.deepEqual(gestures.map(g => g.kind), ['wave', 'wave', 'breakdance'])
  await desktop.locator('#message').fill('Blocked')
  await desktop.locator('#message').press('Enter')
  await sendChat(desktop, phone, 'Still here')
  assert.equal(await desktop.locator('#messages li').filter({ hasText: /Alex\s+Blocked/ }).count(), 1)
  assert.equal(await phone.locator('#messages li').filter({ hasText: 'Blocked' }).count(), 0)
  await desktop.locator('#avatar').click()
  await desktop.locator('#avatar-designer').getByLabel('Nickname').fill('Blocked')
  await desktop.getByText('Done', { exact: true }).click()
  await desktop.getByText('Please pick another nickname.').waitFor()
  assert.equal(await desktop.evaluate(() => localStorage.getItem('party-name')), 'Alex')
  await desktop.locator('#chat-name').fill('Sky')
  await desktop.locator('#chat-name').press('Enter')
  await sendChat(desktop, phone, 'New name')
  assert.match(await phone.locator('#messages li').last().textContent(), /Sky\s+New name/)
  await phone.locator('#close-chat').tap()
  await phone.locator('#chat-toggle').waitFor()
  assert.deepEqual(await phone.locator('#portrait').boundingBox(), phonePortrait)
  assert.ok(await phone.locator('#media-controls').isVisible())
  await phone.setViewportSize({ width: 844, height: 390 })
  await phone.locator('[data-symbol=x]').tap()
  await phone.locator('#dance[data-dance="3"]').waitFor()
  await snapshot(phone, 'landscape')
  await phone.reload({ waitUntil: 'domcontentloaded' })
  await phone.waitForSelector('#hud:visible')
  assert.equal(await pauseAway.isChecked(), false)
  assert.equal(await night.getAttribute('aria-pressed'), 'true')
  await night.tap()
  assert.equal(await night.getAttribute('title'), 'Switch to night')
  assert.equal(await phone.locator('#profile-setup').count(), 0)
  assert.equal(await phone.evaluate(() => localStorage.getItem('party-confirmed-name')), 'Kira')
  await phone.close()
  await desktop.getByText('1 online').waitFor()
  await desktop.keyboard.press('Escape')
  await desktop.locator('#chat-toggle').waitFor()
  // Headless Chrome still delivers animation frames to an unfocused tab.
  const session = await desktop.context().newCDPSession(desktop)
  await session.send('Emulation.setFocusEmulationEnabled', { enabled: false })
  const other = await desktop.context().newPage()
  await other.bringToFront()
  await desktop.waitForFunction(() => !document.hasFocus())
  // An unfocused window keeps rendering unless the player opts into pausing.
  await desktop.setViewportSize({ width: 1280, height: 768 })
  await desktop.waitForFunction(() => document.querySelector('#scene').width === 1280)
  await desktop.setViewportSize({ width: 1366, height: 768 })
  await desktop.waitForFunction(() => document.querySelector('#scene').width === 1366)
  await desktop.locator('#pause-away').evaluate(input => input.click())
  assert.equal(await desktop.evaluate(() => localStorage.getItem('party-pause-away')), 'true')
  await desktop.setViewportSize({ width: 1200, height: 768 })
  await desktop.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  assert.equal(await desktop.locator('#scene').evaluate(canvas => canvas.width), 1366)
  await desktop.bringToFront()
  await desktop.waitForFunction(() => document.querySelector('#scene').width === 1200)
  await desktop.keyboard.press('p')
  await desktop.locator('#pause:visible').waitFor()
  await other.bringToFront()
  await desktop.setViewportSize({ width: 1366, height: 768 })
  await other.close()
  await desktop.bringToFront()
  await session.detach()
  const frozen = await desktop.locator('#fps').textContent()
  await desktop.keyboard.press('w')
  await desktop.waitForTimeout(300)
  assert.equal(await desktop.locator('#fps').textContent(), frozen)
  assert.equal(await desktop.locator('#scene').evaluate(canvas => canvas.width), 1200)
  await desktop.keyboard.press('p')
  await desktop.locator('#pause').waitFor({ state: 'hidden' })
  await desktop.waitForFunction(() => document.querySelector('#scene').width === 1366)
  await desktop.keyboard.press('a')
  assert.ok(await desktop.locator('#avatar-designer').isHidden())
  await desktop.keyboard.press('Enter')
  await desktop.locator('#message').waitFor()
  await desktop.locator('#chat-controls #avatar').click()
  await desktop.getByText('Appearance', { exact: true }).click()
  await desktop.waitForTimeout(800)
  await snapshot(desktop, 'appearance')
  await desktop.getByText('Done', { exact: true }).click()
  await desktop.mouse.move(650, 540)
  await desktop.mouse.wheel(0, -80)
  await desktop.keyboard.press('Space')
  await desktop.waitForTimeout(1300)
  assert.deepEqual(errors, [])
  console.log('Passed desktop and phone interaction checks')
  if (process.env.BENCH) {
    const guestCount = Number(process.env.GUESTS || 0)
    for (let i = 0; i < guestCount; i++) addGuest(url, i)
    await desktop.getByText((guestCount + 1) + ' online', { exact: true }).waitFor()
    console.log('Simulated WebSocket guests', guestCount)
    await desktop.waitForTimeout(2500)
    console.log(
      'GPU',
      await desktop.evaluate(() => {
        const gl = document.querySelector('#scene').getContext('webgl2')
        const extension = gl.getExtension('WEBGL_debug_renderer_info')
        return extension && gl.getParameter(extension.UNMASKED_RENDERER_WEBGL)
      })
    )
    async function sample(label, durationMs = 0) {
      const frameStats = await desktop.evaluate(async duration => {
        const canvas = document.querySelector('#scene')
        const frames = [await new Promise(resolve => requestAnimationFrame(resolve))]
        do {
          frames.push(await new Promise(resolve => requestAnimationFrame(resolve)))
        } while (duration ? frames.at(-1) - frames[0] < duration : frames.length <= 360)
        const deltas = frames.slice(1).map((t, i) => t - frames[i]).sort((a, b) => a - b)
        return {
          width: canvas.width,
          height: canvas.height,
          frames: deltas.length,
          fps: +(deltas.length * 1000 / (frames.at(-1) - frames[0])).toFixed(1),
          p95ms: +deltas[Math.ceil(deltas.length * .95) - 1].toFixed(1),
          over25ms: deltas.filter(ms => ms > 25).length,
          videoVisible: !!document.querySelector('[data-video-interactive]')
        }
      }, durationMs)
      console.log(label, frameStats)
    }
    await snapshot(desktop, 'floor')
    await sample('On the floor')
    await desktop.keyboard.down('w')
    await desktop.mouse.move(770, 360)
    await desktop.mouse.down()
    await Promise.all([
      sample('Moving and orbiting'),
      desktop.mouse.move(1150, 425, { steps: 280 }).then(() => desktop.mouse.up())
    ])
    await desktop.keyboard.up('w')
    await snapshot(desktop, 'walk')
    if (openAir) {
      // Start from the same camera and travel for the same time even on slower GPUs.
      const [x, , z] = stagePoint(.05, 0, 28.15)
      await desktop.evaluate(position => sessionStorage.setItem('bench-spawn', JSON.stringify(position)), {
        x, z, turn: stageYaw - Math.PI, view: { yaw: stageYaw, pitch: .164, zoom: 5.25 }
      })
      let nudgePackets = 0
      desktop.on('websocket', socket => socket.on('framesent', ({ payload }) => {
        if (payload[0] === crowdPacket) nudgePackets++
      }))
      await desktop.reload({ waitUntil: 'domcontentloaded' })
      await desktop.waitForSelector('#hud:visible')
      await desktop.waitForTimeout(3300)
      const keys = ['c', 'v', 'w', 'Space']
      for (const key of keys) await desktop.keyboard.down(key)
      await sample('Jumping through the crowd with bubbles and foam', 4200)
      for (const key of keys) await desktop.keyboard.up(key)
      console.log('Crowd nudge packets', nudgePackets)
      await snapshot(desktop, 'sprays')
    }
    assert.deepEqual(errors, [])
  }
} finally {
  for (const guest of guests) guest.close()
  await browser?.close()
  server.kill()
  await server.exited
  rmSync(store, { recursive: true, force: true })
}
