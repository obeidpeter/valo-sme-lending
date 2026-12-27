// Joins the modules of an edition into one script, in import order, with no dependencies.
// The local server calls script() and styles() when it starts, so nothing here may need an install.
// Building Valo-Demo.html also removes spaces and comments with esbuild, a development tool: run npm ci first.
//
// Supported syntax: named imports from relative .mjs files, and `export const|let|function|async function`
// declarations with one name each. Imports, exports and comments are found by line, so no line inside a
// template string may start with import, export, // or /*. ESLint checks all of this (eslint.config.mjs).
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const read = name => readFileSync(join(root, name), 'utf8')
const b64 = name => readFileSync(join(root, name)).toString('base64')

// Comment lines, comment blocks, line indents and empty lines go. Indents inside template strings go with them,
// so the pages carry no leading spaces in either edition. A comment that shares its last line with code stays:
// the pattern stops at the first */ and matches only if the line ends there.
export const slim = code =>
  code
    .replace(/^[ \t]*\/\*(?:[^*]|\*(?!\/))*\*\/[ \t]*$/gm, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/^[ \t]+/gm, '')
    .replace(/\n{2,}/g, '\n')
    .trim()

const id = file => '$' + file.replace(/\W+/g, '_')

// Each module becomes `const $path=(()=>{ … return {its exports} })();`, after the modules it imports.
export function script(entry) {
  const done = new Map()
  const out = []
  function add(file) {
    if (done.has(file)) {
      if (!done.get(file)) throw Error('Import cycle at ' + file)
      return id(file)
    }
    done.set(file, '')
    const from = path => relative(root, join(root, dirname(file), path))
    const names = []
    let code = read(file)
      .replace(
        /^import\s*\{([^}]*)\}\s*from\s*['"](\.[^'"]+)['"][ \t]*;?/gm,
        (_, list, path) => `const {${list.replace(/\s+as\s+/g, ':')}}=${add(from(path))};`,
      )
      .replace(/^import\s*['"](\.[^'"]+)['"][ \t]*;?/gm, (_, path) => {
        add(from(path))
        return ''
      })
    if (/^import\s/m.test(code)) throw Error('Unsupported import in ' + file)
    code = code.replace(
      /^export\s+(const|let|function|async function)\s+([\w$]+)/gm,
      (_, kind, name) => {
        names.push(name)
        return kind + ' ' + name
      },
    )
    if (/^export\s/m.test(code)) throw Error('Unsupported export in ' + file)
    out.push(`const ${id(file)}=(()=>{\n${slim(code)}\nreturn {${names.join(',')}}\n})();`)
    done.set(file, 'done')
    return id(file)
  }
  add(entry)
  return out.join('\n')
}

const work = [
  'owner',
  'lender',
  'treasury',
  'operations',
  'library',
  'replay',
  'triage',
  'facilities',
  'routes',
  'decisions',
]
const sheets = {
  demo: ['base', 'landing', 'access', ...work, 'tour'],
  local: ['base', 'access', ...work],
}

export function styles(edition, inline = false) {
  const css = sheets[edition]
    .map(n => (existsSync(join(root, 'ui', n + '.css')) ? read('ui/' + n + '.css') : ''))
    .join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s+/gm, '')
    .replace(/\n+/g, '\n')
  if (!inline) return css
  return css.replace(
    /url\((assets\/[\w-]+\.woff2)\)/g,
    (_, f) => `url(data:font/woff2;base64,${b64(f)})`,
  )
}

// Saved results shown by the evidence screens. The block list stays in the separate lab.
export function data(name) {
  if (name === 'lab') {
    const { blocks, ...lab } = JSON.parse(read('ethereum/evidence.json'))
    return lab
  }
  const file = { triage: 'analytics/results.json', holdout: 'analytics/evaluation.json' }[name]
  return file && existsSync(join(root, file)) ? JSON.parse(read(file)) : null
}

// The browsers the demo is written for. docs/Development.md says how this floor was chosen.
const browsers = ['chrome105', 'edge105', 'firefox121', 'safari15.4', 'ios15.4']

// Spaces and comments go. Names stay, so an error report still points at readable code.
async function minifier() {
  let esbuild
  try {
    esbuild = await import('esbuild')
  } catch {
    throw Error('Building the demo needs esbuild, a development tool. Run npm ci first.')
  }
  const run = (text, options) =>
    esbuild.transformSync(text, { charset: 'utf8', legalComments: 'none', ...options }).code.trim()
  return {
    js: code => run(code, { minifyWhitespace: true, minifySyntax: true }),
    css: code => run(code, { loader: 'css', minify: true, target: browsers }),
  }
}

// What the scripts need from a browser, which Safari 15.4, Chrome and Edge 105 and Firefox 121 all have.
// A browser without one of these would start and then fail at some later press, so the script does not start.
const needs =
  "Object.hasOwn&&[].findLast&&globalThis.structuredClone&&globalThis.HTMLDialogElement&&CSS.supports('selector(:has(a))')"
// Wraps an edition's script. VALO_STARTED tells the check below that the script ran to its end.
export const wrap = code =>
  `(()=>{\nif(!(${needs}))return\n${code}\nglobalThis.VALO_STARTED=1\n})()`
// Runs after the script and shows the message that the page keeps for a browser that could not run it.
// Any browser must be able to read this line, however old, so it uses the oldest JavaScript.
export const startCheck =
  "if(!window.VALO_STARTED){document.documentElement.className='';document.getElementById('old').removeAttribute('hidden')}"

// Text that would end or confuse an inline script element.
const inlineSafe = code => {
  if (/<!--|<script/i.test(code)) throw Error('The demo script must not contain <!-- or <script')
  return code.replace(/<\/script/gi, '<\\/script')
}

export async function demo() {
  const min = await minifier()
  const { landing } = await import(pathToFileURL(join(root, 'ui/landing.mjs')).href)
  // The landing page carries its own pictures. Scripts read them from there, so nothing is embedded twice.
  const embed = html =>
    html.replace(
      /srcset="(assets\/[\w-]+\.avif)"/g,
      (_, f) => `srcset="data:image/avif;base64,${b64(f)}"`,
    )
  const safe = x => JSON.stringify(x).replaceAll('<', '\\u003c')
  const art = `globalThis.VALO_ART={podium:'data:image/avif;base64,${b64('assets/podium.avif')}'};`
  const saved = { lab: data('lab'), triage: data('triage'), holdout: data('holdout') }
  const code = `${art}\nglobalThis.VALO_DATA=${safe(saved)};\n${inlineSafe(min.js(script('ui/demo.mjs')))}`
  const boot =
    "if(location.hash.startsWith('#/')&&location.hash.length>2)document.documentElement.classList.add('booting')"
  return read('ui/page.html')
    .replace(
      '<!--styles-->',
      () => `<style>${min.css(styles('demo', true))}</style>\n<script>${boot}</script>`,
    )
    .replace('<!--first-->', () => embed(landing()))
    .replace(
      '<!--script-->',
      () => `<script>${wrap(code)}</script>\n<script>${startCheck}</script>`,
    )
}

export const local = () =>
  read('ui/page.html')
    .replace(
      '<title>Valo · Will the next stock order pay off?</title>',
      '<title>Valo · Local edition</title>',
    )
    .replace('<!--styles-->', '<link rel="stylesheet" href="/style.css">')
    .replace('<!--first-->', '')
    .replace('<!--script-->', '<script src="/app.js"></script>\n<script src="/check.js"></script>')

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  writeFileSync(process.argv[2] || join(root, 'Valo-Demo.html'), await demo())
