// No external dependencies. Each HTTP test uses an isolated, temporary SQLite database.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { request } from 'node:http'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID, scryptSync, createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { seed, summary, change, project, assess, terms, sample } from './engine.mjs'
// Operations acts as its first handler here. The server tests below sign in as each account.
const edit = (s, actor, action, args = {}) => change(s, actor, { action, ...args }, null, 0)
const fresh = () => seed('new')
const profile = () =>
  edit(fresh(), 'sme', 'profile', { name: 'Case One', market: 'Abuja', reg: 'DEMO-1023' })
const apply = (arg = {}) =>
  edit(profile(), 'sme', 'apply', {
    selected: ['cedar', 'grove'],
    purpose: 'Inventory',
    amount: 2e8,
    consent: true,
    ...arg,
  })
const review = (arg = {}) => edit(apply(arg), 'ops', 'verify', { verified: true })
const offer = (s, k = 'cedar', bps = 900) =>
  edit(s, k, 'offer', { reason: 'Verified sample records', bps })
const accept = (s = seed()) =>
  edit(s, 'sme', 'accept', { bank: 'cedar', revision: 4, confirm: true })
const active = () => edit(accept(), 'cedar', 'release')
const pay = (s, amount, ref = 'test-ref') => edit(s, 'sme', 'payment', { amount, ref })
const advance = (s, days) => edit(s, 'ops', 'advance', { days })
const decline = (s, k = 'cedar') => edit(s, k, 'decline', { reason: 'Insufficient evidence' })
test('synthetic receipts are net of four excluded categories', () => {
  const c = assess(sample)
  assert.deepEqual(c.sales, [4800000, 5100000, 5000000, 5300000, 5200000, 5600000])
  assert.equal(c.inflow, 5150000)
})
test('10% stress and two-thirds cap match the worked example', () => {
  const { stress, cap, max } = assess(sample)
  assert.deepEqual([stress, cap, max], [143500000, 95666666, 263302700])
})
test('negative values, short statements and overcounted exclusions stop submission', () => {
  assert.throws(() => assess(sample.slice(1)))
  for (const val of [-1, 9e8]) {
    const x = structuredClone(sample)
    x[0][1] = val
    assert.throws(() => assess(x))
  }
})
test('zero sales and weak affordability give no capacity', () => {
  assert.equal(assess(sample.map(() => [0, 0, 0, 0, 0, 10, 0])).max, 0)
  assert.throws(() => apply({ amount: 263302800 }), /indicative limit/)
})
test('consent and approved lender list are mandatory', () => {
  for (const arg of [{ selected: [] }, { selected: ['ops'] }, { consent: false }])
    assert.throws(() => apply(arg))
})
test('no lender file before verification or without sharing', () => {
  assert.equal(project(apply(), 'grove').case, undefined)
  assert.equal(project(review({ selected: ['cedar'] }), 'grove').case, undefined)
  assert.throws(() => offer(review({ selected: ['cedar'] }), 'grove'))
})
test('zero, one and two separate offers with rival bid isolation', () => {
  let s = review()
  assert.equal(Object.keys(s.case.offers).length, 0)
  s = offer(s)
  assert.equal(Object.keys(s.case.offers).length, 1)
  assert.deepEqual(project(s, 'grove').case.offers, {})
  s = offer(s, 'grove', 1050)
  assert.equal(s.case.offers.grove.total - s.case.offers.cedar.total, 3000000)
  assert.deepEqual(Object.keys(project(s, 'cedar').case.offers), ['cedar'])
})
test('capital provider receives no borrower data', () => {
  assert.deepEqual(Object.keys(project(seed('late'), 'fund')).sort(), [
    'actor',
    'day',
    'stats',
    'turn',
    'version',
  ])
})
test('treasury envelope stays out of borrower and lender views', () => {
  for (const s of [seed(), accept(), active(), seed('late')])
    for (const actor of ['sme', 'cedar', 'grove']) {
      const stats = project(s, actor).stats || {}
      for (const k of ['commitment', 'available', 'reserved'])
        assert.equal(k in stats, false, actor + ' can read ' + k)
    }
  for (const actor of ['fund', 'ops']) assert.equal(project(accept(), actor).stats.reserved, 2e8)
  assert.equal(project(seed(), 'fund').stats.commitment, 1e9)
})
test('underwriter alone may offer and fund, operations cannot override', () => {
  assert.throws(() => offer(review(), 'ops'))
  assert.throws(() => edit(accept(), 'ops', 'release'))
  assert.throws(() => edit(accept(), 'grove', 'release'))
})
test('information request blocks offer until applicant replies', () => {
  const s = edit(review(), 'cedar', 'request', { reason: 'Stock cycle?' })
  assert.throws(() => offer(s))
  const x = edit(s, 'sme', 'reply', { bank: 'cedar', text: '30 days' })
  assert.equal(project(x, 'grove').case.notes.length, 0)
  assert.equal(offer(x).case.offers.cedar.bps, 900)
})
test('both declined, withdraw and revoke lender access', () => {
  const s = decline(decline(seed()), 'grove')
  assert.equal(Object.keys(s.case.offers).length, 0)
  assert.equal(project(edit(s, 'sme', 'withdraw'), 'cedar').case, undefined)
})
test('stale revisions and repeated acceptance are rejected', () => {
  assert.throws(() => accept(offer(seed(), 'cedar', 1100)), /changed/)
  assert.throws(() => accept(accept()))
  assert.throws(() => edit(accept(), 'sme', 'withdraw'))
})
test('either party can cancel an accepted offer before disbursement', () => {
  const s = accept()
  assert.equal(project(s, 'grove').case, undefined)
  for (const actor of ['grove', 'ops', 'fund'])
    assert.throws(() => edit(s, actor, 'cancel', { reason: 'Not my file' }))
  let x = edit(s, 'sme', 'cancel')
  assert.equal(x.case.status, 'Review')
  assert.equal(x.case.chosen, undefined)
  assert.equal(summary(x).reserved, 0)
  assert.deepEqual(Object.keys(project(x, 'grove').case.offers), ['grove'])
  assert.equal(
    edit(x, 'sme', 'accept', { bank: 'grove', revision: 5, confirm: true }).case.chosen,
    'grove',
  )
  assert.equal(accept(x).case.chosen, 'cedar')
  assert.throws(() => edit(s, 'cedar', 'cancel'))
  x = edit(s, 'cedar', 'cancel', { reason: 'Final checks failed' })
  assert.equal(x.case.status, 'Review')
  assert.equal(x.case.offers.cedar, undefined)
  assert.equal(x.case.declines.cedar, 'Final checks failed')
  assert.throws(() => edit(x, 'cedar', 'release'))
  assert.throws(() => accept(x))
  assert.equal(edit(decline(x, 'grove'), 'sme', 'withdraw').case, null)
  assert.throws(() => edit(seed(), 'sme', 'cancel'))
  assert.throws(() => edit(active(), 'sme', 'cancel'))
  assert.throws(() => edit(active(), 'cedar', 'cancel', { reason: 'Too late' }))
})
test('price and instalment caps enforced at offer time', () => {
  assert.throws(() => offer(review(), 'cedar', 0))
  assert.throws(() => offer(review({ amount: 263300000 }), 'cedar', 950), /instalment limit/)
  assert.throws(() => offer(review(), 'cedar', 1201), /between 1% and 12%/)
  assert.throws(() => offer(review(), 'cedar', 2500), /between 1% and 12%/)
  const top = offer(review(), 'cedar', 1200).case.offers.cedar
  assert.equal(top.total, 224000000)
  assert.equal((top.annual * 100).toFixed(2), '100.58')
})
test('terms reconcile to the kobo across 500 price and amount combinations', () => {
  for (let i = 0; i < 500; i++) {
    const t = terms((2000000 + i) * 100, 500 + i)
    assert.equal(
      t.instalments.reduce((a, r) => a + r.amount, 0),
      t.total,
    )
    assert.equal(
      t.instalments.reduce((a, r) => a + r.interest, 0),
      t.charge,
    )
  }
})
test('9% flat charge and 69.57% effective annual cost, no borrower fee', () => {
  const t = terms(2e8, 900)
  assert.deepEqual(
    t.instalments.map(r => r.amount),
    [72666667, 72666667, 72666666],
  )
  assert.equal((t.annual * 100).toFixed(2), '69.57')
  assert.equal(t.fee, 3000000)
})
test('non-positive, fractional, excessive and duplicate receipts are blocked', () => {
  const s = active()
  for (const amount of [-1, 0, 1.1, 218000001]) assert.throws(() => pay(s, amount))
  assert.throws(() => pay(pay(s, 1), 5), /already/)
})
test('partial payment first covers interest and then principal', () => {
  const s = pay(active(), 7000000)
  assert.equal(summary(s).earned, 6000000)
  assert.equal(summary(s).deployed, 199000000)
})
test('full lifecycle reconciles with local Ethereum evidence', () => {
  const rows = JSON.parse(
    readFileSync(new URL('./ethereum/evidence.json', import.meta.url)),
  ).receipts
  let s = active()
  assert.equal(s.journal[0].amount, rows[0].principalKobo)
  assert.equal(s.journal[1].amount, rows[0].feeKobo)
  for (const [i, r] of rows.slice(1).entries()) {
    s = pay(advance(s, 30), [72666667, 72666667, 72666666][i], 'REC-' + i)
    assert.equal(s.case.receipts[i].interest, r.interestKobo)
    assert.equal(s.case.receipts[i].principal, r.principalKobo)
    assert.equal(new Date(Date.UTC(2027, 0, 1 + s.day)).toISOString().slice(0, 10), r.date)
  }
  const m = summary(s)
  assert.equal(s.journal.length, 8)
  assert.equal(m.status, 'Repaid')
  assert.equal(m.outstanding, 0)
  assert.equal(m.paid, 218000000)
  assert.equal(m.earned - m.fee, 15000000)
  assert.equal(
    s.journal.reduce((v, r) => v + r.amount, 0),
    421000000,
  )
})
test('missed payment, 90-day default threshold, write-off and recovery', () => {
  let s = advance(active(), 119)
  assert.equal(summary(s).lateDays, 89)
  assert.throws(() => edit(s, 'cedar', 'default', { reason: 'Late' }))
  s = edit(advance(s, 1), 'cedar', 'default', { reason: '90 days overdue' })
  assert.equal(summary(s).defaulted, 2e8)
  s = edit(s, 'ops', 'writeoff')
  assert.equal(summary(s).loss, 2e8)
  assert.equal(summary(s).defaulted, 0)
  assert.throws(() => edit(s, 'ops', 'writeoff'))
  s = pay(s, 56000000)
  assert.equal(summary(s).recovered, 50000000)
  assert.equal(summary(s).deployed, 15e7)
  assert.equal(summary(s).defaulted, 0)
})
test('complaint intake, response, and protected lender decision', () => {
  let s = edit(seed(), 'sme', 'ticket', { text: 'Please review' })
  assert.throws(() => edit(s, 'cedar', 'resolve', { id: 0, answer: 'No' }))
  assert.throws(() => edit(s, 'ops', 'resolve', { id: 0, answer: 'No' }), /Assign a handler first/)
  s = edit(s, 'ops', 'assign', { id: 0, owner: 'Operations · 01' })
  s = edit(s, 'ops', 'resolve', { id: 0, answer: 'Review complete' })
  assert.equal(s.tickets[0].answer, 'Review complete')
})
test('operations can pause and reactivate users without changing their terms', () => {
  let s = edit(seed(), 'ops', 'access', { user: 'cedar', pause: true })
  assert.ok(project(s, 'cedar').denied)
  assert.throws(() => offer(s))
  assert.throws(() => accept(s))
  s = edit(s, 'ops', 'access', { user: 'cedar', pause: false })
  assert.equal(accept(s).case.chosen, 'cedar')
})
const port = Number(process.env.TEST_PORT || 18765)
const host = 'http://127.0.0.1:' + port
const dir = mkdtempSync(join(tmpdir(), 'valo-'))
const dbfile = join(dir, 'test.db')
let child
async function start(register = false, file = dbfile) {
  child = spawn(process.execPath, ['server.mjs', ...(register ? ['--register'] : [])], {
    env: { ...process.env, PORT: String(port), VALO_DB: file },
  })
  child.stderr.on('data', m => process.stderr.write(m))
  await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(() => {
      throw Error('Server exited before it was ready.')
    }),
  ])
}
async function stop() {
  if (child && child.exitCode === null) {
    child.kill()
    await once(child, 'exit')
  }
}
async function send(endpoint, data, cookie = '', override = {}) {
  const response = await fetch(host + '/api/' + endpoint, {
    method: data ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', 'X-Valo': 'local', Cookie: cookie, ...override },
    body: data ? JSON.stringify(data) : undefined,
  })
  return {
    cookie: response.headers.get('set-cookie')?.split(';')[0],
    status: response.status,
    json: await response.json(),
  }
}
// Plain HTTP, for headers and partial bodies that fetch does not allow.
const raw = (method, path, headers, write = q => q.end()) =>
  new Promise((ok, no) => {
    const q = request(host + path, { method, headers }, r => {
      r.resume()
      r.on('end', () => ok({ status: r.statusCode, headers: r.headers }))
    })
    q.on('error', no)
    write(q)
  })
