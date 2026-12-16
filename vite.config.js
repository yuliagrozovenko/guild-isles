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
        return html
          .replace('<!-- platform -->', mode.startsWith('yandex') ? '<script src="/sdk.js"></script>' : '')
          .replace(
            '<link rel="icon" href="data:," />',
            mode === 'site'
              ? '<meta name="referrer" content="no-referrer"><meta name="description" content="Пошаговая морская стратегия. Пройдите 500 островных карт или зажгите два маяка за шесть ходов."><meta property="og:title" content="Острова гильдий"><meta property="og:image" content="./cover.png"><link rel="icon" href="./icon.png">'
              : '<link rel="icon" href="data:," />'
          )
      },
    },
  ],
  build: { chunkSizeWarningLimit: 700, target: 'es2022' },
}))
