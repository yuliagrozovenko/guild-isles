import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, createHmac } from 'node:crypto'
import { once } from 'node:events'
import { application } from '../server/http.js'
import { createService } from '../server/service.js'
import { digest } from '../server/service.js'
import { site } from '../server/web.js'
import { connectYandexStore } from '../src/market.js'
import { host } from '../src/host.js'
import { ids, PRODUCT, EFFECT, BALANCE } from '../src/product.js'
import { fresh, readSave } from '../src/campaign.js'

const now = 1800000000000
const env = {
  VK_DATABASE: ':memory:',
  VK_APP_ID: '123',
  VK_SECRET: 'fixture-local-vk',
  VK_MODE: 'test',
  VK_TESTERS: 'vk:42,ok:42',
  OK_APP_ID: '234',
  OK_APP_SECRET: 'fixture-local-ok',
  OK_APP_KEY: 'public-fixture',
  VK_PRICES_VK: JSON.stringify(Object.fromEntries(ids.map((id, i) => [id, i + 1]))),
  VK_PRICES_OK: JSON.stringify(Object.fromEntries(ids.map((id, i) => [id, 7 * (i + 1)]))),
}
function launch(network = 'vk', uid = '42', ts = network === 'ok' ? now : now / 1000) {
  const p = { vk_app_id: '123', vk_client: network, vk_ts: String(ts), vk_user_id: uid }
  if (network === 'ok') Object.assign(p, { vk_ok_user_id: '91', vk_ok_app_id: '234' })
  const text = new URLSearchParams(Object.entries(p).sort()).toString()
  return text + '&sign=' + createHmac('sha256', env.VK_SECRET).update(text).digest('base64url')
}
function signed(p, ok = false) {
  const text = Object.keys(p)
    .sort()
    .map((k) => k + '=' + p[k])
    .join('')
  return {
    ...p,
    sig: createHash('md5')
      .update(text + (ok ? env.OK_APP_SECRET : env.VK_SECRET))
      .digest('hex'),
  }
}
function setup(t, settings = env, web) {
  let time = now
  const s = createService(settings, { clock: () => time, web })
  t.after(() => s.close())
  const enter = (...args) => s.api('session', { launch: launch(...args) })
  const vk = enter(),
    ok = enter('ok')
  return { s, vk, ok, enter, tick: (n) => (time += n) }
}
function vkNotice(item, extra = {}) {
  return signed({
    app_id: '123',
    user_id: '42',
    receiver_id: '42',
    item,
    order_id: '101',
    notification_type: 'get_item_test',
    ...extra,
  })
}
const okQuote = (item) =>
  signed({ notification_type: 'get_item', site: 'ok', app_id: '234', user_id: '91', receiver_id: '91', item })
const okNotice = (product_code, extra = {}) =>
  signed(
    {
      method: 'callbacks.payment',
      application_key: env.OK_APP_KEY,
      transaction_time: '2026-12-01 10:00:00',
      transaction_id: '9876543212345678910',
      uid: '91',
      product_code,
      amount: '21',
      currency: 'OK',
      ...extra,
    },
    true
  )
