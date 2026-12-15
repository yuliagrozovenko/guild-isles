import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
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
  routeReport,
  buildCost,
  defense,
  course,
  supply,
  objective,
  lane,
} from '../src/game.js'
import { LEGACY_LEVELS, LEVELS } from '../src/campaign.js'

function* actions(s) {
  yield null
  for (const p of s.ports)
    if (p.owner === 1 && p.fleet > 1) {
      for (const to of p.adj) {
        if (course(s, p.id, to).closed) continue
        yield { from: p.id, to }
        if (p.fleet > 2) yield { from: p.id, to, half: true }
      }
      if (!p.built && p.fleet > buildCost(s, p)) yield { from: p.id, build: true }
    }
}
function score(s) {
  const a = totals(s, 1),
    b = totals(s, 2)
  const basis =
    (a.count - b.count) * 11 +
    (a.fleet - b.fleet) +
    s.ports.reduce((n, p) => n + (p.owner === 1 ? 1 : p.owner === 2 ? -1 : 0) * production(s, p) * 1.3, 0)
  if (s.mode === 'beacons') return basis + s.marks.reduce((n, id) => n + [0, 25, -25][s.ports[id].owner], 0)
  if (s.mode === 'fort')
    return (
      basis +
      s.ports.reduce((n, p) => n + (p.owner === 1 ? 20 * p.x : p.owner === 2 ? -20 * (1 - p.x) : 0), 0)
    )
  if (s.mode === 'supply') {
    const distance = (o) =>
      Math.min(1, ...Array.from(supply(s, o), (id) => Math.abs(s.ports[id].x - s.ports[s.charter].x)))
    return basis + 70 * (distance(2) - distance(1)) + (s.ports[s.charter].owner === 1 ? 22 : 0)
  }
  return basis
}
// Bounded search, applying only moves the player can make against the real AI.
function solve(s, width = 24) {
  let frontier = [{ n: s, path: [] }]
  while (frontier.length) {
    const next = new Map()
    for (const { n: pos, path } of frontier)
      for (const a of actions(pos)) {
        const n = { ...pos, ports: pos.ports.map((p) => ({ ...p })) }
        assert(move(n, 1, a))
        if (!winner(n)) assert(move(n, 2, choose(n)))
        if (!winner(n)) tide(n)
        if (winner(n) === 1) return [...path, a]
        if (!winner(n)) next.set(JSON.stringify(snapshot(n)), { n, value: score(n), path: [...path, a] })
      }
    frontier = Array.from(next.values())
      .sort((a, b) => b.value - a.value)
      .slice(0, width)
  }
  return null
}
test('every archipelago is connected, distinct, resumable and winnable', () => {
  const seen = new Set(),
    loss = [],
    plan = []
  for (let i = 1; i <= LEVELS; i++) {
    const s = archipelago(i)
    seen.add(JSON.stringify(s.ports))
    const ids = new Set([0])
    for (const id of ids) for (const other of s.ports[id].adj) ids.add(other)
    assert.equal(ids.size, s.ports.length)
    const path = solve(s) || solve(s, 100)
    if (!path) {
      loss.push(i)
      continue
    }
    // Проверяем найденную партию с чистого листа. Каждый промежуточный ход
    // восстанавливаем из реального формата сохранения, прежде чем играть дальше.
    let restored = archipelago(i)
    for (const a of path) {
      assert.equal(winner(restored), 0)
      assert.ok(move(restored, 1, a))
      if (!winner(restored)) assert.ok(move(restored, 2, choose(restored)))
      if (!winner(restored)) tide(restored)
      if (!winner(restored)) {
        const checkpoint = snapshot(restored)
        const next = archipelago(i, checkpoint)
        assert.deepEqual(next, restored)
        restored = next
      }
    }
    assert.equal(winner(restored), 1)
    plan.push({
      level: i,
      chart: s.chart,
      mode: s.mode || 'ports',
      turns: Math.min(restored.max, restored.turn),
      fast: restored.turn <= (s.starTurns || 8) && restored.ports[0].owner === 1,
      path,
    })
  }
  assert.deepEqual(loss, [])
  assert.equal(seen.size, LEVELS)
  assert.ok(
    plan.every((win) => win.fast),
    'На каждом этапе доступна победа в три звезды'
  )
  if (process.env.GUILD_REPORT) console.log(JSON.stringify(plan))
})

