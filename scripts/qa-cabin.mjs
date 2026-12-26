import { launchBrowser } from './browser.mjs'
import { openGame, trial } from './capture.mjs'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'

const out = process.argv[2]
if (out) await mkdir(out, { recursive: true })
const browser = await launchBrowser()
try {
  for (const [width, height] of [
    [320, 568],
    [568, 320],
    [768, 1024],
    [1280, 720],
  ]) {
    const p = await openGame(browser, 1)
    await p.setViewportSize({ width, height })
    const capture = async (slug) => {
      if (out) await p.screenshot({ path: out + '/' + slug + '-' + width + '.jpg', quality: 84 })
    }
    const act = (id) => p.locator('[data-act="' + id + '"]')
    await p.click('#menu')
    await capture('menu')
    const geometry = await p.locator('dialog').evaluate((el) => ({
      h: el.clientHeight,
      scroll: el.scrollHeight,
      w: el.clientWidth,
      sw: el.scrollWidth,
      buttons: [...el.querySelectorAll('button')].map((b) => ({
        label: b.textContent,
        width: b.offsetWidth,
        height: b.offsetHeight,
      })),
    }))
    assert.ok(geometry.sw <= geometry.w + 1, JSON.stringify(geometry))
    assert.ok(geometry.buttons.every((b) => b.height >= 44 && b.width >= 44))
    await act('map').click()
    await p.getByRole('button', { name: 'Этап 1, звёзд: 0 из 3', exact: true }).waitFor()
    assert.equal(await act('1').getAttribute('aria-current'), 'step')
    assert.ok(await p.getByRole('button', { name: 'Этап 2, закрыт', exact: true }).isDisabled())
    await act('back').click()
    await act('help').click()
    const summaries = p.locator('.sailing-guide summary')
    assert.equal(await summaries.count(), 6)
    for (const idx of [1, 2, 3, 4, 5]) {
      const row = summaries.nth(idx)
      await row.focus()
      await row.press('Enter')
      assert.equal(await row.evaluate((e) => e.parentElement.open), true)
      await row.press('Enter')
    }
    await act('back').click()
    await act('play').click()
    await trial(p)
    for (const n of [2, 2, 4, 0, 2, 2, 4, 4, 5]) await p.tap('#i' + n)
    assert.equal(await p.textContent('#modal-title'), 'Оба маяка горят!')
    await act('log').click()
    await capture('journal')
    await p.keyboard.press('ArrowLeft')
    await p.keyboard.press('ArrowRight')
    await p.close()
    console.log(JSON.stringify({ width, height, ...geometry }))
  }
} finally {
  await browser.close()
}