test('signed sessions separate networks, refuse stale launches and reject stale save revisions', (t) => {
  const { s, vk, ok, enter, tick } = setup(t)
  assert.throws(() => s.api('session', { launch: launch() + '&vk_user_id=42' }))
  assert.throws(() => enter('vk', '42', now / 1000 - 601))
  assert.throws(() => s.api('session', { launch: launch().replace('42', '43') }))
  assert.deepEqual(enter('vk', '88').state.prices, {})
  assert.throws(() => s.api('save', { revision: 0, profile: {} }, vk.token))
  const data = { profile: fresh(), revision: 0 }
  assert.equal(s.api('save', data, vk.token).revision, 1)
  assert.throws(() => s.api('save', data, vk.token), { status: 409 })
  assert.deepEqual(enter().profile, fresh())
  assert.equal(enter('ok').profile, null)
  assert.throws(() => s.api('checkout', { sku: PRODUCT, price: 7 }, vk.token))
  assert.equal(ok.state.network, 'ok')
  tick(43200001)
  assert.throws(() => s.api('state', {}, vk.token), { status: 401 })
})
test('a managed profile with expeditions rejects a truncated legacy write at the current revision', (t) => {
  const { s, vk, enter } = setup(t)
  const current = { ...fresh(), level: 162, stars: Array(161).fill(3), medals: [160, 161], credits: 200 }
  assert.equal(s.api('save', { revision: 0, profile: current }, vk.token).revision, 1)
  const old = { ...current, level: 160, stars: current.stars.slice(0, 160), medals: [160] }
  assert.throws(() => s.api('save', { revision: 1, profile: old }, vk.token), { status: 409 })
  assert.deepEqual(enter().profile, current)
  assert.equal(enter('ok').profile, null)
  const replay = { ...current, level: 3 }
  assert.equal(s.api('save', { revision: 1, profile: replay }, vk.token).revision, 2)
  assert.deepEqual(enter().profile, replay)
})
test('VK confirmation, repeat delivery, transfer and refund are idempotent', (t) => {
  const { s, vk, enter } = setup(t)
  const { item } = s.api('checkout', { sku: ids[2], price: 3 }, vk.token)
  const status = (extra = {}) =>
    vkNotice(item, {
      notification_type: 'order_status_change_test',
      item_id: ids[2],
      item_price: '3',
      status: 'chargeable',
      ...extra,
    })
  assert.throws(() => s.vkCallback(status()))
  assert.throws(() => s.vkCallback(vkNotice(item, { notification_type: 'get_item' })))
  assert.equal(s.vkCallback(vkNotice(item)).response.price, 3)
  for (const extra of [{ item_price: '2' }, { item_id: EFFECT }, { order_id: '102' }, { receiver_id: '3' }])
    assert.throws(() => s.vkCallback(status(extra)))
  const paid = s.vkCallback(status())
  assert.deepEqual(s.vkCallback(status()), paid)
  assert.equal(enter().state.reserve, 100)
  const body = { profile: fresh(), revision: 0, request: 'one-unique-transfer' }
  const r = s.api('withdraw', body, vk.token)
  assert.equal(r.profile[BALANCE], fresh()[BALANCE] + 100)
  assert.deepEqual(s.api('withdraw', body, vk.token), r)
  assert.equal(enter().state.reserve, 0)
  assert.throws(() => s.api('withdraw', { ...body, request: 'two-unique-transfer', revision: 1 }, vk.token))
  const refund = status({ status: 'refunded' })
  s.vkCallback(refund)
  s.vkCallback(refund)
  assert.throws(() => s.vkCallback(status()))
  assert.equal(enter().state.reserve, -100)
})
test('OK quote cannot grant goods. Only separate callback with the correct payer and amount can', (t) => {
  const { s, ok, enter } = setup(t)
  const create = () => s.api('checkout', { sku: ids[2], price: 21 }, ok.token).item
  const item = create()
  assert.throws(() => s.okCallback(okNotice(item)))
  assert.equal(s.vkCallback(okQuote(item)).response.item_id, item)
  assert.equal(enter('ok').state.reserve, 0)
  assert.throws(() =>
    s.vkCallback(
      vkNotice(item, {
        notification_type: 'order_status_change_test',
        item_price: '21',
        status: 'chargeable',
        item_id: item,
      })
    )
  )
  for (const extra of [{ uid: '42' }, { amount: '20' }, { application_key: 'invalid' }, { currency: 'RUB' }])
    assert.throws(() => s.okCallback(okNotice(item, extra)))
  assert.throws(() => s.okCallback({ ...okNotice(item), sig: 'bad' }), { status: 401 })
  assert.equal(s.okCallback(okNotice(item)), true)
  assert.equal(s.okCallback(okNotice(item)), true)
  assert.throws(() => s.okCallback(okNotice(item, { transaction_id: '1' })))
  const other = create()
  s.vkCallback(okQuote(other))
  assert.throws(() => s.okCallback(okNotice(other)))
  assert.equal(enter('ok').state.reserve, 100)
  assert.equal(enter().state.reserve, 0)
})
test('HTTP and Bridge wait for the signed OK callback and restore the permanent purchase', async (t) => {
  const server = application(env, { clock: () => now })
  t.after(() => server.close())
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = 'http://127.0.0.1:' + server.address().port
  const original = global.fetch
  global.fetch = (url, options) => original(address + url, options)
  t.after(() => (global.fetch = original))
  const query = new URLSearchParams(launch('ok'))
  const post = (body) => fetch('/api/vk/callback', { method: 'POST', body: new URLSearchParams(body) })
  const pay = (p) => fetch('/api/ok/callback?' + new URLSearchParams(p))
  let sale
  const p = {}
  await host(
    p,
    {
      supportsAsync: async () => true,
      send: async (method, { item }) => {
        assert.equal(method, 'VKWebAppShowOrderBox')
        sale = item
        assert.equal((await (await post(okQuote(item))).json()).response.price, 14)
        return { status: 'cancel' }
      },
    },
    query,
    readSave
  )
  assert.equal(await p.buy(EFFECT), false)
  assert.equal(p.effect, false)
  const wrong = await pay({ ...okNotice(sale), sig: 'bad' })
  assert.equal(wrong.headers.get('Invocation-error'), '104')
  assert.equal(await (await pay(okNotice(sale, { amount: '14' }))).json(), true)
  assert.equal(await p.restore(), true)
  assert.equal(p.effect, true)
  assert.equal(p.offers[EFFECT], undefined)
  const a = await post(vkNotice('fake'))
  assert.ok((await a.json()).error)
})
test('OK without an order capability keeps profile and old purchases without opening new orders', async (t) => {
  const { s, ok, enter } = setup(t)
  const { item } = s.api('checkout', { sku: EFFECT, price: 14 }, ok.token)
  s.vkCallback(okQuote(item))
  assert.equal(s.okCallback(okNotice(item, { amount: '14' })), true)
  const profile = { ...fresh(), [BALANCE]: 73 }
  s.api('save', { revision: ok.revision, profile }, ok.token)
  let balance = profile[BALANCE]
  const calls = []
  const original = global.fetch
  global.fetch = async (url, options) => {
    const route = url.split('/').at(-1)
    calls.push(route)
    assert.ok(['session', 'save', 'state'].includes(route), 'Only profile operations are allowed')
    return Response.json(s.api(route, JSON.parse(options.body), options.headers.authorization?.slice(7)))
  }
  t.after(() => (global.fetch = original))
  for (const result of ['missing', 'throws', 'invalid']) {
    const client = { identity: 'test-ok' }
    const bridgeCalls = []
    await host(
      client,
      {
        supportsAsync: async (method) => {
          bridgeCalls.push(['supportsAsync', method])
          if (result === 'throws') throw Error('Bridge unavailable')
          return result === 'invalid' ? 'false' : false
        },
        send: async (method) => bridgeCalls.push(['send', method]),
      },
      new URLSearchParams(launch('ok')),
      readSave
    )
    assert.equal(client.remote[BALANCE], balance)
    assert.equal(client.effect, true)
    assert.deepEqual(client.offers, {})
    const before = calls.length
    assert.equal(await client.buy(ids[2]), false)
    assert.equal(calls.length, before)
    assert.equal(await client.restore(), true)
    assert.equal(client.effect, true)
    assert.deepEqual(client.offers, {})
    balance++
    await client.write({ ...profile, [BALANCE]: balance })
    assert.deepEqual(bridgeCalls, [['supportsAsync', 'VKWebAppShowOrderBox']])
  }
  assert.equal(enter('ok').profile[BALANCE], 76)
  assert.deepEqual(calls, Array(3).fill(['session', 'state', 'save']).flat())
})
function yandexFixture() {
  const client = { authorized: true, write() {} },
    data = {},
    calls = [],
    products = ids.map((id) => ({ id, price: '10 ЯН' })),
    receipts = []
  const player = {
    getData: async () => structuredClone(data),
    setData: async (value, flush) => {
      assert.equal(flush, true)
      Object.assign(data, structuredClone(value))
    },
  }
  const pay = {
    getCatalog: async () => products,
    getPurchases: async () => structuredClone(receipts),
    purchase: async ({ id, developerPayload }) => {
      calls.push(id)
      const row = { productID: id, purchaseToken: 'test-' + calls.length, developerPayload }
      receipts.push(row)
      return row
    },
    consumePurchase: async (token) => {
      const i = receipts.findIndex((r) => r.purchaseToken === token)
      assert.notEqual(i, -1)
      receipts.splice(i, 1)
    },
  }
  const connect = (target = client) => connectYandexStore(target, pay, player, 's', (x) => x)
  return { client, data, calls, products, receipts, pay, player, connect }
}

