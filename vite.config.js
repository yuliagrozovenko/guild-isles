import { defineConfig, loadEnv } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'
export default defineConfig(({ mode }) => ({
  base: './',
  server: { allowedHosts: [loadEnv(mode, process.cwd(), 'GAME_').GAME_HOST].filter(Boolean) },
  plugins: [
    ...(mode === 'offline' ? [viteSingleFile()] : []),
    {
      name: 'yandex-sdk',
      transformIndexHtml(html) {
        if (mode === 'production' || mode === 'site') {
          html = html.replace('<head>', '<head>\n    <meta name="format-detection" content="telephone=no" />')
        }
        if (mode === 'production') {
          const preview = `
    <meta property="og:title" content="Острова гильдий" />
    <meta property="og:type" content="website" />
    <meta property="og:locale" content="ru_RU" />
    <meta property="og:description" content="Выберите первую цель для флота. Проложите курс между рифами и зажгите маяки раньше соперника." />
    <meta name="description" content="Выберите первую цель для флота. Проложите курс между рифами и зажгите маяки раньше соперника." />`
          html = html.replace('</head>', preview + '\n  </head>')
        }
        return html
          .replace('<!-- platform -->', mode.startsWith('yandex') ? '<script src="/sdk.js"></script>' : '')
          .replace(
            '<link rel="icon" href="data:," />',
            mode === 'site'
              ? '<meta name="referrer" content="no-referrer"><meta name="description" content="Пошаговая морская стратегия. Пройдите 500 островных карт или зажгите два маяка за шесть ходов."><meta property="og:title" content="Острова гильдий"><meta property="og:type" content="website"><meta property="og:locale" content="ru_RU"><meta property="og:description" content="Ведите флот через рифы и перехватите путь к маякам!"><meta property="og:image" content="./social.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="Остров с маяком на бирюзовой воде"><link rel="icon" sizes="32x32" href="./favicon.png"><link rel="apple-touch-icon" href="./icon.png">'
              : '<link rel="icon" href="data:," />'
          )
      },
    },
  ],
  build: { chunkSizeWarningLimit: 700, target: 'es2022' },
}))
