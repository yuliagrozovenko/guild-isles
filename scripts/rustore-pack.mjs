import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { zipSync, unzipSync } from 'fflate'
import { launchBrowser } from './browser.mjs'

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const sha = (data) => createHash('sha256').update(data).digest('hex')
const card = JSON.parse(await readFile('promo/rustore/listing.ru.json', 'utf8'))
assert.ok(
  card.name.length > 0 &&
    card.name.length <= 30 &&
    card.short.length > 0 &&
    card.short.length <= 80 &&
    card.description.length > 0 &&
    card.description.length <= 4000
)
assert.equal(card.name, 'Острова гильдий')
assert.deepEqual(
  [card.offline, card.ads, card.requiresSignIn, card.inAppPurchases],
  [true, false, false, false]
)
assert.deepEqual(card.screenshots, ['01-harbour.jpg', '02-beacons.jpg', '03-expedition.jpg'])
const files = {}
const add = async (path, key = path) => (files[key] = await readFile(path))
for (const name of ['debug', 'demo']) {
  const apk = await add('dist/android/guild-isles-' + name + '.apk', 'test/guild-isles-' + name + '.apk')
  const entries = unzipSync(apk)
  assert.ok(entries['classes.dex'] && entries['AndroidManifest.xml'])
  assert.deepEqual(
    Object.keys(entries).filter((k) => k.startsWith('assets/')),
    ['assets/index.html']
  )
  const payload = await readFile(
    name === 'debug' ? 'dist/rustore/index.html' : 'dist/rustore-demo/index.html'
  )
  assert.ok(payload.equals(entries['assets/index.html']))
  assert.match(payload.toString(), /SIL OPEN FONT LICENSE/i)
}
const icon = await add('promo/icon.png', 'listing/icon.png')
assert.equal(icon.readUInt32BE(16), 512)
assert.equal(icon.readUInt32BE(20), 512)
assert.equal(icon[25], 2, 'Opaque RGB launcher')
assert.ok(icon.length <= 3e6)
await add('promo/rustore/listing.ru.json', 'listing/listing.ru.json')
await add('promo/rustore/START.md', 'START.md')
await add('docs/RUSTORE.md', 'RUSTORE.md')
const browser = await launchBrowser()
try {
  const page = await browser.newPage()
  const hashes = new Set()
  for (const name of card.screenshots) {
    const image = await add('promo/rustore/' + name, 'listing/' + name)
    hashes.add(sha(image))
    for (const picture of [image, await readFile('dist/android/screens/' + name)]) {
      assert.ok(picture.length <= 3e6)
      const dimensions = await page.evaluate(async (data) => {
        const img = new Image()
        img.src = 'data:image/jpeg;base64,' + data
        await img.decode()
        return [img.naturalWidth, img.naturalHeight]
      }, picture.toString('base64'))
      assert.deepEqual(dimensions, [1080, 1920])
    }
  }
  assert.equal(hashes.size, 3)
} finally {
  await browser.close()
}
files['SOURCE.txt'] = Buffer.from(
  'Guild Isles · local QA only · not for publication\n' +
    'Commit: ' +
    git('rev-parse', 'HEAD') +
    '\nTree: ' +
    git('rev-parse', 'HEAD^{tree}') +
    '\n' +
    'Working tree: ' +
    (git('status', '--porcelain') ? 'development, not clean' : 'clean') +
    '\n'
)
files['SHA256SUMS.txt'] = Buffer.from(
  Object.entries(files)
    .map(([name, data]) => sha(data) + '  ' + name + '\n')
    .join('')
)
const zip = zipSync(files, { level: 0 })
const result = unzipSync(zip)
for (const [key, data] of Object.entries(files)) assert.ok(data.equals(result[key]))
const name = 'dist/android/GuildIsles-RuStore-local.zip'
await writeFile(name, zip)
await writeFile(name + '.sha256', sha(zip) + '  GuildIsles-RuStore-local.zip\n')
console.log(sha(zip), name, zip.length, 'bytes · all verified:', Object.keys(result).length)