test('Yandex: failed recovery cannot unlock a second order or spend an unsettled reserve', async () => {
  const { client, data, calls, receipts, pay, connect } = yandexFixture()
  receipts.push({ productID: EFFECT, purchaseToken: 'owned' })
  const { consumePurchase, getPurchases } = pay
  const offline = async () => {
    throw Error('offline')
  }
  pay.consumePurchase = offline
  await connect()
  assert.equal(await client.buy(ids[2]), false)
  assert.equal(client.pending, true)
  assert.equal(data.s_reserve.balance, 100)
  pay.getPurchases = offline
  await assert.rejects(client.restore(), /offline/)
  assert.equal(client.pending, true)
  assert.equal(client.effect, true)
  assert.equal(await client.buy(ids[2]), false)
  assert.equal(await client.withdraw(fresh()), false)
  assert.deepEqual(calls, [ids[2]])
  assert.equal(data.s, undefined)
  Object.assign(pay, { consumePurchase, getPurchases })
  assert.equal(await client.restore(), true)
  assert.equal(client.reserve, 100)
  assert.deepEqual(receipts, [{ productID: EFFECT, purchaseToken: 'owned' }])
  const profile = fresh()
  assert.equal(await client.withdraw(profile), true)
  assert.equal(await client.withdraw(profile), false)
  assert.equal(profile[BALANCE], fresh()[BALANCE] + 100)
  assert.equal(data.s_reserve.balance, 0)
})

