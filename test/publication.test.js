import { application } from '../server/http.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, createHmac } from 'node:crypto'
import { createService, digest } from '../server/service.js'
import { site } from '../server/web.js'
import { shopPage } from '../server/shop.js'
import { PRODUCT } from '../src/product.js'

const base = {
  WEB_ENABLE: '1',
  WEB_ORIGIN: 'https://test.invalid',
  WEB_YANDEX_ID: 'local-demo',
  WEB_VK_ID: '331',
  WEB_OK_LOGIN: '1',
  VK_DATABASE: ':memory:',
}

function fixture(t) {
  let time = 0,
    subject = 'local-profile',
    state,
    challenge
  const transport = async (url, { body, headers, redirect }) => {
    assert.equal(redirect, 'error')
    const u = new URL(url)
    if (u.hostname === 'login.yandex.ru') {
      assert.equal(headers.authorization, 'OAuth local')
      return Response.json({ psuid: subject, client_id: base.WEB_YANDEX_ID })
    }
    assert.equal(body.get('code'), 'test')
    const verifier = (u.hostname === 'oauth.yandex.ru' ? body : u.searchParams).get('code_verifier')
    assert.equal(createHash('sha256').update(verifier).digest('base64url'), challenge)
    return Response.json({ access_token: 'local', user_id: '55', state })
  }
  const s = createService(base, { web: site(base), clock: () => time, transport })
  t.after(() => s.close())
  const start = (provider, owner) => {
    const f = s.api('web-begin', { provider, key: owner?.key }, owner?.token)
    const u = new URL(f.url)
    state = f.state
    challenge = u.searchParams.get('code_challenge')
    assert.equal(u.searchParams.get('redirect_uri'), base.WEB_ORIGIN + '/')
    assert.equal(u.searchParams.get('state'), state)
    assert.equal(f.url.includes(f.proof), false)
    if (provider === 'ok') assert.equal(u.searchParams.get('provider'), 'ok_ru')
    const finish = (override = {}) =>
      s.api(
        'web-finish',
        { state: f.state, proof: f.proof, key: owner?.key, code: 'test', device: 'device', ...override },
        owner?.token
      )
    return finish
  }
  return { s, start, advance: () => (time += 300001), change: () => (subject = 'another-account') }
}

