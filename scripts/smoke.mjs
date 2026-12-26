import { launchBrowser } from './browser.mjs'
import { checkLateMaps } from './smoke-layout.mjs'
import { checkLogbook } from './smoke-logbook.mjs'
import { checkBeaconTrial } from './smoke-trial.mjs'
import { readFile, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { unzipSync } from 'fflate'
import assert from 'node:assert/strict'
import { fresh } from '../src/campaign.js'
import { seaTrack } from '../src/sound.js'
import { LEGACY_SAVE_KEY, SAVE_KEY } from '../src/platform.js'

const browser = await launchBrowser()
const errors = []
async function open(
  mode,
  {
    viewport = { width: 1280, height: 720 },
    seed = null,
    client = 'ok',
    initialInsets = null,
    recovery = null,
    probeAudio = false,
    loadFromDisk = false,
  } = {}
) {
  const page = await browser.newPage({ viewport, hasTouch: !loadFromDisk, reducedMotion: 'reduce' })
  if (probeAudio)
    await page.addInitScript(() => {
      const Native = window.AudioContext
      const trace = (window.audioTrace = { contexts: [], starts: [], live: new Set(), lastEffect: null })
      const bufferIds = new WeakMap()
      let nextId = 0
      window.AudioContext = class extends Native {
        constructor(...args) {
          super(...args)
          trace.contexts.push(this)
        }
      }
      const start = AudioBufferSourceNode.prototype.start
      const stop = AudioBufferSourceNode.prototype.stop
      AudioBufferSourceNode.prototype.start = function (...args) {
        if (trace.contexts.includes(this.context)) {
          const sample = this.buffer.getChannelData(0)
          const signature = [641, 1277, 1931].map((i) => sample[i]).join(':')
          if (!bufferIds.has(this.buffer)) bufferIds.set(this.buffer, ++nextId)
          trace.starts.push({
            loop: this.loop,
            length: sample.length,
            signature,
            id: bufferIds.get(this.buffer),
            offset: args[1],
          })
          trace.live.add(this)
          this.addEventListener('ended', () => trace.live.delete(this))
          if (!this.loop) trace.lastEffect = this.buffer
        }
        return start.apply(this, args)
      }
      AudioBufferSourceNode.prototype.stop = function (...args) {
        trace.live.delete(this)
        return stop.apply(this, args)
      }
    })
  page.setDefaultTimeout(16000)
  page.on('pageerror', (e) => errors.push(mode + ' ' + e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(mode + ' ' + m.text().slice(0, 200))
  })
  if (seed)
    await page.addInitScript(({ s, key }) => localStorage.setItem(key, JSON.stringify(s)), {
      s: seed,
      key: LEGACY_SAVE_KEY + ':browser',
    })
  if (recovery)
    await page.addInitScript(
      ({ s, key }) => {
        localStorage.setItem(key, JSON.stringify(s))
        localStorage.setItem(key + ':reread', '1')
      },
      { s: recovery, key: SAVE_KEY + ':browser' }
    )
  const offline = mode === 'offline'
  if (loadFromDisk) {
    assert.ok(offline)
    await page.goto(pathToFileURL(resolve('release/GuildIsles.html')).href)
    await page.waitForSelector('#i0')
    return page
  }
  const zip = offline
    ? { 'index.html': await readFile('release/GuildIsles.html') }
    : unzipSync(await readFile('release/' + mode + '.zip'))
  if (!offline) assert.ok('index.html' in zip)
  if (mode === 'vk')
    await page.addInitScript((insets) => {
      window.vkCalls = []
      window.addEventListener('message', (e) => {
        const { handler, params, type } = e.data
        if (type !== 'vk-connect') return
        window.vkCalls.push(handler)
        if (handler === 'VKWebAppInit' && insets)
          window.postMessage({ type: 'VKWebAppUpdateConfig', data: { insets } }, '*')
        window.postMessage(
          {
            type: handler + 'Result',
            data: { request_id: params.request_id, keys: [], first_name: 'Марина', result: true },
          },
          '*'
        )
      })
    }, initialInsets)
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    const file = url.pathname.slice(1)
    if (mode.startsWith('yandex') && file === 'sdk.js')
      return route.fulfill({
        contentType: 'text/javascript',
        body: `
      window.calls=[]; window.events={}
      document.documentElement.lang='und'
      window.YaGames={init:async()=>({
        environment:{i18n:{get lang(){calls.push('language');return '${mode === 'yandex' ? 'ru' : 'en'}'}}},
        on:(k,fn)=>window.events[k]=fn,
        features:{LoadingAPI:{ready:()=>calls.push('locale:'+document.documentElement.lang,'ready')},GameplayAPI:{start:()=>calls.push('start'),stop:()=>calls.push('stop')}},
        auth:{openAuthDialog:async()=>{if(window.cancelLogin)throw new Error('Cancel');localStorage.auth='true'}},
        getPlayer:async()=>({getUniqueID:()=>localStorage.auth?'123':'guest',getName:()=>'Кира',
          isAuthorized:()=>!!localStorage.auth,
          getData:async()=>localStorage.auth?window.account||{}:{},setData:async()=>calls.push('save')}),
        getPayments:async()=>{calls.push('payments');return {
          getCatalog:async()=>{calls.push('catalog');return [{id:'royal_flag',price:'75 ЯН'}]},
          getPurchases:async()=>localStorage.owned?[{productID:'royal_flag',purchaseToken:'mock'}]:[],
          purchase:async({id})=>{calls.push('purchase');localStorage.owned='yes';return {productID:id,purchaseToken:'mock'}}
        }},
        adv:{showRewardedVideo:({callbacks:c})=>{const done=()=>{if(window.earn)c.onRewarded();c.onClose()};if(window.deferReward)window.finishAd=done;else done()}}
      })}
    `,
      })
    if (url.hostname === 'test.invalid' && zip[file])
      return route.fulfill({
        body: Buffer.from(zip[file]),
        contentType: {
          html: 'text/html; charset=utf-8',
          js: 'text/javascript',
          css: 'text/css',
          webp: 'image/webp',
          woff2: 'font/woff2',
          svg: 'image/svg+xml',
        }[file.split('.').pop()],
      })
    errors.push('Unexpected request: ' + url.href.slice(0, 150))
    return route.abort()
  })
  await page.goto('https://test.invalid/index.html?vk_user_id=23&vk_client=' + client)
  await page.waitForSelector('#i0')
  if (mode === 'vk') {
    const play = page.locator('[data-act=play]')
    assert.equal(await play.textContent(), 'Начать игру')
    assert.ok(await page.locator('dialog').evaluate((n) => n.scrollWidth <= n.clientWidth + 1))
    await play.click()
    await page.waitForSelector('dialog', { state: 'hidden' })
  }
  return page
}

