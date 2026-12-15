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

  const coach = page.locator('.trial-coach')
  const summary = coach.locator('summary')
  const tip = coach.locator('p')
  const defeat = async ({ title, turns, held, reason, hint, keyboard = false }) => {
    await result(title, turns)
    assert.equal(await page.textContent('.watch-order'), `◆ Маяки ${held}/2 · Ходов ${turns}/6`)
    assert.match(await page.locator('#modal > p').nth(1).textContent(), reason)
    assert.equal(await coach.count(), 1)
    assert.equal(await summary.textContent(), 'Что попробовать')
    assert.equal(await tip.isVisible(), false)
    assert.ok(
      await page.locator('#modal').evaluate((dialog) => {
        const d = dialog.getBoundingClientRect()
        return [...dialog.querySelectorAll('button, summary')].every((element) => {
          const r = element.getBoundingClientRect()
          return r.top >= d.top && r.bottom <= d.bottom && r.right <= d.right && r.left >= d.left
        })
      }),
      'Повтор, возврат и переключатель подсказки доступны без прокрутки'
    )
    const after = await board()
    const toggle = async (opening) => {
      if (!keyboard) await summary.tap()
      else if (opening) {
        await page.waitForSelector('[data-act=retry]:focus')
        await page.keyboard.press('Tab')
        await page.waitForSelector('[data-act=campaign]:focus-visible')
        await page.keyboard.press('Tab')
        await page.waitForSelector('.trial-coach summary:focus-visible')
        await page.keyboard.press('Space')
      } else {
        await page.waitForSelector('.trial-coach summary:focus-visible')
        await page.keyboard.press('Enter')
      }
    }
    await toggle(true)
    await tip.waitFor({ state: 'visible' })
    assert.match(await tip.innerText(), hint)
    assert.equal(await coach.evaluate((el) => el.getAnimations({ subtree: true }).length), 0)
    await toggle(false)
    await tip.waitFor({ state: 'hidden' })
    assert.deepEqual(await board(), after)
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
  assert.equal(await coach.count(), 0)
  await act('retry')
  assert.deepEqual(await board(), start)
  await page.setViewportSize({ width: 568, height: 320 })
  for (const id of ['wait', 'wait', 'i1', 'i3', 'i0', 'i2', 'i2', 'i4']) await page.press('#' + id, 'Enter')
  assert.equal(await page.textContent('#turn.last-turn'), '6/6')
  assert.equal(await page.textContent('#lit'), '1')
  await page.press('#i3', 'Space')
  await page.press('#i5', 'Enter')
  await result('Оба маяка горят!', 6)
  assert.equal(await coach.count(), 0)
  await act('retry')
  for (let turn = 1; turn <= 6; turn++) {
    assert.equal(await page.textContent('#turn'), turn + '/6')
    await tap('wait')
  }
  await defeat({
    title: 'Ходы закончились',
    turns: 6,
    held: 0,
    reason: /Оба родных порта удержаны/,
    hint: /два подхода к маякам/,
    keyboard: true,
  })
  await act('retry')
  // Один маяк остаётся у игрока и после ответа соперника, но срок уже вышел.
  for (const id of ['wait', 'wait', 'i1', 'i3', 'i0', 'i2', 'i2', 'i4', 'i2', 'i4']) await tap(id)
  await result('Ходы закончились', 6)
  assert.equal(await page.textContent('.watch-order'), '◆ Маяки 1/2 · Ходов 6/6')
  await act('retry')
  assert.deepEqual(await board(), start)
  await page.setViewportSize({ width: 320, height: 320 })
  for (const id of ['wait', 'i1', 'i3', 'i0']) await tap(id)
  assert.equal(await page.textContent('#i2 .forecast'), '⚠')
  assert.match(await page.getAttribute('#i2', 'aria-label'), /Гавань будет потеряна/)
  await tap('inspect')
  await tap('i2')
  assert.match(await page.textContent('.route-card'), /Гавань будет потеряна/)
  await act('sail')
  await defeat({
    title: 'Порт потерян',
    turns: 3,
    held: 0,
    reason: /^Гавань потеряна\.$/,
    hint: /кнопкой с глазом.*потере гавани/,
  })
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
  await defeat({
    title: 'Порт потерян',
    turns: 3,
    held: 0,
    reason: /^Крепость потеряна\.$/,
    hint: /Весь флот.*Половина.*Останется дома/,
  })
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
  await checkDefeatInsets(open)
  console.log('Два маяка: обе победы, разбор поражений, системные отступы, повтор и возврат кампании OK')
}