test('Yandex: price change requires another click, concurrent clicks and known rights never open a second order', async () => {
  const { client, calls, receipts, products, connect } = yandexFixture()
  await connect()
  assert.equal(client.product.price, '10 ЯН')
  products[0].price = '20 ЯН'
  assert.equal(await client.buy(PRODUCT), false)
  assert.equal(client.changed, true)
  assert.equal(client.product.price, '20 ЯН')
  assert.deepEqual(calls, [])
  assert.deepEqual(await Promise.all([client.buy(PRODUCT), client.buy(PRODUCT)]), [true, false])
  assert.equal(client.premium, true)
  assert.equal(client.product, null)
  receipts.push({ productID: EFFECT, purchaseToken: 'another-device' })
  await client.buy(EFFECT)
  assert.equal(client.effect, true)
  assert.equal(client.offers[EFFECT], undefined)
  assert.deepEqual(calls, [PRODUCT])
})

test('Yandex: an interrupted checkout and a wrong receipt require reconciliation before a retry', async () => {
  for (const reason of ['lost', 'mismatch']) {
    const { client, calls, pay, connect } = yandexFixture()
    const { purchase } = pay
    pay.purchase = async (item) => {
      const row = await purchase(item)
      if (reason === 'lost') throw Error('lost')
      return { ...row, productID: EFFECT }
    }
    await connect()
    assert.equal(await client.buy(PRODUCT), false)
    assert.equal(client.pending, true)
    assert.equal(client.premium, false)
    assert.equal(client.effect, false)
    assert.equal(await client.buy(PRODUCT), false)
    assert.equal(await client.restore(), true)
    assert.equal(client.premium, true)
    assert.equal(client.effect, false)
    assert.equal(await client.buy(PRODUCT), false)
    assert.deepEqual(calls, [PRODUCT])
  }
})

test('Yandex: absent capability or invalid price is not a sellable offer', async () => {
  const { client, pay, products, calls, connect } = yandexFixture()
  pay.consumePurchase = null
  products[0].price = '  '
  products[1].price = 20
  await connect()
  assert.deepEqual(client.offers, {})
  products[0].price = '10 ЯН'
  pay.purchase = undefined
  assert.equal(await client.restore(), true)
  assert.equal(await client.buy(PRODUCT), false)
  assert.deepEqual(client.offers, {})
  assert.deepEqual(calls, [])
})

test('Yandex: a cancel-like error is not proof of cancellation; existing rights remain', async () => {
  const { client, calls, receipts, pay, connect } = yandexFixture()
  receipts.push({ productID: EFFECT, purchaseToken: 'owned' })
  const { purchase, getPurchases } = pay
  pay.purchase = async () => {
    throw Error('cancel')
  }
  await connect()
  assert.equal(await client.buy(PRODUCT), false)
  assert.equal(client.pending, true)
  pay.getPurchases = async () => [{}]
  await assert.rejects(client.restore(), /Invalid purchases/)
  assert.equal(client.effect, true)
  assert.equal(client.pending, true)
  assert.deepEqual(calls, [])
  Object.assign(pay, { purchase, getPurchases })
  assert.equal(await client.restore(), false)
  assert.equal(client.pending, true)
  assert.equal(client.premium, false)
  assert.equal(await client.buy(PRODUCT), false)
  assert.equal(client.effect, true)
  assert.deepEqual(calls, [])
})