async function checkSafeArea() {
  const portrait = { top: 44, right: 0, bottom: 34, left: 0 }
  const landscape = { top: 0, right: 44, bottom: 21, left: 44 }
  const page = await open('vk', {
    client: 'vk',
    viewport: { width: 320, height: 568 },
    initialInsets: portrait,
  })
  async function check(insets) {
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    )
    const outside = await page.evaluate(
      ({ top, right, bottom, left }) =>
        [...document.querySelectorAll('#menu, #inspect, #actions button, .island, footer, dialog[open]')]
          .filter((el) => {
            const r = el.getBoundingClientRect()
            return (
              r.left < left - 0.5 ||
              r.top < top - 0.5 ||
              r.right > innerWidth - right + 0.5 ||
              r.bottom > innerHeight - bottom + 0.5
            )
          })
          .map((el) => el.id || el.tagName),
      insets
    )
    assert.deepEqual(outside, [], 'Элементы за безопасной областью: ' + outside.join(', '))
  }
  async function rotate(width, height, type, insets) {
    await page.setViewportSize({ width, height })
    await page.evaluate(({ type, insets }) => window.postMessage({ type, data: { insets } }, '*'), {
      type,
      insets,
    })
    await page.waitForFunction(
      (left) => document.documentElement.style.getPropertyValue('--inset-left') === left + 'px',
      insets.left
    )
    await check(insets)
  }
  await check(portrait)
  const forecast = await page.locator('#i1 .forecast').boundingBox()
  const star = await page.locator('#i1 .charter-mark').boundingBox()
  assert.ok(forecast.x + forecast.width < star.x, 'Метки не должны перекрываться при уменьшении поля')
  await page.tap('#menu')
  await check(portrait)
  await rotate(568, 320, 'VKWebAppUpdateInsets', landscape)
  await page.tap('[data-act=play]')
  await page.tap('#half')
  assert.equal(await page.getAttribute('#half', 'aria-pressed'), 'true')
  await page.tap('#i1')
  await page.waitForFunction(() => document.querySelector('#turn').textContent === '2/22')
  await page.tap('#menu')
  await rotate(360, 640, 'VKWebAppUpdateConfig', portrait)
  await page.tap('[data-act=play]')
  assert.equal(await page.textContent('#turn'), '2/22')
  await page.close()
}

async function watchVoyage(page) {
  await page.evaluate(() => {
    const ship = document.querySelector('#ship')
    window.shipDepartures = 0
    new MutationObserver((changes) => {
      for (const change of changes) if (change.oldValue !== null) window.shipDepartures++
    }).observe(ship, { attributes: true, attributeFilter: ['hidden'], attributeOldValue: true })
  })
}
async function checkMapControls() {
  const page = await open('web', {
    viewport: { width: 320, height: 568 },
    seed: { ...fresh(), level: 80, stars: Array(79).fill(3) },
  })
  await watchVoyage(page)
  assert.equal(await page.locator('#sea').evaluate((el) => el.getAnimations({ subtree: true }).length), 0)
  await page.tap('#half')
  await page.focus('#menu')
  await page.keyboard.press('Tab')
  await page.waitForSelector('#i0:focus-visible')
  assert.equal(await page.getAttribute('#i0', 'aria-pressed'), 'true')
  await page.keyboard.press('Space')
  assert.equal(await page.getAttribute('#i0', 'aria-pressed'), 'false')
  assert.equal(await page.getAttribute('#half', 'aria-pressed'), 'false')
  assert.equal(await page.locator('.forecast:visible').count(), 0)
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await page.waitForSelector('#i1.available:focus-visible')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => document.querySelector('#turn').textContent === '2/22')
  assert.equal(await page.evaluate(() => window.shipDepartures), 0)
  assert.equal(await page.locator('.island[aria-pressed=true]').count(), 0)
  await page.close()
}

