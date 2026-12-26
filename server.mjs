// Loopback-only, single-tenant sandbox. Never deploy this local demo to a network.
import http from 'node:http'
import {DatabaseSync} from 'node:sqlite'
import {randomBytes,scryptSync,timingSafeEqual,createHash} from 'node:crypto'
import {readFileSync,existsSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {change,project,seed,check} from './engine.mjs'
const file=n=>fileURLToPath(new URL(n,import.meta.url))
const db=new DatabaseSync(process.env.VALO_DB||file('valo.sqlite'))
db.exec(readFileSync(file('schema.sql'),'utf8'))
const get=(sql,...p)=>db.prepare(sql).get(...p)
const run=(sql,...p)=>db.prepare(sql).run(...p)
const token=()=>randomBytes(32).toString('hex')
const hash=x=>createHash('sha256').update(x).digest('hex')
function makeUser(account,role,pass) {
  const salt=token()
  run('INSERT INTO users VALUES(?,?,?,?)',account,role,salt,scryptSync(pass,salt,32).toString('hex'))
}
const demo={sme:'merchant-27',cedar:'cedar-27',grove:'grove-27',fund:'treasury-27',ops:'desk-27'}
function read(){return JSON.parse(get('SELECT body FROM scenario').body)}
function write(s){
  run('INSERT OR REPLACE INTO scenario VALUES(1,?,?)',s.version,JSON.stringify(s))
  for(let r of s.journal)run('INSERT OR IGNORE INTO postings VALUES(?,?,?,?,?,?)',r.no,r.day,r.kind,r.dr,r.cr,r.amount)
  for(let r of s.audit)run('INSERT OR IGNORE INTO audit(seq,actor,event,day) VALUES(?,?,?,?)',r.id,r.actor,r.event,r.day)
}
function atomic(work) {
  db.exec('BEGIN IMMEDIATE')
  try { const result=work();db.exec('COMMIT');return result } catch(e){db.exec('ROLLBACK');throw e}
}
if(!get('SELECT * FROM scenario')) atomic(()=>{
  const fresh=process.argv.includes('--register')
  for(let [role,pw] of Object.entries(demo)) if(role!=='sme'||!fresh)makeUser(role,role,pw)
  write(seed(fresh?'new':'offers'))
})
const port=Number(process.env.PORT||8765)
const allowed=new Set(['127.0.0.1:'+port,'localhost:'+port])
const files={'/':['index.html','text/html'],'/ui.mjs':['ui.mjs','text/javascript'],'/style.css':['style.css','text/css'],'/engine.mjs':['engine.mjs','text/javascript']}
const attempts=new Map() // account ID -> times of recent failed sign-ins
http.createServer(async (req,res)=>{
  function send(data,code=200,type='application/json') {
    res.writeHead(code,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"})
    res.end(type==='application/json'?JSON.stringify(data):data)
  }
  try {
    check(allowed.has(req.headers.host),'Use the loopback address shown in the terminal.',403)
    if(req.headers.origin)check(req.headers.origin==='http://'+req.headers.host,'Foreign origin blocked.',403)
    const path=req.url.split('?')[0]
    if(req.method==='GET'&&Object.hasOwn(files,path)){
      let [name,mime]=files[path];return send(readFileSync(file(name)),200,mime)
    }
    let sid=req.headers.cookie?.match(/(?:^|; *)valo=([a-f0-9]{64})(?:;|$)/)?.[1]||''
    let u=get('SELECT users.* FROM sessions JOIN users USING (account) WHERE token=? AND expires>?',hash(sid),Date.now())
    const enrol=()=>!get('SELECT account FROM users WHERE role=?','sme')
    if(req.method==='GET'&&path==='/api/state')return send(u?project(read(),u.role):{enrol:enrol()})
    if(req.method==='GET'&&path==='/api/lab'){
      check(u,'Sign in first.',401)
      check(existsSync(file('ethereum/evidence.json')),'Generate lab evidence first.',404)
      return send(JSON.parse(readFileSync(file('ethereum/evidence.json'),'utf8')))
    }
    check(req.method==='POST'&&req.headers['x-valo']==='local'&&req.headers['content-type']==='application/json','Unsupported request',403)
    let body=''
    req.setEncoding('utf8')
    for await (let chunk of req){body+=chunk;check(body.length<24000,'Request too large',413)}
    let d
    try{d=JSON.parse(body)}catch{check(false,'Malformed request')}
    check(d&&typeof d==='object','Invalid request')
    if(path==='/api/login'||path==='/api/register'){
      check(typeof d.account==='string'&&d.account.length<=64&&typeof d.pass==='string'&&d.pass.length<=100,'Check your account and password.')
      // Count failures per account ID so guessing one password cannot lock out the other accounts.
      // Registration attempts share one bucket. They fail before the password hash and are otherwise unmetered.
      const since=Date.now()-60000,bucket=path==='/api/register'?'+register':d.account
      for(const [k,times] of attempts){
        const live=times.filter(t=>t>since)
        if(live.length)attempts.set(k,live);else attempts.delete(k)
      }
      const recent=attempts.get(bucket)||[]
      check(recent.length<20,'Wait a minute before signing in again.',429)
      recent.push(Date.now());attempts.set(bucket,recent)
      if(path==='/api/register'){
        check(enrol()&&d.invite==='GUDU-2027','No open pilot invitation.',403)
        check(/^[a-z][a-z0-9-]{3,22}$/.test(d.account)&&!get('SELECT 1 FROM users WHERE account=?',d.account)&&d.pass.length>=10,'Use a unique lower-case ID and at least 10 password characters.')
        makeUser(d.account,'sme',d.pass)
      }
      let account=get('SELECT * FROM users WHERE account=?',d.account)
      let key=scryptSync(d.pass,account?.salt||'demo',32)
      check(account&&timingSafeEqual(key,Buffer.from(account.digest,'hex')),'Check your account and password.',401)
      recent.pop()
      const fresh=token()
      run('DELETE FROM sessions WHERE token=? OR expires<=?',hash(sid),Date.now())
      run('INSERT INTO sessions VALUES(?,?,?)',hash(fresh),account.account,Date.now()+3600000)
      res.setHeader('Set-Cookie','valo='+fresh+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=3600')
      return send(project(read(),account.role))
    }
    check(u,'Your session has ended. Sign in again.',401)
    if(path==='/api/logout'){
      run('DELETE FROM sessions WHERE token=?',hash(sid))
      res.setHeader('Set-Cookie','valo=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0')
      return send({enrol:enrol()})
    }
    check(path==='/api/action','Unknown endpoint.',404)
    check(typeof d.id==='string'&&/^[a-z0-9-]{8,80}$/i.test(d.id)&&d.data,'Missing request ID.')
    const result=atomic(()=>{
      let s=read(),prior=get('SELECT * FROM receipts WHERE actor=? AND request_id=?',u.role,d.id)
      if(prior){
        check(prior.request===body,'Request ID reused with different data.',409)
        return project(s,u.role)
      }
      check(d.version===s.version,'Information changed. Refresh before continuing.',409)
      if(d.data.action==='reset'){
        check(u.role==='ops'&&['new','offers','active','late'].includes(d.data.stage)&&d.data.confirm===true,'Only operations can reset the scenario.',403)
        db.exec('DELETE FROM postings; DELETE FROM audit;')
        const fresh=seed(d.data.stage);fresh.version+=s.version+1;s=fresh
      }else s=change(s,u.role,d.data)
      write(s)
      run('INSERT INTO receipts VALUES(?,?,?,?)',u.role,d.id,body,s.version)
      return project(s,u.role)
    })
    send(result)
  } catch(e) {
    if(!e.status)console.error(e)
    send({error:e.status?e.message:'Internal error. Check the local server console.'},e.status||500)
  }
}).listen(port,'127.0.0.1',()=>console.log('Valo demo ready at http://127.0.0.1:'+port))
