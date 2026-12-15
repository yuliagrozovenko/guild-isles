import assert from 'node:assert/strict'
import { SAVE_KEY } from '../src/platform.js'

export async function checkBeaconTrial(open) {
  const page = await open('web', { viewport: { width: 320, height: 568 } })
  const tap = (id) => page.tap('#' + id)
  const act = (id) => page.tap('[data-act=' + id + ']')
  const board = () =>
    page.evaluate(() => ({
      turn: document.getElementById('turn').textContent,
      mission: document.getElementById('mission').textContent,
      rule: document.getElementById('rule').textContent,
      ports: [...document.querySelectorAll('.island')].map((e) => [
        e.className,
        e.getAttribute('aria-label'),
      ]),
    }))
  const storage = () => page.evaluate(() => JSON.stringify({ ...localStorage }))
  const result = async (label, turns) => {
    await page.waitForSelector('dialog[open] [data-act=retry]')
    assert.equal(await page.textContent('#modal-title'), label)
    assert.ok((await page.textContent('.watch-order')).includes('Ходов ' + turns + '/6'))
    assert.equal(await page.locator('.medals, [data-act=next], [data-act=shop]').count(), 0)
    assert.equal(await storage(), save)
  }

  // Действительно начать кампанию и зафиксировать партию, а не только запомнить нулевой профиль.
  await tap('i1')
  await page.waitForFunction(
    (key) => JSON.parse(localStorage.getItem(key))?.run?.turn === 2,
    SAVE_KEY + ':browser'
  )
  const campaign = await board()
  const save = await storage()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await page.waitForSelector('[data-act=trial]:focus')
  await page.keyboard.press('Enter')
  await page.waitForSelector('[data-act=begin]:focus')
  await page.keyboard.press('Enter')
  await page.waitForSelector('#i0:focus-visible')
  const start = await board()
  assert.equal(start.turn, '1/6')
  assert.match(start.rule, /Маяки 0\/2/)
  assert.equal(await page.locator('.home').count(), 2)
  assert.equal(await page.locator('.signal').count(), 2)
  assert.equal(await page.locator('#sea').evaluate((e) => e.getAnimations({ subtree: true }).length), 0)

  await tap('inspect')
  await tap('i2')
  await act('split')
  await page.keyboard.press('Escape')
  assert.equal(await page.getAttribute('#inspect', 'aria-pressed'), 'true')
  await tap('inspect')
  assert.deepEqual(await board(), start)
  for (const id of [2, 2, 4, 0, 2, 2, 4, 4, 5]) await tap('i' + id)
  await result('Оба маяка горят!', 5)
  await act('retry')
  assert.deepEqual(await board(), start)
  await page.setViewportSize({ width: 568, height: 320 })
  for (const id of ['wait', 'wait', 'i1', 'i3', 'i0', 'i2', 'i2', 'i4']) await page.press('#' + id, 'Enter')
  assert.equal(await page.textContent('#turn.last-turn'), '6/6')
  assert.equal(await page.textContent('#lit'), '1')
  await page.press('#i3', 'Space')
  await page.press('#i5', 'Enter')
  await result('Оба маяка горят!', 6)
  await act('retry')
  for (let turn = 1; turn <= 6; turn++) {
    assert.equal(await page.textContent('#turn'), turn + '/6')
    await tap('wait')
  }
  await result('Ходы закончились', 6)
  await act('retry')
  await page.setViewportSize({ width: 320, height: 320 })
  for (const id of ['wait', 'i1', 'i3', 'i0']) await tap(id)
  assert.equal(await page.textContent('#i2 .forecast'), '⚠')
  assert.match(await page.getAttribute('#i2', 'aria-label'), /Гавань будет потеряна/)
  await tap('inspect')
  await tap('i2')
  assert.match(await page.textContent('.route-card'), /Гавань будет потеряна/)
  await act('sail')
  await result('Порт потерян', 3)
  assert.match(await page.textContent('#modal'), /Гавань потеряна/)
  await act('retry')
  assert.deepEqual(await board(), start)
  await tap('i2')
  await tap('i2')
  for (const [width, height] of [
    [320, 320],
    [360, 360],
    [320, 568],
    [568, 320],
    [1024, 768],
  ]) {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    const problems = await page.evaluate(() => {
      const bad = []
      for (const el of document.querySelectorAll('.island,#menu,#inspect,#actions button')) {
        const box = el.getBoundingClientRect()
        if (
          document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest('button') !== el
        )
          bad.push(el.id)
      }
      for (const badge of document.querySelectorAll('.forecast:not([hidden])')) {
        const rect = badge.getBoundingClientRect()
        for (const other of document.querySelectorAll('.charter-mark,.flag')) {
          const box = other.getBoundingClientRect()
          if (
            Math.min(box.right, rect.right) - Math.max(box.left, rect.left) > 0.5 &&
            Math.min(box.bottom, rect.bottom) - Math.max(box.top, rect.top) > 0.5
          )
            bad.push(badge.parentElement.id + ' / ' + other.className)
        }
      }
      return bad
    })
    assert.deepEqual(problems, [], width + '×' + height)
  }
  await tap('build')
  await tap('i0')
  await tap('build')
  await result('Порт потерян', 3)
  assert.match(await page.textContent('#modal'), /Крепость потеряна/)
  await act('retry')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  // Выйти во время анимации, затем проверить, что старый ход не допишется поверх кампании.
  await tap('i2')
  await page.waitForSelector('#ship:not([hidden])')
  await page.keyboard.press('Escape')
  await act('campaign')
  assert.deepEqual(await board(), campaign)
  assert.equal(await storage(), save)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await tap('menu')
  await act('trial')
  await act('begin')
  assert.deepEqual(await board(), start)
  await tap('wait')
  await page.reload()
  await page.waitForSelector('#i1.is1')
  assert.deepEqual(await board(), campaign)
  assert.equal(await storage(), save)
  await page.close()
  console.log('Два маяка: обе победы, срок, потеря обоих видов портов, возврат кампании OK')
}