async function checkCounterattack() {
  const page = await open('web', {
    viewport: { width: 320, height: 568 },
    seed: { ...fresh(), level: 42, stars: Array(41).fill(3) },
  })
  await page.tap('#i2')
  await page.waitForFunction(() => document.querySelector('#turn').textContent === '2/22')
  await page.tap('#i2')
  assert.equal(await page.textContent('#i4 .forecast'), '✓ 8')
  await page.tap('#half')
  assert.equal(await page.textContent('#i4 .forecast'), '! 2')
  assert.match(await page.getAttribute('#i4', 'aria-label'), /Соперник заберёт порт.*останется 3/)
  assert.match(await page.textContent('#status'), /Порты с !/)
  const route = page.locator('#l4-5.counter')
  assert.equal(await route.count(), 1)
  assert.equal(await route.evaluate((el) => el.getAnimations().length), 0)
  await page.setViewportSize({ width: 320, height: 320 })
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  )
  const warning = await page.locator('#i4 .forecast').boundingBox()
  const star = await page.locator('#i4 .charter-mark').boundingBox()
  const above = await page.locator('#i3 .flag').boundingBox()
  assert.ok(warning.x + warning.width < star.x, 'Предупреждение закрывает звезду')
  assert.ok(above.y + above.height < warning.y, 'Предупреждение закрывает флот соседнего порта')
  const footer = await page.locator('footer').boundingBox()
  assert.ok(footer.x >= 0 && footer.x + footer.width <= 320 && footer.y + footer.height <= 320)
  await page.setViewportSize({ width: 568, height: 320 })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  assert.deepEqual(
    await route.evaluate((el) => el.getAnimations().map((a) => a.effect.getTiming().direction)),
    ['reverse']
  )
  await page.tap('#half')
  assert.equal(await route.count(), 0)
  assert.doesNotMatch(await page.getAttribute('#i4', 'aria-label'), /заберёт порт/)
  await page.tap('#half')
  await page.tap('#i4 .forecast')
  await page.waitForFunction(() => document.querySelector('#turn').textContent === '3/22')
  assert.equal(await page.textContent('#i4.is2 .flag'), '5') // Три после ответа плюс два при пополнении.
  assert.equal(await page.locator('#routes .counter').count(), 0)
  await page.close()
}

const act = (name) => '[data-act="' + name + '"]'
const onTurn = (page, turn, max) =>
  page.waitForFunction((text) => document.querySelector('#turn').textContent === text, `${turn}/${max}`)

async function checkMapScores() {
  for (const loadFromDisk of [false, true]) {
    const level = loadFromDisk ? 241 : 1
    const seed = { ...fresh(), level, stars: Array(499).fill(3), effects: false }
    const page = await open(loadFromDisk ? 'offline' : 'web', {
      viewport: loadFromDisk ? { width: 1280, height: 720 } : { width: 320, height: 568 },
      loadFromDisk,
      probeAudio: true,
      seed,
    })
    const pick = (selector) => (loadFromDisk ? page.click(selector) : page.tap(selector))
    const playing = () =>
      page.evaluate(() => {
        const trace = window.audioTrace
        const live = [...trace.live].filter((source) => source.loop)
        const samples = live[0]?.buffer.getChannelData(0)
        return {
          live: live.length,
          context: trace.contexts.length,
          last: trace.starts.filter((source) => source.loop).at(-1),
          sample: samples && Array.from({ length: 31 }, (_, i) => samples[617 + i * 1229]),
        }
      })
    const verify = async (stage) => {
      const current = await playing()
      assert.equal(current.live, 1)
      const reference = seaTrack(stage)
      assert.equal(current.last.length, reference.length)
      assert.ok(
        current.sample.every((n, i) => Math.abs(n - reference[617 + i * 1229]) < 0.000002),
        'В буфере браузера играет партитура этапа ' + stage
      )
      return current.last
    }

    assert.equal((await playing()).context, 0)
    await pick('#half')
    const first = await verify(level)
    assert.equal(first.offset, 0)
    await page.waitForFunction(() => window.audioTrace.contexts[0].currentTime >= 0.15)
    await pick('#inspect')
    const target = page.locator('.forecast:not([hidden])').first()
    if (loadFromDisk) await target.click()
    else await target.tap()
    await page.waitForSelector(act('discard'))
    assert.equal((await playing()).live, 0, 'Разведка не проигрывает музыку карты')
    await page.keyboard.press('Escape')
    const resumed = await verify(level)
    assert.equal(resumed.id, first.id)
    assert.ok(resumed.offset >= 0.1)

    await pick('#menu')
    await pick(act('restart'))
    assert.equal(await page.locator('#modal-title').textContent(), 'Начать бухту заново?')
    assert.equal(await page.locator('[data-act=keep]').evaluate((b) => b === document.activeElement), true)
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('[data-act=restart]').evaluate((b) => b === document.activeElement), true)
    await pick(act('restart'))
    await pick(act('reset'))
    const restarted = await verify(level)
    assert.equal(restarted.id, first.id)
    assert.equal(restarted.offset, 0)
    await pick('#menu')
    await pick(act('map'))
    assert.equal((await playing()).live, 0, 'Просмотр списка не выбирает музыку')
    await pick(act(level + 1))
    assert.equal((await playing()).live, 0)
    await pick(act('yes'))
    const neighbour = await verify(level + 1)
    assert.notEqual(neighbour.id, first.id)
    assert.equal(neighbour.offset, 0)
    assert.notEqual(neighbour.signature, first.signature)
    await pick('#menu')
    await pick(act('map'))
    await pick(act('frontier'))
    await pick(act(500))
    await pick(act('yes'))
    const last = await verify(500)
    assert.notEqual(last.id, neighbour.id)
    assert.equal(last.offset, 0)

    // Реальное воспроизведение буфера Chromium вокруг стыка двух петель.
    const boundary = await page.evaluate(async () => {
      const live = [...window.audioTrace.live].find((source) => source.loop)
      const render = new OfflineAudioContext(1, 12000, live.buffer.sampleRate)
      const voice = render.createBufferSource()
      voice.buffer = live.buffer
      voice.loop = true
      voice.connect(render.destination)
      voice.start(0, live.buffer.duration - 6000 / live.buffer.sampleRate)
      const pcm = (await render.startRendering()).getChannelData(0)
      return {
        peak: pcm.reduce((m, n) => Math.max(m, Math.abs(n)), 0),
        seam: Math.abs(pcm[6000] - pcm[5999]),
        before: pcm.slice(0, 5800).some((n) => Math.abs(n) > 0.008),
        after: pcm.slice(6200).some((n) => Math.abs(n) > 0.008),
      }
    })
    assert.ok(boundary.peak < 0.2 && boundary.seam < 0.0001 && boundary.before && boundary.after, boundary)
    console.log(
      `Score: ${loadFromDisk ? 'desktop file' : '320px touch'} ${level}/${level + 1}/500, real PCM, rewind, cache and seam`
    )
    await page.close()
  }
}

