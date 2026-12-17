import { launchBrowser } from './browser.mjs'
import { createHmac, createHash } from 'node:crypto'
import { readFile, mkdir } from 'node:fs/promises'
import { unzipSync } from 'fflate'
import assert from 'node:assert/strict'
import { createService } from '../server/service.js'
import { site } from '../server/web.js'
import { ids, EFFECT, UNIT } from '../src/product.js'

const browser = await launchBrowser()
const errors = []
const prices = (mult) =>
  JSON.stringify(Object.fromEntries(ids.map((id, i) => [id, [15, 10, 3, 12][i] * mult])))
const config = {
  VK_DATABASE: ':memory:',
  VK_MODE: 'test',
  VK_TESTERS: 'vk:42,ok:42',
  VK_APP_ID: '123',
  VK_SECRET: 'fixture-local-vk',
  OK_APP_ID: '234',
  OK_APP_SECRET: 'fixture-local-ok',
  OK_APP_KEY: 'local-app',
  VK_PRICES_VK: prices(1),
  VK_PRICES_OK: prices(7),
  WEB_ENABLE: '1',
}
let clockShift = 0
const service = createService(config, { web: site(config), clock: () => Date.now() + clockShift })
function sign(p, secret = config.VK_SECRET) {
  const text = Object.keys(p)
    .sort()
    .map((k) => k + '=' + p[k])
    .join('')
  return {
    ...p,
    sig: createHash('md5')
      .update(text + secret)
      .digest('hex'),
  }
}
function launch(network) {
  const p = {
    vk_app_id: '123',
    vk_client: network,
    vk_ts: String(Math.floor(Date.now() / 1000)),
    vk_user_id: '42',
  }
  if (network === 'ok') Object.assign(p, { vk_ok_user_id: '91', vk_ok_app_id: '234' })
  const text = new URLSearchParams(Object.entries(p).sort()).toString()
  return text + '&sign=' + createHmac('sha256', config.VK_SECRET).update(text).digest('base64url')
}
try {
  await mkdir('release/screens', { recursive: true })
  for (const net of ['vk', 'ok', 'site']) {
    const web = net === 'site'
    let zip = unzipSync(await readFile('release/' + (web ? 'site' : net + '-paid') + '.zip'))
    let counter = 1000
    async function open(incomplete = false) {
      const p = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
      p.setDefaultTimeout(22000)
      p.on('pageerror', (e) => errors.push(e.message))
      await p.exposeFunction('completeOrder', (item) => {
        const ok = net === 'ok',
          uid = ok ? '91' : '42'
        const q = {
          item,
          app_id: ok ? '234' : '123',
          site: net,
          user_id: uid,
          receiver_id: uid,
          notification_type: 'get_item_test',
          order_id: String(++counter),
        }
        const { price, item_id } = service.vkCallback(sign(q)).response
        if (ok)
          service.okCallback(
            sign(
              {
                method: 'callbacks.payment',
                uid,
                transaction_time: '2026-12-01 10:00:00',
                transaction_id: q.order_id,
                amount: String(price),
                product_code: item_id,
                application_key: config.OK_APP_KEY,
              },
              config.OK_APP_SECRET
            )
          )
        else
          service.vkCallback(
            sign({
              ...q,
              notification_type: 'order_status_change_test',
              item_id,
              item_price: String(price),
              status: 'chargeable',
            })
          )
      })
      const bridgeParams = web ? {} : Object.fromEntries(new URLSearchParams(launch(net)))
      if (incomplete === 'denied') delete bridgeParams.vk_ok_app_id
      const sessions = []
      await p.addInitScript((paramsFromBridge) => {
        window.launchReads = 0
        window.addEventListener('message', async (e) => {
          const { handler, params, type } = e.data
          if (type !== 'vk-connect') return
          if (handler === 'VKWebAppGetLaunchParams') window.launchReads++
          if (handler === 'VKWebAppShowOrderBox') await window.completeOrder(params.item)
          const handlers = ['VKWebAppShowOrderBox', 'VKWebAppStorageGet', 'VKWebAppStorageSet']
          window.postMessage(
            {
              type: handler + 'Result',
              data: {
                request_id: params.request_id,
                ...(handler === 'VKWebAppGetLaunchParams' ? paramsFromBridge : {}),
                keys: [],
                supportedHandlers: handlers,
                handlers,
                result: true,
                status: 'success',
              },
            },
            '*'
          )
        })
      }, bridgeParams)
      await p.route('**/*', async (r) => {
        const req = r.request(),
          url = new URL(req.url()),
          path = url.pathname.slice(1)
        if (url.hostname === 'test.invalid' && path.startsWith('api/game/')) {
          const body = req.postDataJSON()
          if (path === 'api/game/session') sessions.push(body.launch)
          try {
            const result = await service.api(path.slice(9), body, req.headers().authorization?.slice(7))
            return r.fulfill({ json: result })
          } catch (e) {
            errors.push(path + ' ' + e.status)
            return r.fulfill({ status: e.status || 503, json: {} })
          }
        }
        if (url.hostname === 'test.invalid' && zip[path])
          return r.fulfill({
            body: Buffer.from(zip[path]),
            contentType: {
              html: 'text/html; charset=utf-8',
              js: 'text/javascript',
              css: 'text/css',
              woff2: 'font/woff2',
              webp: 'image/webp',
              svg: 'image/svg+xml',
            }[path.split('.').pop()],
          })
        errors.push(url.pathname)
        return r.abort()
      })
      const click = (key) => p.click('[data-act="' + key + '"]')
      const shop = async () => {
        await p.waitForSelector('#i0')
        if (!web) {
          const start = p.locator('[data-act=play]')
          assert.match(await start.textContent(), /^(Начать игру|Продолжить)$/)
          await start.click()
        }
        await p.click('#menu')
        await click('shop')
      }
      await p.goto(
        'https://test.invalid/index.html' +
          (web
            ? ''
            : incomplete === true
              ? '?vk_user_id=42&vk_client=ok'
              : incomplete
                ? '?vk_user_id=42&vk_client=ok&vk_ok_app_id=234&sign=partial'
                : '?' + launch(net))
      )
      return { p, click, shop, sessions }
    }
    const { p, click, shop } = await open()
    let code
    await shop()
    if (web) {
      await Promise.all([p.waitForEvent('load'), click('create')])
      await shop()
      await click('reveal')
      code = await p.inputValue('#my-code')
      assert.match(code, /^[a-zA-Z0-9_-]{32}$/)
      assert.equal(await p.locator('[data-cost]').count(), 0)
    } else {
      await p.waitForSelector('[data-cost="' + EFFECT + '"]')
      await p.locator('.boutique').scrollIntoViewIfNeeded()
      if (net === 'ok') await p.screenshot({ path: 'release/screens/boutique.jpg', quality: 90 })
      assert.ok(await p.locator('dialog').evaluate((n) => n.scrollWidth <= n.clientWidth + 1))
      await click('effect')
      await p.getByText('Выключить эффект', { exact: true }).waitFor()
      await click(ids[2])
      await p.getByText('Перевести 100 в игру', { exact: true }).waitFor()
      await click('transfer')
      await p.getByText('В игре +100 ' + UNIT, { exact: true }).waitFor()
      await p.reload()
      await shop()
      await click('restore')
      await p.getByText('Покупки проверены', { exact: true }).waitFor()
      await p.getByText('Выключить эффект', { exact: true }).waitFor()
      assert.equal(await p.locator('[data-act=transfer]').count(), 0)
    }
    await click('back')
    await click('play')
    if (net === 'ok') {
      await p.setViewportSize({ width: 1100, height: 680 })
      await p.waitForTimeout(500)
      await p.screenshot({ path: 'release/screens/edition.jpg', quality: 95 })
    }

    // Дождаться именно сохранённого хода, а не только обновления интерфейса.
    await Promise.all([
      p.waitForResponse(
        (r) =>
          new URL(r.url()).pathname === '/api/game/save' &&
          r.status() === 200 &&
          r.request().postDataJSON().profile?.run?.turn === 2
      ),
      p.click('#i1'),
    ])
    await p.close()

    // В другом контексте нет ни локальной копии, ни кода профиля сайта.
    const other = await open()
    if (web) {
      await other.shop()
      await other.p.fill('#enter-code', code)
      await Promise.all([other.p.waitForEvent('load'), other.click('enter')])
    }
    await other.p.waitForSelector('#i1.is1')
    assert.equal(await other.p.textContent('#turn'), '2/22')
    await other.shop()
    assert.match(await other.p.textContent('dialog p'), web ? /^0 / : /^100 /)
    if (!web) {
      await other.p.getByText('Выключить эффект', { exact: true }).waitFor()
      assert.equal(await other.p.locator('[data-act=transfer]').count(), 0)
    }
    if (!web) {
      // Согласованная цена без подтверждения: другой сеанс видит статус только этой покупки.
      const who = service.api('session', { launch: launch(net) })
      const { item } = service.api('checkout', { sku: ids[0], price: who.state.prices[ids[0]] }, who.token)
      const ok = net === 'ok',
        uid = ok ? '91' : '42'
      service.vkCallback(
        sign({
          item,
          app_id: ok ? '234' : '123',
          site: net,
          user_id: uid,
          receiver_id: uid,
          notification_type: 'get_item_test',
          order_id: String(++counter),
        })
      )
      clockShift = 16 * 60 * 1000
      await other.click('restore')
      await other.p.getByRole('status').filter({ hasText: 'Флаг адмирала' }).waitFor()
      assert.equal(await other.p.locator('[data-cost="' + ids[2] + '"]').isEnabled(), true)
      assert.equal(
        await other.p
          .locator('[data-cost="' + ids[2] + '"]')
          .locator('..')
          .isEnabled(),
        true
      )
      assert.equal(await other.p.locator('[data-cost="' + ids[0] + '"], #price').count(), 0)
      clockShift = 0
    }
    await other.p.close()
    if (net === 'ok') {
      zip = unzipSync(await readFile('release/ok.zip'))
      const free = await open(true)
      await free.shop()
      await free.p.getByText('Выключить эффект', { exact: true }).waitFor()
      assert.equal(await free.p.locator('[data-cost]').count(), 0)
      assert.equal(await free.p.textContent('#turn'), '2/22')
      await free.p.close()
      for (const sample of ['partial', 'denied']) {
        const start = await open(sample)
        await start.shop()
        assert.equal(await start.p.evaluate(() => window.launchReads), 1)
        if (sample === 'partial') {
          assert.equal(start.sessions.length, 1)
          assert.equal(await start.p.textContent('#turn'), '2/22')
          await start.p.getByText('Выключить эффект', { exact: true }).waitFor()
        } else {
          assert.deepEqual(start.sessions, [])
          assert.equal(await start.p.locator('[data-act=restore],[data-cost]').count(), 0)
          assert.equal(await start.p.textContent('#turn'), '1/22')
        }
        await start.p.close()
      }
      console.log('OK: частичный URL с sign, полный Bridge или отказ без склейки параметров')
      console.log('OK: отдельная сборка без предложений сохраняет ранее оплаченное оформление и ход')
    }
    console.log(net, 'store, profile and fresh-context game restore OK')
  }
  assert.deepEqual(errors, [])
} finally {
  if (errors.length) console.error(errors)
  await browser.close()
  service.close()
}
