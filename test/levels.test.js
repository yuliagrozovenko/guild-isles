import test from 'node:test'
import assert from 'node:assert/strict'
import {
  archipelago,
  move,
  tide,
  choose,
  production,
  totals,
  winner,
  snapshot,
  previewRoute,
} from '../src/game.js'
import { LEVELS } from '../src/campaign.js'

function* actions(s) {
  yield null
  for (const p of s.ports)
    if (p.owner === 1 && p.fleet > 1) {
      for (const to of p.adj) {
        yield { from: p.id, to }
        if (p.fleet > 2) yield { from: p.id, to, half: true }
      }
      if (!p.built && p.fleet >= 5) yield { from: p.id, build: true }
    }
}
function score(s) {
  const a = totals(s, 1),
    b = totals(s, 2)
  return (
    (a.count - b.count) * 11 +
    (a.fleet - b.fleet) +
    s.ports.reduce((n, p) => n + (p.owner === 1 ? 1 : p.owner === 2 ? -1 : 0) * production(s, p) * 1.3, 0)
  )
}
// Bounded search, applying only moves the player can make against the real AI.
function solve(s) {
  let frontier = [s]
  while (frontier.length) {
    const next = new Map()
    for (const pos of frontier)
      for (const a of actions(pos)) {
        const n = { ...pos, ports: pos.ports.map((p) => ({ ...p })) }
        assert(move(n, 1, a))
        if (!winner(n)) assert(move(n, 2, choose(n)))
        if (!winner(n)) tide(n)
        if (winner(n) === 1) return true
        if (!winner(n)) next.set(JSON.stringify(snapshot(n)), { n, value: score(n) })
      }
    frontier = Array.from(next.values())
      .sort((a, b) => b.value - a.value)
      .slice(0, 20)
      .map((item) => item.n)
  }
  return false
}
test('every archipelago is connected, distinct, resumable and winnable', () => {
  const seen = new Set(),
    loss = []
  for (let i = 1; i <= LEVELS; i++) {
    const s = archipelago(i)
    seen.add(JSON.stringify(s.ports))
    const ids = new Set([0])
    for (const id of ids) for (const other of s.ports[id].adj) ids.add(other)
    assert.equal(ids.size, s.ports.length)
    if (!solve(s)) loss.push(i)
    move(s, 1, { from: 0, to: 1 })
    tide(s)
    assert.deepEqual(archipelago(i, snapshot(s)), s)
  }
  assert.deepEqual(loss, [])
  assert.equal(seen.size, LEVELS)
})
test('unreachable destinations and invalid saves cannot change a board', () => {
  const s = archipelago(6)
  assert.equal(move(s, 1, { from: 0, to: s.ports.length - 1 }), false)
  const save = snapshot(s)
  save.ports[0][1] = -10
  assert.deepEqual(archipelago(6, save), s)
  assert(move(s, 1, { from: 0, build: true }))
  assert(!move(s, 1, { from: 0, build: true }))
})
test('strong wind respects port capacity and an even contest does not capture', () => {
  const s = archipelago(6)
  s.turn = 3
  const [p, q] = s.ports
  p.fleet = 99
  q.fleet = 0
  assert(move(s, 1, { from: 0, to: 1 }))
  assert.equal(q.fleet, 99)
  assert.equal(q.owner, 1)
  assert.deepEqual(archipelago(6, snapshot(s)), s)
  p.fleet = 3
  q.owner = 2
  q.fleet = 4
  assert(move(s, 1, { from: 0, to: 1 }))
  assert.equal(q.owner, 2)
  assert.equal(q.fleet, 0)
})

test('marked ports change production, construction or shipping for the current owner', async () => {
  const { passage, buildCost, wind } = await import('../src/game.js')
  for (let level = 1; level <= 160; level++) {
    const s = archipelago(level),
      p = s.ports[s.charter]
    assert.equal(p.owner, 0)
    assert.equal(buildCost(s, p), s.cargo === 1 ? 2 : 4)
    assert.equal(passage(s, p) - wind(s), s.cargo === 2 ? 2 : 0)
    assert.equal(production(s, p) - production({ ...s, charter: -1 }, p), s.cargo === 0 ? 1 : 0)
    p.fleet = 3
    p.owner = 1
    assert.equal(move(s, 1, { from: p.id, build: true }), s.cargo === 1)
  }
})

