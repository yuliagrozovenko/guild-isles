import assert from 'node:assert/strict'

// На 498-м этапе длинная цель снабжения, на 499-м знак прогноза
// и маяки стоят в трёх соседних рядах. Проверяем цифры, не фон значка.
export async function checkLateMaps(open, seed) {
  let page = await open('web', {
    viewport: { width: 320, height: 568 },
    seed: { ...seed, level: 498, stars: Array(500).fill(3) },
  })
  await page.evaluate(() => document.fonts.ready)
  const check = async (width, height) => {
    await page.setViewportSize({ width, height })
    const collisions = await page.evaluate(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const list = [
        ...document.querySelectorAll(
          '#menu, #ours, #theirs, #mission, #bay, .flag, .rate, .forecast:not([hidden]), .charter-mark, #rule, footer'
        ),
      ].map((node) => {
        const range = document.createRange()
        range.selectNodeContents(node)
        const box = node.closest('.island') ? range.getBoundingClientRect() : node.getBoundingClientRect()
        return { box, name: node.id || node.parentElement.id + '.' + node.className }
      })
      const conflicts = []
      for (const [i, { box: a, name }] of list.entries()) {
        if (a.left < -0.5 || a.top < -0.5 || a.right > innerWidth + 0.5 || a.bottom > innerHeight + 0.5)
          conflicts.push(name)
        for (const { box: b, name: other } of list.slice(i + 1)) {
          if (
            Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.8 &&
            Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.8
          )
            conflicts.push(name + '/' + other)
        }
      }
      return conflicts
    })
    assert.deepEqual(collisions, [], (await page.textContent('#mission')) + ' ' + width + '×' + height)
  }
  await check(320, 568)
  await check(375, 667)
  await check(320, 320)
  await page.keyboard.down('Escape')
  await page.waitForSelector('[data-act=map]')
  await page.keyboard.down('Escape')
  await page.keyboard.up('Escape')
  assert.equal(await page.locator('#modal').isVisible(), true, 'Удержание Escape не закрывает меню')
  for (const id of ['map', '499', 'yes']) await page.tap('[data-act="' + id + '"]')
  await page.waitForSelector('#modal', { state: 'hidden' })
  assert.match(await page.textContent('#mission'), /499/)
  await check(320, 320)
  await check(430, 320)
  await check(568, 320)
  // Размер флота меняет прогноз и его доступное описание, но не
  // гарнизон и не прирост. Их текстовые узлы остаются на месте.
  const stable = await page.evaluate(() => {
    const labels = [...document.querySelectorAll('.flag,.rate')].map((node) => node.firstChild)
    const preview = document.querySelector('.forecast:not([hidden])')
    const before = preview.textContent
    document.getElementById('half').click()
    const changed = preview.textContent !== before
    document.getElementById('half').click()
    return changed && preview.textContent === before && labels.every((el) => el.isConnected)
  })
  assert.equal(stable, true)
  await page.close()
  // На вертикальном планшете столбцы становятся рядами: у порта №4
  // золотая звезда заходила на флот предыдущего ряда.
  page = await open('web', {
    viewport: { width: 768, height: 1024 },
    seed: { ...seed, level: 230, stars: Array(229).fill(3) },
  })
  await page.evaluate(() => document.fonts.ready)
  assert.match(await page.textContent('#mission'), /230/)
  await check(768, 1024)
  await page.close()
  console.log('Late maps: compact counters, labels, stable fleets and held Escape OK')
}
