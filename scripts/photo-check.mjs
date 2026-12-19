import { Database } from 'bun:sqlite'
import { strict as assert } from 'node:assert'
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { streetLooks } from '../src/character-style.ts'
import { placed, world } from '../src/layout.ts'

const storage = mkdtempSync(join(tmpdir(), 'party-photo-'))
const server = Bun.spawn([process.execPath, '--no-env-file', '--preload', './tests/mock-moderation.ts', 'server.ts'], {
  env: { ...process.env, HOST: '127.0.0.1', PORT: '0', PARTY_STORAGE: storage, ADMIN_PASSWORD: 'party photo test' },
  stdout: 'pipe',
  stderr: 'inherit'
})
let browser
const out = process.env.SHOTS
const shot = async (page, name) => {
  if (out) await page.screenshot({ path: join(out, name + '.jpg'), quality: 90, scale: 'css' })
}
const [x, z] = world(placed.fireLounge, 4.83, 0)
const wall = { x, z, turn: 2.094, view: { yaw: -Math.PI / 3, pitch: -.054, zoom: 3.15 } }
const yard = { x: 0, z: 30, turn: 0, view: { yaw: Math.PI, pitch: -.095, zoom: 4.8 } }
const club = { x: 0, z: -45, turn: Math.PI, view: { yaw: 0, pitch: -.19, zoom: 4.8 } }
let lastPage
try {
  const { value } = await server.stdout.getReader().read()
  const url = new TextDecoder().decode(value).trim().split(' ').at(-1)
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: [
      '--enable-gpu',
      '--use-angle=gl',
      '--ignore-gpu-blocklist',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding'
    ]
  })
  const errors = []
  let posts = 0
  async function enter(position, mobile = false) {
    const page = await browser.newPage({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1180, height: 760 },
      isMobile: mobile,
      hasTouch: mobile,
      deviceScaleFactor: mobile ? 2 : 1.5
    })
    lastPage = page
    page.setDefaultTimeout(22000)
    page.on('pageerror', err => {
      console.error(err)
      errors.push(String(err))
    })
    page.on('console', m => {
      if (m.text().includes('GL_INVALID')) errors.push(m.text())
    })
    page.on('request', req => {
      if (req.method() === 'POST' && req.url().includes('/api/photos')) posts++
    })
    await page.route('https://i.ytimg.com/**', r =>
      r.fulfill({
        contentType: 'image/svg+xml',
        headers: { 'access-control-allow-origin': '*' },
        body:
          '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><path fill="#00efb0" d="M0 0h640v360H0z"/><path fill="#5b23a3" d="M0 360L320 0L640 360Z"/><circle fill="#fa9a37" cx="320" cy="180" r="115"/><text x="320" y="185" text-anchor="middle" font-family="sans-serif" font-size="54">LIVE</text></svg>'
      }))
    await page.addInitScript(({ style, position, mobile }) => {
      localStorage.setItem('party-name', mobile ? 'Brook' : 'Juno')
      localStorage.setItem('party-avatar', JSON.stringify({ ...style, danceIndex: 3 }))
      localStorage.setItem('party-position', sessionStorage.getItem('photoPose') ?? JSON.stringify(position))
      localStorage.setItem('party-pause-away', 'false')
      window.YT = {
        Player: class {
          constructor(m, o) {
            this.frame = document.createElement('iframe')
            this.frame.style.background = 'purple'
            m.append(this.frame)
            this.events = o.events
            queueMicrotask(() => o.events.onReady({ target: this }))
          }
          getIframe() {
            return this.frame
          }
          loadVideoById() {
            this.playVideo()
          }
          playVideo() {
            queueMicrotask(() => this.events.onStateChange({ data: 1 }))
          }
          getCurrentTime() {
            return 1
          }
          mute() {}
          unMute() {}
          setVolume() {}
          pauseVideo() {}
          cueVideoById() {}
          seekTo() {}
          destroy() {}
        }
      }
    }, { style: streetLooks[mobile ? 3 : 2].style, position, mobile })
    await page.goto(url, { waitUntil: 'domcontentloaded' })
    await page.locator('#camera').waitFor()
    await page.waitForFunction(() => document.querySelector('#online').textContent.includes('online'))
    await page.waitForTimeout(600)
    return page
  }
  async function pose(page, position, query = '') {
    lastPage = page
    await page.evaluate(p => sessionStorage.setItem('photoPose', JSON.stringify(p)), position)
    await page.goto(url + '?test=' + Date.now() + query, { waitUntil: 'domcontentloaded' })
    await page.locator('#camera').waitFor()
    await page.waitForFunction(() => document.querySelector('#online').textContent.includes('online'))
    await page.waitForTimeout(850)
  }
  async function camera(page, name, mobile = false) {
    lastPage = page
    const before = await page.locator('#scene').evaluate(c => [c.width, c.height])
    if (mobile) await page.locator('#camera').tap()
    else await page.locator('#camera').click()
    await page.locator('.photo-print img').waitFor()
    await page.waitForTimeout(680)
    const dimensions = await page.locator('.photo-print img').evaluate(i => [i.naturalWidth, i.naturalHeight])
    const after = await page.locator('#scene').evaluate(c => [c.width, c.height])
    console.log(name, { before, dimensions, after })
    assert.deepEqual(dimensions, mobile ? [780, 1688] : [1770, 1140])
    if (new URL(page.url()).searchParams.has('native')) assert.deepEqual(after, dimensions)
    else assert.ok(after[0] < dimensions[0])
    if (name === 'outdoor-preview' || name === 'club-preview' || name === 'no-poster') {
      const teal = await page.locator('.photo-print img').evaluate(image => {
        const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')
        ctx.drawImage(image, 0, 0, 300, 150)
        const pixels = ctx.getImageData(0, 0, 300, 150).data
        let count = 0
        for (let i = 0; i < pixels.length; i += 4) if (pixels[i] < 45 && pixels[i + 1] > 200 && pixels[i + 2] > 135 && pixels[i + 2] < 220) count++
        return count
      })
      console.log('Poster pixels', teal)
      assert.equal(teal > 50, name !== 'no-poster')
    }
    await shot(page, name)
  }
  async function save(page) {
    await page.locator('#photo-accept').click()
    await page.locator('#photo-dialog').waitFor({ state: 'hidden', timeout: 12000 })
    const [photo] = await fetch(url + 'api/photos').then(r => r.json())
    console.log('Published', photo)
    return photo
  }
  const main = await enter(yard)
  await shot(main, 'outdoor')
  await main.locator('#scene').evaluate(c => {
    c.toBlob = fn => {
      delete c.toBlob
      fn(null)
    }
  })
  await main.locator('#camera').click()
  await main.getByText('Could not capture', { exact: false }).waitFor()
  await main.locator('#photo-close').click()
  await main.waitForFunction(() => document.querySelector('#scene').width < 1770)
  await camera(main, 'outdoor-preview')
  await main.locator('#photo-discard').click()
  assert.equal(posts, 0)
  await camera(main, 'outdoor-retake')
  await main.route('**/api/photos', r => r.fulfill({ status: 503 }), { times: 1 })
  await main.locator('#photo-accept').click()
  await main.getByRole('button', { name: 'Retry', exact: true }).waitFor()
  assert.equal((await fetch(url + 'api/photos').then(r => r.json())).length, 0)
  const pic = await save(main)
  assert.equal((await fetch(url + 'api/photos/' + pic.id + '.webp')).status, 200)
  await pose(main, club, '&native')
  await camera(main, 'club-preview')
  const second = await save(main)
  // Fill a second page in the temporary gallery without bypassing the posting limit in the app.
  const dir = join(storage, 'photos')
  const db = new Database(join(dir, 'gallery.sqlite'))
  for (let i = 0; i < 34; i++) {
    const id = String(i).padStart(32, '0')
    for (const suffix of ['.webp', '.thumb.webp']) copyFileSync(join(dir, (i % 3 === 0 ? pic : second).id + suffix), join(dir, id + suffix))
    db.query('INSERT INTO photos(id,owner) VALUES(?,?)').run(id, 'seed' + i)
  }
  db.close()
  await pose(main, wall)
  await main.keyboard.press('e')
  await main.locator('#venue[data-gallery]').waitFor()
  await main.waitForTimeout(600)
  await shot(main, 'wall')
  console.log('Wall ready')
  const phone = await enter(wall, true)
  await camera(phone, 'phone-preview', true)
  const third = await save(phone)
  await main.bringToFront()
  await main.waitForTimeout(900)
  await shot(main, 'wall2')
  await camera(main, 'wall-preview')
  await main.locator('#photo-discard').click()
  lastPage = phone
  await phone.bringToFront()
  await phone.locator('#prompt').tap()
  await phone.locator('#venue[data-gallery]').waitFor()
  await phone.waitForTimeout(700)
  await shot(phone, 'wall-mobile')
  console.log('Both players at the wall')
  const galleryPhotos = await (await fetch(url + 'api/photos')).json()
  galleryPhotos.push(...await (await fetch(url + 'api/photos?before=' + galleryPhotos.at(-1).sequence)).json())
  async function check(page, i) {
    await page.locator('#photo-stage img[src*="' + galleryPhotos[i].id + '"]').waitFor()
    await page.waitForTimeout(750)
    assert.equal(await page.locator('#photo-stage img').count(), 1)
  }
  async function swipe(page, x, y, x2, y2) {
    const cdp = await page.context().newCDPSession(page)
    for (const [type, tx, ty] of [['touchStart', x, y], ['touchMove', x2, y2], ['touchEnd', x2, y2]]) {
      await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: tx, y: ty }] })
      if (type !== 'touchEnd') await page.waitForTimeout(80)
    }
    await cdp.detach()
    await page.waitForTimeout(500)
  }
  lastPage = main
  await main.bringToFront()
  await main.mouse.click(389, 255)
  await check(main, 0)
  await main.context().grantPermissions(['clipboard-write', 'clipboard-read'])
  await main.locator('#photo-link').click()
  assert.equal(await main.evaluate(() => navigator.clipboard.readText()), url + 'api/photos/' + third.id + '.webp')
  await shot(main, 'carousel')
  assert.equal(await main.locator('#photo-remove').isVisible(), false)
  await main.keyboard.press('ArrowRight')
  await check(main, 1)
  await main.locator('#photo-back').click()
  await check(main, 0)
  await main.keyboard.press('Escape')
  await main.locator('#photo-dialog').waitFor({ state: 'hidden' })
  await main.mouse.move(390, 255)
  await main.mouse.wheel(0, 120)
  await main.waitForTimeout(500)
  await main.mouse.click(390, 255)
  await check(main, 3)
  await shot(main, 'scrolled')
  await main.locator('#photo-close').click()
  await main.locator('#photo-dialog').waitFor({ state: 'hidden' })
  await main.mouse.move(390, 255)
  for (let i = 0; i < 7; i++) {
    await main.mouse.wheel(0, 100)
    await main.waitForTimeout(150)
  }
  await main.waitForTimeout(700)
  await main.mouse.click(795, 390)
  await check(main, 29)
  await main.keyboard.press('ArrowRight')
  await check(main, 30)
  console.log('Desktop cross-page carousel passed')
  lastPage = phone
  await phone.bringToFront()
  await swipe(phone, 89, 355, 89, 300)
  await phone.touchscreen.tap(89, 355)
  await check(phone, 3)
  await shot(phone, 'mobile-carousel')
  await swipe(phone, 307, 420, 119, 420)
  await check(phone, 4)
  await phone.locator('#photo-close').tap()
  console.log('Closing mobile carousel')
  await phone.locator('#photo-dialog').waitFor({ state: 'hidden' })
  await swipe(phone, 89, 355, 89, 412)
  await phone.touchscreen.tap(89, 355)
  await check(phone, 0)
  assert.equal(await phone.locator('#photo-remove').isVisible(), true)
  await phone.locator('#photo-remove').tap()
  await phone.getByRole('button', { name: 'Confirm delete' }).tap()
  console.log('Confirming photo deletion')
  await phone.locator('#photo-dialog').waitFor({ state: 'hidden' })
  assert.equal((await fetch(url + 'api/photos/' + third.id + '.webp')).status, 404)
  console.log('Touch and deletion passed')
  await phone.close()
  lastPage = main
  await main.bringToFront()
  // Removing a newer photo in another browser must not dislodge the selected card.
  await check(main, 30)
  await main.keyboard.press('ArrowLeft')
  await check(main, 29)
  await main.keyboard.press('Escape')
  await main.locator('#photo-dialog').waitFor({ state: 'hidden' })
  await main.keyboard.press('e')
  await main.locator('#venue[data-gallery]').waitFor({ state: 'detached' })
  await main.route('https://i.ytimg.com/**', r => r.abort())
  await pose(main, club)
  await camera(main, 'no-poster')
  if (out) console.log('All shots recorded', out)
  assert.deepEqual(errors, [])
} catch (error) {
  if (lastPage) await shot(lastPage, 'failure').catch(() => {})
  throw error
} finally {
  await browser?.close()
  server.kill()
  await server.exited
  rmSync(storage, { recursive: true, force: true })
}