async function checkAudio() {
  const page = await open('yandex-ads', {
    viewport: { width: 320, height: 568 },
    probeAudio: true,
  })
  const sampleState = () =>
    page.evaluate(() => ({
      contexts: window.audioTrace.contexts.length,
      effects: window.audioTrace.starts.filter((source) => !source.loop),
      loops: [...window.audioTrace.live].filter((source) => source.loop).length,
      sources: window.audioTrace.live.size,
    }))
  const silence = async () => {
    await page.waitForFunction(() => window.audioTrace.contexts[0]?.state === 'suspended')
    assert.equal((await sampleState()).sources, 0)
  }
  assert.equal((await sampleState()).contexts, 0)
  await page.evaluate(() => document.getElementById('half').click())
  assert.equal((await sampleState()).contexts, 0)
  await page.tap('#half')
  assert.equal((await sampleState()).contexts, 1)
  assert.equal((await sampleState()).loops, 1)

  const timeline = () =>
    page.evaluate(() => window.calls.filter((c) => ['ready', 'start', 'stop'].includes(c)))
  const signal = (key) => page.evaluate((key) => window.dispatchEvent(new Event(key)), key)
  assert.deepEqual(await timeline(), ['ready', 'start'])
  await signal('blur')
  await signal('blur')
  await silence()
  await page.evaluate(() => window.events.game_api_pause())
  await signal('focus')
  await silence()
  assert.deepEqual(await timeline(), ['ready', 'start', 'stop'])
  await page.evaluate(() => window.events.game_api_resume())
  await signal('focus')
  assert.deepEqual(await timeline(), ['ready', 'start', 'stop', 'start'])
  await page.tap('#menu')
  await signal('blur')
  await signal('focus')
  await silence()
  assert.deepEqual(await timeline(), ['ready', 'start', 'stop', 'start', 'stop'])
  await page.tap(act('play'))
  await signal('blur')
  await page.evaluate(() => window.events.game_api_resume())
  await silence()
  await signal('focus')
  assert.deepEqual(await timeline(), ['ready', 'start', 'stop', 'start', 'stop', 'start', 'stop', 'start'])
  console.log('Yandex: ready before gameplay, independent focus, SDK and manual holds OK')
  await page.tap('#inspect')
  await page.tap('#i1')
  await page.tap(act('split'))
  await silence()
  assert.equal((await sampleState()).effects.length, 0)
  await page.tap(act('discard'))
  assert.equal((await sampleState()).loops, 1)
  await page.tap('#inspect')
  await page.tap('#i1')
  await onTurn(page, 2, 22)
  const first = (await sampleState()).effects
  assert.ok(
    first.some((cue) => cue.length === 7040),
    'Отправка'
  )
  assert.ok(
    first.some((cue) => cue.length === 9920),
    'Захват'
  )

  // Измеряем не mock-ноту, а сигнал из настоящего буфера Chromium.
  const rms = await page.evaluate(async () => {
    const render = new OfflineAudioContext(1, 9600, 16000)
    const voice = render.createBufferSource()
    voice.buffer = window.audioTrace.lastEffect
    voice.connect(render.destination)
    voice.start()
    const pcm = (await render.startRendering()).getChannelData(0)
    return Math.sqrt(pcm.reduce((sum, n) => sum + n * n, 0) / pcm.length)
  })
  assert.ok(rms > 0.02 && rms < 0.2, rms)

  await page.evaluate(() => window.events.game_api_pause())
  await silence()
  await page.evaluate(() => window.events.game_api_resume())
  assert.equal((await sampleState()).loops, 1)
  for (const hidden of [true, false]) {
    await page.evaluate((hidden) => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: hidden })
      document.dispatchEvent(new Event('visibilitychange'))
    }, hidden)
    if (hidden) await silence()
  }
  assert.equal((await sampleState()).loops, 1)
  await page.tap('#menu')
  await silence()
  await page.tap(act('shop'))
  await page.evaluate(() => (window.deferReward = true))
  await page.tap(act('ad'))
  await page.waitForFunction(() => typeof window.finishAd === 'function')
  await silence()
  await page.evaluate(() => window.finishAd())
  await page.tap(act('back'))
  await page.tap(act('audio'))
  await page.tap(act('music'))
  assert.equal(await page.getAttribute(act('music'), 'aria-pressed'), 'false')
  await page.tap(act('effects'))
  assert.equal(await page.getAttribute(act('effects'), 'aria-pressed'), 'false')
  await page.tap(act('back'))
  await page.tap(act('play'))
  const quiet = (await sampleState()).effects.length
  await page.tap('#i1')
  await silence()
  assert.equal((await sampleState()).effects.length, quiet)
  await page.tap('#menu')
  await page.tap(act('audio'))
  await page.tap(act('effects'))
  await page.tap(act('back'))
  await page.tap(act('play'))
  assert.equal((await sampleState()).loops, 0)
  await page.tap('#i3')
  await onTurn(page, 3, 22)
  const launches = (await sampleState()).effects.filter((cue) => cue.length === 7040)
  assert.ok(launches.length >= 2 && launches[0].signature !== launches[1].signature)

  await page.keyboard.press('m')
  await silence()
  await page.keyboard.press('m')
  assert.equal((await sampleState()).loops, 0)
  await page.tap('#i3')
  await page.tap('#i2')
  await page.waitForSelector(act('next'))
  assert.equal((await sampleState()).effects.at(-1)?.length, 21120, 'Победная каденция')
  assert.equal((await sampleState()).loops, 0)
  await page.tap(act('levels'))
  await silence()
  const save = await page.evaluate((key) => JSON.parse(localStorage.getItem(key + ':ya_guest')), SAVE_KEY)
  assert.equal(save.sound, true)
  assert.equal(save.music, false)
  assert.equal(save.effects, true)
  console.log(
    'Audio: trusted gesture, silent inspection, pause/ad/hidden, two launch variants, win and switches OK'
  )
  await page.close()
}

