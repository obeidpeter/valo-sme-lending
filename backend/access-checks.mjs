import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { request } from 'node:http'
import { fileURLToPath } from 'node:url'
import { transaction } from './db.mjs'
import { createServer } from './server.mjs'

async function provision(issuer, subject, changeRef, status) {
  const child = spawn(
    process.execPath,
    [
      fileURLToPath(new URL('./admin.mjs', import.meta.url)),
      'provision',
      '--subject-stdin',
      'reviewer',
    ],
    {
      env: {
        ...process.env,
        MIGRATION_DATABASE_URL: process.env.TEST_DATABASE_URL,
        OIDC_ISSUER: issuer,
        PILOT_CHANGE_REF: changeRef,
      },
    },
  )
  let output = ''
  child.stdout.on('data', chunk => {
    output += chunk
  })
  child.stderr.on('data', chunk => {
    output += chunk
  })
  const done = once(child, 'close')
  child.stdin.end(subject + '\n')
  const [code] = await done
  assert.equal(code, status)
  assert.ok(!output.includes(subject))
}

// Real session cookies, state consumption, app role and database transactions.
// The test provider can run a revocation after a callback consumed its pending row.
async function browser(runtime, issuer) {
  const origin = 'https://access.test'
  let returning
  const provider = {
    async start() {
      const state = randomUUID()
      return { pending: { state }, url: 'https://login.test/?state=' + state }
    },
    async finish() {
      const { subject, revoke } = returning
      if (revoke) await revoke()
      return { subject, accessToken: randomUUID() }
    },
  }
  const authenticate = async () => ({
    issuer,
    subject: returning.subject,
    mfa: true,
    expiresAt: Math.floor(Date.now() / 1000) + 300,
  })
  const app = createServer({ pool: runtime, authenticate, web: { origin, provider } })
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  const address = app.address()
  assert.ok(address && typeof address === 'object')
  const port = address.port
  async function send(method, path, status, Cookie = '') {
    const req = request({
      host: '127.0.0.1',
      port,
      method,
      path,
      headers: { Host: 'access.test', Origin: origin, Cookie },
    })
    const [response] = await once(req.end(), 'response')
    response.resume()
    assert.equal(response.statusCode, status)
    return response.headers
  }
  const start = async () => {
    const headers = await send('POST', '/auth/login', 303)
    const cookie = headers['set-cookie'][0].split(';')[0]
    return { cookie, state: new URL(headers.location).searchParams.get('state') }
  }
  const signIn = async ({ cookie, state }, account, expired = false, revoke = undefined) => {
    returning = { subject: account.subject, revoke }
    const headers = await send('GET', '/auth/callback?state=' + state, 303, cookie)
    assert.equal(headers.location, expired ? '/?error=expired' : '/')
    if (!expired) return headers['set-cookie'].at(-1).split(';')[0]
  }
  const me = (cookie, status) => send('GET', '/v1/me', status, cookie)
  return { start, signIn, me, close: () => app[Symbol.asyncDispose]() }
}