test('original 160 boards, AI choices and turn states are pinned to their published version', () => {
  const map = createHash('sha256')
  const play = createHash('sha256')
  for (let i = 1; i <= LEGACY_LEVELS; i++) {
    const s = archipelago(i)
    map.update(JSON.stringify(s) + '\n')
    while (!winner(s)) {
      const p = choose(s, 1)
      move(s, 1, p)
      const r = winner(s) ? null : choose(s)
      move(s, 2, r)
      if (!winner(s)) tide(s)
      play.update(JSON.stringify([s, p, r]) + '\n')
    }
  }
  assert.equal(map.digest('hex'), 'bfa5d6181e92fa17adf57a760a54eb17dc026fa57deba83f1e6bf12c240f130b')
  assert.equal(play.digest('hex'), 'f5d9ca679f93c41911541847e3c74df9848fa37c8f23f329ba5e5f9a138251f6')
})

test('the 340 expeditions vary graph, mission, hazards and difficulty, not just decoration', () => {
  const geometries = new Set()
  const plans = new Set()
  const modes = new Set()
  const hazards = new Set()
  let defeated = 0
  for (let i = LEGACY_LEVELS + 1; i <= LEVELS; i++) {
    const s = archipelago(i)
    assert.equal(winner(s), 0)
    const links = s.links.map(([a, b]) => [Math.min(a, b), Math.max(a, b)].join(':')).sort()
    assert.equal(new Set(links).size, links.length)
    assert.equal(s.ports[s.charter].owner, 0)
    assert.equal(new Set(s.marks).size, s.marks.length)
    for (const a of actions(s)) {
      const n = archipelago(i)
      assert.ok(move(n, 1, a))
      assert.equal(winner(n), 0, 'Карта не должна выигрывать одним ходом: ' + i)
    }
    const lanes = links.map((path) => s.lanes[path] || null)
    for (const route of lanes) if (route) hazards.add(route.kind)
    if (s.ports.some((p) => p.wall)) hazards.add('wall')
    geometries.add(links.join(','))
    plans.add(JSON.stringify([links, s.mode, s.marks, s.charter, lanes, s.ports.map((p) => p.wall || 0)]))
    modes.add(s.mode)
    while (!winner(s)) {
      move(s, 1, choose(s, 1))
      if (!winner(s)) move(s, 2, choose(s))
      if (!winner(s)) tide(s)
    }
    if (winner(s) === 2) defeated++
  }
  assert.ok(geometries.size >= 100, geometries.size)
  assert.ok(plans.size >= 320, plans.size)
  assert.deepEqual(modes, new Set(['ports', 'beacons', 'fort', 'supply']))
  assert.deepEqual(hazards, new Set(['reef', 'current', 'shoal', 'wall']))
  assert.ok(defeated >= 80, defeated)
  if (process.env.GUILD_REPORT)
    console.log({ graphs: geometries.size, plans: plans.size, greedyLoss: defeated })
})

test('reef, favorable current, shoal and wall are calculated by both preview and move', () => {
  const s = archipelago(161)
  const p = s.ports[0]
  const q = s.ports[p.adj[0]]
  const route = '0:' + q.id
  p.fleet = 5
  q.fleet = 2
  q.wall = 2
  s.charter = q.id
  s.lanes[route] = { kind: 'reef', from: 0 }
  assert.equal(defense(q), 4)
  assert.deepEqual(course(s, 0, q.id), { send: 4, power: 2, closed: false })
  assert.deepEqual(previewRoute(s, 0, q.id), { kind: 'short', count: 3 })
  assert.ok(move(s, 1, { from: 0, to: q.id }))
  assert.equal(q.fleet, 2)
  assert.equal(p.fleet, 1)
  p.fleet = 5
  s.lanes[route] = { kind: 'current', from: 0 }
  assert.equal(course(s, q.id, 0).power, 1)
  assert.equal(course(s, 0, q.id).power, 6)
  assert.equal(previewRoute(s, 0, q.id).count, 2)
  s.lanes[route] = { kind: 'shoal', from: 0 }
  s.turn = 2
  const before = snapshot(s)
  assert.deepEqual(previewRoute(s, 0, q.id), { kind: 'closed' })
  assert.equal(move(s, 1, { from: 0, to: q.id }), false)
  assert.deepEqual(snapshot(s), before)
  s.turn = 3
  assert.equal(course(s, 0, q.id).closed, false)
  assert.equal(lane(s, q.id, 0).kind, 'shoal')
})

