import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createOrders } from '../server/orders.js'
import { createHash, createHmac } from 'node:crypto'
import { connectOrders } from '../src/vk-store.js'

test('VK проверяет подпись, среду, цену, повторные уведомления и возврат', (t) => {
  assert.throws(() => createOrders({ appId: '12345', secret: 'fixture', price: 2 ** 53, path: ':memory:' }))
  const secret = 'fixture',
    appId = '12345'
  const server = createOrders({ appId, secret, price: 15, path: ':memory:', now: () => 1800000000000 })
  t.after(() => server.close())
  const launch = { vk_app_id: appId, vk_ts: '1800000000', vk_user_id: '56' }
  launch.sign = createHmac('sha256', secret)
    .update(new URLSearchParams(launch).toString())
    .digest('base64url')
  const check = () => server.entitlement(launch).owned
  assert.equal(check(), false)
  assert.equal(server.entitlement({ ...launch, vk_user_id: '99' }), null)
  const send = (type, fields) => {
    const data = {
      user_id: '56',
      receiver_id: '56',
      app_id: appId,
      order_id: '5748',
      notification_type: type,
      ...fields,
    }
    const text = Object.entries(data)
      .sort()
      .map((pair) => pair.join('='))
      .join('')
    data.sig = createHash('md5')
      .update(text + secret)
      .digest('hex')
    return server.callback(data)
  }
  const item = { item: 'royal_flag' }
  assert.ok(server.callback({ ...item, sig: 'bad' }).error)
  assert.ok(send('get_item', item).error)
  assert.equal(send('get_item_test', item).response.price, 15)
  const order = { item_id: item.item, item_price: '15', status: 'chargeable' }
  const status = (data) => send('order_status_change_test', data)
  assert.ok(status({ ...order, item_price: 1 }).error)
  assert.ok(status({ ...order, item_price: '15e0' }).error)
  assert.ok(status({ ...order, receiver_id: '88' }).error)
  assert.equal(check(), false)
  const first = status(order)
  assert.equal(check(), true)
  assert.deepEqual(status(order), first)
  status({ ...order, status: 'refunded' })
  status(order)
  assert.equal(check(), false)
})
test('VK Bridge не выдаёт товар без серверного подтверждения', async (t) => {
  const previous = global.fetch
  t.after(() => {
    global.fetch = previous
  })
  let owned = false
  global.fetch = async () => Response.json({ price: 15, owned })
  const platform = {}
  const bridge = { supportsAsync: async () => true, send: async () => ({ status: 'cancel' }) }
  await connectOrders(platform, bridge, new URLSearchParams('sign=test'), 'royal_flag')
  assert.equal(await platform.buy(), false)
  assert.equal(platform.premium, false)
  bridge.send = async () => {
    owned = true
    return { status: 'success' }
  }
  assert.equal(await platform.buy(), true)
  assert.equal(platform.premium, true)
})

test('Старый маршрут ВК после миграции: без новых цен, с подтверждением ранее согласованной покупки', async (t) => {
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'guild-order-'))
  // Windows keeps the SQLite file locked until the connection closes.
  let db, service
  t.after(() => {
    service?.close()
    db?.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const config = { appId: '12345', secret: 'fixture-vk', price: 15, path: join(dir, 'order.db') }
  const call = (server, order_id, payload = {}) => {
    const args = {
      app_id: '12345',
      user_id: '56',
      receiver_id: '56',
      notification_type: 'get_item_test',
      item: 'royal_flag',
      order_id,
      ...payload,
    }
    const text = Object.entries(args)
      .sort()
      .map((kv) => kv.join('='))
      .join('')
    args.sig = createHash('md5')
      .update(text + config.secret)
      .digest('hex')
    return server.callback(args)
  }
  const old = createOrders(config)
  db = old
  assert.equal(call(old, '1').response.price, 15)
  assert.equal(call(old, '3', { user_id: '57', receiver_id: '57' }).response.price, 15)
  old.close()
  db = null
  const current = createOrders({ ...config, existingOnly: true })
  db = current
  assert.equal(current.pending('56'), true)
  assert.ok(call(current, '2').error)
  assert.equal(call(current, '1').response.price, 15)
  const confirm = {
    notification_type: 'order_status_change_test',
    item_id: 'royal_flag',
    item_price: '15',
    status: 'chargeable',
  }
  assert.deepEqual(call(current, '1', confirm), call(current, '1', confirm))
  assert.equal(current.pending('56'), false)
  assert.equal(current.has('56'), true)
  const { createService } = await import('../server/service.js')
  const s = createService({
    VK_DATABASE: config.path,
    VK_LEGACY: '1',
    VK_MODE: 'test',
    VK_TESTERS: 'vk:57',
    VK_APP_ID: '12345',
    VK_SECRET: config.secret,
    VK_PRICES_VK: '{"royal_flag":15}',
    STOP_NEW_SALES: '1',
  })
  service = s
  assert.equal(current.pending('57'), true)
  const record = {
    network: 'vk-legacy',
    scope: 'test',
    item: '2',
    quote: '3',
    price: 15,
    sku: 'royal_flag',
    confirmed: 'unpaid-cancellation-verified',
  }
  assert.throws(() => s.recordCancellation({ ...record, scope: 'live' }))
  assert.throws(() => s.recordCancellation({ ...record, item: '1', quote: '1' }))
  assert.equal(s.recordCancellation(record).status, 'cancelled')
  assert.equal(current.pending('57'), false)
  assert.ok(call(current, '3', { ...confirm, user_id: '57', receiver_id: '57' }).error)
  assert.equal(current.has('57'), false)
})
