import { build } from 'vite'
import { zipSync } from 'fflate'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'

const files = []
async function record(name, bytes) {
  files.push(createHash('sha256').update(bytes).digest('hex') + '  ' + name)
  await writeFile('release/' + name, bytes)
}
const licenses = await Promise.all(
  ['@fontsource/nunito', '@fontsource/vollkorn', '@vkontakte/vk-bridge', '@swc/helpers'].map(
    async (name) => name + '\n' + (await readFile('node_modules/' + name + '/LICENSE', 'utf8'))
  )
)
await mkdir('release', { recursive: true })
for (const mode of [
  'production',
  'yandex',
  'yandex-ads',
  'yandex-restore',
  'vk',
  'vk-paid',
  'ok',
  'ok-paid',
  'site',
  'offline',
]) {
  const dir = 'dist/' + (mode === 'production' ? 'web' : mode)
  await build({ mode, build: { outDir: dir, emptyOutDir: true }, logLevel: 'warn' })
  const notice = licenses
    .slice(0, mode.startsWith('vk') || mode.startsWith('ok') ? licenses.length : licenses.length - 2)
    .join('\n\n')
  if (mode === 'offline') {
    const html = await readFile(dir + '/index.html', 'utf8')
    await record('GuildIsles.html', Buffer.from(html + '\n<!--\n' + notice.replaceAll('--', '- -') + '\n-->'))
    continue
  }
  if (mode === 'site')
    for (const [name, asset] of [
      ['icon.png', 'icon.png'],
      ['cover.png', 'cover.png'],
      ['social.png', 'social.png'],
      ['favicon.png', 'vk/favicon-32.png'],
    ])
      await writeFile(dir + '/' + name, await readFile('promo/' + asset))
  await writeFile(dir + '/licenses.txt', notice)
  const data = {}
  // Directory order can differ by platform, especially with mixed-case Vite hashes.
  const keys = (await readdir(dir, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) =>
      resolve(entry.parentPath, entry.name)
        .slice(resolve(dir).length + 1)
        .replaceAll('\\', '/')
    )
    .sort((a, b) => Number(a.includes('/')) - Number(b.includes('/')) || (a < b ? -1 : a > b ? 1 : 0))
  for (const key of keys) data[key] = await readFile(resolve(dir, key))
  await record(
    (mode === 'production' ? 'web' : mode) + '.zip',
    zipSync(data, { level: 8, mtime: new Date(2026, 0, 1) })
  )
}
// Только явно перечисленные файлы сервера. Не распространять в публичном каталоге.
const backend = {}
for (const path of [
  'server/index.js',
  'server/http.js',
  'server/reconcile.js',
  'server/service.js',
  'server/identity.js',
  'server/shop.js',
  'server/web.js',
  'server/orders.js',
  'src/campaign.js',
  'src/product.js',
  'docs/DEPLOY.md',
]) {
  backend[path] = await readFile(path)
}
backend['package.json'] = Buffer.from(
  JSON.stringify({
    name: 'guild-isles-server',
    private: true,
    type: 'module',
    engines: { node: '>=24' },
    scripts: { start: 'node --env-file-if-exists=.env.orders server/index.js' },
  })
)
await record('backend.zip', zipSync(backend, { level: 8, mtime: new Date(2026, 0, 1) }))
await writeFile('release/SHA256SUMS.txt', files.join('\n') + '\n')
console.log(files.join('\n'))
