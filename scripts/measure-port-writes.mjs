import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { fresh } from '../src/campaign.js'
import { SAVE_KEY } from '../src/platform.js'
import { launchBrowser } from './browser.mjs'

const [before, after = 'release/GuildIsles.html'] = process.argv.slice(2)
if (!before) throw Error('node scripts/measure-port-writes.mjs BASELINE.html [AFTER.html]')
const browser = await launchBrowser()
try {
  let reference, original
  for (const [phase, path] of [before, after].entries()) {
    for (let run = 1; run <= 3; run++) {
      const page = await browser.newPage({ viewport: { width: 320, height: 320 }, reducedMotion: 'reduce' })
      await page.addInitScript(({ key, state }) => localStorage.setItem(key, JSON.stringify(state)), {
        key: SAVE_KEY + ':browser',
        state: { ...fresh(), level: 500, stars: Array(500).fill(3), sound: false },
      })
      await page.goto(pathToFileURL(resolve(path)).href)
      await page.waitForSelector('#i1.available')
      await page.evaluate(() => document.fonts.ready)
      const { writes, scene } = await page.evaluate(() => {
        const get = (id) => document.getElementById(id)
        // Считаем записи наблюдателя, не время кадра или обновления GPU.
        const observer = new MutationObserver(() => {})
        observer.observe(get('game'), { attributes: true, childList: true, subtree: true })
        const scene = []
        function read() {
          return [
            get('turn').textContent,
            get('status').textContent,
            ...Array.from(document.querySelectorAll('.island'), (el) => [
              el.className,
              el.getAttribute('aria-label'),
              el.querySelector('.flag').textContent,
              el.querySelector('.rate').textContent,
              el.querySelector('.forecast:not([hidden])')?.textContent,
            ]),
          ]
        }
        for (let i = 0; i < 20; i++) {
          get('half').click()
          scene.push(read())
          get('inspect').click()
          scene.push(read())
        }
        const changes = observer.takeRecords()
        observer.disconnect()
        return {
          writes: {
            total: changes.length,
            children: changes.filter((m) => m.type === 'childList').length,
            labels: changes.filter((m) => m.attributeName === 'aria-label').length,
          },
          scene,
        }
      })
      reference ??= scene
      original ??= writes
      assert.deepEqual(scene, reference)
      if (phase) {
        assert.ok(writes.total < original.total)
        assert.ok(writes.children < original.children)
      }
      console.log(JSON.stringify({ phase: phase ? 'after' : 'before', run, ...writes }))
      await page.close()
    }
  }
} finally {
  await browser.close()
}
