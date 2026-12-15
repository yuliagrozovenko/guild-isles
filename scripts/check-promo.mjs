import { execFileSync } from 'node:child_process'
import { readFile, stat } from 'node:fs/promises'
import assert from 'node:assert/strict'

const card = JSON.parse(await readFile('promo/ru.json', 'utf8'))
for (const [field, min, max] of [
  ['name', 1, 50],
  ['short', 1, 70],
  ['seo', 50, 160],
  ['about', 100, 1000],
  ['how', 100, 1000],
  ['keywords', 1, 100],
]) {
  const length = card[field].length
  assert.ok(length >= min && length <= max, field)
  console.log(field, length)
}
assert.match(card.short, /^[А-ЯЁ]/u)
assert.ok(Array.isArray(card.tags) && card.tags.length <= 20 && new Set(card.tags).size === card.tags.length)
assert.ok(card.tags.every((tag) => typeof tag === 'string' && tag.trim().length > 0))
const draft = await readFile('docs/PUBLISHING.md', 'utf8')
for (const field of ['name', 'short', 'seo', 'about', 'how', 'keywords'])
  assert.ok(draft.includes(card[field]), field)
for (const [file, w, h] of [
  ['icon.png', 512, 512],
  ['cover.png', 800, 470],
  ['banner.jpg', 1560, 520],
  ['gameplay.jpg', 1280, 720],
  ['trial.jpg', 1280, 720],
  ['mobile.jpg', 810, 1440],
  ['mobile-trial.jpg', 810, 1440],
  ['logbook.jpg', 1280, 720],
  ['gameplay.mp4', 1280, 720],
]) {
  const path = 'promo/' + file
  const { streams, format } = JSON.parse(
    execFileSync('ffprobe', ['-v', 'error', '-of', 'json', '-show_streams', '-show_format', path], {
      encoding: 'utf8',
    })
  )
  const video = streams.find((s) => s.codec_type === 'video')
  assert.deepEqual([video.width, video.height], [w, h], file)
  if (file.endsWith('.png')) assert.equal(video.pix_fmt, 'rgb24')
  if (file.endsWith('.jpg')) assert.equal(video.codec_name, 'mjpeg')
  if (file.endsWith('.mp4')) {
    assert.equal(video.codec_name, 'h264')
    assert.equal(video.pix_fmt, 'yuv420p')
    assert.ok(streams.some((s) => s.codec_name === 'aac'))
    assert.ok(format.duration > 0 && format.duration <= 28)
    assert.ok((await stat(path)).size <= 100000000)
  }
  console.log(file, w, h, video.codec_name)
}
