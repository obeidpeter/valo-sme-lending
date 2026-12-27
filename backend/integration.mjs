// Use a disposable PostgreSQL cluster. Setup creates the application role and needs CREATEROLE.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose'
import { createAuthenticator } from './auth.mjs'
import { checkRuntime, openPool } from './db.mjs'
import { migrate } from './migrate.mjs'
import { createServer } from './server.mjs'
import { checkSessions } from './session-checks.mjs'
import { execute } from './service.mjs'
import { checkUnderwriting } from './underwriting-checks.mjs'
import { checkFunding } from './funding-checks.mjs'
import { checkServicing } from './servicing-checks.mjs'
import { checkOperations } from './operations-checks.mjs'
import { checkAccess } from './access-checks.mjs'
import { checkRuntimeService } from './runtime-checks.mjs'
import {
  checkVerification,
  prepareApproval,
  prepareEvidence,
  files,
} from './verification-checks.mjs'

const config = {
  issuer: 'https://issuer.example.test',
  audience: 'valo-integration',
  jwksUrl: 'https://issuer.example.test/keys',
}

async function identityProvider() {
  const { privateKey, publicKey } = await generateKeyPair('RS256')
  const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: 'test' }] })
  return {
    authenticate: createAuthenticator(config, jwks),
    token: (subject, mfa = false) =>
      new SignJWT({ amr: mfa ? ['pwd', 'mfa'] : ['pwd'] })
        .setProtectedHeader({ alg: 'RS256', typ: 'at+jwt', kid: 'test' })
        .setSubject(subject)
        .setIssuer(config.issuer)
        .setAudience(config.audience)
        .setIssuedAt()
        .setExpirationTime('5m')
        .sign(privateKey),
  }
}

