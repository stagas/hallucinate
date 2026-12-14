import { strict as assert } from 'node:assert'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { spawnZ } from '../src/actors.ts'
import { streetLooks } from '../src/character-style.ts'
import { C_NICKNAME, encodeClientChat } from '../src/chat-protocol.ts'
import { stagePoint, stageYaw } from '../src/open-air.ts'
import { angleToProtocol, encodeClientMotion, protocolVersion, sceneToProtocol } from '../src/protocol.ts'

const openAir = process.env.STAGE === 'open-air'
const store = mkdtempSync(join(tmpdir(), 'party-browser-'))
const server = Bun.spawn([process.execPath, '--no-env-file', 'server.ts'], {
  env: { ...process.env, HOST: '127.0.0.1', PORT: '0', PARTY_STORAGE: store },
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
  async function enter(mobile) {
    const page = await browser.newPage({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 768 },
      isMobile: mobile,
      hasTouch: mobile,
      deviceScaleFactor: mobile ? 2 : 1
    })
    page.setDefaultTimeout(12000)
    page.on('pageerror', error => {
      console.error(error)
      errors.push(error.message)
    })
    if (!process.env.LIVE_MUSIC) await page.route('https://www.youtube.com/**', route => route.abort())
    if (openAir) {
      const [x, , z] = stagePoint(0, 0, 30)
      await page.addInitScript(position => localStorage.setItem('party-position', JSON.stringify(position)), { x, z, turn: stageYaw - Math.PI })
    }
    await page.goto(url + (mobile ? '?fps' : '?fps&native'), { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('#hud:visible')
    return page
  }
  async function snapshot(page, file) {
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, file + '.jpg'), quality: 90, scale: 'css' })
  }
  const desktop = await enter(false)
  const phone = await enter(true)
  for (const page of [desktop, phone]) await page.getByText('2 online').waitFor()
  await phone.locator('#mobile-joystick').waitFor()
  await phone.locator('#help').tap()
  const economy = phone.getByLabel('Adaptive Economy')
  assert.ok(await economy.isChecked())
  await economy.tap()
  await phone.waitForFunction(() => document.querySelector('#scene').width === innerWidth * devicePixelRatio)
  assert.equal(await phone.evaluate(() => localStorage.getItem('party-adaptive-economy')), 'false')
  await economy.tap()
  await phone.waitForFunction(() => document.querySelector('#scene').width < innerWidth * devicePixelRatio)
  await phone.getByLabel('Close settings').tap()
  assert.equal(await phone.locator('#dance').innerText(), '')
  assert.ok(!(await desktop.locator('#chat-toggle').innerText()).includes('Global chat'))
  assert.ok(!(await desktop.locator('#avatar').innerText()).includes('Avatar'))
  await snapshot(phone, 'touch')
  await phone.locator('[data-symbol=x]').tap()
  await phone.locator('#dance[data-dance="2"]').waitFor()
  await phone.locator('[data-symbol=triangle]').tap()
  await phone.locator('#avatar').tap()
  await phone.locator('[autocomplete=nickname]').fill('Kira')
  assert.equal(await phone.locator('[data-setting=ageIndex]').count(), 0)
  assert.ok(await phone.locator('#avatar-designer svg.phosphor-icon:visible').count() >= 4)
  await snapshot(phone, 'profile')
  await phone.getByText('Wardrobe', { exact: true }).tap()
  await phone.waitForTimeout(1000)
  await snapshot(phone, 'wardrobe')
  await phone.getByText('Done', { exact: true }).tap()
  await phone.locator('#chat-toggle').tap()
  await phone.locator('#message').fill('See you by the booth')
  await phone.locator('#send button').tap()
  await desktop.locator('#chat-toggle i:visible').waitFor()
  await desktop.keyboard.press('Enter')
  await desktop.locator('#chat-name').fill('Alex')
  assert.ok(await desktop.locator('#message').isHidden())
  await desktop.locator('#chat-name').press('Enter')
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
  await sendChat(desktop, phone, '❤️')
  await sendChat(desktop, phone, '👍🏽🪩')
  await sendChat(phone, desktop, '🔥')
  await sendChat(desktop, phone, '🥳')
  await sendChat(desktop, phone, 'hello 👋')
  await sendChat(desktop, phone, '🎵')
  for (const page of [desktop, phone]) {
    const rows = await page.locator('#messages li').allTextContents()
    assert.equal(rows.length, 8)
    assert.deepEqual(rows.slice(3).map(row => row.split('  ')[1]), ['❤️ 👍🏽🪩', '🔥', '🥳', 'hello 👋', '🎵'])
  }
  await phone.locator('#close-chat').tap()
  await phone.setViewportSize({ width: 844, height: 390 })
  await phone.locator('[data-symbol=x]').tap()
  await phone.locator('#dance[data-dance="3"]').waitFor()
  await snapshot(phone, 'landscape')
  await phone.close()
  await desktop.getByText('1 online').waitFor()
  await desktop.keyboard.press('Escape')
  await desktop.keyboard.press('p')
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
    async function sample(label) {
      const frameStats = await desktop.evaluate(async () => {
        const canvas = document.querySelector('#scene')
        const frames = []
        for (let i = 0; i <= 360; i++) frames.push(await new Promise(resolve => requestAnimationFrame(resolve)))
        const deltas = frames.slice(1).map((t, i) => t - frames[i]).sort((a, b) => a - b)
        return {
          width: canvas.width,
          height: canvas.height,
          frames: deltas.length,
          fps: +(360000 / (frames.at(-1) - frames[0])).toFixed(1),
          p95ms: +deltas[341].toFixed(1),
          videoVisible: Array.from(document.querySelectorAll('#berghain-video-wall,#open-air-video-wall')).some(wall => wall.style.clipPath.startsWith('polygon'))
        }
      })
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
    assert.deepEqual(errors, [])
  }
} finally {
  for (const guest of guests) guest.close()
  await browser?.close()
  server.kill()
  await server.exited
  rmSync(store, { recursive: true, force: true })
}
