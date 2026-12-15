import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { coastalScore, TRIAL_SCORE } from '../src/sea-score.js'
import { SAMPLE_RATE, seaTrack } from '../src/sound.js'

const levels = [1, 241, 500, TRIAL_SCORE]
const sin = Math.sin

function measure(level, reference) {
  const start = performance.now()
  const pcm = reference ? seaTrack(level, sin) : seaTrack(level)
  return { pcm, ms: Number((performance.now() - start).toFixed(2)) }
}

function wav(samples) {
  const file = Buffer.alloc(44 + samples.length * 2)
  file.write('RIFF', 0)
  file.writeUInt32LE(file.length - 8, 4)
  file.write('WAVEfmt ', 8)
  file.writeUInt32LE(16, 16)
  file.writeUInt16LE(1, 20)
  file.writeUInt16LE(1, 22)
  file.writeUInt32LE(SAMPLE_RATE, 24)
  file.writeUInt32LE(SAMPLE_RATE * 2, 28)
  file.writeUInt16LE(2, 32)
  file.writeUInt16LE(16, 34)
  file.write('data', 36)
  file.writeUInt32LE(file.length - 44, 40)
  for (let i = 0; i < samples.length; i++) file.writeInt16LE(Math.round(samples[i] * 32767), 44 + i * 2)
  return file
}

// Считаем только вызовы трансцендентной функции. Линейная интерполяция
// остаётся; это не измерение FPS. Без тайминга обёрток счётчиков.
let tableCalls = 0
try {
  Math.sin = (x) => {
    tableCalls++
    return sin(x)
  }
  seaTrack(levels[0])
} finally {
  Math.sin = sin
}
assert.equal(tableCalls, 2049)
measure(1, true)
const directory = process.argv[2]
if (directory) await mkdir(directory, { recursive: true })
for (const level of levels) {
  let directCalls = 0
  const reference = seaTrack(level, (x) => {
    directCalls++
    return sin(x)
  })
  const directMs = []
  const lookupMs = []
  let pcm
  for (let trial = 0; trial < 3; trial++) {
    const first = measure(level, trial % 2 === 0)
    const second = measure(level, trial % 2 !== 0)
    directMs.push((trial % 2 === 0 ? first : second).ms)
    lookupMs.push((trial % 2 === 0 ? second : first).ms)
    pcm = (trial % 2 === 0 ? second : first).pcm
  }
  let maxError = 0
  let energy = 0
  let peak = 0
  for (let i = 0; i < reference.length; i++) {
    maxError = Math.max(maxError, Math.abs(reference[i] - pcm[i]))
    energy += pcm[i] ** 2
    peak = Math.max(peak, Math.abs(pcm[i]))
  }
  assert.ok(maxError < 0.000002)
  if (directory) await writeFile(join(directory, 'guild-' + level + '.wav'), wav(pcm))
  const { title, seconds, metre } = coastalScore(level)
  console.log(
    JSON.stringify({
      level,
      title,
      seconds,
      metre,
      directCalls,
      tableCalls: level === levels[0] ? tableCalls : 0,
      directMs,
      lookupMs,
      bytesPCM: pcm.byteLength,
      maxError,
      peak,
      rms: Math.sqrt(energy / pcm.length),
    })
  )
}
