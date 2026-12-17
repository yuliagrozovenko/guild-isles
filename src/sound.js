import { random } from './campaign.js'
import { BAR, BASS, LEAD, coastalScore } from './sea-score.js'

export const SAMPLE_RATE = 16000
export const MAX_EFFECTS = 4
const tau = Math.PI * 2
const hz = (note) => 440 * 2 ** ((note - 69) / 12)
const fade = (t, duration, attack, release) => Math.min(1, t / attack, (duration - t) / release)

function tone(pcm, start, duration, note, volume, color = 0.18, attack = 0.016) {
  const beginning = Math.round(start * SAMPLE_RATE)
  const length = Math.min(Math.round(duration * SAMPLE_RATE), pcm.length - beginning)
  const step = (tau * hz(note)) / SAMPLE_RATE
  for (let i = 0; i < length; i++) {
    const t = i / SAMPLE_RATE
    const phase = i * step
    const envelope = fade(t, duration, attack, Math.min(0.35, duration / 2))
    pcm[beginning + i] += (Math.sin(phase) + color * Math.sin(phase * 2.01)) * volume * envelope
  }
}

function water(pcm, start, duration, volume, seed, chop = false, sin = Math.sin) {
  const rng = random(seed)
  const beginning = Math.round(start * SAMPLE_RATE)
  const length = Math.min(Math.round(duration * SAMPLE_RATE), pcm.length - beginning)
  let low = 0,
    mid = 0
  for (let i = 0; i < length; i++) {
    const noise = rng() * 2 - 1
    low += 0.037 * (noise - low)
    mid += 0.21 * (noise - mid)
    const t = i / SAMPLE_RATE
    const wave = chop ? (1 - t / duration) ** 1.3 : 0.55 + 0.28 * sin(t * 0.83) + 0.12 * sin(t * 0.29)
    pcm[beginning + i] +=
      (low * 0.7 + (mid - low) * (chop ? 0.65 : 0.33)) *
      wave *
      volume *
      fade(t, duration, chop ? 0.012 : 0.16, chop ? 0.11 : 0.18)
  }
}

const waveSize = 2048
let wave
function sineLookup(radians) {
  const position = (radians * waveSize) / tau
  const floor = Math.floor(position)
  const index = floor & (waveSize - 1)
  return wave[index] + (wave[index + 1] - wave[index]) * (position - floor)
}

// Деревянная щипковая мелодия, низкие струны и тихий ответ под такт. Точные
// огибающие оставляют слышимым прибой; в конце нет подвисшего аккорда.
function scoreTone(pcm, start, duration, midi, weight, voice, color, sin) {
  const first = Math.round(start * SAMPLE_RATE)
  const length = Math.min(Math.round(duration * SAMPLE_RATE), pcm.length - first)
  const step = (tau * hz(midi)) / SAMPLE_RATE
  const lead = voice === LEAD
  const bass = voice === BASS
  const gain = weight * (lead ? 0.053 : bass ? 0.052 : 0.041)
  const harmonic = lead ? [0.26, 0.1, 0.35][color] : bass ? 0.16 : 0.24
  const attack = Math.min(length / 3, (lead ? 0.024 : bass ? 0.17 : 0.09) * SAMPLE_RATE)
  const release = Math.min(length / 2, (lead ? 0.17 : 0.31) * SAMPLE_RATE)
  for (let i = 0; i < length; i++) {
    const phase = i * step
    const rest = 1 - i / length
    const decay = lead ? 0.24 + 0.76 * rest * rest : 0.68 + 0.32 * rest
    const envelope = Math.min(1, i / attack, (length - 1 - i) / release) * decay
    const over = harmonic * (0.32 + rest * 0.68)
    pcm[first + i] += (sin(phase) + over * sin(phase * (lead && color === 2 ? 3.01 : 2))) * gain * envelope
  }
}

