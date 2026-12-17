import assert from 'node:assert/strict'
import { readFile, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { launchBrowser } from './browser.mjs'
import { fresh } from '../src/campaign.js'
import { SAVE_KEY } from '../src/platform.js'

const game = pathToFileURL(resolve('release/GuildIsles.html')).href

export async function openGame(browser, level, mobile = false, video = false) {
  const page = await browser.newPage({
    viewport: mobile ? { width: 405, height: 720 } : { width: 1280, height: 720 },
    deviceScaleFactor: mobile ? 2 : 1,
    hasTouch: true,
    reducedMotion: video ? 'no-preference' : 'reduce',
  })
  page.setDefaultTimeout(9000)
  page.on('pageerror', (error) => {
    throw error
  })
  // Чистый локальный тестовый профиль нужен только для доступа к реальному этапу.
  await page.addInitScript(({ key, profile }) => localStorage.setItem(key, JSON.stringify(profile)), {
    key: SAVE_KEY + ':browser',
    profile: { ...fresh(), level, stars: Array(level - 1).fill(3) },
  })
  await page.goto(game)
  await page.waitForSelector('#i0')
  await page.evaluate(() => document.fonts.ready)
  assert.ok((await page.textContent('#mission')).startsWith('Этап ' + level + ' '))
  return page
}

export async function trial(page) {
  for (const selector of ['#menu', '[data-act=trial]', '[data-act=begin]']) await page.tap(selector)
  await page.waitForSelector('.trial')
}

async function gameplay(browser, name, level, mobile, play) {
  const page = await openGame(browser, level, mobile)
  if (play) await play(page)
  await page.screenshot({ path: 'promo/' + name + '.jpg', quality: 95 })
  await page.close()
}

// Перекомпоновка собственного атласа и парусника: отдельная иллюстрация,
// а не скриншот игры с нанесённым текстом.
export async function artwork(browser, extras = false, channel = false) {
  const page = await browser.newPage()
  const uri = async (path, type = 'image/webp') =>
    'data:' + type + ';base64,' + (await readFile(path)).toString('base64')
  const sea = await uri('src/art/sea.webp')
  const land = await uri('src/art/land.webp')
  const font = await uri(
    'node_modules/@fontsource/vollkorn/files/vollkorn-cyrillic-700-normal.woff2',
    'font/woff2'
  )
  const ship = (await readFile('index.html', 'utf8')).match(/<div id="ship".*?>\s*(<svg[^]*?<\/svg>)/)[1]
  for (const [name, width, height] of [
    ['social', 1200, 630],
    ['hero-mobile', 1400, 1400],
    ['ok', 576, 576],
    ['icon', 512, 512],
    ['cover', 800, 470],
    ['banner', 1560, 520],
    ['maskable', 512, 512],
    ['vk/universal-576', 576, 576],
    ['vk/snippet-1120', 1120, 630],
  ]) {
    const square = name === 'hero-mobile'
    const ok = name === 'ok'
    if (channel !== (name === 'social' || square || ok)) continue
    const mask = name === 'maskable'
    const vkIcon = name === 'vk/universal-576' || ok
    const snippet = name === 'vk/snippet-1120' || name === 'social'
    if (!channel && extras !== (mask || vkIcon || snippet)) continue
    const icon = name === 'icon' || mask || vkIcon
    const banner = name === 'banner'
    const size = square ? 890 : mask ? 355 : vkIcon ? 544 : snippet ? 520 : icon ? 485 : banner ? 447 : 392
    const center = square
      ? 700
      : name === 'social'
        ? 870
        : vkIcon
          ? 288
          : snippet
            ? 819
            : icon
              ? 256
              : banner
                ? 1070
                : 589
    const top = square ? 115 : mask ? 72 : snippet ? 54 : icon ? 20 : banner ? 35 : 26
    const tx = center - size / 2
    const sun = top + size * 0.214
    const compass = square ? 700 : snippet ? 297 : icon ? 0 : banner ? 507 : 215
    const stars = [
      [0.32, 0.32],
      [0.39, 0.6],
      [0.71, 0.2],
      [0.15, 0.58],
      [0.87, 0.52],
      [0.52, 0.67],
    ]
    await page.setViewportSize({ width, height })
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>
      @font-face{font-family:Story;src:url(${font});font-weight:700}
      body{margin:0;height:100vh;overflow:hidden;background:radial-gradient(circle at ${center}px ${height * 0.6}px,#62e0be55,transparent 39%),linear-gradient(110deg,#05334b${icon ? '4a' : 'de'},#00647022),url(${sea}) center/cover no-repeat}
      body>*{position:absolute}
      .land{background-image:url(${land});background-size:200% 200%;filter:drop-shadow(0 10px 5px #003e4d6b)}
      .hero{width:${size}px;height:${size}px;left:${tx}px;top:${top}px}
      .label{font-family:Story,serif;font-weight:700;color:#fff5d8;font-size:${snippet ? 111 : banner ? 123 : 83}px;letter-spacing:-.035em;line-height:.91;top:50%;left:${compass}px;transform:translate(-50%,-50%) rotate(-4deg);text-shadow:0 4px #014653,0 7px 8px #033647aa;-webkit-text-stroke:1px #fff8e8;text-align:center}
      .label span{color:#ffda80;font-size:.94em;-webkit-text-stroke:1px #ffeec8;}
      .sail{width:${mask ? 84 : snippet ? 145 : icon ? 119 : banner ? 126 : 110}px;top:${height * (mask ? 0.62 : 0.715)}px;left:${center - size * (mask ? 0.34 : 0.45)}px;transform:rotate(-8deg);filter:drop-shadow(0 7px 5px #063c5288);color:#eb5734}
      .spark{width:12px;height:12px;background:#fff8cb;box-shadow:0 0 12px #fff7a4;clip-path:polygon(50% 0,62% 38%,100% 50%,62% 62%,50% 100%,38% 62%,0 50%,38% 38%)}
      .square .label{font-size:168px;top:78%;text-shadow:0 6px #014653,0 12px 24px #033647}
      .square .sail{width:205px;top:55%;left:18%}
      .flat .sail,.flat .land{filter:none}
      .flat .spark{box-shadow:none}
    </style><body class="${square ? 'square' : ok ? 'flat' : ''}">
    ${banner ? '<div class="land" style="width:185px;height:185px;top:50px;left:1325px;background-position:100% 100%"></div><div class="land" style="width:127px;height:127px;top:310px;left:130px;background-position:0 100%"></div>' : ''}
    <svg width="${width}" height="${height}" fill="none">
      <g stroke="#fcf5bc" transform="translate(${center} ${top + size * 0.68}) scale(1 .44)">
        ${[0.45, 0.5, 0.55, 0.64].map((ratio, i) => `<circle r="${size * ratio}" stroke-width="${i === 0 ? 6 : 2}" opacity="${0.59 - i * 0.11}"/>`).join('')}
      </g>
      ${
        icon || square
          ? ''
          : `<g transform="translate(${compass} ${height / 2})" stroke="#ffde9a">
        <circle r="${height * 0.36}" opacity=".35"/><circle r="${height * 0.347}" opacity=".45" stroke-dasharray="1 15"/>
        ${[-1, 1].map((sign) => `<g transform="translate(0 ${sign * height * 0.279}) scale(1 ${sign})"><path stroke-width="2" d="M-80 0H-21M80 0H21"/><path fill="#fff4bc" d="M0 -12L3 -3L13 0L3 3L0 16L-3 3L-13 0L-3 -3Z"/></g>`).join('')}
      </g>`
      }
    </svg>
    <div class="land hero"></div>
    <svg width="${width}" height="${height}">
      <defs><radialGradient id="glow"><stop stop-color="#fff"/><stop offset=".26" stop-color="#ffe376"/><stop offset="1" stop-color="#ffce53" stop-opacity="0"/></radialGradient>
      <linearGradient id="beam"><stop stop-color="#fff3a8" stop-opacity=".95"/><stop offset="1" stop-color="#ffe68e" stop-opacity="0"/></linearGradient></defs>
      <g transform="translate(${center} ${sun})">
        <path d="M0 -3L${size * 0.5} -62V18L0 4Z" fill="url(#beam)"/>
        <circle r="${size * 0.077}" fill="url(#glow)"/><circle r="6" fill="#fffde6"/>
      </g>
    </svg>
    ${icon ? '' : '<div class="label">Острова<br><span>гильдий</span></div>'}
    ${stars.map(([x, y], i) => `<div class="spark" style="left:${tx + size * x}px;top:${top + size * y}px;scale:${0.6 + 0.22 * (i % 4)}"></div>`).join('')}
    <div class="sail">${ship}</div>`)
    await page.evaluate(() => document.fonts.ready)
    if (banner) await page.screenshot({ path: 'promo/banner.jpg', quality: 95 })
    else await page.screenshot({ path: 'promo/' + name + '.png' })
  }
  if (channel) {
    await page.setViewportSize({ width: 512, height: 512 })
    await page.setContent(
      '<style>body{margin:0;background:linear-gradient(145deg,#2faeae,#054468 68%)}</style><svg width="512" height="512" viewBox="-256 -256 512 512"><circle r="174" stroke="#fef5d6" fill="none" stroke-width="4"/><circle r="156" stroke="#fef5d6" stroke-dasharray="3 14" stroke-width="14" fill="none"/><g transform="rotate(25)"><path fill="#f3f6eb" d="M0 -209 42 -42 209 0 42 42 0 209 -42 42 -209 0 -42 -42Z"/><path fill="#ffb951" d="M0 -209 42 -42 0 0 -42 -42Z"/><path fill="#4dd8c2" d="M0 0 42 42 0 209 -42 42Z"/><circle r="22" fill="#07526b" stroke="#fecc78" stroke-width="7"/></g></svg>'
    )
    await page.screenshot({ path: 'promo/developer.png' })
  }
  await page.close()
}

// Импорт из node -e или stdin не имеет пути запуска и не должен переснимать изображения.
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const browser = await launchBrowser()
  try {
    await mkdir('promo', { recursive: true })
    await gameplay(browser, 'gameplay', 500, false)
    await gameplay(browser, 'trial', 1, false, async (page) => {
      await trial(page)
      for (const id of [2, 2, 4, 0, 2, 2]) await page.tap('#i' + id)
      assert.equal(await page.textContent('#turn'), '4/6')
    })
    await gameplay(browser, 'mobile', 418, true)
    await gameplay(browser, 'mobile-trial', 1, true, async (page) => {
      await trial(page)
      for (const id of ['wait', 'i1', 'i3', 'i0']) await page.tap('#' + id)
      assert.match(await page.getAttribute('#i2', 'aria-label'), /будет потеряна/)
    })
    await gameplay(browser, 'logbook', 1, false, async (page) => {
      for (const id of [1, 1, 3]) await page.tap('#i' + id)
      await page.tap('#menu')
      await page.tap('[data-act=log]')
      await page.keyboard.press('ArrowLeft')
      await page.waitForSelector('.log-route')
    })
    await artwork(browser)
    await artwork(browser, false, true)
  } finally {
    await browser.close()
  }
}
