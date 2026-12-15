import assert from 'node:assert/strict'
import test from 'node:test'
import {
  beaconTrial,
  trialStatus,
  move,
  choose,
  winner,
  tide,
  previewRoute,
  routeReport,
  snapshot,
  validCheckpoint,
} from '../src/game.js'

// Как и в интерфейсе, проверяем исход после обеих сторон и только затем меняем номер хода.
function play(board, action) {
  assert.equal(winner(board), 0)
  assert.ok(move(board, 1, action))
  if (!winner(board)) assert.ok(move(board, 2, choose(board)))
  if (!winner(board)) tide(board)
  return winner(board)
}
const sail = (from, to) => ({ from, to })

test('Испытание не является сохранением кампании и всегда начинается с прежнего расклада', () => {
  const first = beaconTrial()
  const original = structuredClone(first)
  const next = beaconTrial()
  assert.deepEqual(next, original)
  assert.deepEqual(
    first.ports.map((p) => [p.owner, p.fleet]),
    [
      [1, 9],
      [1, 8],
      [0, 4],
      [2, 5],
      [0, 6],
      [0, 5],
      [2, 11],
    ]
  )
  assert.equal(first.max, 6)
  assert.equal(validCheckpoint(1, snapshot(first)), false)
  assert.equal(move(first, 1, sail(0, 5)), false)
  assert.deepEqual(first, original)
  play(first, sail(0, 2))
  first.ports[0].adj.pop()
  first.links.pop()
  assert.deepEqual(next, original)
  assert.deepEqual(beaconTrial(), original)
})

test('Через мельницу: уступить первый штурм, подвести резерв и победить за пять ходов', () => {
  const s = beaconTrial()
  assert.equal(play(s, sail(0, 2)), 0)
  assert.deepEqual(previewRoute(s, 2, 4), { kind: 'short', count: 2 })
  assert.equal(play(s, sail(2, 4)), 0)
  assert.equal(s.ports[4].owner, 2)
  assert.equal(s.ports[5].owner, 2)
  assert.equal(play(s, sail(0, 2)), 0)
  assert.equal(play(s, sail(2, 4)), 0)
  assert.equal(trialStatus(s).lit, 1)
  assert.deepEqual(previewRoute(s, 4, 5), { kind: 'capture', count: 2 })
  assert.equal(play(s, sail(4, 5)), 1)
  assert.equal(s.turn, 5)
  assert.deepEqual(trialStatus(s), { lit: 2, lost: undefined, result: 1 })
})

test('Два фланга: победа на шестом ходу, пропуск вместо последнего захвата проигрывает', () => {
  const s = beaconTrial()
  for (const action of [null, null, sail(1, 3), sail(0, 2), sail(2, 4)]) assert.equal(play(s, action), 0)
  assert.equal(s.turn, 6)
  assert.equal(trialStatus(s).lit, 1)
  const timeout = structuredClone(s)
  assert.equal(play(s, sail(3, 5)), 1)
  assert.equal(s.turn, 6)
  assert.equal(play(timeout, null), 2)
  assert.equal(timeout.turn, 7)
  assert.equal(trialStatus(timeout).lost, undefined)
  // В ответ на пропуск второй маяк отбирает и первый, даже на шестом ходу.
  assert.equal(trialStatus(timeout).lit, 0)
  assert.deepEqual(
    timeout.marks.map((id) => timeout.ports[id].owner),
    [2, 2]
  )
})

test('Оба родных порта обязательны, в том числе после верфи и удачной вылазки', () => {
  const fort = beaconTrial()
  assert.equal(play(fort, sail(0, 2)), 0)
  assert.equal(play(fort, { from: 2, build: true }), 0)
  assert.equal(play(fort, { from: 0, build: true }), 2)
  assert.equal(trialStatus(fort).lost.id, 0)
  assert.equal(fort.turn, 3)
  for (const [second, third, kind] of [
    [sail(1, 3), sail(0, 2), 'capture'],
    [sail(0, 2), sail(1, 3), 'short'],
  ]) {
    const s = beaconTrial()
    play(s, null)
    play(s, second)
    const before = structuredClone(s)
    const preview = previewRoute(s, third.from, third.to)
    assert.equal(preview.kind, kind)
    assert.equal(preview.loss, 'Гавань')
    assert.equal(routeReport(s, third.from, third.to).loss, 'Гавань')
    assert.deepEqual(s, before)
    assert.equal(play(s, third), 2)
    assert.equal(trialStatus(s).lost.id, 1)
    assert.equal(s.turn, 3)
  }
})