test('Yandex: empty or unrelated lists never release a lost order, even after restart', async () => {
  const { client, data, pay, calls, receipts, connect } = yandexFixture()
  receipts.push({ productID: EFFECT, purchaseToken: 'owned' })
  const { purchase, getPurchases } = pay
  pay.purchase = async (item) => {
    await purchase(item)
    throw Error('lost response')
  }
  await connect()
  assert.equal(await client.buy(ids[2]), false)
  const receipt = receipts.at(-1)
  pay.getPurchases = async () => []
  assert.equal(await client.restore(), false)
  assert.equal(client.effect, true)
  assert.equal(await client.buy(ids[2]), false)
  const reopened = { authorized: true, write() {} }
  await connect(reopened)
  assert.equal(reopened.pending, true)
  assert.equal(await reopened.buy(ids[2]), false)
  assert.equal(await reopened.restore(true), false)
  pay.getPurchases = async () => [
    { ...receipt, developerPayload: 'another-order' },
    { ...receipt, productID: ids[3] },
  ]
  assert.equal(await reopened.restore(), false)
  assert.equal(data.s_reserve, undefined)
  assert.deepEqual(calls, [ids[2]])
  assert.equal(data.s_order.request, receipt.developerPayload)
  assert.match(receipt.developerPayload, /^[a-f0-9-]{36}$/)
  pay.getPurchases = getPurchases
  assert.equal(await reopened.restore(), true)
  assert.equal(reopened.reserve, 100)
  assert.equal(reopened.effect, true)
  assert.equal(data.s_order, null)
  assert.equal(await reopened.restore(), true)
  assert.equal(reopened.reserve, 100)
  assert.equal(await reopened.withdraw(fresh()), true)
  assert.equal(await reopened.withdraw(fresh()), false)
  assert.deepEqual(calls, [ids[2]])
})

test('Yandex: failure to save order intent must not open the checkout', async () => {
  const { client, pay, player, calls, connect } = yandexFixture()
  player.setData = async () => {
    throw Error('offline')
  }
  await connect()
  assert.equal(await client.buy(PRODUCT), false)
  assert.deepEqual(calls, [])
  assert.equal(client.premium, false)
  assert.deepEqual(await pay.getPurchases(), [])
})

test('Yandex: a lost consume reply keeps the confirmed reserve spendable once, never auto-reorders', async () => {
  const { client, data, pay, calls, connect } = yandexFixture()
  const { consumePurchase } = pay
  pay.consumePurchase = async (token) => {
    await consumePurchase(token)
    throw Error('lost consume response')
  }
  await connect()
  assert.equal(await client.buy(ids[2]), false)
  assert.equal(data.s_order.credit, data.s_reserve.seen[0])
  assert.equal(data.s_order.credit.length, 64)
  assert.equal(JSON.stringify(data).includes('test-1'), false)
  const reopened = { authorized: true, write() {} }
  await connect(reopened)
  assert.equal(reopened.pending, true)
  assert.equal(reopened.reserve, 100)
  assert.equal(reopened.orderStatus, 'credited')
  assert.equal(await reopened.buy(ids[2]), false)
  const profile = fresh()
  assert.equal(await reopened.withdraw(profile), true)
  assert.equal(await reopened.withdraw(profile), false)
  assert.equal(profile[BALANCE], fresh()[BALANCE] + 100)
  assert.equal(await reopened.restore(), false)
  assert.equal(reopened.reserve, 0)
  assert.equal(await reopened.restore(true), true)
  assert.equal(reopened.pending, false)
  assert.equal(data.s_order, null)
  assert.equal(await reopened.restore(true), true)
  assert.equal(await reopened.withdraw(profile), false)
  assert.deepEqual(calls, [ids[2]])
})

test('Yandex: a stale wallet cannot re-credit a receipt whose grant has already been saved', async () => {
  const { client, data, pay, connect, player } = yandexFixture()
  pay.consumePurchase = async () => {
    throw Error('offline')
  }
  await connect()
  assert.equal(await client.buy(ids[2]), false)
  const confirmed = structuredClone(data)
  const { getData } = player
  player.getData = async () => ({ ...data, s_reserve: { balance: 0, seen: [] } })
  let consumed = 0
  pay.consumePurchase = async () => {
    consumed++
  }
  assert.equal(await client.restore(), false)
  assert.equal(await client.withdraw(fresh()), false)
  assert.deepEqual(data, confirmed)
  assert.equal(consumed, 0)
  player.getData = getData
  assert.equal(await client.restore(), true)
  assert.equal(consumed, 1)
  assert.equal(client.reserve, 100)
})

