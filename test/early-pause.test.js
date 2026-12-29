import test from 'node:test'
import assert from 'node:assert/strict'
import { vk } from '../src/platform.js'

test('VK hide during Init pauses until restore, including a late launch response', async () => {
  const listeners = new Set()
  const log = []
  function emit(type) {
    for (const listener of listeners) listener({ detail: { type } })
  }
  const bridge = {
    subscribe: (fn) => listeners.add(fn),
    unsubscribe: (fn) => listeners.delete(fn),
    async send(method) {
      if (method === 'VKWebAppInit') emit('VKWebAppViewHide')
      if (method === 'VKWebAppStorageGet') return { keys: [] }
      return { result: true }
    },
  }
  await vk(bridge, new URLSearchParams({ vk_user_id: '17' }), (key, state) => log.push([key, state]))
  assert.deepEqual(log, [['sdk', true]])
  emit('VKWebAppViewRestore')
  assert.deepEqual(log, [
    ['sdk', true],
    ['sdk', false],
  ])
})

test('an unavailable VK bridge releases the early pause for local play', async () => {
  const listeners = new Set()
  const log = []
  const bridge = {
    subscribe: (fn) => listeners.add(fn),
    unsubscribe: (fn) => listeners.delete(fn),
    async send() {
      for (const listener of listeners) listener({ detail: { type: 'VKWebAppViewHide' } })
      throw Error('offline')
    },
  }
  await assert.rejects(
    vk(bridge, new URLSearchParams(), (key, state) => log.push([key, state])),
    /offline/
  )
  assert.equal(listeners.size, 0)
  assert.deepEqual(log, [
    ['sdk', true],
    ['sdk', false],
  ])
})