test('PostgreSQL backend over HTTP', async t => {
  const connectionString = process.env.TEST_DATABASE_URL
  assert.ok(connectionString, 'Set TEST_DATABASE_URL to a disposable PostgreSQL cluster.')
  const pool = openPool(connectionString)
  await pool.query(`DO $$
    BEGIN
      IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'valo_api') THEN
        CREATE ROLE valo_api NOLOGIN;
      END IF;
    END $$`)
  await migrate(pool)
  await migrate(pool)

  // Give the server its own non-owner login, as in deployment. Only fixtures use the admin pool.
  await assert.rejects(checkRuntime(pool), /unprivileged/)
  const accountName = 'test_' + randomUUID().replaceAll('-', '')
  const runtimeUrl = new URL(connectionString)
  runtimeUrl.username = accountName
  runtimeUrl.password = randomUUID()
  await pool.query(`CREATE ROLE ${accountName} LOGIN NOINHERIT PASSWORD '${runtimeUrl.password}'`)
  const runtime = openPool(runtimeUrl.href)
  t.after(async () => {
    await runtime.end()
    await pool.query(`DROP ROLE ${accountName}`)
    await pool.end()
  })
  await pool.query(`GRANT valo_api TO ${accountName}`)
  await checkRuntime(runtime)
  const { authenticate, token } = await identityProvider()
  const server = createServer({ pool: runtime, authenticate })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    server.close()
    await once(server, 'close')
  })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const url = 'http://127.0.0.1:' + address.port
  const admin = (...args) =>
    promisify(execFile)(
      process.execPath,
      [fileURLToPath(new URL('./admin.mjs', import.meta.url)), ...args],
      {
        env: {
          ...process.env,
          MIGRATION_DATABASE_URL: connectionString,
          OIDC_ISSUER: config.issuer,
        },
      },
    )

  async function account(role) {
    const subject = randomUUID()
    const {
      rows: [row],
    } = await pool.query(
      'INSERT INTO pilot.accounts (issuer, subject, role) VALUES ($1, $2, $3) RETURNING id',
      [config.issuer, subject, role],
    )
    return { id: row.id, subject, auth: await token(subject, role === 'reviewer') }
  }

  async function request(auth, path, body = undefined, key = undefined) {
    const write = body !== undefined
    const put =
      write &&
      /\/(?:onboarding|verification|review|underwriting(?:\/preview)?|administration|collections)$/.test(
        path,
      )
    const response = await fetch(url + path, {
      method: put ? 'PUT' : write ? 'POST' : 'GET',
      headers: {
        ...(auth && { Authorization: 'Bearer ' + auth }),
        ...(write && { 'Content-Type': 'application/json' }),
        ...(write && !put && key !== '' && { 'Idempotency-Key': key ?? randomUUID() }),
      },
      body: JSON.stringify(body),
    })
    return { status: response.status, data: await response.json() }
  }

  async function expect(auth, path, status, body = undefined, key = undefined) {
    const response = await request(auth, path, body, key)
    assert.equal(response.status, status, path + ' ' + JSON.stringify(response.data))
    return response.data
  }

  const smes = '/v1/smes'
  const loans = sme => smes + '/' + sme.id + '/loans'
  const order = { principalKobo: 200000000, purpose: 'Buy stock', consent: true }
  const review = { version: 1, status: 'in_review' }

  await t.test('browser sign-in, session rotation, origin and expiry', async () => {
    const owner = await account('owner')
    await checkSessions(runtime, { issuer: config.issuer, subject: owner.subject, mfa: false })
  })

  async function fixture() {
    const owner = await account('owner')
    const reviewer = await account('reviewer')
    const shop = await expect(owner.auth, smes, 201, { name: 'Sample shop' })
    await pool.query('INSERT INTO pilot.memberships (account_id, sme_id) VALUES ($1, $2)', [
      reviewer.id,
      shop.id,
    ])
    return { owner, reviewer, path: loans(shop), shop }
  }

  await t.test(
    'valid identity, active account, membership and reviewer MFA are all required',
    async () => {
      await expect(null, smes, 401)
      await expect('invalid', smes, 401)
      const subject = randomUUID()
      const auth = await token(subject)
      assert.equal(
        (await expect(auth, smes, 403)).error,
        'Invitation required or account disabled.',
      )
      await admin('provision', subject, 'owner')
      assert.deepEqual((await expect(auth, smes, 200)).smes, [])
      const { owner, reviewer, path, shop } = await fixture()
      assert.deepEqual(await expect(owner.auth, '/v1/me', 200), {
        id: owner.id,
        role: 'owner',
        profile: null,
      })
      await expect(await token(reviewer.subject), path, 403)
      await expect(reviewer.auth, path, 200)
      await expect(reviewer.auth, smes, 403, { name: 'Another shop' })
      await expect(reviewer.auth, path, 403, order)
      const loan = await expect(owner.auth, path, 201, order)
      const changes = path + '/' + loan.id + '/transitions'
      const key = randomUUID()
      const first = await expect(reviewer.auth, changes, 200, review, key)
      assert.deepEqual(await expect(reviewer.auth, changes, 200, review, key), first)
      await admin('revoke', reviewer.subject, shop.id)
      await expect(reviewer.auth, path, 404)
      await expect(reviewer.auth, changes, 404, review, key)
      await admin('disable', owner.subject)
      await expect(owner.auth, path, 403)
    },
  )

  await t.test('switching accounts blocks stale profile and SME writes', async () => {
    const owner = await account('owner')
    const identity = { issuer: config.issuer, subject: owner.subject, mfa: false }
    const expectedAccount = randomUUID()
    const body = { displayName: 'Sample owner', acknowledged: true }
    await assert.rejects(execute(runtime, identity, { onboarding: true, expectedAccount, body }), {
      status: 409,
    })
    const write = { expectedAccount, key: randomUUID(), body: { name: 'Sample shop' } }
    await assert.rejects(execute(runtime, identity, write), { status: 409 })
    assert.equal((await expect(owner.auth, '/v1/me', 200)).profile, null)
    assert.deepEqual((await expect(owner.auth, smes, 200)).smes, [])
    await execute(runtime, identity, { onboarding: true, expectedAccount: owner.id, body })
    assert.equal((await expect(owner.auth, '/v1/me', 200)).profile.displayName, body.displayName)
  })

  await t.test(
    'profiles belong to the signed-in account and survive concurrent retries',
    async () => {
      const { owner, reviewer } = await fixture()
      const path = '/v1/onboarding'
      const body = { displayName: 'Sample owner', acknowledged: true }
      await expect(null, path, 401, body)
      for (const invalid of [
        { displayName: 'Sample owner' },
        { ...body, acknowledged: 'true' },
        { ...body, displayName: ' ' },
        { ...body, displayName: 'x'.repeat(81) },
        { ...body, role: 'reviewer' },
        { ...body, institution: 'Sample lender' },
        { ...body, accountId: reviewer.id },
      ])
        await expect(owner.auth, path, 400, invalid)
      assert.equal((await expect(owner.auth, '/v1/me', 200)).profile, null)
      const [saved, retry] = await Promise.all([
        expect(owner.auth, path, 200, body),
        expect(owner.auth, path, 200, { ...body, displayName: ' Sample owner ' }),
      ])
      assert.deepEqual(retry, saved)
      assert.equal(saved.profile.displayName, body.displayName)
      assert.equal(saved.profile.institution, null)
      assert.ok(Date.parse(saved.profile.completedAt))
      await expect(owner.auth, path, 409, { ...body, displayName: 'Different owner' })
      assert.deepEqual(await expect(await token(owner.subject), '/v1/me', 200), saved)
      assert.equal((await expect(reviewer.auth, '/v1/me', 200)).profile, null)
    },
  )

  await t.test(
    'reviewer onboarding requires MFA and an institution and grants no access',
    async () => {
      const reviewer = await account('reviewer')
      const path = '/v1/onboarding'
      const details = { displayName: 'Sample reviewer', acknowledged: true }
      const body = { ...details, institution: 'Example finance' }
      const denied = await expect(await token(reviewer.subject), path, 403, body)
      assert.equal(denied.error, 'Lenders must sign in with multi-factor authentication.')
      await expect(reviewer.auth, path, 400, details)
      await expect(reviewer.auth, path, 400, { ...body, acknowledged: false })
      await expect(reviewer.auth, path, 400, { ...body, institution: 'x'.repeat(121) })
      const saved = await expect(reviewer.auth, path, 200, body)
      assert.equal(saved.role, 'reviewer')
      assert.equal(saved.profile.institution, body.institution)
      assert.deepEqual(await expect(reviewer.auth, path, 200, body), saved)
      await expect(reviewer.auth, path, 409, { ...body, institution: 'Another lender' })
      assert.deepEqual(await expect(reviewer.auth, '/v1/me', 200), saved)
      assert.deepEqual((await expect(reviewer.auth, smes, 200)).smes, [])
    },
  )

  await t.test(
    'two businesses submit concurrently with isolated lists, reads and writes',
    async () => {
      const [a, b] = await Promise.all([fixture(), fixture()])
      const key = randomUUID()
      const [one, two] = await Promise.all(
        [a, b].map(x => expect(x.owner.auth, x.path, 201, order, key)),
      )
      assert.notEqual(one.id, two.id)
      assert.equal(one.smeId, a.shop.id)
      assert.equal(two.smeId, b.shop.id)
      for (const actor of [a.owner, a.reviewer]) {
        const visible = await expect(actor.auth, smes, 200)
        assert.deepEqual(
          visible.smes.map(s => s.id),
          [a.shop.id],
        )
        const list = await expect(actor.auth, a.path, 200)
        assert.deepEqual(
          list.loans.map(loan => loan.id),
          [one.id],
        )
        await expect(actor.auth, b.path, 404)
        await expect(actor.auth, b.path + '/' + two.id, 404)
        await expect(actor.auth, a.path + '/' + two.id, 404)
      }
      await expect(a.owner.auth, b.path, 404, order)
      await expect(a.reviewer.auth, b.path + '/' + two.id + '/transitions', 404, review)
      await expect(a.reviewer.auth, a.path + '/' + two.id + '/transitions', 404, review)
      const untouched = await expect(b.owner.auth, b.path + '/' + two.id, 200)
      assert.equal(untouched.version, 1)
    },
  )

  await t.test(
    'a retry creates one record, while a new request preserves previous loans',
    async () => {
      const { owner, reviewer, path } = await fixture()
      const key = randomUUID()
      const submit = () => expect(owner.auth, path, 201, order, key)
      const [first, replay] = await Promise.all([submit(), submit()])
      assert.deepEqual(replay, first)
      const reordered = {
        purpose: order.purpose,
        consent: true,
        principalKobo: order.principalKobo,
      }
      assert.deepEqual(await expect(owner.auth, path, 201, reordered, key), first)
      assert.equal(first.status, 'submitted')
      assert.equal(first.principalKobo, order.principalKobo)
      await expect(owner.auth, path, 409, { ...order, principalKobo: 90000000 }, key)
      const resource = path + '/' + first.id
      const changes = resource + '/transitions'
      await expect(owner.auth, changes, 403, review)
      const next = await expect(reviewer.auth, changes, 200, review)
      assert.equal(next.version, 2)
      assert.equal(next.status, 'in_review')
      await expect(reviewer.auth, changes, 409, { version: 1, status: 'approved' })
      await expect(reviewer.auth, changes, 400, { version: 2, status: 'declined' })
      await expect(reviewer.auth, changes, 200, {
        version: 2,
        status: 'declined',
        reason: 'Invoice missing',
      })
      await expect(owner.auth, changes, 409, { version: 3, status: 'withdrawn' })
      assert.deepEqual(await submit(), first)

      const second = await expect(owner.auth, path, 201, { ...order, purpose: 'Restock shelves' })
      assert.notEqual(second.id, first.id)
      const result = await expect(owner.auth, path, 200)
      assert.deepEqual(result.loans.map(loan => loan.id).sort(), [first.id, second.id].sort())
      const history = await expect(owner.auth, resource, 200)
      assert.equal(history.status, 'declined')
      assert.equal(history.events.length, 3)
      assert.equal(history.events.at(-1).reason, 'Invoice missing')
      const { rows } = await pool.query(
        'SELECT actor_id, version, status FROM pilot.loan_events WHERE loan_id = $1 ORDER BY version',
        [first.id],
      )
      assert.deepEqual(rows, [
        { actor_id: owner.id, version: 1, status: 'submitted' },
        { actor_id: reviewer.id, version: 2, status: 'in_review' },
        { actor_id: reviewer.id, version: 3, status: 'declined' },
      ])
    },
  )

  const pilot = { url, request, expect, fixture, pool, token, admin, order, review }
  await checkVerification(t, pilot)
  await checkUnderwriting(t, { ...pilot, account, prepareEvidence, files })
  const funding = { ...pilot, account, prepareApproval, files }
  await checkFunding(t, funding)
  await checkServicing(t, funding)
  await checkOperations(t, funding)
  await checkAccess(t, { ...funding, runtime })
  await checkRuntimeService(t, pool, runtime, runtimeUrl)

  await t.test(
    'a second shop can be added and reviewed without merging loan histories',
    async () => {
      const { owner, reviewer, path } = await fixture()
      const other = await expect(owner.auth, smes, 201, { name: 'Second shop' })
      const loan = await expect(owner.auth, loans(other), 201, order)
      assert.equal((await expect(owner.auth, smes, 200)).smes.length, 2)
      assert.deepEqual((await expect(owner.auth, path, 200)).loans, [])
      const changes = loans(other) + '/' + loan.id + '/transitions'
      await expect(reviewer.auth, changes, 404, review)
      await admin('grant', reviewer.subject, other.id)
      await expect(reviewer.auth, changes, 200, review)
      const evidence = await prepareApproval(url, expect, owner, reviewer, loan)
      const approved = await expect(reviewer.auth, changes, 200, {
        version: 2,
        status: 'approved',
        ...evidence,
      })
      assert.equal(approved.status, 'approved')
      assert.equal(approved.version, 3)
    },
  )

  await t.test(
    'two decisions on the same version commit one transition and one audit event',
    async () => {
      const { owner, reviewer, path } = await fixture()
      const loan = await expect(owner.auth, path, 201, order)
      const resource = path + '/' + loan.id
      const changes = resource + '/transitions'
      const results = await Promise.all([
        request(reviewer.auth, changes, review),
        request(owner.auth, changes, { version: 1, status: 'withdrawn' }),
      ])
      assert.deepEqual(results.map(r => r.status).sort(), [200, 409])
      const current = await expect(owner.auth, resource, 200)
      assert.equal(current.version, 2)
      assert.equal(current.status, results.find(r => r.status === 200).data.status)
      assert.equal(current.events.length, 2)
      const receipts = await pool.query(
        'SELECT version FROM pilot.receipts WHERE loan_id = $1 ORDER BY version',
        [loan.id],
      )
      assert.deepEqual(receipts.rows, [{ version: 1 }, { version: 2 }])
    },
  )

  await t.test('invalid submissions leave no loan and do not consume the retry key', async () => {
    const { owner, path } = await fixture()
    const key = randomUUID()
    await expect(owner.auth, path, 400, order, '')
    for (const input of [
      { consent: false },
      { principalKobo: 1.5 },
      { principalKobo: 0 },
      { principalKobo: Number.MAX_SAFE_INTEGER + 1 },
      { purpose: '   ' },
      { status: 'approved' },
    ]) {
      await expect(owner.auth, path, 400, { ...order, ...input }, key)
    }
    assert.deepEqual((await expect(owner.auth, path, 200)).loans, [])
    await expect(owner.auth, path, 201, order, key)
  })

  await t.test(
    'kobo amounts survive a round trip exactly or are rejected before insert',
    async () => {
      const { owner, path } = await fixture()
      const headers = {
        Authorization: 'Bearer ' + owner.auth,
        'Content-Type': 'application/json',
        'Idempotency-Key': randomUUID(),
      }
      for (const amount of [
        '9007199254740992',
        '9007199254740990.1',
        '1.00000000000000001',
        '2e8',
      ]) {
        const body = `{"consent":true,"principalKobo":${amount},"purpose":"Buy stock"}`
        const response = await fetch(url + path, { method: 'POST', headers, body })
        assert.equal(response.status, 400)
        await response.json()
      }
      const input = { ...order, principalKobo: Number.MAX_SAFE_INTEGER }
      const created = await expect(owner.auth, path, 201, input)
      assert.equal(created.principalKobo, input.principalKobo)
      assert.equal((await expect(owner.auth, path, 200)).loans.length, 1)
    },
  )

  await t.test('loan pages retain all open applications for one shop', async () => {
    const { owner, path } = await fixture()
    assert.equal((await expect(owner.auth, '/v1/me', 200)).id, owner.id)
    const ids = new Set()
    for (let i = 0; i < 51; i++) ids.add((await expect(owner.auth, path, 201, order)).id)
    const first = await expect(owner.auth, path, 200)
    assert.equal(first.loans.length, 50)
    const last = await expect(owner.auth, path + '?after=' + first.next, 200)
    assert.equal(last.next, null)
    assert.equal(last.loans.length, 1)
    assert.deepEqual(new Set([...first.loans, ...last.loans].map(item => item.id)), ids)
    await expect(owner.auth, path + '?after=invalid', 400)
  })

  await t.test(
    'browser sessions are digest-scoped and cleanup removes only expired rows',
    async () => {
      const db = await pool.connect()
      const mine = randomBytes(32)
      const other = randomBytes(32)
      const expired = randomBytes(32)
      try {
        await db.query('BEGIN')
        await db.query(
          `INSERT INTO pilot.browser_sessions (digest, kind, data, expires_at)
         VALUES ($1, 'session', '{}', now() + interval '5 minutes'), ($2, 'pending', '{}', now())`,
          [other, expired],
        )
        await db.query('SET LOCAL ROLE valo_api')
        const visible = 'SELECT digest FROM pilot.browser_sessions'
        assert.equal((await db.query(visible)).rowCount, 0)
        await db.query("SELECT set_config('pilot.browser', $1, true)", [mine.toString('hex')])
        await db.query(
          `INSERT INTO pilot.browser_sessions (digest, kind, data, expires_at)
         VALUES ($1, 'pending', '{}', now() + interval '1 minute')`,
          [mine],
        )
        assert.deepEqual((await db.query(visible)).rows, [{ digest: mine }])
        await db.query('SELECT pilot.purge_expired_browser_sessions()')
        const removed = await db.query('DELETE FROM pilot.browser_sessions RETURNING digest')
        assert.deepEqual(removed.rows, [{ digest: mine }])
        await db.query('RESET ROLE')
        const remaining = await db.query(visible + ' WHERE digest IN ($1, $2, $3)', [
          mine,
          other,
          expired,
        ])
        assert.deepEqual(remaining.rows, [{ digest: other }])
      } finally {
        await db.query('ROLLBACK')
        db.release()
      }
    },
  )

  await t.test('the API role cannot see unscoped loans or modify historical events', async () => {
    const { owner, path } = await fixture()
    const loan = await expect(owner.auth, path, 201, order)
    const db = await pool.connect()
    try {
      await db.query('BEGIN')
      await db.query('SET LOCAL ROLE valo_api')
      assert.equal((await db.query('SELECT account_id FROM pilot.profiles')).rowCount, 0)
      assert.equal((await db.query('SELECT id FROM pilot.loans')).rowCount, 0)
      assert.equal((await db.query('SELECT loan_id FROM pilot.loan_events')).rowCount, 0)
      await assert.rejects(
        db.query('UPDATE pilot.loan_events SET status = status WHERE loan_id = $1', [loan.id]),
        { code: '42501' },
      )
    } finally {
      await db.query('ROLLBACK')
      db.release()
    }
  })
})