async function checkRouteReport() {
  const page = await open('web', {
    viewport: { width: 320, height: 568 },
    seed: { ...fresh(), level: 42, stars: Array(41).fill(3), credits: 220 },
  })
  await page.tap('#i2')
  await onTurn(page, 2, 22)
  await page.tap('#i2')
  const read = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key + ':browser')), SAVE_KEY)
  const before = await read()
  const numbers = () => page.locator('.route-numbers dd').allTextContents()
  const card = page.getByRole('dialog', { name: 'Разведка маршрута' })
  await page.tap('#inspect')
  assert.equal(await page.getAttribute('#i4', 'aria-haspopup'), 'dialog')
  await page.focus('#i4')
  await page.keyboard.press('Enter')
  await card.waitFor()
  await page.waitForSelector('[data-act=discard]:focus')
  assert.deepEqual(await numbers(), ['12', '1', '12', '4'])
  assert.match(await card.textContent(), /Ваш порт · флот 8/)
  await page.tap(act('split'))
  assert.deepEqual(await numbers(), ['6', '7', '6', '4'])
  assert.match(await card.textContent(), /Ваш порт · флот 2/)
  assert.match(await card.textContent(), /Соперник отобьёт порт: у него останется 3/)
  assert.equal(await page.getAttribute('#half', 'aria-pressed'), 'false')
  assert.deepEqual(await read(), before)
  await page.screenshot({ path: 'release/screens/route-preview.jpg', quality: 92 })
  await page.keyboard.press('Escape')
  await card.waitFor({ state: 'hidden' })
  await page.waitForSelector('#i4:focus')
  assert.equal(await page.textContent('#turn'), '2/22')
  assert.deepEqual(await read(), before)
  await page.tap('#inspect')
  assert.equal(await page.getAttribute('#inspect', 'aria-pressed'), 'false')

  const box = await page.locator('#i4 .forecast').boundingBox()
  const client = await page.context().newCDPSession(page)
  await client.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
  })
  await page.waitForTimeout(600)
  assert.equal(await card.count(), 0)
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await card.waitFor()
  assert.deepEqual(await read(), before)
  await page.tap(act('discard'))
  await card.waitFor({ state: 'hidden' })
  assert.deepEqual(await read(), before)

  await page.tap('#inspect')
  await page.tap('#i4 .forecast')
  await page.tap(act('split'))
  await page.tap(act('sail'))
  await onTurn(page, 3, 22)
  assert.equal(await page.textContent('#i4.is2 .flag'), '5')
  assert.equal(await page.locator('#routes .counter').count(), 0)
  const after = await read()
  assert.equal(after.run.turn, 3)
  assert.equal(after.credits, before.credits)
  await page.close()
}

