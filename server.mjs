// Loopback-only, single-tenant sandbox. Never deploy this local demo to a network.
import http from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { change, project, seed, check, stages } from './engine.mjs'
import { portfolioView } from './portfolio.mjs'
import { script, styles, local, data, wrap, startCheck } from './bundle.mjs'
const file = n => fileURLToPath(new URL(n, import.meta.url))
const db = new DatabaseSync(process.env.VALO_DB || file('valo.sqlite'))
db.exec(readFileSync(file('schema.sql'), 'utf8'))
// A row comes back with whatever columns the query names.
/** @type {(sql: string, ...values: any[]) => any} */
const get = (sql, ...p) => db.prepare(sql).get(...p)
const run = (sql, ...p) => db.prepare(sql).run(...p)
const token = () => randomBytes(32).toString('hex')
const hash = x => createHash('sha256').update(x).digest('hex')
function makeUser(account, role, pass) {
  const salt = token()
  run(
    'INSERT INTO users VALUES(?,?,?,?)',
    account,
    role,
    salt,
    scryptSync(pass, salt, 32).toString('hex'),
  )
}
const demo = {
  sme: 'merchant-27',
  cedar: 'cedar-27',
  grove: 'grove-27',
  fund: 'treasury-27',
  ops: 'desk-27',
}
function read() {
  return upgrade(JSON.parse(get('SELECT body FROM scenario').body))
}
// A case saved by the first edition lacks the later fields. Fill them, so an existing valo.sqlite still opens.
function upgrade(s) {
  const a = s.case
  if (a) {
    a.reviews ??= []
    a.inputs ??= 1
    a.order ??= null
    a.notes ??= []
    for (const o of Object.values(a.offers)) {
      o.day ??= 0
      o.edition ??= 1
      o.was ??= null
      o.wasBps ??= null
    }
  }
  s.tickets = s.tickets.map((t, i) =>
    t.log
      ? t
      : {
          no: i + 7,
          kind: 'other',
          q: t.q,
          receipt: null,
          status: t.answer ? 'Resolved' : 'Open',
          owner: null,
          day: t.day ?? 0,
          due: (t.day ?? 0) + 2,
          checks: {},
          answer: t.answer || '',
          outcome: t.answer ? 'answered' : '',
          log: [],
        },
  )
  return s
}
function write(s) {
  run('INSERT OR REPLACE INTO scenario VALUES(1,?,?)', s.version, JSON.stringify(s))
  for (const r of s.journal)
    run(
      'INSERT OR IGNORE INTO postings VALUES(?,?,?,?,?,?)',
      r.no,
      r.day,
      r.kind,
      r.dr,
      r.cr,
      r.amount,
    )
  for (const r of s.audit)
    run(
      'INSERT OR IGNORE INTO audit(seq,actor,event,day) VALUES(?,?,?,?)',
      r.id,
      r.actor,
      r.event,
      r.day,
    )
}
function atomic(work) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = work()
    db.exec('COMMIT')
    return result
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
if (!get('SELECT * FROM scenario'))
  atomic(() => {
    const fresh = process.argv.includes('--register')
    for (const [role, pw] of Object.entries(demo))
      if (role !== 'sme' || !fresh) makeUser(role, role, pw)
    write(seed(fresh ? 'new' : 'offers'))
  })