// Таблица осциллятора создаётся только при первой музыке. Параметр sin даёт
// сравнить тот же сигнал с точной формулой, не меняя партитуру и огибающие.
export function seaTrack(level = 1, sin = sineLookup) {
  if (sin === sineLookup && !wave) {
    wave = Float32Array.from({ length: waveSize + 1 }, (_, i) => Math.sin((i * tau) / waveSize))
  }
  const { seconds, barSeconds, events, color, surf } = coastalScore(level)
  const pcm = new Float32Array(Math.round(seconds * SAMPLE_RATE))
  const tick = barSeconds / BAR
  water(pcm, 0, seconds, 0.21, surf, false, sin)
  for (const [voice, at, span, midi, weight] of events)
    scoreTone(pcm, at * tick, span * tick, midi, weight, voice, color, sin)
  // Сводим оба конца к нулю, в повторе нет щелчка.
  const seam = Math.round(0.045 * SAMPLE_RATE)
  for (let i = 0; i < seam; i++) {
    pcm[i] *= i / seam
    pcm[pcm.length - 1 - i] *= i / seam
  }
  return pcm
}

const effects = {
  select: [0.19, [[0, 0.15, 74, 0.12, 0.34]]],
  launch: [
    0.44,
    [
      [0.025, 0.2, 55, 0.13, 0.28],
      [0.16, 0.2, 62, 0.08],
    ],
    0.36,
  ],
  capture: [
    0.62,
    [
      [0, 0.2, 74, 0.15],
      [0.12, 0.22, 77, 0.15],
      [0.21, 0.38, 81, 0.13],
    ],
    0.12,
  ],
  aid: [
    0.38,
    [
      [0.015, 0.19, 62, 0.12],
      [0.13, 0.21, 69, 0.11],
    ],
    0.16,
  ],
  blocked: [
    0.34,
    [
      [0, 0.19, 48, 0.16, 0.44],
      [0.15, 0.17, 47, 0.09, 0.36],
    ],
    0.18,
  ],
  build: [
    0.36,
    [
      [0, 0.11, 55, 0.18, 0.71],
      [0.13, 0.16, 58, 0.13, 0.55],
    ],
  ],
  reef: [
    0.47,
    [
      [0.08, 0.23, 43, 0.12, 0.52],
      [0.21, 0.19, 45, 0.09],
    ],
    0.54,
  ],
  shoal: [
    0.35,
    [
      [0, 0.17, 57, 0.12],
      [0.15, 0.17, 53, 0.1],
    ],
    0.13,
  ],
  win: [
    1.32,
    [
      [0, 0.33, 62, 0.16],
      [0.16, 0.45, 65, 0.15],
      [0.33, 0.58, 69, 0.14],
      [0.59, 0.69, 74, 0.15],
      [0.57, 0.67, 50, 0.09],
    ],
    0.16,
  ],
  loss: [
    0.82,
    [
      [0, 0.39, 62, 0.1],
      [0.22, 0.56, 57, 0.11],
    ],
    0.1,
  ],
}

export function effectTrack(cue, variant = 0) {
  if (!Object.hasOwn(effects, cue)) return null
  const shape = effects[cue]
  const [seconds, notes, sea] = shape
  const pcm = new Float32Array(Math.round(seconds * SAMPLE_RATE))
  if (sea) water(pcm, 0, seconds * (variant ? 0.97 : 0.86), sea, variant ? 9449 : 3196, true)
  const color = { select: 3, launch: -2, capture: 2, aid: 2, build: -2, blocked: -1 }[cue] ?? 0
  for (const [at, duration, note, volume, harmonics] of notes)
    tone(pcm, at + variant * 0.013, duration, note + variant * color, volume, harmonics)
  return pcm
}

