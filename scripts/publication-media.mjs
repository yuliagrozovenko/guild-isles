import { execFileSync } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { launchBrowser } from './browser.mjs'
import { openGame, trial, artwork } from './capture.mjs'
import { ids } from '../src/product.js'

const ff = (...args) =>
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-threads', '2', ...args])
const browser = await launchBrowser()
try {
  await mkdir('promo/vk', { recursive: true })
  await mkdir('promo/goods', { recursive: true })
  await artwork(browser, true)
  for (const [name, n] of [
    ['catalog-278', 278],
    ['small-150', 150],
    ['favicon-32', 32],
  ]) {
    ff(
      '-i',
      'promo/vk/universal-576.png',
      '-vf',
      'scale=' + n + ':' + n + ':flags=lanczos',
      '-pix_fmt',
      'rgb24',
      '-threads',
      '1',
      'promo/vk/' + name + '.png'
    )
  }
  // Отдельная компоновка игрового поля в 2:1, без растяжения и обрезки.
  for (const [i, level] of [1, 158, 240, 418, 500].entries()) {
    const p = await openGame(browser, level)
    await p.setViewportSize({ width: 1200, height: 600 })
    if (i === 0) {
      await trial(p)
      for (const n of [2, 2, 4, 0, 2, 2]) await p.tap('#i' + n)
    }
    await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    await p.screenshot({ path: 'promo/vk/ports-0' + (i + 1) + '.jpg', quality: 94 })
    await p.close()
  }
  // Собственная графика товаров. Без цен, логотипов и обещаний прогресса.
  const p = await browser.newPage({ viewport: { width: 512, height: 512 } })
  for (const [i, sku] of ids.entries()) {
    const ship =
      '<path d="M75 310h362l-62 76H133Z" fill="#ffdb8d"/><path d="M246 93v185H96Q192 207 246 93Z M274 112v166h139Q328 204 274 112Z" fill="#eafffb"/><path d="m337 52 13 43 43 14-43 14-13 43-14-43-44-14 44-14Z" fill="#ffd367"/>'
    const flag =
      '<path d="M140 421V88" stroke="#ffe0a2" stroke-width="26" stroke-linecap="round"/><path d="M157 111c109-81 144 47 264-7v180c-106 49-151-76-264 8Z" fill="#9569e3" stroke="#ffe098" stroke-width="12"/><path d="m224 149 42 39 40-37 34 47 36-22-21 65-121-19Z" fill="#ffe480"/>'
    const coin = (x, y, n) =>
      '<g transform="translate(' +
      x +
      ' ' +
      y +
      ') scale(' +
      n +
      ')"><circle r="124" fill="#ec9136" stroke="#ffdf87" stroke-width="18"/><circle r="90" fill="#ffc555"/><path d="M0-79 19-17 69 0 17 19 0 79-19 17-69 0-19-17Z" fill="#fff5c3"/></g>'
    const coins =
      (i === 3 ? coin(145, 164, 0.74) + coin(372, 171, 0.72) + coin(260, 288, 0.85) : coin(256, 209, 1.08)) +
      '<text x="256" y="431" font-family="sans-serif" font-weight="bold" text-anchor="middle" fill="#fff5c3" font-size="96" stroke="#053652" stroke-width="10" paint-order="stroke">' +
      (i === 2 ? '100' : '500') +
      '</text>'
    await p.setContent(
      '<body style="margin:0;background:radial-gradient(circle,#198e99,#052e4c)"><svg width="512" height="512" xmlns="http://www.w3.org/2000/svg"><g stroke="#c6fffe" fill="none" opacity=".34" stroke-width="3"><circle cx="256" cy="256" r="220"/><circle cx="256" cy="256" r="209" stroke-dasharray="2 12"/></g>' +
        (i === 0 ? flag : i === 1 ? ship : coins) +
        '</svg></body>'
    )
    await p.screenshot({ path: 'promo/goods/' + sku + '.png' })
  }
  await p.close()
} finally {
  await browser.close()
}

for (const [file, out, duration, width, height, silent] of [
  ['gameplay', 'ad-horizontal', 12.5, 1280, 720, false],
  ['portrait', 'ad-vertical', 12.5, 720, 1280, false],
  ['gameplay', 'vk/promo', 15, 1280, 720, false],
  ['gameplay', 'vk/recommended', 11, 1280, 720, true],
]) {
  ff(
    '-i',
    'promo/' + file + '.mp4',
    '-t',
    String(duration),
    '-vf',
    'scale=' + width + ':' + height,
    '-c:v',
    'libx264',
    '-threads',
    '2',
    '-crf',
    '20',
    '-pix_fmt',
    'yuv420p',
    ...(silent ? ['-an'] : ['-c:a', 'aac', '-af', 'afade=out:st=' + (duration - 0.45) + ':d=0.4']),
    '-movflags',
    '+faststart',
    'promo/' + out + '.mp4'
  )
}
