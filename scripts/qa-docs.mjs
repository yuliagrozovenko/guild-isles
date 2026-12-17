import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
const files = [
  'README.md',
  'AGENTS.md',
  ...(await readdir('docs', { recursive: true }))
    .filter((f) => f.endsWith('.md'))
    .map((f) => path.join('docs', f)),
]
let links = 0
for (const file of files) {
  const body = await readFile(file, 'utf8')
  for (const m of body.matchAll(/\[[^\]]+\]\(([^ )]+)\)/g)) {
    const target = m[1].split('#')[0]
    if (!target || target.startsWith('/') || /^[a-z]+:/i.test(target)) continue
    const dest = path.resolve(path.dirname(file), decodeURIComponent(target))
    assert.ok(dest.startsWith(process.cwd() + path.sep), file + ': ' + target)
    const s = await stat(dest)
    assert.ok(s.isDirectory() || s.size > 0, file + ': ' + target)
    links++
  }
}
console.log(JSON.stringify({ docs: files.length, localTargets: links }))