export function makeSoundscape(
  createContext = () => {
    const Audio = globalThis.AudioContext || globalThis.webkitAudioContext
    return Audio ? new Audio() : null
  }
) {
  let context,
    scene = 'silent',
    level = 1,
    master,
    music,
    effectsBus,
    musicOn = false,
    fxOn = false,
    bed,
    bedOffset = 0,
    bedStarted = 0,
    bedBuffer,
    contextWanted = false,
    transition
  const voices = new Set()
  const buffers = new Map()
  const variants = new Map()

  function buffer(pcm) {
    const output = context.createBuffer(1, pcm.length, SAMPLE_RATE)
    output.getChannelData(0).set(pcm)
    return output
  }
  function remove(source) {
    voices.delete(source)
    source.onended = null
    try {
      source.stop()
    } catch {}
    source.disconnect()
  }
  function hush() {
    for (const voice of voices) remove(voice)
  }
  // Смещение храним в секундах звукового контекста: пауза вкладки не должна перематывать партию.
  function loop(on) {
    if (bed && !on) {
      bedOffset = (bedOffset + context.currentTime - bedStarted) % bedBuffer.duration
      remove(bed)
      bed = null
    }
    if (on && !bed) {
      bedBuffer ??= buffer(seaTrack(level))
      bed = context.createBufferSource()
      bed.buffer = bedBuffer
      bed.loop = true
      bed.connect(music)
      bedStarted = context.currentTime
      bed.start(0, bedOffset)
    }
  }
  function power(fromGesture) {
    const want = contextWanted
    if (transition) {
      // Если браузер ждёт активацию, повторяем resume только в жесте.
      if (fromGesture && want && transition.want) context.resume().catch(() => {})
      return
    }
    if (context.state === (want ? 'running' : 'suspended')) return
    const step = (transition = { want })
    const settle = () => {
      if (transition !== step) return
      transition = null
      if (contextWanted !== want) power(false)
    }
    // Быстрые pause → resume → hidden не запускают встречные операции.
    ;(want ? context.resume() : context.suspend()).then(settle, settle)
  }
  function synchronize(fromGesture = false) {
    if (!context) return
    const bedOn = scene === 'play' && musicOn
    const allowEffects = scene !== 'silent' && fxOn
    const audible = (contextWanted = !!(bedOn || allowEffects))
    // Сначала обнуляем шины: при асинхронном suspend() хвост не попадёт в паузу.
    master.gain.value = audible ? 0.82 : 0
    music.gain.value = bedOn ? 0.72 : 0
    effectsBus.gain.value = allowEffects ? 0.68 : 0
    if (!allowEffects) hush()
    loop(bedOn)
    power(fromGesture)
  }
  function unlock() {
    if (context) {
      synchronize(true)
      return
    }
    try {
      context = createContext()
      if (!context) return
      master = context.createGain()
      music = context.createGain()
      effectsBus = context.createGain()
      music.connect(master)
      effectsBus.connect(master)
      master.connect(context.destination)
      synchronize(true)
    } catch {
      context = null
    }
  }
  function update(next, prefs, chart = 1, rewind = false) {
    const previous = scene
    if (chart !== level || rewind) {
      loop(false)
      bedOffset = 0
      // Тот же этап повторно использует PCM, другая карта заменяет его.
      if (chart !== level) bedBuffer = null
      level = chart
    }
    scene = next
    musicOn = prefs.sound && prefs.music !== false
    fxOn = prefs.sound && prefs.effects !== false
    if (context && (rewind || previous !== scene)) hush()
    synchronize()
  }
  function play(cue) {
    if (!context || scene === 'silent' || !fxOn) return
    if (scene === 'result' && cue !== 'win' && cue !== 'loss') return
    const variant = cue === 'win' || cue === 'loss' ? 0 : variants.get(cue) || 0
    const key = cue + ':' + variant
    if (!buffers.has(key)) {
      const pcm = effectTrack(cue, variant)
      if (!pcm) return
      buffers.set(key, buffer(pcm))
    }
    variants.set(cue, 1 - variant)
    if (voices.size >= MAX_EFFECTS) remove(voices.values().next().value)
    const source = context.createBufferSource()
    source.buffer = buffers.get(key)
    source.connect(effectsBus)
    source.onended = () => {
      voices.delete(source)
      source.disconnect()
    }
    voices.add(source)
    source.start()
  }
  return { unlock, update, play }
}
