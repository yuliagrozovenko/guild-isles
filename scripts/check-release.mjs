import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { unzipSync } from 'fflate'
const manifest = await readFile('release/SHA256SUMS.txt', 'utf8')
const expected = new Set([
  'web.zip',
  'vk.zip',
  'vk-paid.zip',
  'ok.zip',
  'ok-paid.zip',
  'backend.zip',
  'site.zip',
  'yandex.zip',
  'yandex-ads.zip',
  'yandex-restore.zip',
  'GuildIsles.html',
])
for (const line of manifest.trim().split(/\r?\n/)) {
  const [hash, name] = line.split('  ')
  assert.ok(expected.delete(name), 'Unexpected or duplicate entry ' + name)
  const bytes = await readFile('release/' + name)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), hash, name)
  if (name.endsWith('.html')) {
    const html = bytes.toString('utf8')
    assert.ok(!html.includes('/sdk.js'), name + ': SDK')
    checkPlatform(name, html, html)
    continue
  }
  const files = unzipSync(bytes)
  if (name === 'backend.zip') {
    assert.deepEqual(Object.keys(files).sort(), [
      'docs/DEPLOY.md',
      'package.json',
      'server/http.js',
      'server/identity.js',
      'server/index.js',
      'server/orders.js',
      'server/reconcile.js',
      'server/service.js',
      'server/shop.js',
      'server/web.js',
      'src/campaign.js',
      'src/product.js',
    ])
    for (const [path, bytes] of Object.entries(files))
      if (path !== 'package.json') assert.deepEqual(Buffer.from(bytes), await readFile(path), path)
    continue
  }
  if (name === 'site.zip') {
    const html = Buffer.from(files['index.html']).toString('utf8')
    for (const file of ['social.png', 'favicon.png', 'icon.png']) {
      assert.ok(html.includes('./' + file))
      assert.ok(files[file]?.length)
    }
  }
  if (name.startsWith('yandex')) {
    const paths = Object.keys(files)
    assert.equal(paths.filter((p) => p.toLowerCase() === 'index.html').length, 1, name)
    assert.ok(
      paths.every((path) => !/[А-Яа-яЁё\s]/u.test(path)),
      name
    )
    assert.ok(Object.values(files).reduce((sum, entry) => sum + entry.byteLength, 0) <= 100000000, name)
  }
  for (const path of ['index.html', 'licenses.txt']) assert.ok(files[path]?.length, name + ' / ' + path)
  assert.equal(
    Buffer.from(files['index.html']).toString('utf8').includes('/sdk.js'),
    name.startsWith('yandex'),
    name
  )
  const scripts = Object.entries(files)
    .filter(([path]) => path.endsWith('.js') || path.endsWith('.html'))
    .map(([, content]) => Buffer.from(content).toString('utf8'))
    .join('\n')
  checkPlatform(name, scripts, Buffer.from(files['licenses.txt']).toString('utf8'))
  for (const path of Object.keys(files)) {
    assert.ok(
      !/(^|\/)(?:\.env[^/]*|\.git|server|node_modules)(?:\/|$)|\.(?:p12|pfx|jks|keystore|dpapi|key|pem|sqlite|db|map)(?:$|-)/i.test(
        path
      ),
      'Unexpected file in ' + name + ': ' + path
    )
  }
}
// Проверяем и отложенные модули: лишний SDK или чужая платёжная форма не должны попасть в архив.
function checkPlatform(name, script, notice) {
  const hasBridge = name.startsWith('vk') || name.startsWith('ok')
  assert.equal(script.includes('YaGames'), name.startsWith('yandex'), name + ': YaGames')
  assert.equal(
    script.includes('getPayments'),
    ['yandex.zip', 'yandex-restore.zip'].includes(name),
    name + ': Yandex payments'
  )
  if (name.startsWith('yandex')) {
    assert.equal(script.includes('.purchase('), name === 'yandex.zip', name + ': purchase')
    assert.equal(script.includes('getCatalog'), name === 'yandex.zip', name + ': store')
    assert.equal(script.includes('consumePurchase'), name !== 'yandex-ads.zip', name + ': restore')
  }
  assert.equal(script.includes('auth.robokassa.ru'), name === 'site.zip', name + ': Robokassa')
  assert.equal(script.includes('web-session'), name === 'site.zip', name + ': site profile')
  assert.equal(
    script.includes('/api/game/'),
    name === 'site.zip' || name === 'vk-paid.zip' || name.startsWith('ok'),
    name + ': game API'
  )
  if (!hasBridge) assert.ok(!script.includes('VKWebAppShowOrderBox'), name + ': VK order box')
  assert.equal(script.includes('vk-connect'), hasBridge, name + ': VK Bridge')
  for (const dependency of ['@vkontakte/vk-bridge', '@swc/helpers']) {
    assert.equal(notice.includes(dependency), hasBridge, name + ': ' + dependency)
  }
}
assert.deepEqual([...expected], [])
console.log('Release hashes, structure and SDK modes OK')