async function checkDefeatInsets(open) {
  for (const [width, height, insets, timedOut] of [
    [320, 320, { top: 44, right: 32, bottom: 34, left: 32 }, false],
    [568, 320, { top: 44, right: 0, bottom: 34, left: 0 }, true],
    [320, 320, { top: 50, right: 40, bottom: 44, left: 50 }, true],
  ]) {
    const page = await open('vk', { client: 'vk', viewport: { width: 360, height: 640 } })
    try {
      const storage = () => page.evaluate(() => JSON.stringify({ ...localStorage }))
      const before = await storage()
      await page.tap('#menu')
      await page.tap('[data-act=trial]')
      await page.tap('[data-act=begin]')
      const course = timedOut ? Array(6).fill('wait') : ['wait', 'i1', 'i3', 'i0', 'i2']
      for (const id of course) await page.tap('#' + id)
      await page.waitForSelector('dialog[open] .trial-coach')
      assert.equal(await page.textContent('#modal-title'), timedOut ? 'Ходы закончились' : 'Порт потерян')
      assert.match(
        await page.locator('#modal > p').nth(1).textContent(),
        timedOut ? /Оба родных порта удержаны/ : /Гавань потеряна/
      )

      // Поворот после появления итога: размеры приходят от окна, отступы — от SDK.
      await page.setViewportSize({ width, height })
      await page.evaluate(
        (insets) => window.postMessage({ type: 'VKWebAppUpdateInsets', data: { insets } }, '*'),
        insets
      )
      await page.waitForFunction(
        (insets) =>
          Object.entries(insets).every(
            ([side, size]) =>
              document.documentElement.style.getPropertyValue('--inset-' + side) === size + 'px'
          ),
        insets
      )
      await page.evaluate(() => document.fonts.ready)
      const dialog = page.locator('#modal')
      const layout = await dialog.evaluate((el, { top, right, bottom, left }) => {
        const d = el.getBoundingClientRect()
        const bad = [...el.querySelectorAll('button, summary')].flatMap((control) => {
          const r = control.getBoundingClientRect()
          const target = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
          return r.top >= Math.max(d.top, top) - 0.5 &&
            r.bottom <= Math.min(d.bottom, innerHeight - bottom) + 0.5 &&
            r.left >= Math.max(d.left, left) - 0.5 &&
            r.right <= Math.min(d.right, innerWidth - right) + 0.5 &&
            r.height >= 44 &&
            r.width >= 44 &&
            control.contains(target)
            ? []
            : [control.textContent]
        })
        return { bad, scroll: el.scrollTop }
      }, insets)
      assert.deepEqual(
        layout,
        { bad: [], scroll: 0 },
        `${width}×${height} и отступы ${JSON.stringify(insets)}`
      )

      await page.tap('.trial-coach summary')
      await page.waitForSelector('.trial-coach[open]')
      const { x, y, wheel } = await dialog.evaluate((el) => {
        const r = el.getBoundingClientRect()
        return { x: r.x + r.width / 2, y: r.y + r.height / 2, wheel: el.scrollHeight > el.clientHeight }
      })
      if (wheel) {
        await page.mouse.move(x, y)
        await page.mouse.wheel(0, 400)
      }
      await page.waitForFunction(() => {
        const d = document.getElementById('modal').getBoundingClientRect()
        const p = document.querySelector('.trial-coach p').getBoundingClientRect()
        return p.top >= d.top && p.bottom < d.bottom
      })
      await page.locator('.trial-coach summary').focus()
      await page.keyboard.press('Shift+Tab')
      await page.waitForSelector('[data-act=campaign]:focus-visible')
      await page.keyboard.press('Shift+Tab')
      await page.waitForSelector('[data-act=retry]:focus-visible')
      await page.keyboard.press('Enter')
      await page.waitForSelector('#i0:focus-visible')
      assert.equal(await page.textContent('#turn'), '1/6')
      assert.equal(await storage(), before)
    } finally {
      await page.close()
    }
  }
}
