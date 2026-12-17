import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { LEVELS } from '../src/campaign.js'
import { coastalScore, TRIAL_SCORE } from '../src/sea-score.js'
import { seaTrack, SAMPLE_RATE } from '../src/sound.js'

// Партитура описывает ноты, но не доказывает, что синтез даст звук.
// Рендерим по одной записи, не удерживая в памяти всю кампанию.
const fingerprints = new Set()
let minRms = Infinity,
  maxPeak = 0
for (const stage of [...Array.from({ length: LEVELS }, (_, i) => i + 1), TRIAL_SCORE]) {
  const pcm = seaTrack(stage)
  assert.equal(pcm.length, Math.round(coastalScore(stage).seconds * SAMPLE_RATE), String(stage))
  assert.equal(Math.abs(pcm[0]) + Math.abs(pcm.at(-1)), 0, String(stage))
  let sum = 0,
    peak = 0
  for (const sample of pcm) {
    sum += sample * sample
    peak = Math.max(peak, Math.abs(sample))
  }
  const rms = Math.sqrt(sum / pcm.length)
  assert.ok(Number.isFinite(rms) && rms > 0.005 && peak < 0.3, JSON.stringify({ stage, rms, peak }))
  const hash = createHash('sha256')
    .update(new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength))
    .digest('hex')
  assert.ok(!fingerprints.has(hash), 'Одинаковый PCM: ' + stage)
  fingerprints.add(hash)
  minRms = Math.min(minRms, rms)
  maxPeak = Math.max(maxPeak, peak)
}
console.log(JSON.stringify({ music: fingerprints.size, minRms, maxPeak }))