test('Yandex: a campaign upgrade keeps the old reserve and writes the new progress in the same transfer', async () => {
  const { client, pay } = yandexFixture()
  const seen = ['a'.repeat(64)]
  const data = { v1: { prior: true }, v1_reserve: { balance: 100, seen } }
  const writes = []
  const player = {
    getData: async (keys) => {
      assert.ok(keys.length && keys.every((k) => ['v1_reserve', 'v1_order'].includes(k)))
      return structuredClone(data)
    },
    setData: async (change, flush) => {
      writes.push({ change, flush })
      Object.assign(data, structuredClone(change))
    },
  }
  await connectYandexStore(client, pay, player, 'v2', (x) => x, 'v1')
  assert.equal(client.reserve, 100)
  const profile = fresh()
  assert.equal(await client.withdraw(profile), true)
  assert.equal(await client.withdraw(profile), false)
  assert.equal(profile[BALANCE], fresh()[BALANCE] + 100)
  assert.deepEqual(writes, [{ change: { v1_reserve: { balance: 0, seen }, v2: profile }, flush: true }])
  assert.deepEqual(data.v1, { prior: true })
  assert.equal(data.v2_reserve, undefined)
})

test('Yandex retries consumption only after a durable save and never grants one token twice', async () => {
  const p = { authorized: true, write: () => {} }
  const token = 'test-purchase'
  const data = {},
    receipt = { productID: ids[3], purchaseToken: token }
  let fault = true,
    consumed = 0
  const player = {
    getData: async () => structuredClone(data),
    setData: async (x) => {
      if (fault) throw Error('offline')
      Object.assign(data, structuredClone(x))
    },
  }
  const pay = {
    getCatalog: async () => [],
    getPurchases: async () => [receipt, { productID: EFFECT }],
    consumePurchase: async (token) => {
      assert.equal(token, receipt.purchaseToken)
      assert.equal(data.s_reserve.balance, 500)
      consumed++
      if (consumed === 1) throw Error('retry')
    },
  }
  await connectYandexStore(p, pay, player, 's', (x) => x)
  assert.equal(p.pending, true)
  assert.equal(consumed, 0)
  fault = false
  assert.equal(await p.restore(), false)
  assert.equal(await p.restore(), true)
  assert.equal(p.reserve, 500)
  assert.equal(p.effect, true)
  const state = fresh()
  assert.ok(await p.withdraw(state))
  assert.equal(data.s_reserve.balance, 400)
  assert.equal(data.s[BALANCE], fresh()[BALANCE] + 100)
  assert.equal(JSON.stringify(data).includes(token), false)
})
test('website profile and Robokassa require a signed Result, not a return from the browser', (t) => {
  const key = 'a'.repeat(32)
  const settings = {
    ...env,
    WEB_ENABLE: '1',
    RK_MODE: 'test',
    RK_LOGIN: 'example',
    RK_TEST_PASSWORD1: 'fixture-1',
    RK_TEST_PASSWORD2: 'fixture-2',
    RK_PRICES: JSON.stringify({ [PRODUCT]: 99 }),
    RK_TEST_PROFILE: digest(key),
  }
  const web = site(settings)
  const { s, enter } = setup(t, settings, web)
  assert.throws(() => s.api('web-session', { key }))
  const first = s.api('web-session', { create: true })
  settings.RK_TEST_PROFILE = digest(first.key)
  const { token } = s.api('web-session', { key: first.key })
  const details = { sku: PRODUCT, price: 99, email: 'test@example.invalid', consent: true, codeSaved: true }
  assert.throws(() => s.api('checkout', { ...details, consent: false }, token))
  assert.throws(() => s.api('checkout', { ...details, codeSaved: false }, token), { status: 409 })
  const { form } = s.api('checkout', details, token)
  const { InvId, Shp_order } = form
  assert.equal(form.IsTest, '1')
  assert.equal(s.api('checkout', details, token).form.InvId, InvId)
  assert.match(InvId, /^\d{14}$/)
  const p = { InvId, Shp_order, OutSum: '99.0000' }
  assert.throws(() => s.webResult({ ...p, SignatureValue: form.SignatureValue }))
  assert.deepEqual(s.api('state', {}, token).owned, [])
  p.SignatureValue = digest([p.OutSum, InvId, settings.RK_TEST_PASSWORD2, 'Shp_order=' + Shp_order].join(':'))
  assert.equal(s.webResult(p), 'OK' + InvId)
  assert.equal(s.webResult(p), 'OK' + InvId)
  assert.deepEqual(s.api('web-session', { key: first.key }).state.owned, [PRODUCT])
  assert.deepEqual(enter().state.owned, [])
})

