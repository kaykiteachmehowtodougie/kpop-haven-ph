import assert from 'node:assert/strict'
import { cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import hosting from '../vercel.json' with { type: 'json' }

const root = fileURLToPath(new URL('../', import.meta.url))
const build = resolve(root, hosting.outputDirectory)
const html = await readFile(join(build, 'index.html'), 'utf8')
assert.match(html, /aria-label="Application preview"/, 'Run the Vercel preview build before staging.')

const [rewrite] = hosting.rewrites
const [headerRule] = hosting.headers
assert.deepEqual(hosting.rewrites, [{ source: '/(.*)', destination: '/index.html' }])
assert.equal(hosting.headers.length, 1)
assert.equal(headerRule.source, rewrite.source)
const headers = Object.fromEntries(headerRule.headers.map(({ key, value }) => [key, value]))
assert.match(headers['Content-Security-Policy'], /connect-src 'none'/)

const directory = await mkdtemp(join(tmpdir(), 'kph-vercel-upload-'))
const output = join(directory, '.vercel', 'output')
await mkdir(output, { recursive: true })
await cp(build, join(output, 'static'), { recursive: true })
await writeFile(join(output, 'config.json'), JSON.stringify({
  version: 3,
  routes: [
    { src: '/.*', headers, continue: true },
    { handle: 'filesystem' },
    { src: '/.*', methods: ['GET', 'HEAD'], dest: rewrite.destination },
  ],
}, null, 2) + '\n')

console.log(directory)
