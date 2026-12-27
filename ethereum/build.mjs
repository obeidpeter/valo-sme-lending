import solc from 'solc'
import { build } from 'esbuild'
import { readFileSync as read, writeFileSync as write, readdirSync, existsSync } from 'node:fs'
import { resolve, dirname, join } from 'node:path'
import { createHash } from 'node:crypto'

const name = 'EvidenceBook'
const source = read('src/' + name + '.sol', 'utf8')
const settings = {
  evmVersion: 'shanghai',
  optimizer: { enabled: true, runs: 200 },
  outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object'] } },
}
const output = JSON.parse(
  solc.compile(
    JSON.stringify({
      language: 'Solidity',
      sources: { [name + '.sol']: { content: source } },
      settings,
    }),
  ),
)
for (const issue of output.errors ?? []) {
  console.warn(issue.formattedMessage)
  if (issue.severity === 'error') process.exit(1)
}
const product = output.contracts[name + '.sol'][name]
write(
  'src/artifact.json',
  JSON.stringify(
    {
      compiler: solc.version(),
      settings,
      sourceSHA256: createHash('sha256').update(source).digest('hex'),
      abi: product.abi,
      bytecode: '0x' + product.evm.bytecode.object,
    },
    null,
    2,
  ) + '\n',
)
const vendors = new Set()
async function bundle(fileName, platform) {
  const output = await build({
    entryPoints: ['src/' + fileName + '.mjs'],
    bundle: true,
    write: false,
    platform: 'browser',
    format: platform === 'node' ? 'esm' : 'iife',
    target: platform === 'node' ? 'node22' : 'es2022',
    metafile: true,
    minify: true,
    legalComments: 'eof',
    charset: 'utf8',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  for (const [path, stats] of Object.entries(Object.values(output.metafile.outputs)[0].inputs)) {
    if (/node_modules/.test(path) && stats.bytesInOutput > 0) {
      let folder = dirname(resolve(path))
      while (!existsSync(join(folder, 'package.json'))) folder = dirname(folder)
      if (!JSON.parse(read(join(folder, 'package.json'))).name) {
        folder = dirname(folder)
        while (!existsSync(join(folder, 'package.json'))) folder = dirname(folder)
      }
      vendors.add(folder)
    }
  }
  return output.outputFiles[0].text
}
write('run.mjs', await bundle('cli', 'node'))
if (existsSync('src/browser.mjs')) {
  const script = await bundle('browser', 'browser')
  write(
    'Valo-Ethereum-Lab.html',
    read('src/shell.html', 'utf8').replace('/* INJECT */', () =>
      script.replace(/<\/script/gi, '<\\/script'),
    ),
  )
}
const licenses = []
for (const folder of [...vendors].sort()) {
  const p = JSON.parse(read(join(folder, 'package.json')))
  const license = readdirSync(folder).find(f => /^(?:LICENSE|LICENCE|COPYING)(?:[-.].*)?$/i.test(f))
  if (!license) console.warn('Missing license file', p.name)
  const link =
    'https://registry.npmjs.org/' +
    p.name +
    '/-/' +
    p.name.split('/').pop() +
    '-' +
    p.version +
    '.tgz'
  licenses.push(
    [
      p.name + ' ' + p.version,
      p.license,
      'Unmodified source available at ' + link,
      license ? read(join(folder, license), 'utf8') : '',
    ].join('\n'),
  )
}
write('THIRD-PARTY.txt', licenses.join('\n\n-------------------\n\n'))

const notices = read('THIRD-PARTY.txt', 'utf8').replaceAll('*/', '* /')
write('run.mjs', '/*\n' + notices + '\n*/\n' + read('run.mjs', 'utf8'))
if (existsSync('src/browser.mjs')) {
  const file = 'Valo-Ethereum-Lab.html'
  write(
    file,
    read(file, 'utf8').replace(
      '<script>',
      () => '<script>/*\n' + notices.replace(/<\/script/gi, '<\\/script') + '\n*/\n',
    ),
  )
}