test('Яндекс: короткий пустой ответ SDK не отменяет уже подтверждённое оформление и не повторяет списание', async () => {
  const { client, pay, connect, calls } = yandexFixture()
  await connect()
  assert.equal(await client.buy(PRODUCT), true)
  pay.getPurchases = async () => []
  assert.equal(await client.restore(true), true)
  assert.equal(client.premium, true)
  assert.equal(await client.buy(PRODUCT), false)
  assert.deepEqual(calls, [PRODUCT])
})
test('Яндекс: ответ покупки без токена не подтверждает выдачу', async () => {
  const { client, pay, connect } = yandexFixture()
  pay.purchase = async ({ id }) => ({ productID: id })
  await connect()
  assert.equal(await client.buy(PRODUCT), false)
  assert.equal(client.premium, false)
  assert.equal(await client.restore(true), false)
})

for (const [i, sku] of ids.entries()) {
  test('ОК HTTP: цена, подтверждение и повторная выдача разделены · ' + sku, async (t) => {
    const server = application(env, { clock: () => now })
    t.after(() => server.close())
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = 'http://127.0.0.1:' + server.address().port
    const post = async (path, data, token) => {
      const result = await fetch(address + '/api/game/' + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
        body: JSON.stringify(data),
      })
      assert.equal(result.status, 200)
      return result.json()
    }
    const enter = (net = 'ok') => post('session', { launch: launch(net) })
    const { token } = await enter()
    const price = (i + 1) * 7
    const { item } = await post('checkout', { sku, price }, token)
    const quote = await fetch(address + '/api/vk/callback', {
      method: 'POST',
      body: new URLSearchParams(okQuote(item)),
    })
    const { response } = await quote.json()
    assert.equal(response.item_id, item)
    assert.equal(response.price, price)
    const before = (await enter()).state
    assert.deepEqual(before.owned, [])
    assert.equal(before.reserve, 0)
    assert.equal(before.pending, true)
    const path =
      address + '/api/ok/callback?' + new URLSearchParams(okNotice(item, { amount: String(price) }))
    for (let count = 0; count < 2; count++) {
      const received = await fetch(path)
      assert.equal(received.status, 200)
      assert.equal(received.headers.has('Invocation-error'), false)
      assert.equal(await received.json(), true)
      const { state } = await enter()
      assert.deepEqual(state.owned, i < 2 ? [sku] : [])
      assert.equal(state.reserve, [0, 0, 100, 500][i])
      assert.equal(state.pending, false)
      assert.equal(state.history.length, 1)
      assert.equal(state.history[0].status, 'paid')
      const vk = (await enter('vk')).state
      assert.deepEqual(vk.owned, [])
      assert.equal(vk.reserve, 0)
      assert.deepEqual(vk.history, [])
    }
  })
}
for (const network of ['vk', 'ok']) {
  test(
    network + ': постоянный товар из двух вкладок; пауза, запоздалое подтверждение и повтор без удвоения',
    (t) => {
      const settings = { ...env }
      const { s, vk, ok, tick, enter } = setup(t, settings)
      const price = network === 'vk' ? 1 : 7
      const token = network === 'vk' ? vk.token : ok.token
      const buy = (key = token) => s.api('checkout', { sku: PRODUCT, price }, key).item
      const item = buy()
      assert.throws(() => buy(enter(network).token), { status: 409 })
      const quote = () => s.vkCallback(network === 'vk' ? vkNotice(item) : okQuote(item)).response
      settings.STOP_NEW_SALES = '1'
      assert.throws(quote, { status: 409 })
      settings.STOP_NEW_SALES = '0'
      assert.equal(quote().price, price)
      assert.throws(() => buy(), { status: 409 })
      tick(900001)
      assert.throws(() => buy(), { status: 409 })
      const after = s.api('state', {}, token)
      assert.deepEqual(after.pendingItems, [PRODUCT])
      assert.equal(after.prices[PRODUCT], undefined)
      assert.ok(after.prices[EFFECT])
      assert.equal(after.history.length, 1)
      settings.STOP_NEW_SALES = '1'
      const pay = () =>
        network === 'ok'
          ? s.okCallback(okNotice(item, { amount: String(price) }))
          : s.vkCallback(
              vkNotice(item, {
                notification_type: 'order_status_change_test',
                item_id: PRODUCT,
                item_price: String(price),
                status: 'chargeable',
              })
            )
      assert.deepEqual(pay(), pay())
      assert.deepEqual(s.api('state', {}, token).owned, [PRODUCT])
      assert.equal(s.api('state', {}, token).history.length, 1)
    }
  )
  test(network + ': повтор открыт только после подтверждённой оператором неоплаченной отмены', (t) => {
    const settings = { ...env }
    const { s, vk, ok } = setup(t, settings)
    const token = network === 'vk' ? vk.token : ok.token
    const price = network === 'vk' ? 1 : 7
    const buy = () => s.api('checkout', { sku: PRODUCT, price }, token).item
    const item = buy()
    s.vkCallback(network === 'vk' ? vkNotice(item) : okQuote(item))
    const record = {
      confirmed: 'unpaid-cancellation-verified',
      scope: 'test',
      network,
      sku: PRODUCT,
      price,
      item,
      quote: network === 'vk' ? '101' : 'ok:' + item,
    }
    assert.throws(() => s.recordCancellation(record))
    settings.STOP_NEW_SALES = '1'
    for (const change of [
      { confirmed: 'cancel' },
      { scope: 'live' },
      { quote: '999' },
      { price: 123 },
      { sku: EFFECT },
    ])
      assert.throws(() => s.recordCancellation({ ...record, ...change }))
    assert.equal(s.recordCancellation(record).status, 'cancelled')
    assert.equal(s.recordCancellation(record).status, 'cancelled')
    assert.deepEqual(s.api('state', {}, token).owned, [])
    settings.STOP_NEW_SALES = '0'
    assert.notEqual(buy(), item)
  })
}
test('ВК после смены цены: новая котировка требует актуальной цены; подтверждение старой принимается по заказу', async (t) => {
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'guild-catalog-'))
  // Windows keeps the SQLite file locked until the connection closes.
  let db
  t.after(() => {
    db?.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const local = { ...env, VK_DATABASE: join(dir, 'catalog.sqlite') }
  const original = createService(local, { clock: () => now })
  db = original
  const { token } = original.api('session', { launch: launch() })
  const first = original.api('checkout', { sku: PRODUCT, price: 1 }, token).item
  const second = original.api('checkout', { sku: EFFECT, price: 2 }, token).item
  original.vkCallback(vkNotice(first))
  original.close()
  db = null
  const changed = createService(
    { ...local, VK_PRICES_VK: JSON.stringify({ [PRODUCT]: 17, [EFFECT]: 18 }) },
    { clock: () => now }
  )
  db = changed
  assert.throws(() => changed.vkCallback(vkNotice(second, { order_id: '102' })), { status: 409 })
  const notify = vkNotice(first, {
    notification_type: 'order_status_change_test',
    item_id: PRODUCT,
    item_price: '1',
    status: 'chargeable',
  })
  changed.vkCallback(notify)
  assert.deepEqual(changed.api('state', {}, token).owned, [PRODUCT])
  const replacement = changed.api('checkout', { sku: EFFECT, price: 18 }, token).item
  assert.notEqual(replacement, second)
  assert.equal(changed.vkCallback(vkNotice(replacement, { order_id: '102' })).response.price, 18)
})
test('Сверка оператора закрыта для веб-клиента', async (t) => {
  const server = application({ ...env, STOP_NEW_SALES: '1' }, { clock: () => now })
  t.after(() => server.close())
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  for (const route of ['recordCancellation', 'recordRefund', 'reconcile']) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/game/' + route, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    })
    assert.equal(response.status, 404)
  }
})
test('ВК: истёкший запрос без цены не мешает новой попытке; старое окно закрыто', (t) => {
  const { s, vk, tick } = setup(t)
  const buy = () => s.api('checkout', { sku: PRODUCT, price: 1 }, vk.token).item
  const first = buy()
  tick(900000)
  assert.throws(buy, { status: 409 })
  tick(1)
  const second = buy()
  assert.notEqual(second, first)
  assert.throws(() => s.vkCallback(vkNotice(first)))
  assert.equal(s.vkCallback(vkNotice(second)).response.price, 1)
})