export async function checkAccess(t, { fixture, account, expect, pool, admin, token, runtime }) {
  const { owner, shop } = await fixture()
  const {
    rows: [{ issuer }],
  } = await pool.query('SELECT issuer FROM pilot.accounts WHERE id=$1', [owner.id])
  await t.test(
    'membership grants and cascading revocations are audited atomically without identity data',
    async () => {
      const subject = randomUUID()
      await provision(issuer, subject, 'invalid ticket', 1)
      await provision(issuer, subject, 'CHG-345', 0)
      const auth = await token(subject, true)
      const { id } = await expect(auth, '/v1/me', 200)
      const path = '/v1/smes/' + shop.id + '/loans'
      await admin('grant', subject, shop.id)
      await assert.rejects(admin('grant', subject, shop.id))
      await expect(auth, path, 200)
      for (const permission of ['grant-release', 'grant-reconcile', 'grant-admin'])
        await admin(permission, subject, shop.id)
      await admin('revoke', subject, shop.id)
      await expect(auth, path, 404)
      const { stdout } = await admin('audit')
      assert.ok(!stdout.includes(subject) && !stdout.includes(issuer))
      const rows = JSON.parse(stdout)
      const entries = rows.filter(e => e.account_id === id).reverse()
      assert.equal(entries[0].change_ref, 'CHG-345')
      assert.equal(entries[0].account_role, 'reviewer')
      assert.equal(entries[0].action, 'provision')
      assert.ok(entries.every(e => e.operator_name && e.actor_id === null))
      assert.ok(entries.slice(1).every(e => e.sme_id === shop.id))
      assert.deepEqual(
        entries
          .slice(1)
          .map(e => e.action)
          .sort(),
        [
          'grant',
          'grant-admin',
          'grant-reconcile',
          'grant-release',
          'revoke',
          'revoke-admin',
          'revoke-reconcile',
          'revoke-release',
        ],
      )
      const page = JSON.parse((await admin('audit', entries[1].id)).stdout)
      assert.equal(page[0].id, entries[0].id)
      assert.ok(
        rows.some(e => e.action === 'grant' && e.actor_id === owner.id && e.sme_id === shop.id),
      )
    },
  )

  await t.test(
    'runtime cannot read or alter the access trail or invoke the emergency function',
    async () => {
      for (const command of [
        'SELECT * FROM pilot.access_events',
        'DELETE FROM pilot.access_events WHERE false',
        "INSERT INTO pilot.access_events(action) VALUES ('revoke-all-sessions')",
        'SELECT pilot.revoke_sessions(NULL)',
      ])
        await assert.rejects(
          transaction(runtime, async db => {
            await db.query('SET LOCAL ROLE valo_api')
            await db.query(command)
          }),
          { code: '42501' },
        )
    },
  )

  await t.test(
    'targeted revocation cancels matching sessions and callbacks without disabling other users',
    async () => {
      const other = await account('owner')
      const { start, signIn, me, close } = await browser(runtime, issuer)
      try {
        const first = await signIn(await start(), owner)
        const second = await signIn(await start(), other)
        const pending = await start()
        const unaffected = await start()
        await me(first, 200)
        await signIn(await start(), owner, true, () => admin('revoke-sessions', owner.subject))
        await me(first, 401)
        await me(second, 200)
        await signIn(pending, owner, true)
        await me(await signIn(unaffected, other), 200)
        await expect(owner.auth, '/v1/me', 200)
        const next = await signIn(await start(), owner)
        await admin('disable', owner.subject)
        await me(next, 401)
        await expect(owner.auth, '/v1/me', 403)
        await me(second, 200)
        const rows = JSON.parse((await admin('audit')).stdout).filter(
          e => e.account_id === owner.id,
        )
        assert.equal(rows[0].action, 'revoke-sessions')
        assert.equal(rows[0].sessions_removed, '1')
        assert.equal(rows[1].action, 'disable')
        assert.equal(rows[2].sessions_removed, '1')
      } finally {
        await close()
      }
    },
  )

  await t.test(
    'global revocation requires confirmation and invalidates all cookies and pending sign-ins',
    async () => {
      const actor = await account('owner')
      const { start, signIn, me, close } = await browser(runtime, issuer)
      try {
        const cookie = await signIn(await start(), actor)
        const pending = await start()
        await assert.rejects(admin('revoke-all-sessions'))
        await me(cookie, 200)
        await signIn(await start(), actor, true, () => admin('revoke-all-sessions', '--confirm'))
        await me(cookie, 401)
        await signIn(pending, actor, true)
        const [event] = JSON.parse((await admin('audit')).stdout)
        assert.equal(event.action, 'revoke-all-sessions')
        assert.ok(Number(event.sessions_removed) >= 2)
        assert.equal((await pool.query('SELECT 1 FROM pilot.browser_sessions')).rowCount, 0)
      } finally {
        await close()
      }
    },
  )
}
