// node build.mjs   bundles the scene into one classic script, Valo-Tour.js, in the folder above.
import { build } from 'esbuild'
import { readFileSync as read, writeFileSync as write } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
const here = dirname(fileURLToPath(import.meta.url))
const out = process.env.OUT || join(here, '../Valo-Tour.js')
const three = JSON.parse(read(join(here, 'node_modules/three/package.json'), 'utf8'))
const licence = read(join(here, 'node_modules/three/LICENSE'), 'utf8').trim()
const notice =
  `three.js ${three.version}\n${three.license}\nSource: ` +
  `https://registry.npmjs.org/three/-/three-${three.version}.tgz\n\n${licence}`
const banner =
  `/*! Valo order tour. One offline script: it loads nothing else and sends nothing. Source: ` +
  `tour/ in the Valo repository.\n\nIncludes ${notice}\n*/`
// Shaders need no line indents or notes once they are bundled.
const slim = {
  name: 'slim',
  setup(b) {
    b.onLoad({ filter: /src[\\/]shaders\.mjs$/ }, a => ({
      loader: 'js',
      contents: read(a.path, 'utf8').replace(/`[^`]*`/g, s =>
        s
          .replace(/^\s*\/\/.*$/gm, '')
          .replace(/\n\s+/g, '\n')
          .replace(/\n{2,}/g, '\n'),
      ),
    }))
  },
}
const r = await build({
  entryPoints: [join(here, 'src/index.mjs')],
  bundle: true,
  write: false,
  minify: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2020',
  legalComments: 'none',
  charset: 'utf8',
  loader: { '.webp': 'dataurl' },
  plugins: [slim],
  banner: { js: banner },
  metafile: true,
})
const code = r.outputFiles[0].text
write(out, code)
write(join(here, 'THIRD-PARTY.txt'), notice + '\n')
console.log(out, Buffer.byteLength(code), 'bytes,', gzipSync(code, { level: 9 }).length, 'gzip')
