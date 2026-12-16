import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh } from '../src/campaign.js'
import { SAVE_KEY, LEGACY_SAVE_KEY } from '../src/platform.js'
import { preview, storage } from '../src/rustore.js'

function isolate(t) {
  const values = new Map()
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else delete globalThis.localStorage
  })
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      setItem: (key, value) => values.set(key, value),
      getItem: (key) => values.get(key) ?? null,
    },
  })
  return values
}

test('RuStore: перенос только своего старого ключа и защита повреждённой версии', (t) => {
  const values = isolate(t)
  const key = SAVE_KEY + ':rustore'
  const legacy = LEGACY_SAVE_KEY + ':rustore'
  values.set(legacy, JSON.stringify({ ...fresh(), credits: 87 }))
  values.set(key + '_demo', JSON.stringify({ ...fresh(), credits: 500 }))
  const store = storage({ identity: 'rustore' })
  assert.equal(store.state.credits, 87)
  store.state.credits++
  store.persist()
  assert.equal(JSON.parse(values.get(legacy)).credits, 87)
  assert.equal(JSON.parse(values.get(key)).credits, 88)
  assert.equal(JSON.parse(values.get(key + '_demo')).credits, 500)
  values.set(key, '{"v":4}')
  const sdk = { identity: 'rustore' }
  storage(sdk).persist()
  assert.ok(sdk.saveBlocked)
  assert.equal(values.get(key), '{"v":4}')
})

test('RuStore: демо изолировано, постоянные товары не выдаются дважды, ошибка записи не меняет снимок', (t) => {
  const values = isolate(t)
  const sdk = { identity: 'rustore_demo' }
  const { state } = storage(sdk)
  assert.ok(!preview({ identity: 'rustore' }, state, 'guild_isles_100'))
  assert.ok(!preview(sdk, state, 'other'))
  assert.equal(values.size, 0)
  for (const id of ['royal_flag', 'pearl_fleet']) {
    assert.ok(preview(sdk, state, id))
    assert.ok(!preview(sdk, state, id))
  }
  assert.ok(preview(sdk, state, 'guild_isles_100'))
  const prev = structuredClone(state)
  localStorage.setItem = () => {
    throw new Error('test')
  }
  assert.ok(!preview(sdk, state, 'guild_isles_500'))
  assert.deepEqual(state, prev)
  assert.equal(values.size, 1)
  assert.deepEqual(JSON.parse(values.get(SAVE_KEY + ':rustore_demo')), prev)
  assert.ok(
    !preview({ identity: 'rustore_demo' }, { ...state, credits: Number.MAX_SAFE_INTEGER }, 'guild_isles_100')
  )
})