async function route(page, from, to, half = false) {
  const selected = page.locator('#land .selected')
  if ((await selected.count()) && (await selected.getAttribute('id')) !== 'i' + from) await selected.tap()
  if (!(await page.locator('#i' + from + '.selected').count())) await page.tap('#i' + from)
  if (half) await page.tap('#half')
  await page.tap('#i' + to + ' .forecast')
}

async function checkExpedition() {
  const old = { ...fresh(), level: 160, stars: Array(160).fill(3), medals: [160], credits: 220 }
  const page = await open('offline', {
    viewport: { width: 390, height: 844 },
    seed: old,
  })
  await page.tap('#menu')
  await page.tap(act('map'))
  await page.tap(act('frontier'))
  assert.match(await page.textContent('.pages b'), /Глава 11 \/ 27.*Зубы рифа/)
  assert.equal(await page.locator('.levels button').count(), 20)
  assert.equal(await page.locator('.levels button:enabled').count(), 1)
  await page.tap(act('161'))
  await page.tap(act('yes'))
  assert.match(await page.textContent('#mission'), /Этап 161/)
  assert.ok(await page.locator('#routes .lane-mark.reef').count())
  await route(page, 0, 1)
  await onTurn(page, 2, 24)
  await page.reload()
  await page.waitForSelector('#i1.is1')
  await onTurn(page, 2, 24)
  await route(page, 1, 3)
  await onTurn(page, 3, 24)
  await route(page, 3, 2)
  await page.waitForSelector(act('next'))
  const newSave = await page.evaluate((key) => JSON.parse(localStorage.getItem(key + ':browser')), SAVE_KEY)
  assert.equal(newSave.stars.length, 161)
  assert.equal(newSave.stars[160], 3)
  assert.equal(
    await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key + ':browser')).stars.length,
      LEGACY_SAVE_KEY
    ),
    160
  )
  await page.tap(act('next'))
  assert.match(await page.textContent('#mission'), /Этап 162/)
  await page.close()

  const tide = await open('web', {
    viewport: { width: 320, height: 568 },
    seed: { ...fresh(), level: 201, stars: Array(200).fill(2) },
  })
  await route(tide, 0, 1)
  await onTurn(tide, 2, 24)
  await tide.tap('#i1')
  assert.equal(await tide.textContent('#i3 .forecast'), '≈')
  assert.match(await tide.getAttribute('#i3', 'aria-label'), /Мель закрыта/)
  await tide.tap('#i3 .forecast')
  assert.equal(await tide.textContent('#turn'), '2/24')
  assert.match(await tide.textContent('#status'), /Мель закрыта/)
  await tide.tap('#inspect')
  await tide.tap('#i3 .forecast')
  assert.match(await tide.textContent('#modal'), /Мель закрыта/)
  assert.equal(await tide.locator(act('sail')).count(), 0)
  await tide.tap(act('discard'))
  assert.equal(await tide.textContent('#turn'), '2/24')
  await tide.tap('#wait')
  await onTurn(tide, 3, 24)
  await tide.tap('#i1')
  assert.doesNotMatch(await tide.getAttribute('#i3', 'aria-label'), /Мель закрыта/)
  assert.equal(await tide.locator('#sea').evaluate((el) => el.getAnimations({ subtree: true }).length), 0)
  await tide.close()

  for (const [level, mission, max, path] of [
    [
      241,
      /2 маяка/,
      22,
      [
        [0, 1],
        [1, 4],
      ],
    ],
    [
      418,
      /крепость с ★ и ◆/,
      21,
      [
        [0, 2],
        [2, 3],
        [3, 4],
      ],
    ],
    [
      461,
      /3 маяка/,
      21,
      [
        [0, 2],
        [2, 5],
        [1, 4],
      ],
    ],
    [
      500,
      /чужой форт/,
      20,
      [
        [0, 2],
        [2, 4],
        [4, 5, true],
        [5, 7],
        [0, 1],
        [4, 6],
        [7, 9],
      ],
    ],
  ]) {
    const example = await open('web', {
      viewport: { width: 568, height: 320 },
      seed: { ...fresh(), level, stars: Array(level - 1).fill(3) },
    })
    assert.match(await example.textContent('#mission'), mission)
    if (level === 418) {
      await example.emulateMedia({ reducedMotion: 'no-preference' })
      assert.ok(
        await example.locator('#i0 .port-art').evaluate((el) => el.getAnimations({ subtree: true }).length)
      )
      await example.tap('#menu')
      assert.equal(await example.locator('#sea.paused').count(), 1)
      await example.tap(act('play'))
      assert.equal(await example.locator('#sea.paused').count(), 0)
      await example.setViewportSize({ width: 390, height: 844 })
      await example.screenshot({ path: 'release/screens/expedition-mobile.jpg', quality: 90 })
      await example.emulateMedia({ reducedMotion: 'reduce' })
    }
    if (level === 500) {
      await example.setViewportSize({ width: 1080, height: 720 })
      await example.screenshot({ path: 'release/screens/expedition-finale.jpg', quality: 92 })
    }
    for (const [step, action] of path.entries()) {
      await route(example, ...action)
      if (step < path.length - 1) await onTurn(example, step + 2, max)
    }
    await example.waitForSelector('dialog[open]')
    assert.equal(await example.textContent('dialog h2'), level === 500 ? 'Владыка морей' : 'Бухта ваша')
    assert.equal(await example.locator(act('next')).count(), Number(level < 500))
    await example.close()
  }
}

