import {readFileSync as read,writeFileSync} from 'node:fs'
const get=name=>read(new URL(name,import.meta.url),'utf8')
const js=[
  'globalThis.VALO_BUNDLE='+JSON.stringify(JSON.parse(get('ethereum/evidence.json')))+';',
  get('engine.mjs').replace(/^export /gm,''),
  get('ui.mjs').replace(/^import .*$/m,'')
].join('\n')
const html=get('index.html').replace('<link rel="stylesheet" href="style.css">',()=>'<style>'+get('style.css')+'</style>').replace('<script type="module" src="ui.mjs"></script>',()=>'<script>\n(()=>{\n'+js+'\n})()</script>')
writeFileSync(process.argv[2]||'Valo-Demo.html',html)