test('Сайт: привязка требует кода; конфликт, вход и отвязка без переноса чужой партии', async (t) => {
  const { s, start, change } = fixture(t)
  const create = () => s.api('web-session', { create: true })
  const one = create(),
    two = create()
  await assert.rejects(start('yandex')(), { status: 404 })
  assert.deepEqual(await start('yandex', one)(), { linked: true })
  await assert.rejects(start('yandex', two)(), { status: 409 })
  const linked = await start('yandex')()
  assert.equal(linked.webId, one.webId)
  assert.equal(linked.key, undefined)
  assert.deepEqual(s.api('web-resume', {}, linked.token).state.linked, ['yandex'])
  assert.throws(() => start('vk', linked), { status: 401 })
  assert.throws(() => start('vk', { ...one, key: two.key }), { status: 401 })
  change()
  await assert.rejects(start('yandex', one)(), { status: 409 })
  assert.throws(() => s.api('web-unlink', { provider: 'yandex', key: two.key }, one.token), { status: 401 })
  s.api('web-unlink', { provider: 'yandex', key: one.key }, one.token)
  assert.throws(() => s.api('web-resume', {}, linked.token), { status: 401 })
  assert.deepEqual(s.api('web-session', { key: one.key }).state.linked, [])
})
test('Сайт: PKCE, сверка вкладки, одноразовое состояние, истечение, общий VK ID для входа с ОК', async (t) => {
  const { s, start, advance } = fixture(t)
  const one = s.api('web-session', { create: true })
  const expired = start('yandex', one)
  advance()
  await assert.rejects(expired(), { status: 401 })
  const finish = start('ok', one)
  await assert.rejects(finish({ proof: 'not-the-active-tab' }), { status: 401 })
  await finish()
  await assert.rejects(finish(), { status: 401 })
  const login = await start('vk')()
  assert.equal(login.webId, one.webId)
  assert.deepEqual(login.state.linked, ['vk'])
  s.api('web-logout', {}, login.token)
  assert.throws(() => s.api('web-resume', {}, login.token), { status: 401 })
})
test('ОК: нельзя перепривязать прежнюю партию по совпадению только общего ID', (t) => {
  const e = { VK_DATABASE: ':memory:', VK_APP_ID: '123', VK_SECRET: 'fixture-local-vk', OK_APP_ID: '234' }
  const s = createService(e)
  t.after(() => s.close())
  const login = (uid, app = '234') => {
    const text = new URLSearchParams(
      Object.entries({
        vk_app_id: '123',
        vk_client: 'ok',
        vk_user_id: '42',
        vk_ok_app_id: app,
        vk_ok_user_id: uid,
        vk_ts: String(Date.now()),
      }).sort()
    ).toString()
    return s.api('session', {
      launch: text + '&sign=' + createHmac('sha256', e.VK_SECRET).update(text).digest('base64url'),
    })
  }
  assert.equal(login('91').state.network, 'ok')
  assert.throws(() => login('92'), { status: 401 })
  assert.throws(() => login('91', '235'), { status: 401 })
  assert.throws(() => login(''), { status: 401 })
  assert.deepEqual(login('91').state.prices, {})
})
test('Робокасса: стоп продаж не отменяет поздний оплаченный заказ, 6 знаков, повтор без повторной выдачи', (t) => {
  const e = {
    ...base,
    RK_MODE: 'test',
    RK_LOGIN: 'demo',
    RK_TEST_PASSWORD1: 'fixture-1',
    RK_TEST_PASSWORD2: 'fixture-2',
    RK_TEST_PROFILE: 'a'.repeat(64),
    RK_PRICES: JSON.stringify({ [PRODUCT]: 79 }),
  }
  const s = createService(e, { web: site(e) })
  t.after(() => s.close())
  const p = s.api('web-session', { create: true })
  e.RK_TEST_PROFILE = p.webId
  const buy = () =>
    s.api(
      'checkout',
      { sku: PRODUCT, price: 79, email: 'test@example.invalid', consent: true, codeSaved: true },
      p.token
    )
  const { InvId, Shp_order } = buy().form
  e.STOP_NEW_SALES = '1'
  assert.throws(buy, { status: 409 })
  const confirm = (OutSum) =>
    s.webResult({
      InvId,
      OutSum,
      Shp_order,
      IsTest: '1',
      SignatureValue: digest([OutSum, InvId, e.RK_TEST_PASSWORD2, 'Shp_order=' + Shp_order].join(':')),
    })
  assert.throws(() => confirm('79.000001'))
  assert.equal(confirm('79.000000'), 'OK' + InvId)
  assert.equal(confirm('79.00'), 'OK' + InvId)
  const state = s.api('web-session', { key: p.key }).state
  assert.deepEqual(state.owned, [PRODUCT])
  assert.deepEqual(state.prices, {})
  assert.equal(state.history.length, 1)
  assert.equal(state.history[0].status, 'paid')
  assert.ok(!JSON.stringify(state).includes(Shp_order))
  assert.match(shopPage({ ...e, SHOP_SELLER: '<Проверка>' }), /&lt;Проверка&gt;/)
  assert.match(shopPage(e), /продажи на сайте выключены/)
  const refund = {
    network: 'web',
    scope: 'test',
    item: Shp_order,
    tx: InvId,
    sku: PRODUCT,
    price: 79,
    confirmed: 'full-refund-verified',
  }
  assert.throws(() => s.recordRefund({ ...refund, price: 99 }))
  assert.throws(() => s.recordRefund({ ...refund, scope: 'live' }))
  assert.equal(s.recordRefund(refund).status, 'refunded')
  assert.equal(s.recordRefund(refund).status, 'refunded')
  assert.equal(confirm('79.00'), 'OK' + InvId)
  assert.deepEqual(s.api('state', {}, p.token).owned, [])
  assert.equal(s.api('state', {}, p.token).history[0].status, 'refunded')
})

test('Сайт: публичные страницы доступны без входа, не раскрывают ключи и не включают продажи', async (t) => {
  const srv = application({
    ...base,
    SHOP_SELLER: '<Проверка>',
    SHOP_SUPPORT: 'Канал поддержки',
    SHOP_PRIVACY: 'Правила данных',
    SHOP_TERMS: 'Условия сервиса',
    SECRET: 'only-for-private-test',
  })
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve))
  t.after(() => srv.close())
  for (const [path, text] of [
    ['shop', 'Магазин сайта'],
    ['privacy', 'Правила данных'],
    ['terms', 'Условия сервиса'],
    ['support', 'Канал поддержки'],
  ]) {
    const url = 'http://127.0.0.1:' + srv.address().port + '/' + path
    const response = await fetch(url + '?ignored=private-param')
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('referrer-policy'), 'no-referrer')
    assert.equal(response.headers.has('set-cookie'), false)
    const html = await response.text()
    assert.ok(html.includes(text))
    assert.match(html, /&lt;Проверка&gt;/)
    assert.match(html, /продажи на сайте выключены/)
    assert.doesNotMatch(html, /only-for-private-test|private-param|<Проверка>/)
    const head = await fetch(url, { method: 'HEAD' })
    assert.equal(head.status, 200)
    assert.equal(await head.text(), '')
  }
})