async function checkRecovery() {
  const profile = { ...fresh(), level: 500, stars: Array(499).fill(3), medals: [160, 499], credits: 220 }
  const page = await open('web', {
    viewport: { width: 320, height: 568 },
    recovery: profile,
    seed: { ...fresh(), level: 160, stars: Array(160).fill(2) },
  })
  await page.waitForSelector('dialog[open]')
  assert.equal(await page.textContent('dialog h2'), 'Ожидаем синхронизацию')
  assert.match(await page.textContent('#mission'), /Этап 500/)
  assert.equal(await page.locator(act('reload')).count(), 1)
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('dialog[open]').count(), 1)
  const cache = await page.evaluate((key) => JSON.parse(localStorage.getItem(key + ':browser')), SAVE_KEY)
  assert.deepEqual(cache, profile)
  await page.close()
}
async function checkCompactExpedition() {
  const page = await open('web', {
    viewport: { width: 320, height: 320 },
    seed: { ...fresh(), level: 244, stars: Array(243).fill(3) },
  })
  await page.evaluate(() => document.fonts.ready)
  const overlaps = await page.evaluate(() => {
    const text = [...document.querySelectorAll('.flag')].map((el) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      return range.getBoundingClientRect()
    })
    return [...document.querySelectorAll('.forecast:not([hidden])')].some((el) => {
      const box = el.getBoundingClientRect()
      return text.some(
        (r) =>
          Math.max(0, Math.min(box.right, r.right) - Math.max(box.left, r.left)) *
            Math.max(0, Math.min(box.bottom, r.bottom) - Math.max(box.top, r.top)) >
          5
      )
    })
  })
  assert.equal(overlaps, false, 'Прогноз не закрывает цифру флота в квадратном окне')
  await page.screenshot({ path: 'release/screens/expedition-square.jpg', quality: 90 })
  await page.close()
}

