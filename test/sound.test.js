import test from 'node:test'
import assert from 'node:assert/strict'
import { makeSoundscape, seaTrack, effectTrack, SAMPLE_RATE, MAX_EFFECTS } from '../src/sound.js'
import { readSave, fresh } from '../src/campaign.js'

function measure(samples) {
  let peak = 0,
    sum = 0
  for (const n of samples) {
    assert.ok(Number.isFinite(n))
    peak = Math.max(peak, Math.abs(n))
    sum += n * n
  }
  return { peak, rms: Math.sqrt(sum / samples.length) }
}
test('original sound is bounded, quiet, seamless and has distinct frequent-action variants', () => {
  const music = seaTrack()
  assert.ok(music.byteLength < 1600000)
  assert.ok(music.length / SAMPLE_RATE > 22)
  assert.equal(music[0] + music.at(-1), 0)
  const meter = measure(music)
  assert.ok(meter.rms > 0.005 && meter.rms < 0.06, JSON.stringify(meter))
  assert.ok(meter.peak < 0.2)
  const peaks = []
  for (const cue of [
    'select',
    'launch',
    'capture',
    'aid',
    'blocked',
    'build',
    'reef',
    'shoal',
    'win',
    'loss',
  ]) {
    const pcm = effectTrack(cue)
    const { peak, rms } = measure(pcm)
    assert.ok(peak >= 0.05 && peak < 0.4 && rms > meter.rms, cue)
    peaks.push(peak)
    if (['select', 'launch', 'capture', 'aid', 'build'].includes(cue)) {
      const variant = effectTrack(cue, 1)
      assert.equal(variant.length, pcm.length)
      assert.ok(
        variant.some((n, i) => Math.abs(n - pcm[i]) > 0.025),
        cue
      )
    }
  }
  // Верхняя оценка даже для четырёх одинаковых, идеально совпавших пиков.
  assert.ok((Math.max(...peaks) * MAX_EFFECTS * 0.68 + meter.peak * 0.72) * 0.82 < 1)
  assert.equal(effectTrack('preview'), null)
})

test('old saves keep master mute and accept independent optional sound switches', () => {
  const legacy = { ...fresh(), sound: false }
  assert.deepEqual(readSave(JSON.stringify(legacy)), legacy)
  const expanded = { ...legacy, music: false, effects: true }
  assert.deepEqual(readSave(JSON.stringify(expanded)), expanded)
})

function fakeContext() {
  const sources = new Set(),
    gains = []
  const c = {
    sources,
    gains,
    destination: {},
    state: 'suspended',
    currentTime: 0,
    created: 0,
    rendered: 0,
    async resume() {
      c.state = 'running'
    },
    async suspend() {
      c.state = 'suspended'
    },
    createGain() {
      const node = { connect() {}, gain: { value: 1 } }
      gains.push(node)
      return node
    },
    createBuffer(channels, length, rate) {
      c.rendered++
      const samples = new Float32Array(length)
      return { duration: length / rate, getChannelData: () => samples }
    },
    createBufferSource() {
      c.created++
      const node = {
        connect() {},
        start(when, offset) {
          node.offset = offset
          sources.add(node)
        },
        stop() {
          sources.delete(node)
        },
        disconnect() {},
      }
      return node
    },
  }
  return c
}
test('compile only the audible chart; pauses retain the buffer and rewind only on actual loads', () => {
  const c = fakeContext()
  const sound = makeSoundscape(() => c)
  const on = { sound: true, effects: false }
  const track = () => [...c.sources][0]
  sound.update('play', on, 1, true)
  assert.equal(c.rendered, 0)
  sound.unlock()
  assert.equal(c.rendered, 1)
  const first = track().buffer
  c.currentTime = 3.125
  sound.update('silent', on, 1)
  assert.equal(c.sources.size, 0)
  c.currentTime = 6.25
  sound.update('play', on, 1)
  assert.equal(track().buffer, first)
  assert.equal(track().offset, 3.125)
  sound.update('play', on, 1, true)
  assert.equal(track().buffer, first)
  assert.equal(track().offset, 0)
  assert.equal(c.rendered, 1)

  sound.update('silent', on, 161, true)
  sound.update('silent', on, 241, true)
  sound.update('play', { ...on, music: false }, 500, true)
  assert.equal(c.rendered, 1)
  assert.equal(c.sources.size, 0)
  sound.update('play', on, 500)
  assert.equal(c.rendered, 2)
  assert.equal(track().offset, 0)
  assert.notEqual(track().buffer, first)
  sound.update('play', on, 1, true)
  assert.equal(c.rendered, 3)
  assert.equal(c.sources.size, 1)
  assert.notEqual(track().buffer, first)
  assert.deepEqual(track().buffer.getChannelData(0), first.getChannelData(0))
})
test('locked until gesture, one looping track, four effect voices and no queued notes after pause', async () => {
  const ctx = fakeContext()
  let gate = 0
  const sound = makeSoundscape(() => {
    gate++
    return ctx
  })
  const on = { sound: true }
  sound.update('play', on)
  sound.play('capture')
  assert.equal(gate, 0)
  sound.unlock()
  sound.unlock()
  await Promise.resolve()
  assert.equal(gate, 1)
  assert.equal(ctx.gains.length, 3)
  assert.equal(ctx.sources.size, 1)
  assert.equal([...ctx.sources][0].loop, true)
  for (let i = 0; i < 30; i++) sound.play('launch')
  assert.equal(ctx.sources.size, 1 + MAX_EFFECTS)
  sound.update('silent', on)
  assert.equal(ctx.sources.size, 0)
  assert.equal(ctx.gains[0].gain.value, 0)
  assert.equal(ctx.state, 'suspended')
  await Promise.resolve()
  const before = ctx.created
  sound.play('capture')
  sound.play('win')
  assert.equal(ctx.created, before)
  sound.update('result', on)
  await Promise.resolve()
  sound.play('launch')
  assert.equal(ctx.sources.size, 0)
  sound.play('win')
  assert.equal(ctx.sources.size, 1)
  assert.equal([...ctx.sources][0].loop, undefined)
  sound.update('play', { ...on, effects: false })
  sound.play('launch')
  assert.equal(ctx.sources.size, 1)
  assert.equal([...ctx.sources][0].loop, true)
  sound.update('play', { ...on, music: false })
  assert.equal(ctx.sources.size, 0)
  sound.play('reef')
  assert.equal(ctx.sources.size, 1)
  sound.update('play', { sound: false })
  assert.equal(ctx.sources.size, 0)
  assert.equal(ctx.state, 'suspended')
})

test('a late resume cannot bring back music or voices once the game is hidden', async () => {
  const ctx = fakeContext()
  let release
  ctx.resume = async () => {
    await new Promise((resolve) => (release = resolve))
    ctx.state = 'running'
  }
  const sound = makeSoundscape(() => ctx)
  sound.update('play', { sound: true })
  sound.unlock()
  sound.play('capture')
  assert.equal(ctx.sources.size, 2)
  sound.update('silent', { sound: true })
  assert.equal(ctx.sources.size, 0)
  assert.equal(ctx.gains[0].gain.value, 0)
  release()
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(ctx.state, 'suspended')
  assert.equal(ctx.sources.size, 0)
})
