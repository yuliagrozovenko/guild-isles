import test from 'node:test'
import assert from 'node:assert/strict'
import { LEGACY_SAVE_KEY, SAVE_KEY, storage, vk, yandex } from '../src/platform.js'
import { fresh, LEGACY_LEVELS, LEVELS } from '../src/campaign.js'
import { archipelago, snapshot, tide } from '../src/game.js'

function setup(t, write, data = new Map(), platform = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const restore = []
  for (const name of ['window', 'document', 'localStorage']) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name)
    const value =
      name === 'localStorage'
        ? {
            getItem: (key) => data.get(key) ?? null,
            setItem: data.set.bind(data),
            removeItem: data.delete.bind(data),
          }
        : new EventTarget()
    Object.defineProperty(globalThis, name, { value, configurable: true })
    restore.push(() =>
      previous ? Object.defineProperty(globalThis, name, previous) : Reflect.deleteProperty(globalThis, name)
    )
  }
  const store = storage({ identity: 'test', write, ...platform })
  t.after(() => {
    store.dispose()
    for (const reset of restore) reset()
  })
  return store
}
const settle = () => new Promise((resolve) => setImmediate(resolve))
test('transient cloud errors retry twice at most and never after disposal', async (t) => {
  let attempts = 0
  const store = setup(t, async () => {
    attempts++
    throw new Error('offline')
  })
  store.persist(true)
  await settle()
  for (let n = 0; n < 4; n++) {
    t.mock.timers.tick(10000)
    await settle()
  }
  assert.equal(attempts, 3)
  store.persist(true)
  await settle()
  store.dispose()
  t.mock.timers.tick(10000)
  window.dispatchEvent(new Event('pagehide'))
  assert.equal(attempts, 4)
})

const advanced = {
  ...fresh(),
  level: LEGACY_LEVELS + 2,
  stars: Array(LEGACY_LEVELS + 1).fill(3),
  medals: [1, 161],
  credits: 220,
}
const original = { ...fresh(), level: LEGACY_LEVELS, stars: Array(LEGACY_LEVELS).fill(2), credits: 105 }

test('a later legacy local write does not truncate expeditions; an invalid new slot is not overwritten', (t) => {
  const old = LEGACY_SAVE_KEY + ':test'
  const key = SAVE_KEY + ':test'
  const data = new Map([[old, JSON.stringify(original)]])
  let written = 0
  setup(
    t,
    () => {
      written++
    },
    data
  )
  const migrated = storage({ identity: 'test' })
  assert.deepEqual(migrated.state, original)
  Object.assign(migrated.state, advanced)
  migrated.persist(true)
  migrated.dispose()
  data.set(old, JSON.stringify({ ...original, updated: Date.now() + 10000 }))
  const reopened = storage({
    identity: 'test',
    remote: { ...original, updated: Date.now() + 10000 },
    legacyRemote: true,
  })
  assert.equal(reopened.state.level, advanced.level)
  assert.deepEqual(reopened.state.medals, advanced.medals)
  reopened.dispose()
  data.set(key, '{"v":9}')
  const options = { identity: 'test', write: () => written++ }
  const blocked = storage(options)
  assert.equal(options.saveBlocked, true)
  blocked.persist(true)
  blocked.dispose()
  assert.equal(data.get(key), '{"v":9}')
  assert.equal(written, 0)
})

test('reread retains the full local expedition until cloud balances and progress can be trusted', async (t) => {
  const key = SAVE_KEY + ':test'
  const old = LEGACY_SAVE_KEY + ':test'
  const flag = key + ':reread'
  const map = archipelago(500)
  tide(map)
  const local = {
    ...fresh(),
    updated: 2000,
    credits: 220,
    level: 500,
    stars: Array(499).fill(3),
    medals: [160, 499],
    run: snapshot(map),
  }
  const source = JSON.stringify(local)
  const legacy = JSON.stringify(original)
  const data = new Map()
  setup(t, undefined, data)
  let written = 0
  let charged = 0
  for (const [remote, extras] of [
    [{ ...local, level: 490, stars: local.stars.slice(0, 489), medals: [160], run: null }, {}],
    [null, { server: true, revision: 1 }],
    [original, { legacyRemote: true }],
    [{ ...local, run: null }, {}],
    [{ ...local, medals: [160] }, {}],
    [
      { ...local, run: { ...local.run, turn: 1 } },
      { server: true, revision: 1 },
    ],
    [{ ...local, run: { ...local.run, turn: 999 } }, {}],
    [
      { ...local, run: { ...local.run, turn: 3, ports: local.run.ports.map((row) => [1, ...row.slice(1)]) } },
      {},
    ],
    [local, { offline: true }],
  ]) {
    data.set(key, source)
    data.set(old, legacy)
    data.set(flag, '1')
    const options = {
      identity: 'test',
      remote,
      ...extras,
      write: extras.offline ? null : () => written++,
      withdraw: () => charged++,
    }
    const opened = storage(options)
    assert.deepEqual(opened.state, local)
    assert.equal(options.recoveryPending, true)
    assert.equal(options.conflict, true)
    opened.persist(true)
    assert.equal(await options.transfer(), false)
    opened.dispose()
    assert.equal(data.get(key), source)
    assert.equal(data.get(old), legacy)
    assert.equal(data.get(flag), '1')
  }
  assert.equal(written, 0)
  assert.equal(charged, 0)
  tide(map)
  const confirmed = { ...local, updated: 2100, credits: 320, run: snapshot(map) }
  const options = { identity: 'test', remote: confirmed, write: () => written++ }
  const opened = storage(options)
  assert.deepEqual(opened.state, confirmed)
  assert.equal(options.recoveryPending, undefined)
  assert.deepEqual(JSON.parse(data.get(key)), confirmed)
  assert.equal(data.get(old), legacy)
  assert.equal(data.has(flag), false)
  opened.dispose()
})