try {
  await mkdir('release/screens', { recursive: true })
  await checkSafeArea()
  await checkMapControls()
  await checkCounterattack()
  await checkRouteReport()
  await checkAudio()
  await checkMapScores()
  await checkExpedition()
  await checkCompactExpedition()
  await checkLateMaps(open, fresh())
  await checkRecovery()
  await checkLogbook(open)
  await checkBeaconTrial(open)
  const page = await open('offline', { viewport: { width: 1060, height: 640 } })
  await page.screenshot({ path: 'release/screens/gameplay.jpg', quality: 92 })

  assert.equal(await page.textContent('#i1 .forecast'), '✓ 12')
  assert.match(await page.getAttribute('#i1', 'aria-label'), /Захват · останется 12/)
  await page.tap('#half')
  assert.equal(await page.textContent('#i1 .forecast'), '✓ 6')
  await page.tap('#half')
  await page.tap('#i1')
  await page.waitForSelector('#i1 .forecast', { state: 'hidden' })
  await page.waitForFunction(() => document.querySelector('#turn').textContent === '2/22')
  await page.reload()
  await page.waitForSelector('#i1.is1')
  assert.equal(await page.textContent('#turn'), '2/22')
  await page.tap('#i1')
  await page.tap('#i3')
  await page.waitForFunction(() => document.querySelector('#turn').textContent === '3/22')
  await page.tap('#i3')
  await page.tap('#i2')
  await page.waitForSelector(act('next'))
  await page.click(act('next'))
  assert.match(await page.textContent('#mission'), /Этап 2 /)
  await page.click('#menu')
  await page.click(act('map'))
  assert.equal(await page.locator('.levels button:enabled').count(), 2)
  await page.click(act('back'))
  await page.click(act('play'))
  await page.close()
  const late = await open('web', {
    viewport: { width: 390, height: 844 },
    seed: { ...fresh(), level: 160, stars: Array(159).fill(3) },
  })
  assert.match(await late.textContent('#mission'), /160/)

  assert.equal(await late.locator('.forecast:visible').count(), 3)
  assert.equal(await late.textContent('#i1 .forecast'), '✓ 8')
  await late.waitForTimeout(360)
  await late.screenshot({ path: 'release/screens/mobile.jpg', quality: 88 })
  for (const [width, height] of [
    [320, 568],
    [568, 320],
  ]) {
    await late.setViewportSize({ width, height })
    await late.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    )
    const clear = await late.locator('.charter-mark').evaluate((star) => {
      const badge = star.closest('button').querySelector('.forecast').getBoundingClientRect()
      return badge.width > 0 && badge.left >= 0 && badge.right < star.getBoundingClientRect().left
    })
    assert.ok(clear, 'Прогноз не должен перекрывать золотую звезду: ' + width + '×' + height)
  }
  // На маленьком экране края меток выступают за круглую кнопку порта.
  for (const selector of ['.forecast:not([hidden])', '.charter-mark']) {
    const targets = await late.locator(selector).evaluateAll((nodes) =>
      nodes.every((node) => {
        const { x, y, width, height } = node.getBoundingClientRect()
        return [0.15, 0.85].every(
          (f) =>
            document.elementFromPoint(x + width * f, y + height / 2)?.closest('button') ===
            node.closest('button')
        )
      })
    )
    assert.ok(targets, 'Края метки должны выбирать её порт: ' + selector)
  }
  await late.emulateMedia({ reducedMotion: 'no-preference' })
  await watchVoyage(late)
  const badge = await late.locator('#i1 .forecast').boundingBox()
  await late.mouse.click(badge.x + badge.width * 0.15, badge.y + badge.height / 2)
  await late.waitForFunction(() => document.querySelector('#turn').textContent === '2/22')
  assert.ok(await late.evaluate(() => window.shipDepartures > 0))
  await late.close()
  console.log('Offline and web builds OK')
  for (const client of ['vk', 'ok']) {
    const returning = await open('vk', { client, viewport: { width: 360, height: 640 } })
    await returning.tap('#half')
    await returning.tap('#i1')
    await returning.getByRole('status', { name: 'Ход 2/22', exact: true }).waitFor()
    await returning.reload()
    await returning.getByRole('button', { name: 'Продолжить', exact: true }).click()
    await returning.getByRole('status', { name: 'Ход 2/22', exact: true }).waitFor()
    await returning.close()
  }
  console.log('Social launch: start, turn and resume in both networks OK')
  for (const [mode, client] of [
    ['vk', 'vk'],
    ['vk', 'ok'],
    ['yandex-ads', 'ya'],
    ['yandex-restore', 'ya'],
    ['yandex', 'ya'],
  ]) {
    const p = await open(mode, { client, viewport: { width: 672, height: 384 } })
    const click = (name) => p.click(act(name))
    await p.click('#menu')
    if (mode === 'vk') {
      assert.match(await p.textContent('#who'), client === 'ok' ? /Одноклассники/ : /ВКонтакте/)
      await click('profile')
      await p.waitForFunction(() => document.querySelector('#who')?.textContent.includes('Марина'))
      await click('shop')
      await click('ad')
      await p.waitForFunction(() => window.vkCalls.includes('VKWebAppStorageSet'))
      const calls = await p.evaluate(() => window.vkCalls)
      for (const method of ['Init', 'StorageGet', 'StorageSet', 'CheckNativeAds', 'ShowNativeAds'])
        assert.ok(calls.includes('VKWebApp' + method), method)
    } else {
      assert.equal(await p.evaluate(() => window.calls.includes('payments')), false)
      if (mode === 'yandex-restore')
        await p.evaluate(() => {
          localStorage.owned = 'yes'
        })
      await click('login')
      await p.waitForSelector('dialog', { state: 'hidden' })
      await p.click('#menu')
      assert.match(await p.textContent('#who'), /Кира/)
      await click('shop')
      await click('ad')
      await p.waitForFunction(() =>
        document.querySelector('dialog').textContent.includes('Просмотр не завершён')
      )
      assert.match(await p.textContent('dialog p'), /^0 /)
      await p.evaluate(() => (window.earn = true))
      await click('ad')
      const calls = await p.evaluate(() => window.calls)
      assert.ok(calls.includes('ready'))
      assert.deepEqual(
        calls.filter((x) => x === 'language' || x.startsWith('locale:') || x === 'ready'),
        ['language', 'locale:ru', 'ready']
      )
      assert.ok(calls.indexOf('language') < calls.indexOf('ready'))
      assert.ok(calls.indexOf('ready') < calls.indexOf('start'))
      assert.equal(calls.includes('payments'), mode !== 'yandex-ads')
    }
    await p.waitForFunction(() => document.querySelector('dialog p')?.textContent.startsWith('40 '))
    if (mode === 'yandex') {
      await click(4)
      await p.waitForFunction(() => localStorage.owned)
      await p.reload()
      await p.waitForSelector('#i0')
      await p.click('#menu')
      await click('shop')
      assert.match(await p.textContent(act(4)), /Выбрано/)
    } else if (mode === 'yandex-restore') {
      await click('restore')
      await p.getByText('Покупки проверены', { exact: true }).waitFor()
      assert.equal(await p.locator('[data-cost]').count(), 0)
      await click(4)
      assert.match(await p.textContent(act(4)), /Выбрано/)
      assert.equal(
        await p.evaluate(() => window.calls.some((x) => x === 'purchase' || x === 'catalog')),
        false
      )
    } else assert.equal(await p.locator(act(4)).count(), 0)
    await p.close()
    console.log(mode, client, 'mock platform OK')
  }
  assert.deepEqual(errors, [])
} finally {
  if (errors.length) console.error(errors)
  await browser.close()
}
