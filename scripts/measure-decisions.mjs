import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import * as current from '../src/game.js'
import { LEVELS } from '../src/campaign.js'

if (!process.argv[2]) throw new Error('Передайте путь к src/game.js исходной версии из отдельной копии.')
const baseline = await import(pathToFileURL(resolve(process.argv[2])))
const boards = Array.from({ length: LEVELS }, (_, i) => baseline.archipelago(i + 1))
boards.push(baseline.beaconTrial())
const fixtures = []
// Набор положений создаёт только старая версия: одинаковая работа для обоих обходов.
for (const board of boards) {
  while (!baseline.winner(board)) {
    for (const side of [1, 2]) {
      const choice = baseline.choose(board, side)
      const snapshot = structuredClone(board)
      fixtures.push([snapshot, side])
      assert.deepEqual(current.choose(snapshot, side), choice)
      assert.deepEqual(current.totals(snapshot, side), baseline.totals(snapshot, side))
      assert.ok(baseline.move(board, side, choice))
      if (baseline.winner(board)) break
    }
    if (!baseline.winner(board)) baseline.tide(board)
  }
}
function run(lib) {
  let sum = 0
  for (const [board, side] of fixtures) {
    sum += lib.choose(board, side)?.score || 0
    sum += lib.totals(board, side).fleet
  }
  return sum
}
function sorts(lib) {
  const original = Array.prototype.sort
  let count = 0
  try {
    Array.prototype.sort = function (...args) {
      count++
      return original.apply(this, args)
    }
    run(lib)
  } finally {
    Array.prototype.sort = original
  }
  return count
}
const sums = run(baseline)
for (let i = 0; i < 5; i++) {
  run(baseline)
  run(current)
}
const before = [],
  after = []
for (let i = 0; i < 11; i++) {
  for (const lib of i % 2 ? [baseline, current] : [current, baseline]) {
    const t = performance.now()
    let sum = 0
    for (let n = 0; n < 5; n++) sum += run(lib)
    const elapsed = performance.now() - t
    const batch = lib === baseline ? before : after
    batch.push(Number((elapsed / 5).toFixed(3)))
    assert.ok(Math.abs(sum - 5 * sums) < 1e-6)
  }
}
const median = (values) => [...values].sort((a, b) => a - b)[5]
console.log(
  JSON.stringify({
    node: process.version,
    boards: boards.length,
    positions: fixtures.length,
    sorts: [sorts(baseline), sorts(current)],
    medianMilliseconds: [median(before), median(after)],
    before,
    after,
  })
)
