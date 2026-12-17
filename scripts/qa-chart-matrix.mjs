import assert from 'node:assert/strict'
import { launchBrowser } from './browser.mjs'
import { openGame } from './capture.mjs'
import { LEVELS, chapterRange, chapter } from '../src/campaign.js'

// Одна настоящая карта из каждой главы за запуск; 20 разных смещений покрывают все 500.
// Читаем геометрию текста, а не пересечения декоративных теней и прозрачных краёв.
const offset = Number(process.argv[2] ?? 0)
assert.ok(Number.isInteger(offset) && offset >= 0)
const sizes = [
  [320, 568],
  [568, 320],
  [768, 1024],
  [1280, 720],
]
const browser = await launchBrowser()
const issues = []
try {
  for (let ch = 0; ch <= chapter(LEVELS); ch++) {
    const { first, count } = chapterRange(ch)
    const level = first + (offset % count)
    const page = await openGame(browser, level)
    page.on('console', (m) => {
      if (m.type() === 'error') issues.push([level, m.text()])
    })
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height })
      const bad = await page.evaluate(async () => {
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        const items = [
          ...document.querySelectorAll(
            '#menu,#ours,#theirs,#mission,#bay,.flag,.rate,.forecast:not([hidden]),.charter-mark,#rule,footer'
          ),
        ]
          .map((el) => {
            const range = document.createRange()
            range.selectNodeContents(el)
            const b = el.closest('.island') ? range.getBoundingClientRect() : el.getBoundingClientRect()
            return [el.id || el.parentElement.id + '.' + el.className, b]
          })
          .filter(([, b]) => b.width && b.height)
        const found = []
        for (const [i, [name, a]] of items.entries()) {
          if (a.left < -0.5 || a.top < -0.5 || a.right > innerWidth + 0.5 || a.bottom > innerHeight + 0.5)
            found.push(name)
          for (const [other, b] of items.slice(i + 1)) {
            const w = Math.min(a.right, b.right) - Math.max(a.left, b.left),
              h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
            if (w > 0.8 && h > 0.8) found.push([name, other, +w.toFixed(1), +h.toFixed(1)])
          }
        }
        return found
      })
      if (bad.length) issues.push([level, width, height, bad])
    }
    await page.close()
  }
} finally {
  await browser.close()
}
console.log(JSON.stringify({ offset, boards: chapter(LEVELS) + 1, sizes, issues }))
assert.equal(issues.length, 0, 'Подписи карты или ошибки консоли')
