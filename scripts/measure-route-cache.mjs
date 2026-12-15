import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fresh } from '../src/campaign.js'
import { launchBrowser } from './browser.mjs'

const [before, after = 'release/GuildIsles.html'] = process.argv.slice(2)
if (!before) throw Error('node scripts/measure-route-cache.mjs BASELINE.html [AFTER.html]')
const browser = await launchBrowser()
const results = []
try {
  for (const path of [before, after]) {
    const html = await readFile(path)
    for (let run = 1; run <= 3; run++) {
      const page = await browser.newPage({ viewport: { width: 320, height: 568 }, reducedMotion: 'reduce' })
      await page.addInitScript(
        (state) => {
          localStorage.setItem('guild_isles_v1:browser', JSON.stringify(state))
          window.boardCopies = 0
          const map = Array.prototype.map
          Array.prototype.map = function (f, thisArg) {
            const copy = map.call(this, f, thisArg)
            // Считаем только копии всех портов для пробного хода, а не
            // карту маршрутов, подписи или коллекции DOM.
            if (this[0]?.adj && copy[0]?.adj === this[0].adj && copy[0] !== this[0]) window.boardCopies++
            return copy
          }
        },
        { ...fresh(), level: 500, stars: Array(499).fill(3), sound: false }
      )
      await page.route('**/*', (route) =>
        route.request().url() === 'https://test.invalid/'
          ? route.fulfill({ contentType: 'text/html; charset=utf-8', body: html })
          : route.abort()
      )
      await page.goto('https://test.invalid/')
      await page.waitForSelector('#i1.available')
      const metrics = await page.evaluate(() => {
        const click = (id) => document.querySelector(id).click()
        window.boardCopies = 0
        for (let i = 0; i < 24; i++) click('#half')
        for (let i = 0; i < 16; i++) click('#inspect')
        click('#inspect')
        click('#i1')
        for (let i = 0; i < 10; i++) {
          click('[data-act=split]')
          click('[data-act=full]')
        }
        click('[data-act=discard]')
        return {
          copies: window.boardCopies,
          turn: document.querySelector('#turn').textContent,
          visible: [...document.querySelectorAll('.forecast:not([hidden])')].map((n) => n.textContent),
          fleets: [...document.querySelectorAll('.flag')].map((n) => n.textContent),
          stored: localStorage.getItem('guild_isles_expeditions_v1:browser'),
        }
      })
      assert.equal(metrics.turn, '1/20')
      assert.equal(metrics.stored, null)
      results.push({ path, run, ...metrics })
      await page.close()
    }
  }
  const { copies, path, run, ...baseline } = results[0]
  for (const result of results) {
    const { copies, path, run, ...scene } = result
    assert.deepEqual(scene, baseline)
    console.log(JSON.stringify({ path, run, copies }))
  }
  for (const result of results.slice(3)) assert.ok(result.copies < copies / 3)
} finally {
  await browser.close()
}