test('arrival count includes charter and wind but not the following tide or rival turn', () => {
  const s = archipelago(11)
  s.turn = 3
  const p = s.ports[s.charter]
  p.owner = 1
  p.fleet = 8
  const fort = s.ports[0]
  fort.fleet = 97
  const q = s.ports[3]
  q.owner = 2
  q.fleet = 8
  const before = snapshot(s)
  assert.deepEqual(previewRoute(s, p.id, q.id, false), { kind: 'capture', count: 3 })
  assert.deepEqual(previewRoute(s, p.id, q.id, true), { kind: 'short', count: 1 })
  assert.deepEqual(previewRoute(s, p.id, fort.id, false), { kind: 'aid', count: 99 })
  assert.equal(previewRoute(s, p.id, s.ports.length - 1, false), null)
  assert.equal(previewRoute(s, undefined, q.id, false), null)
  assert.deepEqual(snapshot(s), before)
  assert.ok(move(s, 1, { from: p.id, to: q.id, half: true }))
  assert.equal(q.owner, 2)
  assert.equal(q.fleet, 0)
  p.fleet = 1
  assert.equal(previewRoute(s, p.id, q.id, false), null)
})

test('preview agrees with the actual arrival for both sizes of fleet on all maps', () => {
  for (let level = 1; level <= LEVELS; level++) {
    const s = archipelago(level)
    for (const to of s.ports[0].adj) {
      for (const half of [false, true]) {
        const board = archipelago(level)
        const preview = previewRoute(board, 0, to, half)
        assert.ok(move(board, 1, { from: 0, to, half }))
        const q = board.ports[to]
        assert.deepEqual(
          preview,
          q.owner === 1 ? { kind: 'capture', count: q.fleet } : { kind: 'short', count: q.fleet + 1 }
        )
      }
    }
  }
})

test('a half fleet loses the charter to the reply, unless the arrival already wins', () => {
  const s = archipelago(42)
  assert.ok(move(s, 1, { from: 0, to: 2 }))
  assert.ok(move(s, 2, choose(s)))
  tide(s)
  const before = structuredClone(s)
  assert.deepEqual(previewRoute(s, 2, s.charter, true), {
    kind: 'capture',
    count: 2,
    counter: { from: 5, count: 3 },
  })
  assert.deepEqual(previewRoute(s, 2, s.charter), { kind: 'capture', count: 8 })
  assert.deepEqual(s, before)

  // При большинстве партия кончается сразу, хотя у соперника хватает кораблей.
  s.ports[1].owner = s.ports[3].owner = 1
  s.ports[3].fleet = 8
  assert.equal(totals(s, 1).count, s.goal - 1)
  assert.deepEqual(previewRoute(s, 2, s.charter, true), { kind: 'capture', count: 2 })
  assert.ok(move(s, 1, { from: 2, to: s.charter, half: true }))
  assert.equal(winner(s), 1)
  assert.equal(choose(s).to, s.charter)
})

test('warnings match actual counterattacks on captures and reinforcements across the campaign', () => {
  const warned = new Set()
  for (let level = 1; level <= LEVELS; level++) {
    const s = archipelago(level)
    while (!winner(s)) {
      const before = snapshot(s)
      for (const a of actions(s)) {
        if (!a || a.build) continue
        const preview = previewRoute(s, a.from, a.to, a.half)
        const next = archipelago(level, before)
        assert.ok(move(next, 1, a))
        const target = next.ports[a.to]
        const ours = target.owner === 1
        const reply = winner(next) ? null : choose(next)
        assert.ok(move(next, 2, reply))
        if (ours && target.owner === 2) {
          assert.deepEqual(preview.counter, { from: reply.from, count: target.fleet })
          warned.add(preview.kind)
        } else assert.equal(preview.counter, undefined)
      }
      assert.deepEqual(snapshot(s), before)
      assert.ok(move(s, 1, choose(s, 1)))
      if (!winner(s)) assert.ok(move(s, 2, choose(s)))
      if (!winner(s)) tide(s)
    }
  }
  assert.deepEqual(warned, new Set(['capture', 'aid']))
})
