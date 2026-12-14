import test from 'node:test'
import assert from 'node:assert/strict'
import { archipelago, move, tide, choose, production, totals, winner, snapshot } from '../src/game.js'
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
