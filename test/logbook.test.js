import test from 'node:test'
import assert from 'node:assert/strict'
import { archipelago, beaconTrial, snapshot, move, tide, choose } from '../src/game.js'
import { startLog, logEntry } from '../src/logbook.js'
import { TRIAL_SCORE, coastalScore } from '../src/sea-score.js'
import { seaTrack, SAMPLE_RATE } from '../src/sound.js'

test('Журнал фиксирует только сыгранные фазы, не изменяя карту и контрольную точку', () => {
  const board = archipelago(1)
  const book = startLog(board)
  const action = { from: 0, to: 1 }
  assert.equal(move(board, 1, action), true)
  book.record(1, action)
  action.to = 2
  assert.equal(choose(board), null)
  book.record(2, null)
  tide(board)
  book.record('tide')
  const after = snapshot(board)
  assert.equal(book.frames.length, 4)
  assert.deepEqual(
    book.frames.map((f) => f.ports[1].fleet),
    [1, 12, 12, 14]
  )
  assert.equal(book.frames[1].action.to, 1)
  assert.match(logEntry(book, 1).description, /Захват.*отправлено 13/)
  assert.equal(logEntry(book, 2).description, 'Пропуск хода')
  assert.deepEqual(logEntry(book, 3), {
    heading: 'Ход 1 · Пополнение',
    description: 'Ваш флот +4 · Соперник +2',
  })
  assert.deepEqual(snapshot(board), after)
  const restored = startLog(archipelago(1, after))
  assert.equal(restored.frames.length, 1)
  assert.equal(logEntry(restored, 0).heading, 'Ход 2 · Начало записи')
  assert.equal(logEntry(restored, 0).description, 'После продолжения партии')
})

test('Верфь, половина флота и ответ соперника отражают реальный состав кораблей', () => {
  const board = beaconTrial()
  const book = startLog(board)
  const build = { from: 1, build: true }
  assert.ok(move(board, 1, build))
  book.record(1, build)
  assert.equal(logEntry(book, 1).description, 'Верфь · Гавань · −4')
  assert.equal(book.frames[0].ports[1].built, false)
  assert.equal(book.frames[1].ports[1].built, true)
  const counter = choose(board)
  assert.ok(counter && move(board, 2, counter))
  book.record(2, counter)
  assert.match(logEntry(book, 2).heading, /Ответ соперника/)
  assert.match(logEntry(book, 2).description, /Захват/)
  tide(board)
  book.record('tide')
  const half = { from: 0, to: 2, half: true }
  const sent = Math.floor(board.ports[0].fleet / 2)
  assert.ok(move(board, 1, half))
  book.record(1, half)
  assert.ok(logEntry(book, 4).description.endsWith('отправлено ' + sent))
})

test('На каждой карте и в испытании маркеры и кольца журнала не перекрываются', () => {
  for (const board of [beaconTrial(), ...Array.from({ length: 500 }, (_, i) => archipelago(i + 1))]) {
    const { chart } = startLog(board)
    for (const [i, p] of chart.entries()) {
      assert.ok(p.x >= 22 && p.y >= 22 && p.x <= 330 && p.y <= 148)
      for (const q of chart.slice(i + 1))
        assert.ok(Math.hypot(q.x - p.x, q.y - p.y) >= 45, 'Карта ' + board.level)
    }
  }
})

test('Равные оценки сохраняют порядок обхода, отсутствие переходов возвращает null', () => {
  const board = archipelago(1)
  const [port, a, b] = board.ports
  board.charter = 3 // У двух вариантов не должно быть дополнительного дохода от контракта.
  Object.assign(b, { kind: a.kind, fleet: a.fleet })
  assert.equal(choose(board, 1).to, a.id)
  port.adj.reverse()
  assert.equal(choose(board, 1).to, b.id)
  port.fleet = 1
  assert.equal(choose(board, 1), null)
})

test('У испытания своя партитура, отличная от 500 карт; бесшовный цикл без перегрузки', () => {
  const score = coastalScore(TRIAL_SCORE)
  assert.equal(score.metre, '6/8')
  assert.deepEqual(score, coastalScore(TRIAL_SCORE))
  for (let level = 1; level <= 500; level++) assert.notDeepEqual(score.events, coastalScore(level).events)
  const pcm = seaTrack(TRIAL_SCORE)
  assert.equal(pcm.length, Math.round(score.seconds * SAMPLE_RATE))
  assert.ok(pcm.byteLength <= 1500000)
  assert.ok(pcm[0] === 0 && pcm.at(-1) === 0)
  let energy = 0
  for (const sample of pcm) {
    assert.ok(Math.abs(sample) < 0.3)
    energy += sample ** 2
  }
  assert.ok(Math.sqrt(energy / pcm.length) > 0.01)
})
