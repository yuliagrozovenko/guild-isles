import test from 'node:test'
import assert from 'node:assert/strict'
import { archipelago, move, tide, previewRoute, routeReport } from '../src/game.js'
import { forecastCache } from '../src/route-cache.js'

test('repeated reads reuse each route and fleet size without obscuring a new turn or state', () => {
  let evaluations = 0
  const cache = forecastCache((...args) => {
    evaluations++
    return previewRoute(...args)
  })
  const s = archipelago(42)
  const q = s.ports[0].adj[0]
  for (let n = 0; n < 20; n++)
    for (const half of [false, true]) {
      const entry = cache.read(s, 0, q, half)
      assert.deepEqual(entry, previewRoute(s, 0, q, half))
      assert.deepEqual(routeReport(s, 0, q, half, entry), routeReport(s, 0, q, half))
    }
  assert.equal(evaluations, 2)
  assert.equal(cache.read(s, 0, 999), null)
  assert.equal(evaluations, 2)
  assert.ok(move(s, 1, { from: 0, to: q, half: true }))
  cache.clear()
  assert.deepEqual(cache.read(s, 0, q), previewRoute(s, 0, q))
  assert.equal(evaluations, 3)
  tide(s)
  assert.deepEqual(cache.read(s, 0, q), previewRoute(s, 0, q))
  assert.equal(evaluations, 4)
  const another = archipelago(42)
  cache.read(another, 0, q)
  assert.equal(evaluations, 5)
})