test('VK and OK import legacy once and keep modern progress after a write from the old build', async () => {
  for (const client of ['vk', 'ok']) {
    const data = { [LEGACY_SAVE_KEY]: JSON.stringify(original) }
    const bridge = {
      subscribe() {},
      async send(method, params) {
        if (method === 'VKWebAppStorageGet') {
          assert.deepEqual(params.keys, [SAVE_KEY, LEGACY_SAVE_KEY])
          return { keys: params.keys.map((key) => ({ key, value: data[key] || '' })) }
        }
        if (method === 'VKWebAppStorageSet') data[params.key] = params.value
        return { result: true }
      },
    }
    const connect = () => vk(bridge, new URLSearchParams({ vk_user_id: 23, vk_client: client }), () => {})
    const first = await connect()
    assert.deepEqual(first.remote, original)
    assert.equal(first.legacyRemote, true)
    await first.write(advanced)
    assert.deepEqual(JSON.parse(data[LEGACY_SAVE_KEY]), original)
    data[LEGACY_SAVE_KEY] = JSON.stringify({ ...fresh(), updated: Date.now() })
    assert.deepEqual((await connect()).remote, advanced)
    data[SAVE_KEY] = '{bad value'
    const blocked = await connect()
    assert.equal(blocked.saveBlocked, true)
    assert.equal(blocked.write, null)
  }
})

test('Yandex restores expedition progress independently of stale legacy writes', async () => {
  const data = { [LEGACY_SAVE_KEY]: original }
  const player = {
    getUniqueID: () => 'synthetic',
    isAuthorized: () => true,
    getData: async (keys) => Object.fromEntries(keys.map((key) => [key, data[key]])),
    setData: async (state) => Object.assign(data, structuredClone(state)),
  }
  const connect = () =>
    yandex({ YaGames: { init: async () => ({ getPlayer: async () => player }) } }, false, () => {})
  const first = await connect()
  assert.deepEqual(first.remote, original)
  await first.write(advanced)
  data[LEGACY_SAVE_KEY] = fresh()
  assert.deepEqual((await connect()).remote, advanced)
  data[SAVE_KEY] = { bogus: 1 }
  const blocked = await connect()
  assert.equal(blocked.saveBlocked, true)
  assert.equal(blocked.write, null)
})

test('the 500-stage maximum survives JSON escaping in a compact Bridge profile', async () => {
  const last = archipelago(LEVELS)
  const longest = archipelago(482)
  tide(longest)
  const state = {
    ...fresh(),
    updated: Number.MAX_SAFE_INTEGER,
    credits: Number.MAX_SAFE_INTEGER,
    stars: Array(LEVELS).fill(3),
    medals: Array.from({ length: LEVELS }, (_, i) => i + 1),
    level: longest.level,
    run: snapshot(longest),
  }
  assert.ok(last.level === 500)
  let encoded
  const bridge = {
    subscribe() {},
    async send(method, data) {
      if (method === 'VKWebAppStorageGet') return { keys: [{ key: SAVE_KEY, value: encoded }] }
      if (method === 'VKWebAppStorageSet') encoded = data.value
      return { result: true }
    },
  }
  const connect = () => vk(bridge, new URLSearchParams({ vk_user_id: 23, vk_client: 'ok' }), () => {})
  const first = await connect()
  await first.write(state)
  const bytes = new TextEncoder().encode(JSON.stringify(encoded)).length
  assert.ok(bytes < 2000, bytes)
  assert.deepEqual((await connect()).remote, state)
})
test('newest snapshot wins even if an earlier write fails in flight', async (t) => {
  const seen = []
  let reject
  const store = setup(t, async (state) => {
    seen.push(state.sound)
    if (seen.length === 1)
      return new Promise((_, fail) => {
        reject = fail
      })
  })
  store.persist(true)
  store.persist(true)
  store.state.sound = false
  store.persist(true)
  assert.deepEqual(seen, [true])
  reject(new Error('offline'))
  await settle()
  t.mock.timers.tick(1700)
  await settle()
  assert.deepEqual(seen, [true, false])
})
