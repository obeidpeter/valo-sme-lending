// Joins the modules of an edition into one script, in import order, with no dependencies.
// The local server calls script() and styles() when it starts, so nothing here may need an install.
// Building Valo-Demo.html also removes spaces and comments with esbuild, a development tool: run npm ci first.
//
// Supported syntax: named imports and `import * as name` from relative .mjs files, above the other code, and
// `export const|function|async function` declarations with one name each. Comments go first. Imports and exports
// are then found by line, so no line of a string may start with import, export, // or /*, and a comment of more
// than one line needs its lines to itself. ESLint checks each of these (eslint.config.mjs), and bundle.test.mjs
// compares the names found here with the names each module really exports.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join, posix } from 'node:path'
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

// An exported variable is not supported: the importing module would keep the value it had when the script started.
const exportLine = /^export\s+(const|function|async function)\s+([\w$]+)/gm
// A comment may follow a name in an import list.
const bare = list => list.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')

// Each module becomes `const $path=(()=>{ … return {its exports} })();`, after the modules it imports.
// given names modules that another script already holds: file → the expression that stands for its exports.
// Those are not joined in again, so both scripts share one copy.
// source reads a module by its path. Only the tests replace it.
export function script(entry, given = {}, joined = [], source = read) {
  const done = new Map()
  const out = []
  const ids = new Map()
  // A module is read without its comments, so an import or export line that a comment holds is never taken for code.
  const texts = new Map()
  const text = file => {
    if (!texts.has(file)) texts.set(file, slim(source(file)))
    return texts.get(file)
  }
  // A name that the other module does not export would be undefined in the page, and fail only when used.
  function known(file, list, target) {
    const has = [...text(target).matchAll(exportLine)].map(m => m[2])
    for (const part of list.split(',')) {
      const name = part.trim().split(/\s+as\s+/)[0]
      if (name && !has.includes(name))
        throw Error(`${file} imports ${name}, which ${target} does not export`)
    }
  }
  function add(file) {
    if (Object.hasOwn(given, file)) return given[file]
    if (done.has(file)) {
      if (!done.get(file)) throw Error('Import cycle at ' + file)
      return id(file)
    }
    done.set(file, '')
    const twin = ids.get(id(file))
    if (twin) throw Error(`${file} and ${twin} would share one name in the script. Rename one.`)
    ids.set(id(file), file)
    // A module is named by its path from this folder, with forward slashes on every system.
    const from = path => posix.join(posix.dirname(file), path)
    const names = []
    let code = text(file)
      .replace(/^import\s*\{([^}]*)\}\s*from\s*['"](\.[^'"]+)['"][ \t]*;?/gm, (_, all, path) => {
        const list = bare(all)
        known(file, list, from(path))
        return `const {${list.replace(/\s+as\s+/g, ':')}}=${add(from(path))};`
      })
      .replace(
        /^import\s*\*\s*as\s+([\w$]+)\s*from\s*['"](\.[^'"]+)['"][ \t]*;?/gm,
        (_, name, path) => `const ${name}=${add(from(path))};`,
      )
      .replace(/^import\s*['"](\.[^'"]+)['"][ \t]*;?/gm, (_, path) => {
        add(from(path))
        return ''
      })
    if (/^import\s/m.test(code)) throw Error('Unsupported import in ' + file)
    code = code.replace(exportLine, (_, kind, name) => {
      names.push(name)
      return kind + ' ' + name
    })
    if (/^export\s/m.test(code)) throw Error('Unsupported export in ' + file)
    out.push(`const ${id(file)}=(()=>{\n${slim(code)}\nreturn {${names.join(',')}}\n})();`)
    joined.push(file)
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
  pilot: ['base', 'access', 'pilot', 'credit', 'funding', 'servicing', 'lender-desk'],
}