test('supply needs a friendly path, beacons a pair, and a fort mission does not end at majority', () => {
  const convoy = archipelago(285)
  convoy.ports[convoy.charter].owner = 1
  assert.equal(objective(convoy, 1), false)
  convoy.ports[3].owner = 1
  assert.equal(objective(convoy, 1), true)
  convoy.ports[3].owner = 2
  convoy.turn = convoy.max + 1
  assert.equal(winner(convoy), 2)
  const signals = archipelago(241)
  signals.ports[signals.marks[0]].owner = 1
  assert.equal(objective(signals, 1), false)
  signals.ports[signals.marks[1]].owner = 1
  assert.equal(winner(signals), 1)
  const stronghold = archipelago(261)
  for (const p of stronghold.ports.slice(0, -1)) p.owner = 1
  assert.equal(winner(stronghold), 0)
  assert.deepEqual(archipelago(261, snapshot(stronghold)), stronghold)
  stronghold.ports.at(-1).owner = 1
  assert.equal(winner(stronghold), 1)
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
  for (let level = 1; level <= LEGACY_LEVELS; level++) {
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
  for (let level = 1; level <= LEGACY_LEVELS; level++) {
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
  let compared = 0
  for (let level = 1; level <= LEVELS; level++) {
    const s = archipelago(level)
    while (!winner(s)) {
      const before = snapshot(s)
      for (const a of actions(s)) {
        if (!a || a.build) continue
        const preview = previewRoute(s, a.from, a.to, a.half)
        const report = routeReport(s, a.from, a.to, a.half)
        const next = archipelago(level, before)
        assert.ok(move(next, 1, a))
        const target = next.ports[a.to]
        assert.deepEqual(report.after, { owner: target.owner, fleet: target.fleet })
        assert.equal(report.home, next.ports[a.from].fleet)
        assert.equal(report.sent, s.ports[a.from].fleet - report.home)
        assert.equal(report.counter, preview.counter?.count ?? null)
        assert.equal(report.missing, preview.kind === 'short' ? preview.count : 0)
        compared++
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
  if (process.env.GUILD_REPORT) console.log({ comparedRoutes: compared })
})

test('detailed reports distinguish direction, weather, harbor, resistance, minimum and closed water', () => {
  const s = archipelago(161)
  const to = s.ports[0].adj[0]
  const source = s.ports[0]
  const target = s.ports[to]
  const key = '0:' + to
  s.rule = 1
  s.turn = 3
  s.charter = 0
  s.cargo = 2
  source.fleet = 5
  target.fleet = 3
  target.wall = 2
  s.lanes[key] = { kind: 'current', from: 0 }
  const initial = structuredClone(s)
  const report = routeReport(s, 0, to, true)
  assert.deepEqual(report.terrain, { kind: 'current', bonus: 2 })
  assert.deepEqual(report.before, { owner: 0, fleet: 3, wall: 2 })
  assert.deepEqual(report.after, { owner: 1, fleet: 3 })
  assert.deepEqual([report.sent, report.home, report.power, report.breeze, report.harbor], [2, 3, 8, 2, 2])
  assert.deepEqual(s, initial)
  s.lanes[key].from = to
  const upstream = routeReport(s, 0, to, true)
  assert.equal(upstream.terrain.bonus, 0)
  assert.equal(upstream.power, 6)
  assert.equal(upstream.after.fleet, 1)

  s.lanes[key].kind = 'shoal'
  s.turn = 4
  assert.deepEqual(routeReport(s, 0, to), { closed: true })
  assert.equal(routeReport(s, to, 0), null)
  assert.equal(routeReport(s, 0, 999), null)
  s.lanes[key].kind = 'reef'
  s.cargo = 1
  source.fleet = 2
  const shallow = routeReport(s, 0, to)
  assert.equal(shallow.power, 1)
  assert.equal(shallow.minimum, true)
  assert.deepEqual(shallow.after, { owner: 0, fleet: 3 })
  assert.equal(shallow.missing, 5)
  target.owner = 1
  target.fleet = 99
  const reinforce = routeReport(s, 0, to)
  assert.equal(reinforce.before.wall, 0)
  assert.deepEqual(reinforce.after, { owner: 1, fleet: 99 })
})
