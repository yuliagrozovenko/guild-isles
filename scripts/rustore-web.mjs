import { build } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { resolve } from 'node:path'
import { readFileSync, appendFileSync } from 'node:fs'
import assert from 'node:assert/strict'

// При сборке Android подключаем локальную платформу вместо веб-касс, SDK и профилей.
// Обычные Vite-сборки не зависят от Android и не читают эти разрешения импорта.
for (const mode of ['rustore', 'rustore-demo']) {
  const outDir = 'dist/' + mode
  await build({
    mode,
    build: { outDir, emptyOutDir: true },
    plugins: [
      {
        name: 'local-android',
        enforce: 'pre',
        resolveId(source, importer) {
          if (
            importer?.replaceAll('\\', '/').endsWith('/src/session.js') &&
            ['./platform.js', './boutique.js'].includes(source)
          )
            return resolve('src/rustore.js')
        },
        transformIndexHtml: {
          order: 'pre',
          handler(html) {
            return html.replace(
              '<head>',
              `<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'">`
            )
          },
        },
      },
      viteSingleFile(),
    ],
  })
  const html = readFileSync(outDir + '/index.html', 'utf8')
  assert.match(html, /guildAndroid/)
  assert.doesNotMatch(
    html,
    /VKWebAppInit|YaGames|api\/orders|receipt-mail|<script[^>]+src=|<link[^>]+stylesheet/
  )
  assert.equal(html.includes('Применить в демо'), mode === 'rustore-demo')
}
const licenses = ['nunito', 'vollkorn']
  .map((font) => readFileSync('node_modules/@fontsource/' + font + '/LICENSE', 'utf8'))
  .join('\n\n')
for (const mode of ['rustore', 'rustore-demo'])
  appendFileSync('dist/' + mode + '/index.html', '\n<!--\n' + licenses.replaceAll('--', '- -') + '\n-->')
