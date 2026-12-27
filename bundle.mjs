// Zero-dependency bundler. Wraps each module in its own scope, in import order.
// Supported syntax: named imports from relative .mjs files and `export const|let|function|async function` declarations.
// No line inside a template string may start with import, export or //, because comments and imports are found by line.
import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {dirname,join,relative} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
const root=dirname(fileURLToPath(import.meta.url))
const read=name=>readFileSync(join(root,name),'utf8')
const slim=code=>code.replace(/^\s*\/\/.*$/gm,'').replace(/^[ \t]+/gm,'').replace(/\n{2,}/g,'\n').trim()
const b64=name=>readFileSync(join(root,name)).toString('base64')
export function script(entry) {
  const done=new Map(),out=[]
  function add(file){
    if(done.has(file)){if(!done.get(file))throw Error('Import cycle at '+file);return id(file)}
    done.set(file,'')
    let code=read(file)
    const names=[]
    code=code.replace(/^import\s*\{([^}]*)\}\s*from\s*'(\.[^']+)'[ \t]*;?/gm,(_,list,from)=>{
      const dep=relative(root,join(root,dirname(file),from))
      return `const {${list.replace(/\s+as\s+/g,':')}}=${add(dep)};`
    }).replace(/^import\s*'(\.[^']+)'[ \t]*;?/gm,(_,from)=>{add(relative(root,join(root,dirname(file),from)));return ''})
    if(/^import\s/m.test(code))throw Error('Unsupported import in '+file)
    code=code.replace(/^export\s+(const|let|function|async function)\s+([\w$]+)/gm,(_,kind,name)=>{names.push(name);return kind+' '+name})
    // Several names may share one declaration: export const a=1,b=2 is not used in this project.
    if(/^export\s/m.test(code))throw Error('Unsupported export in '+file)
    out.push(`const ${id(file)}=(()=>{\n${slim(code)}\nreturn {${names.join(',')}}\n})();`)
    done.set(file,'done')
    return id(file)
  }
  const id=file=>'$'+file.replace(/\W+/g,'_')
  add(entry)
  return out.join('\n')
}
const work=['owner','lender','treasury','operations','library','replay','triage','facilities','routes','decisions']
const sheets={demo:['base','landing','access',...work,'tour'],local:['base','access',...work]}
export function styles(edition,inline=false) {
  let css=sheets[edition].map(n=>existsSync(join(root,'ui',n+'.css'))?read('ui/'+n+'.css'):'').join('\n')
  css=css.replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s+/gm,'').replace(/\n+/g,'\n')
  return inline?css.replace(/url\((assets\/[\w-]+\.woff2)\)/g,(_,f)=>`url(data:font/woff2;base64,${b64(f)})`):css
}
// Saved results shown by the evidence screens. The block list stays in the separate lab.
export function data(name) {
  if(name==='lab'){const {blocks,...lab}=JSON.parse(read('ethereum/evidence.json'));return lab}
  const file={triage:'analytics/results.json',holdout:'analytics/evaluation.json'}[name]
  return file&&existsSync(join(root,file))?JSON.parse(read(file)):null
}
export async function demo() {
  const {landing}=await import(pathToFileURL(join(root,'ui/landing.mjs')))
  // The landing page carries its own pictures. Scripts read them from there, so nothing is embedded twice.
  const picture=html=>html.replace(/src="(assets\/[\w-]+\.avif)"/g,(_,f)=>`src="data:image/avif;base64,${b64(f)}"`)
  const safe=x=>JSON.stringify(x).replaceAll('<','\\u003c')
  const code=`globalThis.VALO_ART={podium:'data:image/avif;base64,${b64('assets/podium.avif')}'};\nglobalThis.VALO_DATA=${safe({lab:data('lab'),triage:data('triage'),holdout:data('holdout')})};\n${script('ui/demo.mjs')}`.replace(/<\/script/gi,'<\\/script')
  return read('ui/page.html')
    .replace('<!--styles-->',()=>`<style>${styles('demo',true)}</style>\n<script>if(location.hash.startsWith('#/')&&location.hash.length>2)document.documentElement.classList.add('booting')</script>`)
    .replace('<!--first-->',()=>picture(landing()))
    .replace('<!--script-->',()=>`<script>(()=>{\n${code}\n})()</script>`)
}
export const local=()=>read('ui/page.html')
  .replace('<title>Valo · Will the next stock order pay off?</title>','<title>Valo · Local edition</title>')
  .replace('<!--styles-->','<link rel="stylesheet" href="/style.css">').replace('<!--first-->','').replace('<!--script-->','<script src="/app.js"></script>')
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)writeFileSync(process.argv[2]||join(root,'Valo-Demo.html'),await demo())
