import { launchBrowser } from './browser.mjs'
import { readFile } from 'node:fs/promises'
import { unzipSync } from 'fflate'
import assert from 'node:assert/strict'
import { createService, digest } from '../server/service.js'
import { site } from '../server/web.js'

// Весь обмен перехватывается до выхода в сеть. Реальный клиент ZIP проходит
// два перенаправления в той же вкладке и загружает партию в другом контексте.
const env = {
  VK_DATABASE: ':memory:',
  WEB_ENABLE: '1',
  WEB_ORIGIN: 'https://test.invalid',
  WEB_YANDEX_ID: 'local-demo',
  RK_MODE: 'test',
  RK_LOGIN: 'demo',
  RK_TEST_PASSWORD1: 'fixture-1',
  RK_TEST_PASSWORD2: 'fixture-2',
  RK_TEST_PROFILE: 'a'.repeat(64),
  RK_PRICES: JSON.stringify({ pearl_fleet: 79 }),
}
const browser = await launchBrowser()
const service = createService(env, {
  web: site(env),
  transport: async (url) => {
    assert.ok(['https://oauth.yandex.ru/token', 'https://login.yandex.ru/info?format=json'].includes(url))
    return Response.json(
      url.endsWith('/token') ? { access_token: 'local' } : { client_id: env.WEB_YANDEX_ID, psuid: 'user-1' }
    )
  },
})
const zip = unzipSync(await readFile('release/site.zip'))
const errors = []
let paidForm,
  checkouts = 0
async function open() {
  const p = await browser.newPage({ viewport: { width: 320, height: 640 }, reducedMotion: 'reduce' })
  p.setDefaultTimeout(16000)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.route('**/*', async (r) => {
    const req = r.request(),
      url = new URL(req.url()),
      path = url.pathname.slice(1) || 'index.html'
    if (url.origin === 'https://oauth.yandex.ru' && path === 'authorize') {
      assert.equal(url.searchParams.get('redirect_uri'), env.WEB_ORIGIN + '/')
      assert.equal(url.searchParams.get('code_challenge_method'), 'S256')
      return r.fulfill({
        contentType: 'text/html',
        body:
          '<script>location.replace(' +
          JSON.stringify(env.WEB_ORIGIN + '/?code=fixture&state=' + url.searchParams.get('state')) +
          ')</script>',
      })
    }
    if (url.origin === 'https://auth.robokassa.ru' && path === 'Merchant/Index.aspx') {
      assert.equal(req.method(), 'POST')
      paidForm = Object.fromEntries(new URLSearchParams(req.postData()))
      assert.equal(paidForm.IsTest, '1')
      assert.equal(paidForm.OutSum, '79.00')
      return r.fulfill({
        contentType: 'text/html',
        body: '<script>location.replace("https://test.invalid/#store")</script>',
      })
    }
    if (url.origin === env.WEB_ORIGIN) {
      if (path.startsWith('api/game/')) {
        try {
          const result = await service.api(
            path.slice(9),
            req.postDataJSON(),
            req.headers().authorization?.slice(7)
          )
          if (path === 'api/game/web-session' && req.postDataJSON().create) env.RK_TEST_PROFILE = result.webId
          if (path === 'api/game/checkout') checkouts++
          return r.fulfill({ json: result })
        } catch (e) {
          errors.push([path, e.status])
          return r.fulfill({ status: e.status || 500, json: {} })
        }
      }
      if (zip[path])
        return r.fulfill({
          body: Buffer.from(zip[path]),
          contentType: {
            html: 'text/html; charset=utf-8',
            js: 'text/javascript',
            css: 'text/css',
            woff2: 'font/woff2',
            webp: 'image/webp',
            svg: 'image/svg+xml',
            png: 'image/png',
          }[path.split('.').pop()],
        })
    }
    errors.push(url.pathname)
    return r.abort()
  })
  const click = (key) => p.click('[data-act="' + key + '"]')
  const shop = async () => {
    await p.waitForSelector('#i0')
    await p.click('#menu')
    await click('shop')
  }
  await p.goto(env.WEB_ORIGIN + '/')
  return { p, click, shop }
}
try {
  const { p, click, shop } = await open()
  await p.click('#i1')
  await p.getByText('2/22', { exact: true }).first().waitFor()
  await shop()
  await Promise.all([p.waitForEvent('load'), click('create')])
  await shop()
  const label = await p.textContent('#profile-label')
  const consent = async () => {
    await p.fill('#receipt-mail', 'test@example.invalid')
    await p.check('#receipt-consent')
  }
  await consent()
  await click('effect')
  await p
    .getByText('Сохраните личный код сайта или привяжите вход перед покупкой.', { exact: true })
    .waitFor()
  assert.equal(checkouts, 0)
  await click('reveal')
  assert.match(await p.inputValue('#my-code'), /^[a-zA-Z0-9_-]{32}$/)
  await click('reveal')
  await consent()
  await p.check('#code-saved')
  await click('effect')
  await p.getByText('Проверьте статус покупки', { exact: true }).waitFor()
  assert.equal(checkouts, 1)
  await p.locator('[data-cost="pearl_fleet"]').waitFor()
  const { InvId, Shp_order } = paidForm
  const OutSum = '79.000000'
  const result = {
    InvId,
    Shp_order,
    OutSum,
    IsTest: '1',
    SignatureValue: digest([OutSum, InvId, env.RK_TEST_PASSWORD2, 'Shp_order=' + Shp_order].join(':')),
  }
  for (let n = 0; n < 2; n++) assert.equal(service.webResult(result), 'OK' + InvId)
  await click('restore')
  await p.getByText('Выключить эффект', { exact: true }).waitFor()
  assert.equal(await p.locator('#order-history li').count(), 1)
  await click('id-yandex')
  await p.getByText('Отвязать Яндекс ID', { exact: true }).waitFor()
  assert.equal(new URL(p.url()).search, '')
  assert.equal(await p.textContent('#profile-label'), label)
  assert.ok(await p.locator('dialog').evaluate((n) => n.scrollWidth <= n.clientWidth + 1))
  await p.close()
  const other = await open()
  await other.shop()
  await other.click('id-yandex')
  await other.p.getByText('Загружен связанный профиль сайта.', { exact: false }).first().waitFor()
  assert.equal(await other.p.textContent('#profile-label'), label)
  assert.equal(await other.p.locator('[data-act=reveal]').count(), 0)
  assert.equal(await other.p.textContent('#turn'), '2/22')
  await other.p.getByText('Выключить эффект', { exact: true }).waitFor()
  await other.p.reload()
  await other.shop()
  assert.equal(await other.p.textContent('#profile-label'), label)
  await Promise.all([other.p.waitForEvent('load'), other.click('logout')])
  await other.shop()
  assert.equal(await other.p.locator('#profile-label').count(), 0)
  assert.deepEqual(errors, [])
  console.log(
    'Site ZIP: 320px guest move → code profile → checkout guard → mock signed Result twice → linked ID → fresh context → reload → logout OK (mock OAuth)'
  )
} finally {
  service.close()
  await browser.close()
}