// Keep the viewport fallback for older browsers. In newer ones the actual
// card width in em also responds to enlarged text and split-column layouts.
function sheet(name) {
  if (!existsSync(join(root, 'ui', name + '.css'))) return ''
  const source = read('ui/' + name + '.css')
  if (name !== 'base') return source
  const rows = read('ui/stacked-table.css')
  return source + `\n@media (max-width: 639px) {${rows}}\n@container (max-width: 36em) {${rows}}`
}

export function styles(edition, inline = false) {
  const css = sheets[edition]
    .map(sheet)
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

// The demo is two files. Valo-Demo.html is the page. Valo-Evidence.js holds the evidence and research pages with
// their saved results, and the page reads it when one of them is first opened, so the first view stays small.
// The second file uses these modules of the first instead of bringing its own copies. The page hands them over
// under the names used here: make({ engine, app, kit }) in ui/demo.mjs. bundle.test.mjs checks that the two agree.
export const held = {
  'engine.mjs': 'given.engine',
  'ui/app.mjs': 'given.app',
  'ui/kit.mjs': 'given.kit',
}
let pieces
const build = () =>
  (pieces ??= (async () => {
    const min = await minifier()
    const first = []
    const second = []
    const main = inlineSafe(min.js(script('ui/demo.mjs', {}, first)))
    const pages = script('ui/evidence.mjs', held, second)
    const twice = second.filter(f => first.includes(f))
    if (twice.length)
      throw Error(
        `Both demo files would hold their own copy of ${twice.join(', ')}. ` +
          'Give it to the second file instead: docs/Development.md lists the three places to change.',
      )
    const saved = { lab: data('lab'), triage: data('triage'), holdout: data('holdout') }
    const extra = min.js(
      `globalThis.VALO_DATA=${JSON.stringify(saved)};\nglobalThis.ValoEvidence=given=>{\n${pages}\nreturn ${id('ui/evidence.mjs')}\n};`,
    )
    // Both files carry this stamp. The page refuses a second file from another build instead of failing inside it.
    const pair = createHash('sha256').update(main).update(extra).digest('hex').slice(0, 12)
    return { min, main, extra, pair }
  })())

export async function evidence() {
  const { extra, pair } = await build()
  return `${extra}\nglobalThis.ValoEvidence.pair='${pair}';\n`
}

export async function demo() {
  const { min, main, pair } = await build()
  const { landing } = await import(pathToFileURL(join(root, 'ui/landing.mjs')).href)
  // The landing page carries its own pictures. Scripts read them from there, so nothing is embedded twice.
  const embed = html =>
    html.replace(
      /srcset="(assets\/[\w-]+\.avif)"/g,
      (_, f) => `srcset="data:image/avif;base64,${b64(f)}"`,
    )
  const art = `globalThis.VALO_ART={podium:'data:image/avif;base64,${b64('assets/podium.avif')}'};`
  const code = `${art}\nglobalThis.VALO_PAIR='${pair}';\n${main}`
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

const hosted = title =>
  read('ui/page.html')
    .replace(/<title>.*?<\/title>/, `<title>Valo · ${title}</title>`)
    .replace('<!--styles-->', '<link rel="stylesheet" href="/style.css">')
    .replace('<!--first-->', '')
    .replace('<!--script-->', '<script src="/app.js"></script>\n<script src="/check.js"></script>')

export const local = () => hosted('Local edition')

export const pilot = () =>
  hosted('SME applications')
    .replace(
      /<meta name="description" [^>]*>/,
      '<meta name="description" content="Submit and review fictional SME applications in the private Valo pilot. No money moves.">',
    )
    .replace(
      /The demo cannot run[^<]*/,
      'Valo could not start. Reload the page or try a recent version of Chrome, Edge, Firefox or Safari.',
    )
    .replace(
      /<noscript>.*?<\/noscript>/,
      '<noscript><p class="plain">Enable JavaScript to use Valo.</p></noscript>',
    )

// node bundle.mjs [page]   writes the page and, beside it, the second file.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const page = process.argv[2] || join(root, 'Valo-Demo.html')
  writeFileSync(page, await demo())
  writeFileSync(join(dirname(page), 'Valo-Evidence.js'), await evidence())
}