const port = Number(process.env.PORT || 8765)
const allowed = new Set(['127.0.0.1:' + port, 'localhost:' + port])
// Built once at start. Only these paths are served. The browser demo and its sample codes are not among them.
const files = new Map([
  ['/', [local(), 'text/html']],
  ['/app.js', [wrap(script('ui/local.mjs')), 'text/javascript']],
  ['/check.js', [startCheck, 'text/javascript']],
  ['/style.css', [styles('local'), 'text/css']],
])
const kinds = { woff2: 'font/woff2', avif: 'image/avif', webp: 'image/webp' }
for (const name of readdirSync(file('assets'))) {
  const kind = kinds[name.split('.').pop()]
  if (kind) files.set('/assets/' + name, [readFileSync(file('assets/' + name)), kind])
}
// The replay lab is one self-contained page. It carries its own stricter policy and makes no requests.
files.set('/ethereum/Valo-Ethereum-Lab.html', [
  readFileSync(file('ethereum/Valo-Ethereum-Lab.html')),
  'text/html',
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
])
const policy =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
const packed = new Map()
// One role's view of the case, with the account it belongs to and the last time a sample replaced the case.
// Operations also sees which account the owner uses.
const view = (s, u) => ({
  ...project(s, u.role),
  account: u.account,
  reset: s.reset || 0,
  ...(u.role === 'ops' && {
    owner: get('SELECT account FROM users WHERE role=?', 'sme')?.account ?? null,
  }),
})
const attempts = new Map() // account ID -> times of recent failed sign-ins
http
  .createServer(async (req, res) => {
    function send(data, code = 200, type = 'application/json', csp = policy) {
      let body = type === 'application/json' ? JSON.stringify(data) : data
      const headers = {
        'Content-Type': type + (/^(text|application)/.test(type) ? '; charset=utf-8' : ''),
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': csp,
      }
      // Static text only. Case data is never compressed, so its length says nothing about its content.
      if (
        type.startsWith('text/') &&
        /\bgzip\b(?!\s*;\s*q=0(\.0*)?\s*(,|$))/i.test(req.headers['accept-encoding'] || '')
      ) {
        if (!packed.has(data)) packed.set(data, gzipSync(data))
        body = packed.get(data)
        headers['Content-Encoding'] = 'gzip'
        headers.Vary = 'Accept-Encoding'
      }
      res.writeHead(code, headers)
      res.end(body)
    }
    try {
      check(allowed.has(req.headers.host), 'Use the loopback address shown in the terminal.', 403)
      if (req.headers.origin)
        check(req.headers.origin === 'http://' + req.headers.host, 'Foreign origin blocked.', 403)
      const path = req.url.split('?')[0]
      if (req.method === 'GET' && files.has(path)) {
        const [body, mime, csp] = files.get(path)
        return send(body, 200, mime, csp)
      }
      const sid = req.headers.cookie?.match(/(?:^|; *)valo=([a-f0-9]{64})(?:;|$)/)?.[1] || ''
      const who = () =>
        get(
          'SELECT users.* FROM sessions JOIN users USING (account) WHERE token=? AND expires>?',
          hash(sid),
          Date.now(),
        )
      let u = who()
      const enrol = () => !get('SELECT account FROM users WHERE role=?', 'sme')
      if (req.method === 'GET' && path === '/api/state')
        return send(u ? view(read(), u) : { enrol: enrol() })
      if (req.method === 'GET' && path.startsWith('/api/data/')) {
        check(u, 'Sign in first.', 401)
        const name = path.slice(10)
        const as = new URLSearchParams(req.url.split('?')[1]).get('role')
        // Each account gets its own slice of the three sample facilities.
        if (name === 'facilities') {
          check(!as || as === u.role, 'Information changed. Refresh before continuing.', 409)
          check(!read().paused.includes(u.role), 'Permission denied', 403)
          return send(portfolioView(u.role))
        }
        check(
          ['lab', 'triage', 'holdout'].includes(name) && data(name),
          'Unknown evidence file.',
          404,
        )
        return send(data(name))
      }
      check(
        req.method === 'POST' &&
          req.headers['x-valo'] === 'local' &&
          req.headers['content-type'] === 'application/json',
        'Unsupported request',
        403,
      )
      let body = ''
      req.setEncoding('utf8')
      // Read to the end even when it is too long, so the connection stays usable. Only the start is kept.
      for await (const chunk of req) if (body.length < 24000) body += chunk
      check(body.length < 24000, 'Request too large', 413)
      u = who() // The session may have ended while the body was arriving.
      let d
      try {
        d = JSON.parse(body)
      } catch {
        check(false, 'Malformed request')
      }
      check(d && typeof d === 'object', 'Invalid request')
      if (path === '/api/login' || path === '/api/register') {
        check(
          typeof d.account === 'string' &&
            d.account.length <= 64 &&
            typeof d.pass === 'string' &&
            d.pass.length <= 100,
          'Check your account and password.',
        )
        // Count failures per account ID so guessing one password cannot lock out the other accounts.
        // Registration attempts share one bucket. They fail before the password hash and are otherwise unmetered.
        const since = Date.now() - 60000
        const bucket = path === '/api/register' ? '+register' : d.account
        for (const [k, times] of attempts) {
          const live = times.filter(t => t > since)
          if (live.length) attempts.set(k, live)
          else attempts.delete(k)
        }
        const recent = attempts.get(bucket) || []
        check(recent.length < 20, 'Wait a minute before signing in again.', 429)
        recent.push(Date.now())
        attempts.set(bucket, recent)
        if (path === '/api/register') {
          check(enrol() && d.invite === 'GUDU-2027', 'No open pilot invitation.', 403)
          check(
            /^[a-z][a-z0-9-]{3,22}$/.test(d.account) &&
              !get('SELECT 1 FROM users WHERE account=?', d.account) &&
              d.pass.length >= 10,
            'Use a unique lower-case ID and at least 10 password characters.',
          )
          makeUser(d.account, 'sme', d.pass)
        }
        const account = get('SELECT * FROM users WHERE account=?', d.account)
        const key = scryptSync(d.pass, account?.salt || 'demo', 32)
        check(
          account && timingSafeEqual(key, Buffer.from(account.digest, 'hex')),
          'Check your account and password.',
          401,
        )
        recent.pop()
        const fresh = token()
        run('DELETE FROM sessions WHERE token=? OR expires<=?', hash(sid), Date.now())
        run(
          'INSERT INTO sessions VALUES(?,?,?)',
          hash(fresh),
          account.account,
          Date.now() + 3600000,
        )
        res.setHeader(
          'Set-Cookie',
          'valo=' + fresh + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=3600',
        )
        return send(view(read(), account))
      }
      if (path === '/api/logout') {
        run('DELETE FROM sessions WHERE token=?', hash(sid))
        res.setHeader('Set-Cookie', 'valo=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0')
        return send({ enrol: enrol() })
      }
      check(u, 'Your session has ended. Sign in again.', 401)
      check(path === '/api/action', 'Unknown endpoint.', 404)
      // Tabs share one session. A tab still showing another account must not act as this one.
      check(
        d.role === undefined || d.role === u.role,
        'Information changed. Refresh before continuing.',
        409,
      )
      check(
        typeof d.id === 'string' && /^[a-z0-9-]{8,80}$/i.test(d.id) && d.data,
        'Missing request ID.',
      )
      const result = atomic(() => {
        let s = read()
        const prior = get('SELECT * FROM receipts WHERE actor=? AND request_id=?', u.role, d.id)
        if (prior) {
          check(prior.request === body, 'Request ID reused with different data.', 409)
          // The receipt still stops a second posting. The answer must not claim that the new case holds the old entry.
          check(
            prior.version >= (s.reset || 0),
            'Information changed. The case was reset after this request, so it is not in the new case.',
            409,
          )
          // The first answer may be out of date by now, so the page says that the case has moved on.
          return { ...view(s, u), since: prior.version < s.version }
        }
        check(d.version === s.version, 'Information changed. Refresh before continuing.', 409)
        if (d.data.action === 'reset') {
          check(
            u.role === 'ops' && stages.includes(d.data.stage) && d.data.confirm === true,
            'Only operations can reset the scenario.',
            403,
          )
          db.exec('DELETE FROM postings; DELETE FROM audit;')
          const fresh = seed(d.data.stage)
          fresh.version += s.version + 1
          fresh.reset = fresh.version
          s = fresh
        } else s = change(s, u.role, d.data, new Date().toISOString())
        write(s)
        run('INSERT INTO receipts VALUES(?,?,?,?)', u.role, d.id, body, s.version)
        return view(s, u)
      })
      send(result)
    } catch (e) {
      if (!e.status) console.error(e)
      send(
        { error: e.status ? e.message : 'Internal error. Check the local server console.' },
        e.status || 500,
      )
    }
  })
  .listen(port, '127.0.0.1', () => console.log('Valo demo ready at http://127.0.0.1:' + port))
