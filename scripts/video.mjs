import { mkdtemp, writeFile, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { launchBrowser } from './browser.mjs'
import { openGame, trial } from './capture.mjs'
import { seaTrack, SAMPLE_RATE } from '../src/sound.js'
import { TRIAL_SCORE } from '../src/sea-score.js'

const portrait = process.argv.includes('--portrait')
const fps = 24,
  frames = 366
const taps = new Map([
  [18, 2],
  [60, 2],
  [75, 4],
  [117, 0],
  [132, 2],
  [174, 2],
  [189, 4],
  [231, 4],
  [246, 5],
])
const folder = await mkdtemp(join(tmpdir(), 'guild-clip-'))
const browser = await launchBrowser()
try {
  const page = await openGame(browser, 1, portrait, true)
  await trial(page)
  await page.evaluate(() => {
    window.clipStarts = new WeakMap()
  })
  for (let frame = 0; frame < frames; frame++) {
    if (taps.has(frame)) await page.tap('#i' + taps.get(frame))
    if (frame === 286) {
      assert.equal(await page.textContent('#modal-title'), 'Оба маяка горят!')
      await page.tap('[data-act=log]')
    }
    if (frame === 314) await page.keyboard.press('ArrowLeft')
    if (frame === 338) await page.keyboard.press('ArrowRight')
    // Скорость снимка не зависит от скорости диска. Устанавливаем время
    // реальных анимаций Web Animations, не меняя состояния карты и ходов.
    await page.evaluate(
      ({ frame, fps }) => {
        for (const a of document.getAnimations()) {
          if (!window.clipStarts.has(a)) {
            if (a.playState !== 'running') continue
            a.pause()
            window.clipStarts.set(a, frame)
          }
          const ms = ((frame - window.clipStarts.get(a)) * 1000) / fps
          if (ms >= a.effect.getComputedTiming().endTime) {
            if (a.playState !== 'finished') a.finish()
          } else a.currentTime = ms
        }
      },
      { frame, fps }
    )
    await page.screenshot({ path: join(folder, frame + '.jpg'), quality: 95 })
    if (frame % 60 === 0) console.log(frame + '/' + frames)
  }
  assert.equal(await page.locator('.log-nav input').inputValue(), '13')
  await mkdir('promo', { recursive: true })
  const music = join(folder, 'music.raw')
  await writeFile(music, Buffer.from(seaTrack(TRIAL_SCORE).buffer))
  // Подложка проморолика — авторская тема испытания без звуков касаний.
  execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-y',
    '-framerate',
    String(fps),
    '-i',
    join(folder, '%d.jpg'),
    '-f',
    'f32le',
    '-ar',
    String(SAMPLE_RATE),
    '-ac',
    '1',
    '-i',
    music,
    '-t',
    String(frames / fps),
    '-c:v',
    'libx264',
    '-threads',
    '3',
    '-vf',
    portrait
      ? 'scale=720:1280:in_range=full:out_range=tv,format=yuv420p'
      : 'scale=in_range=full:out_range=tv,format=yuv420p',
    '-color_range',
    'tv',
    '-pix_fmt',
    'yuv420p',
    '-preset',
    'medium',
    '-crf',
    '19',
    '-af',
    'volume=3,afade=t=out:st=' + (frames / fps - 0.8) + ':d=0.8',
    '-ar',
    '48000',
    '-c:a',
    'aac',
    '-b:a',
    '96k',
    '-movflags',
    '+faststart',
    portrait ? 'promo/portrait.mp4' : 'promo/gameplay.mp4',
  ])
  console.log('OK', frames / fps, 'с')
} finally {
  await browser.close()
  await rm(folder, { recursive: true, force: true })
}