test('HTTP server, sessions, transactional controls and SQLite', async t => {
  try {
    await start()
    await t.test('reject missing session, foreign origin and wrong password', async () => {
      assert.equal((await send('action', {})).status, 401)
      assert.equal(
        (await send('state', null, '', { Origin: 'https://foreign.invalid' })).status,
        403,
      )
      assert.equal((await send('login', { account: 'sme', pass: 'bad' })).status, 401)
    })
    const a = await send('login', { account: 'sme', pass: 'merchant-27' })
    const b = await send('login', { account: 'cedar', pass: 'cedar-27' })
    const g = await send('login', { account: 'grove', pass: 'grove-27' })
    // Every request names the account it was made for, as the page does.
    function op(session, version, data, id = randomUUID()) {
      return send('action', { id, version, data, account: session.json.account }, session.cookie)
    }
    await t.test(
      'V04 the local edition carries no sample code, persona switch or demo files',
      async () => {
        const text = async p => (await fetch(host + p)).text()
        const js = await text('/app.js')
        assert.match(js, /Account ID/)
        assert.doesNotMatch(
          js + (await text('/')),
          /4 ?7 ?1 ?9 ?2 ?8|data-act="persona|Use sample code|valo-visit/,
        )
        for (const p of [
          '/Valo-Demo.html',
          '/ui/demo.mjs',
          '/ui/access.mjs',
          '/server.mjs',
          '/schema.sql',
          '/valo.sqlite',
          '/assets/../server.mjs',
        ])
          assert.notEqual((await fetch(host + p)).status, 200, p)
        for (const p of ['lab', 'triage', 'facilities'])
          assert.equal((await send('data/' + p)).status, 401, p)
        assert.equal(
          (await fetch(host + '/api/data/lab', { headers: { cookie: a.cookie } })).status,
          200,
        )
        assert.equal((await fetch(host + '/assets/hero.avif')).status, 200)
      },
    )
    await t.test(
      'session isolation blocks cross-lender offer and access to private data',
      async () => {
        assert.deepEqual(Object.keys(b.json.case.offers), ['cedar'])
        assert.equal(
          (await op(g, 5, { action: 'accept', bank: 'cedar', revision: 4, confirm: true })).status,
          403,
        )
      },
    )
    const d = { action: 'accept', bank: 'cedar', revision: 4, confirm: true }
    await t.test('two simultaneous acceptance attempts commit exactly once', async () => {
      const results = await Promise.all([op(a, 5, d), op(a, 5, d)])
      assert.deepEqual(results.map(r => r.status).sort(), [200, 409])
      assert.equal((await send('state', null, g.cookie)).json.case, undefined)
    })
    await t.test('replayed disbursement ID, body mismatch and stale controls', async () => {
      const ref = randomUUID()
      for (let i = 0; i < 2; i++)
        assert.equal((await op(b, 6, { action: 'release' }, ref)).status, 200)
      assert.equal((await op(b, 6, { action: 'default' }, ref)).status, 409)
      assert.equal((await op(b, 6, { action: 'release' })).status, 409)
    })
    await t.test('duplicate settlement events after simulated connection loss', async () => {
      const id = randomUUID()
      const d = { action: 'payment', amount: 72666667, ref: 'REF-001' }
      await op(a, 7, d, id)
      const repeated = await op(a, 7, d, id)
      assert.equal(repeated.json.stats.paid, 72666667)
      assert.equal((await op(a, 8, d)).status, 409)
    })
    await t.test('sign-in throttle is per account and leaves other accounts usable', async () => {
      for (let i = 0; i < 20; i++)
        assert.equal((await send('login', { account: 'fund', pass: 'wrong-' + i })).status, 401)
      assert.equal((await send('login', { account: 'fund', pass: 'treasury-27' })).status, 429)
      assert.equal((await send('login', { account: 'ops', pass: 'wrong' })).status, 401)
      assert.equal((await send('login', { account: 'ops', pass: 'desk-27' })).json.actor, 'ops')
      assert.equal((await send('login', { account: 'no-such-id', pass: 'wrong' })).status, 401)
    })
    await stop()
    await start()
    await t.test('restart preserves one receipt and four posting pairs', async () => {
      assert.equal((await send('state', null, a.cookie)).json.stats.paid, 72666667)
      const db = new DatabaseSync(dbfile, { readOnly: true })
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM postings').get().n, 4)
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM audit').get().n, 8)
      db.close()
    })
    await t.test('text is compressed only for clients that accept it', async () => {
      const enc = async v =>
        (await raw('GET', '/app.js', { 'Accept-Encoding': v })).headers['content-encoding']
      for (const v of ['gzip', 'GZIP', 'br, gzip;q=0.5']) assert.equal(await enc(v), 'gzip', v)
      for (const v of ['identity', 'gzip;q=0', 'gzip;q=0, identity', 'gzip;q=0.000'])
        assert.equal(await enc(v), undefined, v)
    })
    await t.test('an oversized request is refused and the connection stays usable', async () => {
      const began = Date.now()
      assert.equal(
        (
          await send(
            'action',
            { id: randomUUID(), version: 1, data: { x: 'a'.repeat(300000) } },
            b.cookie,
          )
        ).status,
        413,
      )
      assert.equal((await send('state', null, b.cookie)).status, 200)
      assert.ok(Date.now() - began < 3000)
    })
    await t.test(
      'a retry after a reset is refused, so nothing is reported as recorded that the case does not hold',
      async () => {
        const o = await send('login', { account: 'ops', pass: 'desk-27' })
        const load = stage =>
          send('state', null, o.cookie).then(s =>
            op(o, s.json.version, { action: 'reset', stage, confirm: true }),
          )
        const start = (await load('active')).json
        const id = randomUUID()
        const d = { action: 'payment', amount: 100000, ref: 'REC-900' }
        const first = await op(a, start.version, d, id)
        assert.equal(first.status, 200)
        const plain = await op(a, start.version, d, id)
        assert.equal(plain.status, 200)
        assert.equal(plain.json.since, false) // It returns the case that holds the payment.
        assert.equal((await op(o, first.json.version, { action: 'advance', days: 1 })).status, 200)
        const later = await op(a, start.version, d, id)
        assert.equal(later.json.since, true)
        assert.equal(later.json.case.receipts.length, 2)
        assert.equal(later.json.account, 'sme') // The case has moved on, and the page can say so.
        await load('active')
        const again = await op(a, start.version, d, id)
        assert.equal(again.status, 409)
        assert.match(again.json.error, /^Information changed\. The case was reset/)
        assert.equal((await send('state', null, a.cookie)).json.case.receipts.length, 1)
      },
    )
    await t.test('a decision that arrives after sign-out is refused', async () => {
      const o = await send('login', { account: 'ops', pass: 'desk-27' })
      const was = o.json.version
      const body = JSON.stringify({
        id: randomUUID(),
        version: was,
        data: { action: 'reset', stage: 'new', confirm: true },
      })
      const late = raw(
        'POST',
        '/api/action',
        {
          'content-type': 'application/json',
          'X-Valo': 'local',
          Cookie: o.cookie,
          'Content-Length': Buffer.byteLength(body),
        },
        async q => {
          q.write(body.slice(0, 5))
          await new Promise(r => setTimeout(r, 100))
          await send('logout', {}, o.cookie)
          q.end(body.slice(5))
        },
      )
      assert.equal((await late).status, 401)
      assert.equal((await send('login', { account: 'ops', pass: 'desk-27' })).json.version, was)
    })
    await t.test('signing out works after the session has already ended', async () => {
      const o = await send('login', { account: 'ops', pass: 'desk-27' })
      const db = new DatabaseSync(dbfile)
      db.exec('UPDATE sessions SET expires=0')
      db.close()
      assert.equal(
        (await send('action', { id: randomUUID(), version: 1, data: { action: 'x' } }, o.cookie))
          .status,
        401,
      )
      assert.equal((await send('logout', {}, o.cookie)).status, 200)
    })
    await t.test('a case saved by the first edition still opens for every account', async () => {
      await stop()
      const old = seed('offers')
      delete old.case.reviews
      delete old.case.inputs
      delete old.case.order
      for (const o of Object.values(old.case.offers))
        for (const k of ['day', 'edition', 'was', 'wasBps']) delete o[k]
      old.tickets = [
        { q: 'An old question', day: 0 },
        { q: 'An answered question', day: 0, answer: 'Yes' },
      ]
      const db = new DatabaseSync(dbfile)
      db.prepare('UPDATE scenario SET version=?,body=?').run(old.version, JSON.stringify(old))
      db.close()
      await start()
      for (const [account, pass] of [
        ['sme', 'merchant-27'],
        ['cedar', 'cedar-27'],
        ['grove', 'grove-27'],
        ['fund', 'treasury-27'],
        ['ops', 'desk-27'],
      ]) {
        const r = await send('login', { account, pass })
        assert.equal(r.status, 200, account)
        assert.equal(r.json.actor, account)
        if (account === 'cedar')
          assert.equal(
            (
              await op(r, old.version, {
                action: 'offer',
                bps: 880,
                reason: 'Revised after the upgrade',
              })
            ).status,
            200,
          )
        if (account === 'ops') {
          assert.deepEqual(
            r.json.tickets.map(x => x.status),
            ['Open', 'Resolved'],
          )
          assert.equal((await op(r, old.version + 1, { action: 'acknowledge', id: 0 })).status, 200)
        }
      }
    })
    await t.test('logout invalidates the session on the server', async () => {
      await send('logout', {}, a.cookie)
      assert.equal((await send('state', null, a.cookie)).json.actor, undefined)
    })
    await stop()
    rmSync(dbfile)
    await start(true)
    {
      const ops = await send('login', { account: 'ops', pass: 'desk-27' })
      assert.equal(ops.json.owner, null)
    }
    await t.test('invite-only registration works once on a fresh tenant', async () => {
      const signup = { account: 'pilot-one', pass: 'synthetic-only', invite: 'GUDU-2027' }
      assert.equal((await send('register', { ...signup, invite: '' })).status, 403)
      {
        const r = await send('register', signup)
        assert.equal(r.json.actor, 'sme')
        assert.equal(r.json.account, signup.account)
        assert.equal(r.json.owner, undefined)
      }
      assert.equal((await send('register', signup)).status, 403)
      {
        const ops = await send('login', { account: 'ops', pass: 'desk-27' })
        assert.equal(ops.json.owner, 'pilot-one')
      }
      {
        const fund = await send('login', { account: 'fund', pass: 'treasury-27' })
        assert.ok(!JSON.stringify(fund.json).includes('pilot-one'))
      }
    })
  } finally {
    await stop()
    rmSync(dir, { force: true, recursive: true })
  }
})

