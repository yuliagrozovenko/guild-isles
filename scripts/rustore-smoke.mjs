import assert from 'node:assert/strict'
import { readFile, mkdir } from 'node:fs/promises'
import { unzipSync } from 'fflate'
import { launchBrowser } from './browser.mjs'
import { checkLateMaps } from './smoke-layout.mjs'
import { fresh } from '../src/campaign.js'
import { SAVE_KEY } from '../src/platform.js'

const origin = 'https://guild-isles.invalid/'
const profile = (mode) => SAVE_KEY + ':rustore' + (mode === 'demo' ? '_demo' : '')
const browser = await launchBrowser()
const unexpected = []
const captures = 'dist/android/screens'
await mkdir(captures, { recursive: true })

async function open(mode, { seed, viewport = { width: 360, height: 640 } } = {}) {
  const file = await readFile('dist/android/guild-isles-' + mode + '.apk')
  const body = unzipSync(file)['assets/index.html']
  const page = await browser.newPage({
    viewport,
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce',
    deviceScaleFactor: 3,
  })
  page.on('pageerror', (e) => unexpected.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') unexpected.push(m.text())
  })
  page.setDefaultTimeout(7500)
  await page.route('**/*', (r) => {
    if (r.request().url() === origin && r.request().isNavigationRequest())
      return r.fulfill({ contentType: 'text/html; charset=UTF-8', body: Buffer.from(body) })
    unexpected.push(r.request().url())
    return r.abort()
  })
  await page.addInitScript(
    ({ key, seed }) => {
      // Чужое сохранение не должно стать стартовой картой Android.
      localStorage.setItem(
        'guild_isles_expeditions_v1:browser',
        JSON.stringify({
          v: 1,
          level: 3,
          stars: [2, 2],
          owned: [0],
          sound: true,
          updated: 1,
          credits: 456,
          skin: 0,
        })
      )
      if (seed !== undefined && !localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(seed))
    },
    { key: profile(mode), seed }
  )
  await page.goto(origin)
  await page.waitForSelector('#i0')
  await page.waitForFunction(() => !!window.guildAndroid)
  await page.evaluate(() => document.fonts.ready)
  return page
}
const act = (page, id) => page.tap('[data-act="' + id + '"]')
const back = (page) => page.evaluate(() => window.guildAndroid.back())
const read = (page, mode) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), profile(mode))
const shoot = async (page, file) => {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
  await page.screenshot({ path: captures + '/' + file + '.jpg', quality: 94, animations: 'disabled' })
}

try {
  for (const mode of ['debug', 'demo']) {
    const page = await open(mode)
    assert.equal(await page.textContent('#turn'), '1/22')
    await page.getByRole('status', { name: 'Ход 1/22', exact: true }).waitFor()
    if (mode === 'debug') await shoot(page, '01-harbour')
    await page.tap('#half')
    await page.tap('#i1')
    await page.waitForFunction(() => document.getElementById('turn').textContent === '2/22')
    assert.equal((await read(page, mode)).run.turn, 2)
    await page.getByRole('status', { name: 'Ход 2/22', exact: true }).waitFor()
    await page.evaluate(() => window.guildAndroid.pause(true))
    assert.ok(await page.locator('#game').evaluate((el) => el.inert))
    await page.setViewportSize({ width: 640, height: 360 })
    await page.evaluate(() => window.guildAndroid.pause(false))
    assert.ok(await page.locator('#modal').isVisible())
    assert.equal(await back(page), false, 'Back в меню запрашивает подтверждение Android')
    await act(page, 'play')
    await page.reload()
    await page.waitForSelector('#i0')
    assert.equal(await page.textContent('#turn'), '2/22')
    await page.getByRole('status', { name: 'Ход 2/22', exact: true }).waitFor()
    await page.setViewportSize({ width: 360, height: 640 })
    assert.equal(await back(page), true)
    await act(page, 'shop')
    assert.equal(
      await page.locator('[data-act=login],[data-act=ad],[data-act=create],[data-act=enter]').count(),
      0
    )
    if (mode === 'demo') {
      await act(page, 'guild_isles_100')
      await act(page, 'cancel')
      assert.equal((await read(page, mode)).credits, 0)
      for (const id of ['guild_isles_100', 'guild_isles_500', '4', 'pearl_fleet']) {
        await act(page, id)
        await act(page, 'confirm')
        await page.waitForSelector('[data-act=confirm]', { state: 'detached' })
      }
      const state = await read(page, mode)
      assert.equal(state.credits, 600)
      assert.ok(state.demoFlag && state.demoFleet && state.skin === 4)
      await page.reload()
      await page.waitForSelector('#i0')
      await page.tap('#menu')
      await act(page, 'shop')
      assert.match(await page.textContent('[data-act="4"]'), /Выбрано/)
      assert.match(await page.textContent('[data-act="toggle"]'), /вкл/)
      await act(page, 'toggle')
      assert.equal((await read(page, mode)).hideEffect, true)
      await page.evaluate(() => {
        Storage.prototype.setItem = () => {
          throw new Error('test storage full')
        }
      })
      await act(page, 'guild_isles_100')
      await act(page, 'confirm')
      await page.waitForSelector('[data-act=confirm]', { state: 'detached' })
      assert.match(await page.textContent('#modal'), /Ничего не начислено/)
      assert.equal((await read(page, mode)).credits, 600)
      assert.equal(await read(page, 'debug'), null)
    } else {
      assert.equal(await page.locator('[data-act="4"],#preview').count(), 0)
      assert.doesNotMatch(await page.textContent('#modal'), /оплат|демо|реклам|покуп/i)
      assert.equal(await read(page, 'demo'), null)
      assert.equal(await back(page), true)
      await act(page, 'trial')
      await act(page, 'begin')
      await page.getByRole('status', { name: 'Ход 1/6', exact: true }).waitFor()
      await shoot(page, '02-beacons')
      assert.equal(await back(page), true)
      await act(page, 'campaign')
      assert.equal(await page.textContent('#turn'), '2/22')
    }
    assert.equal(
      await page.evaluate(
        () => JSON.parse(localStorage.getItem('guild_isles_expeditions_v1:browser')).credits
      ),
      456
    )
    await page.close()
    console.log(mode + ': APK content, touch, checkpoint, pause/Back, rotation, local shop isolation OK')
  }
  const last = await open('debug', { seed: { ...fresh(), level: 500, stars: Array(499).fill(3) } })
  assert.match(await last.textContent('#mission'), /500/)
  await shoot(last, '03-expedition')
  await last.close()
  await checkLateMaps((_, opts) => open('debug', opts), fresh())
  // Галерея планшета снимается из того же HTML внутри APK, не растягиваем телефон.
  for (const level of [1, 241, 500]) {
    const tablet = await open('debug', {
      viewport: { width: 800, height: 450 },
      seed: { ...fresh(), level, stars: Array(level - 1).fill(3) },
    })
    assert.match(await tablet.textContent('#mission'), new RegExp(String(level)))
    await shoot(tablet, 'tablet-' + level)
    await tablet.close()
  }
  const corrupt = await open('demo', { seed: { v: 9 } })
  await corrupt.tap('#menu')
  assert.match(await corrupt.textContent('#who'), /не перезапишет/)
  await act(corrupt, 'shop')
  await act(corrupt, 'guild_isles_500')
  await act(corrupt, 'confirm')
  assert.deepEqual(await read(corrupt, 'demo'), { v: 9 })
  await corrupt.close()
  assert.deepEqual(unexpected, [])
  console.log('APK HTML in Chromium only: no external requests, CSP errors, crashes or save overwrites')
} finally {
  await browser.close()
}
