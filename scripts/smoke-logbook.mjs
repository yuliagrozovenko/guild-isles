import assert from 'node:assert/strict'
import { TRIAL_SCORE } from '../src/sea-score.js'
import { seaTrack } from '../src/sound.js'

export async function checkLogbook(open) {
  const page = await open('web', { probeAudio: true })
  const tap = (id) => page.tap('#' + id)
  const action = (id) => page.tap('[data-act=' + id + ']')
  const read = () => page.locator('.log-report').innerText()
  const save = () => page.evaluate(() => JSON.stringify({ ...localStorage }))
  const starts = () => page.evaluate(() => audioTrace.starts.length)
  const range = page.locator('.log-nav input')
  const left = page.getByRole('button', { name: 'Предыдущая запись' })
  const right = page.getByRole('button', { name: 'Следующая запись' })
  const noBook = async () => assert.equal(await page.locator('[data-act=log]').count(), 0)
  const fit = async () => {
    assert.ok(
      await page.locator('#modal').evaluate((dialog) => {
        const bounds = dialog.getBoundingClientRect()
        return (
          dialog.scrollWidth <= dialog.clientWidth + 1 &&
          [...dialog.querySelectorAll('button,input')].every((el) => {
            const r = el.getBoundingClientRect()
            return (
              r.width >= 44 &&
              r.height >= 44 &&
              r.left >= bounds.left &&
              r.right <= bounds.right &&
              r.top >= bounds.top &&
              r.bottom <= bounds.bottom &&
              document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === el
            )
          })
        )
      }),
      'Все действия журнала доступны без прокрутки'
    )
  }
  await tap('menu')
  await noBook()
  await action('play')
  await tap('i1')
  await tap('menu')
  const snapshot = await save()
  await action('log')
  await fit()
  assert.equal(await range.inputValue(), '3')
  assert.equal(await right.isDisabled(), true)
  assert.match(await read(), /Ход 1 · Пополнение/)
  await page.keyboard.press('ArrowLeft')
  assert.match(await read(), /Ответ соперника.*\nПропуск хода/)
  await left.tap()
  assert.match(await read(), /Захват.*отправлено 13/)
  assert.equal(await page.locator('.log-route').count(), 1)
  assert.equal(await page.locator('.log-map').evaluate((el) => el.getAnimations({ subtree: true }).length), 0)
  assert.match(await page.getAttribute('.log-map svg', 'aria-label'), /Маяк №2, ваш, флот 12/)
  await left.tap()
  assert.equal(await left.isDisabled(), true)
  await right.tap()
  assert.equal(await range.inputValue(), '1')
  await page.keyboard.press('Escape')
  await page.waitForSelector('[data-act=log]:focus')
  assert.equal(await save(), snapshot)
  await action('play')
  await page.reload()
  await page.waitForSelector('#i1.is1')
  await tap('menu')
  await noBook()
  await action('play')
  for (const id of [1, 3, 3, 2]) await tap('i' + id)
  await page.waitForSelector('[data-act=next]')
  const reward = await save()
  const cues = await starts()
  await action('log')
  assert.equal(await range.inputValue(), '4')
  assert.match(await read(), /Ход 3 · Ваш манёвр.*\nЗахват/)
  await page.keyboard.press('Home')
  assert.match(await read(), /После продолжения/)
  await page.keyboard.press('End')
  assert.equal(await range.inputValue(), '4')
  await action('back')
  await page.waitForSelector('[data-act=next]')
  assert.equal(await save(), reward)
  assert.equal(await starts(), cues, 'Награда и каденция не повторяются')
  await action('next')
  await tap('menu')
  await noBook()
  await action('trial')
  await action('begin')
  const trialProfile = await save()
  const theme = seaTrack(TRIAL_SCORE)
  const actual = await page.evaluate(() => audioTrace.starts.filter((s) => s.loop).at(-1))
  assert.equal(actual.length, theme.length)
  assert.equal(actual.signature, [641, 1277, 1931].map((i) => theme[i]).join(':'))
  await page.setViewportSize({ width: 360, height: 640 })
  await tap('i2')
  await tap('menu')
  await action('log')
  await fit()
  await action('back')
  await action('play')
  for (const id of [2, 4, 0, 2, 2, 4, 4, 5]) await tap('i' + id)
  await action('log')
  assert.equal(await range.inputValue(), '13')
  assert.match(await read(), /Ход 5 · Ваш манёвр.*\nЗахват/)
  await fit()
  await page.keyboard.press('Escape')
  await action('retry')
  for (let i = 0; i < 6; i++) await tap('wait')
  await action('log')
  assert.equal(await range.inputValue(), '18')
  assert.match(await read(), /Ход 6 · Пополнение/)
  for (const [width, height] of [
    [320, 320],
    [360, 360],
    [568, 320],
  ]) {
    await page.setViewportSize({ width, height })
    await fit()
  }
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await range.press('Home')
  await range.press('ArrowRight')
  await range.press('ArrowRight')
  assert.equal(await page.locator('.log-route').count(), 1)
  assert.ok(await page.locator('.log-map').evaluate((el) => el.getAnimations({ subtree: true }).length >= 2))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  assert.equal(await page.locator('.log-map').evaluate((el) => el.getAnimations({ subtree: true }).length), 0)
  await action('back')
  assert.equal(await page.textContent('#modal-title'), 'Ходы закончились')
  assert.equal(await save(), trialProfile)
  await action('campaign')
  await tap('menu')
  await noBook()
  await page.close()
  console.log('Журнал: клавиатура, касания, звук, запись и награды, испытание, смена карты, малые окна OK')
}
