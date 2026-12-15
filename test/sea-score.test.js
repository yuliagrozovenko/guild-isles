import test from 'node:test'
import assert from 'node:assert/strict'
import { chapter, LEVELS } from '../src/campaign.js'
import { BAR, LEAD, coastalScore } from '../src/sea-score.js'
import { seaTrack, SAMPLE_RATE } from '../src/sound.js'

test('500 charts have distinct scores without relying on title, transposition, tempo, timbre or surf', () => {
  const traces = new Set()
  const themes = new Map()
  let previous
  for (let level = 1; level <= LEVELS; level++) {
    const s = coastalScore(level)
    const bars = s.harmony.length
    assert.equal(bars, 8)
    if (!themes.has(chapter(level))) themes.set(chapter(level), s.title)
    assert.equal(s.title, themes.get(chapter(level)))
    assert.ok(
      s.events.every(
        ([voice, at, span, midi, weight]) =>
          [0, 1, 2].includes(voice) &&
          Number.isInteger(at) &&
          Number.isInteger(span) &&
          at >= 0 &&
          span > 0 &&
          at + span <= BAR * bars &&
          Number.isInteger(midi) &&
          midi >= 30 &&
          midi <= 81 &&
          weight > 0 &&
          weight <= 1
      ),
      'Ноты вне такта или диапазона: ' + level
    )
    const lead = s.events.filter(([voice]) => voice === LEAD)
    const root = s.harmony[0][0]
    const pitch = lead.map((entry) => entry[3] - lead[0][3])
    const rhythm = lead.map(([, at, span]) => [at, span])
    const chords = s.harmony.map((notes) => notes.map((note) => note - root))
    const parts = [pitch, rhythm, chords].map((part) => JSON.stringify(part))
    if (previous) {
      for (let i = 0; i < parts.length; i++) {
        assert.notEqual(
          parts[i],
          previous[i],
          'Соседние карты должны менять каждую музыкальную ось: ' + level
        )
      }
    }
    previous = parts
    traces.add(parts.join('|'))
  }
  assert.equal(new Set(themes.values()).size, 27)
  assert.equal(traces.size, LEVELS)
})

test('score rendering is reproducible and adjacent charts already diverge in the first phrase', () => {
  const sample1 = seaTrack(1)
  assert.deepEqual(sample1, seaTrack(1))
  for (const [level, pcm] of [
    [1, sample1],
    [2, seaTrack(2)],
    [241, seaTrack(241)],
    [500, seaTrack(500)],
  ]) {
    assert.equal(pcm.length, Math.round(coastalScore(level).seconds * SAMPLE_RATE))
    assert.ok(pcm.byteLength <= 1_500_000)
    assert.equal(Math.abs(pcm[0]), 0)
    assert.equal(Math.abs(pcm.at(-1)), 0)
    let energy = 0,
      peak = 0,
      contrast = 0
    const before = 2.5 * SAMPLE_RATE
    for (let i = 0; i < pcm.length; i++) {
      energy += pcm[i] ** 2
      peak = Math.max(peak, Math.abs(pcm[i]))
      if (i < before) contrast += (pcm[i] - sample1[i]) ** 2
    }
    assert.ok(peak >= 0.07 && peak < 0.2)
    const rms = Math.sqrt(energy / pcm.length)
    assert.ok(rms > 0.02 && rms < 0.05)
    if (level !== 1) assert.ok(Math.sqrt(contrast / before) > 0.017)
  }
})