// The database as the edition before two Operations accounts made it: one account for each role,
// and no handler beside a decision.
const before =
  `PRAGMA foreign_keys = ON;
CREATE TABLE users (
  account TEXT PRIMARY KEY, role TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, digest TEXT NOT NULL
);
CREATE TABLE sessions (
  token TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES users(account) ON DELETE CASCADE, expires INTEGER NOT NULL
);
CREATE TABLE scenario (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1), version INTEGER NOT NULL, body TEXT NOT NULL
);
CREATE TABLE receipts (
  actor TEXT NOT NULL, request_id TEXT NOT NULL, request TEXT NOT NULL, version INTEGER NOT NULL, PRIMARY KEY(actor,request_id)
);
CREATE TABLE postings (
  id INTEGER PRIMARY KEY, day INTEGER NOT NULL, event TEXT NOT NULL, debit TEXT NOT NULL, credit TEXT NOT NULL,
  kobo INTEGER NOT NULL CHECK(kobo>0), CHECK(debit<>credit)
);
CREATE TABLE audit (
  seq INTEGER PRIMARY KEY, actor TEXT NOT NULL, event TEXT NOT NULL, day INTEGER NOT NULL, ` +
  `recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
PRAGMA user_version = 1;`
function earlier(file, accounts, s) {
  const db = new DatabaseSync(file)
  db.exec(before)
  for (const [account, role, pass] of accounts)
    db.prepare('INSERT INTO users VALUES(?,?,?,?)').run(
      account,
      role,
      'salt-' + account,
      scryptSync(pass, 'salt-' + account, 32).toString('hex'),
    )
  // No decision carried a handler's name then.
  for (const row of [...s.audit, ...s.tickets.flatMap(t => t.log)]) delete row.by
  db.prepare('INSERT INTO scenario VALUES(1,?,?)').run(s.version, JSON.stringify(s))
  for (const r of s.audit)
    db.prepare('INSERT INTO audit(seq,actor,event,day) VALUES(?,?,?,?)').run(
      r.id,
      r.actor,
      r.event,
      r.day,
    )
  return db
}
const five = [
  ['sme', 'sme', 'merchant-27'],
  ['cedar', 'cedar', 'cedar-27'],
  ['grove', 'grove', 'grove-27'],
  ['fund', 'fund', 'treasury-27'],
  ['ops', 'ops', 'desk-27'],
]
test('V12 Operations has two accounts, also in a database made before the second', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'valo-'))
  const file = join(dir, 'earlier.db')
  const act = (session, version, data, more = {}) =>
    send(
      'action',
      { id: randomUUID(), version, data, account: session.json.account, ...more },
      session.cookie,
    )
  try {
    const s = seed('dispute')
    const old = earlier(file, five, s)
    // A lender is signed in, and Operations has already sent one request.
    const token = 'c'.repeat(64)
    old
      .prepare('INSERT INTO sessions VALUES(?,?,?)')
      .run(createHash('sha256').update(token).digest('hex'), 'cedar', Date.now() + 3600000)
    const sent = {
      id: 'sent-before-the-upgrade',
      version: s.version,
      data: { action: 'acknowledge', id: 0 },
    }
    old
      .prepare('INSERT INTO receipts VALUES(?,?,?,?)')
      .run('ops', sent.id, JSON.stringify(sent), s.version)
    const digests = old
      .prepare('SELECT account, role, salt, digest FROM users ORDER BY account')
      .all()
    old.close()
    await start(false, file)
    const look = () => new DatabaseSync(file, { readOnly: true })
    await t.test('the upgrade keeps every account, password and session', async () => {
      const db = look()
      assert.deepEqual(
        db
          .prepare(
            "SELECT account, role, salt, digest FROM users WHERE account<>'ops2' ORDER BY account",
          )
          .all(),
        digests,
      )
      assert.deepEqual(
        db
          .prepare('SELECT account, role, seat FROM users ORDER BY role, seat')
          .all()
          .map(Object.values),
        [
          ['cedar', 'cedar', 0],
          ['fund', 'fund', 0],
          ['grove', 'grove', 0],
          ['ops', 'ops', 0],
          ['ops2', 'ops', 1],
          ['sme', 'sme', 0],
        ],
      )
      assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
      assert.equal(db.prepare('PRAGMA foreign_key_list(sessions)').get().table, 'users')
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 1)
      assert.equal(
        db.prepare('SELECT COUNT(*) AS n FROM audit WHERE handler IS NULL').get().n,
        s.audit.length,
      )
      db.close()
      assert.equal((await send('state', null, 'valo=' + token)).json.actor, 'cedar')
      for (const [account, , pass] of five)
        assert.equal((await send('login', { account, pass })).status, 200, account)
    })
    const one = await send('login', { account: 'ops', pass: 'desk-27' })
    const two = await send('login', { account: 'ops2', pass: 'desk2-27' })
    await t.test('each Operations account is one handler of the same role', async () => {
      assert.deepEqual([one.json.actor, one.json.account, one.json.seat], ['ops', 'ops', 0])
      assert.deepEqual([two.json.actor, two.json.account, two.json.seat], ['ops', 'ops2', 1])
      assert.equal(
        (await send('login', { account: 'cedar', pass: 'cedar-27' })).json.seat,
        undefined,
      )
      assert.equal((await send('login', { account: 'ops2', pass: 'desk-27' })).status, 401)
    })
    await t.test('a request sent before the upgrade is still recorded once', async () => {
      const again = await send('action', sent, one.cookie)
      assert.equal(again.status, 200)
      assert.equal(again.json.version, s.version)
      assert.equal(again.json.tickets[0].status, 'Open')
    })
    let v = s.version
    const ok = async (session, data, more) => {
      const r = await act(session, v, data, more)
      assert.equal(r.status, 200, JSON.stringify([data, r.json.error]))
      v = r.json.version
      return r.json
    }
    await t.test(
      'the handler works the ticket and only the other account can review it',
      async () => {
        await ok(one, { action: 'acknowledge', id: 0 })
        await ok(one, { action: 'assign', id: 0, owner: 'Operations · 01' })
        const held = await act(two, v, { action: 'investigate', id: 0, step: 'journal' })
        assert.deepEqual(
          [held.status, held.json.error],
          [400, 'Operations · 01 holds this ticket. Take it over first.'],
        )
        await ok(one, { action: 'investigate', id: 0, step: 'journal' })
        await ok(one, { action: 'investigate', id: 0, step: 'receipt' })
        // No request closes a payment query before the other account has reviewed it.
        const early = await act(one, v, {
          action: 'resolve',
          id: 0,
          answer: 'No entry uses that reference.',
          outcome: 'unmatched',
        })
        assert.deepEqual(
          [early.status, early.json.error],
          [400, 'The other handler must review this query before it closes.'],
        )
        // The handler cannot review their own ticket, whatever name the request carries.
        const own = await act(one, v, {
          action: 'investigate',
          id: 0,
          step: 'second',
          by: 'Operations · 02',
        })
        assert.deepEqual(
          [own.status, own.json.error],
          [400, 'A different handler must do the second review.'],
        )
        const done = await ok(two, {
          action: 'investigate',
          id: 0,
          step: 'second',
          by: 'Operations · 01',
        })
        assert.equal(done.tickets[0].checks.second, 'Operations · 02')
        assert.deepEqual(
          done.tickets[0].log.map(l => [l.event, l.by]),
          [
            ['Opened', undefined],
            ['Acknowledged', 'Operations · 01'],
            ['Assigned to Operations · 01', 'Operations · 01'],
            ['Case journal checked', 'Operations · 01'],
            ['Independent receipt requested', 'Operations · 01'],
            ['Second review by Operations · 02', 'Operations · 02'],
          ],
        )
        assert.equal(
          (await act(two, v, { action: 'respond', id: 0, answer: 'Mine now' })).status,
          400,
        )
        const db = look()
        assert.deepEqual(
          db
            .prepare('SELECT event, handler FROM audit ORDER BY seq DESC LIMIT 2')
            .all()
            .map(Object.values),
          [
            ['Payment query checked', 'Operations · 02'],
            ['Payment query checked', 'Operations · 01'],
          ],
        )
        db.close()
      },
    )
    await t.test(
      'a tab that still shows the other Operations account cannot act as this one',
      async () => {
        const data = { action: 'respond', id: 0, answer: 'We are checking' }
        // Both accounts share the role, so the role alone would let this through.
        const stale = await act(one, v, data, { role: 'ops', account: 'ops2' })
        assert.deepEqual([stale.status, /^Information changed/.test(stale.json.error)], [409, true])
        // A request that names no account is refused as well: a page from the earlier version sends none,
        // and whoever is signed in by now must not act through it.
        for (const more of [{ account: undefined }, { account: undefined, role: 'ops' }]) {
          const bare = await act(one, v, data, more)
          assert.deepEqual([bare.status, /^Information changed/.test(bare.json.error)], [409, true])
        }
        await ok(one, data, { role: 'ops', account: 'ops' })
      },
    )
    await t.test('each account has its own request receipts', async () => {
      const id = 'one-id-for-both-accounts'
      const first = await send(
        'action',
        { id, version: v, account: 'ops', data: { action: 'access', user: 'grove', pause: true } },
        one.cookie,
      )
      assert.equal(first.status, 200)
      const other = await send(
        'action',
        {
          id,
          version: first.json.version,
          account: 'ops2',
          data: { action: 'access', user: 'grove', pause: false },
        },
        two.cookie,
      )
      assert.equal(other.status, 200)
      assert.deepEqual(other.json.paused, [])
      assert.deepEqual(
        other.json.audit.slice(-2).map(x => [x.event, x.by]),
        [
          ['Lender B access paused', 'Operations · 01'],
          ['Lender B access restored', 'Operations · 02'],
        ],
      )
    })
    await stop()
    await start(false, file)
    await t.test('a second start changes nothing', async () => {
      const db = look()
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 6)
      db.close()
      assert.equal((await send('state', null, two.cookie)).json.seat, 1)
    })
    await stop()
    // An owner who registered the ID ops2 keeps it. The second Operations account gets one nobody can register.
    const taken = join(dir, 'taken.db')
    earlier(
      taken,
      [...five.filter(x => x[1] !== 'sme'), ['ops2', 'sme', 'an-owner-password']],
      seed('offers'),
    ).close()
    await start(false, taken)
    await t.test('an owner account called ops2 is left alone', async () => {
      const owner = await send('login', { account: 'ops2', pass: 'an-owner-password' })
      assert.deepEqual([owner.json.actor, owner.json.seat], ['sme', undefined])
      const second = await send('login', { account: 'ops2.desk', pass: 'desk2-27' })
      assert.deepEqual([second.json.actor, second.json.seat, second.json.owner], ['ops', 1, 'ops2'])
    })
  } finally {
    await stop()
    rmSync(dir, { force: true, recursive: true })
  }
})
test('V12 a query half-checked before the upgrade starts its checks again', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'valo-'))
  const file = join(dir, 'half.db')
  try {
    // What the single earlier account could leave behind: it checked the journal and named a second
    // reviewer itself. Nothing in the ticket says who did either.
    const s = seed('dispute')
    Object.assign(s.tickets[0], {
      status: 'Assigned',
      owner: 'Operations · 02',
      checks: { journal: 'No matching entry', receipt: 'Requested', second: 'Operations · 01' },
    })
    for (const event of ['Acknowledged', 'Assigned to Operations · 02', 'Case journal checked'])
      s.tickets[0].log.push({ day: s.day, at: null, actor: 'ops', event })
    s.tickets[0].log.push(
      { day: s.day, at: null, actor: 'ops', event: 'Independent receipt requested' },
      { day: s.day, at: null, actor: 'ops', event: 'Second review by Operations · 01' },
    )
    earlier(file, five, s).close()
    await start(false, file)
    const one = await send('login', { account: 'ops', pass: 'desk-27' })
    const two = await send('login', { account: 'ops2', pass: 'desk2-27' })
    let v = s.version
    const act = async (session, data) => {
      const r = await send(
        'action',
        { id: randomUUID(), version: v, account: session.json.account, data: { id: 0, ...data } },
        session.cookie,
      )
      if (r.status === 200) v = r.json.version
      return r
    }
    const close = { action: 'resolve', answer: 'No entry matches', outcome: 'unmatched' }
    await t.test('neither account can close it or review it as it stands', async () => {
      assert.deepEqual(
        [(await act(two, close)).json.error, (await act(one, close)).json.error],
        [
          'Check the case journal before closing a payment query.',
          'Operations · 02 holds this ticket. Take it over first.',
        ],
      )
      assert.equal(
        (await act(one, { action: 'investigate', step: 'second' })).json.error,
        'The handler must check the case journal first.',
      )
      assert.equal(v, s.version)
    })
    await t.test(
      'the handler checks again and only then can the other account review',
      async () => {
        const again = await act(two, { action: 'investigate', step: 'journal' })
        assert.deepEqual(again.json.tickets[0].checks, {
          journal: 'No matching entry',
          receipt: 'Requested',
          by: 'Operations · 02',
        })
        assert.equal(
          (await act(two, close)).json.error,
          'The other handler must review this query before it closes.',
        )
        assert.equal((await act(one, { action: 'investigate', step: 'second' })).status, 200)
        const done = await act(two, close)
        assert.deepEqual(
          [done.status, done.json.tickets[0].status, done.json.tickets[0].outcome],
          [200, 'Resolved', 'unmatched'],
        )
        assert.deepEqual(
          done.json.tickets[0].log.slice(-3).map(x => [x.event, x.by]),
          [
            ['Case journal checked', 'Operations · 02'],
            ['Second review by Operations · 01', 'Operations · 01'],
            ['Resolved', 'Operations · 02'],
          ],
        )
      },
    )
    await t.test('loading a sample is recorded under the handler who did it', async () => {
      const r = await act(two, { action: 'reset', stage: 'late', confirm: true })
      assert.equal(r.status, 200)
      assert.deepEqual(
        [r.json.audit.at(-1).event, r.json.audit.at(-1).by, r.json.audit.at(-1).id],
        ['Sample loaded: late', 'Operations · 02', r.json.version],
      )
      const db = new DatabaseSync(file, { readOnly: true })
      assert.deepEqual(
        Object.values(
          db.prepare('SELECT actor, event, handler FROM audit ORDER BY seq DESC LIMIT 1').get(),
        ),
        ['ops', 'Sample loaded: late', 'Operations · 02'],
      )
      db.close()
      // The next decision follows it, and its row keeps its own number.
      const next = await act(one, { action: 'access', user: 'grove', pause: true })
      assert.deepEqual(
        next.json.audit.slice(-2).map(x => [x.event, x.by]),
        [
          ['Sample loaded: late', 'Operations · 02'],
          ['Lender B access paused', 'Operations · 01'],
        ],
      )
    })
  } finally {
    await stop()
    rmSync(dir, { force: true, recursive: true })
  }
})
test('servers started together on one database all become ready', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'valo-'))
  const go = async (file, n) => {
    const all = Array.from({ length: n }, (_, i) =>
      spawn(process.execPath, ['server.mjs'], {
        env: { ...process.env, PORT: String(port + 11 + i), VALO_DB: file },
      }),
    )
    const errors = []
    try {
      // Each one either says that it is ready or stops.
      return await Promise.all(
        all.map(c => {
          c.stderr.on('data', m => errors.push(String(m)))
          return Promise.race([
            once(c.stdout, 'data').then(() => 'ready'),
            once(c, 'exit').then(() => 'stopped: ' + errors.join('').slice(0, 300)),
          ])
        }),
      )
    } finally {
      for (const c of all)
        if (c.exitCode === null) {
          c.kill()
          await once(c, 'exit')
        }
    }
  }
  const users = file => {
    const db = new DatabaseSync(file, { readOnly: true })
    const n = db.prepare('SELECT COUNT(*) AS n FROM users').get().n
    const seats = db.prepare("SELECT COUNT(*) AS n FROM users WHERE role='ops'").get().n
    db.close()
    return [n, seats]
  }
  try {
    // No file yet: one server makes the accounts and the sample, the others wait and find them.
    const fresh = join(dir, 'fresh.db')
    assert.deepEqual(await go(fresh, 4), ['ready', 'ready', 'ready', 'ready'])
    assert.deepEqual(users(fresh), [6, 2])
    // A file from the earlier version: one server rebuilds the table and adds the second account.
    const old = join(dir, 'old.db')
    earlier(old, five, seed('offers')).close()
    assert.deepEqual(await go(old, 4), ['ready', 'ready', 'ready', 'ready'])
    assert.deepEqual(users(old), [6, 2])
  } finally {
    rmSync(dir, { force: true, recursive: true })
  }
})
