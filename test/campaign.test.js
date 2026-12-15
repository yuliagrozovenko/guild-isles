import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, readSave, win, LEVELS, LEGACY_LEVELS, chapterRange } from '../src/campaign.js'

test('progress is sequential and rewards only improvements plus first milestone wins', () => {
  const s = fresh()
  assert.equal(readSave({ ...s, level: 2 }), null)
  assert.equal(readSave('not a save'), null)
  for (let level = 1; level <= LEVELS; level++) {
    s.level = level
    assert.equal(win(s, 2), level % 8 === 0 ? 60 : 20)
    assert.equal(win(s, 1), 0)
    assert.equal(win(s, 3), 10)
    assert.deepEqual(readSave(JSON.stringify(s)), s)
  }
  assert.equal(s.credits, 17480)
  assert.equal(readSave({ ...s, level: 501 }), null)
})

import { chapter } from '../src/campaign.js'
import { chapters } from '../src/game.js'
test('boundaries match the map and stale cosmetic selection keeps progress', () => {
  assert.equal(chapters.length, 27)
  let first = 1
  for (let i = 0; i < chapters.length; i++) {
    const range = chapterRange(i)
    assert.equal(range.first, first)
    for (let level = first; level < first + range.count; level++) assert.equal(chapter(level), i)
    first += range.count
  }
  assert.equal(first, LEVELS + 1)
  const s = { ...fresh(), skin: 2, credits: 30 }
  assert.deepEqual(readSave(s), { ...s, skin: 0 })
  assert.equal(readSave({ ...s, skin: 4 }).skin, 4)
})

test('a completed 160-stage profile unlocks the expedition without rewriting legacy stars', () => {
  const legacy = { ...fresh(), level: LEGACY_LEVELS, stars: Array(LEGACY_LEVELS).fill(3), medals: [160] }
  const next = { ...legacy, level: LEGACY_LEVELS + 1 }
  assert.deepEqual(readSave(JSON.stringify(legacy)), legacy)
  assert.deepEqual(readSave(next), next)
  assert.equal(readSave({ ...next, level: LEGACY_LEVELS + 2 }), null)
  assert.deepEqual(chapterRange(chapter(next.level)), { first: 161, count: 20 })
})

test('additional goal pays once, including on a replay', async () => {
  const { fresh, win, contract, readSave } = await import('../src/campaign.js')
  const s = fresh()
  assert.equal(contract(s, true), 0)
  win(s, 1)
  assert.equal(contract(s, false), 0)
  assert.equal(contract(s, true), 20)
  assert.equal(contract(readSave(JSON.stringify(s)), true), 0)
  assert.equal(s.credits, 30)
})
