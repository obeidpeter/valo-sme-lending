// Playwright only. Both servers stay on loopback and only this process holds the test signing key.
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import http from 'node:http'
import { createInterface } from 'node:readline'
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose'
import { createAuthenticator } from './auth.mjs'
import { checkRuntime, openPool } from './db.mjs'
import { migrate } from './migrate.mjs'
import { createServer } from './server.mjs'

const config = {
  issuer: 'https://browser.example.test',
  audience: 'valo-browser-test',
  jwksUrl: 'https://browser.example.test/keys',
}
const owner = randomUUID()
const reviewer = randomUUID()
const checker = randomUUID()
const choices = [
  { label: 'SME owner', subject: owner },
  { label: 'Lender', subject: reviewer, mfa: true },
  { label: 'Release officer', subject: checker, mfa: true },
  { label: 'No MFA', subject: reviewer },
  { label: 'Not invited', subject: randomUUID() },
  { label: 'Cancel' },
]

async function listen(server, port) {
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  return 'http://127.0.0.1:' + server.address().port
}

// The browser chooses a test identity on a separate origin. The callback gets only an opaque code.
async function fixtureProvider(origin) {
  const { privateKey, publicKey } = await generateKeyPair('RS256')
  const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: 'browser' }] })
  const authenticate = createAuthenticator(config, jwks)
  const flows = new Map()
  const approval = http.createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const url = new URL(req.url, 'http://127.0.0.1')
    const state = url.searchParams.get('state')
    const flow = flows.get(state)
    if (!flow || flow.code || req.method !== 'GET') return res.writeHead(404).end()
    if (url.pathname === '/authorize') {
      const links = choices.map(
        ({ label }, i) => `<a href="/choose/${i}?state=${state}">${label}</a>`,
      )
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      return res.end('<!doctype html><title>Test sign-in</title>' + links.join('<br>'))
    }
    const choice = choices.find((_, i) => url.pathname === '/choose/' + i)
    if (!choice) return res.writeHead(404).end()
    const callback = new URL('/auth/callback', origin)
    callback.searchParams.set('state', state)
    if (choice.subject) {
      flow.choice = choice
      flow.code = randomUUID()
      callback.searchParams.set('code', flow.code)
    } else {
      flows.delete(state)
      callback.searchParams.set('error', 'access_denied')
    }
    res.writeHead(302, { Location: callback.href }).end()
  })
  const site = await listen(approval, Number(process.env.TEST_PROVIDER_PORT || 0))
  const provider = {
    async start() {
      const state = randomBytes(32).toString('base64url')
      const pending = {
        state,
        nonce: randomBytes(32).toString('base64url'),
        verifier: randomBytes(32).toString('base64url'),
      }
      flows.set(state, { ...pending })
      return { url: site + '/authorize?state=' + state, pending }
    },
    async finish(url, pending) {
      assert.equal(url.href.split('?')[0], origin + '/auth/callback')
      const flow = flows.get(pending.state)
      flows.delete(pending.state)
      assert.ok(flow?.code && flow.code === url.searchParams.get('code'))
      assert.equal(url.searchParams.get('state'), flow.state)
      assert.equal(pending.nonce, flow.nonce)
      assert.equal(pending.verifier, flow.verifier)
      const { subject, mfa } = flow.choice
      const accessToken = await new SignJWT({ amr: mfa ? ['pwd', 'mfa'] : ['pwd'] })
        .setProtectedHeader({ alg: 'RS256', typ: 'at+jwt', kid: 'browser' })
        .setSubject(subject)
        .setIssuer(config.issuer)
        .setAudience(config.audience)
        .setIssuedAt()
        .setExpirationTime('5m')
        .sign(privateKey)
      return { accessToken, subject }
    },
  }
  return { approval, provider, authenticate }
}

async function commands(admin, origin) {
  const permissions = new Map([
    ['grant-release', ['release_grants', checker]],
    ['grant-reconcile', ['reconciliation_grants', checker]],
    ['grant-admin', ['administration_grants', reviewer]],
  ])
  const input = createInterface({ input: process.stdin })
  const stop = () => input.close()
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  console.log(origin)
  for await (const line of input) {
    if (line === 'stop') break
    const match =
      /^(grant|grant-release|grant-reconcile|grant-admin|revoke|age) ([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/.exec(
        line,
      )
    assert.ok(match, 'Expected a fixture command with an SME UUID, or stop.')
    const [, command, sme] = match
    if (command === 'revoke') {
      // Remove only this isolated browser run's reviewer, after its last write.
      const result = await admin.query(
        `DELETE FROM pilot.memberships m USING pilot.accounts a
         WHERE m.account_id=a.id AND m.sme_id=$3 AND a.issuer=$1 AND a.subject=$2`,
        [config.issuer, reviewer, sme],
      )
      assert.equal(result.rowCount, 1)
      console.log('ok')
      continue
    }
    if (command === 'age') {
      // Advance this test case to seven days past the first instalment. Only this
      // fixture's randomly provisioned release reviewer can have made the payment.
      const result = await admin.query(
        `UPDATE pilot.funding_events f SET recorded_at =
           (((now() AT TIME ZONE 'Africa/Lagos')::date - 37) + time '12:00') AT TIME ZONE 'Africa/Lagos'
         FROM pilot.accounts a WHERE a.id=f.actor_id AND a.issuer=$1 AND a.subject=$2
         AND f.sme_id=$3 AND f.status='disbursed'`,
        [config.issuer, checker, sme],
      )
      assert.equal(result.rowCount, 1)
      console.log('ok')
      continue
    }
    if (permissions.has(command)) {
      const [table, subject] = permissions.get(command)
      const grant = await admin.query(
        `INSERT INTO pilot.${table} (account_id, sme_id)
         SELECT a.id, m.sme_id FROM pilot.accounts a JOIN pilot.memberships m ON a.id = m.account_id
         WHERE a.issuer = $1 AND a.subject = $2 AND m.sme_id = $3`,
        [config.issuer, subject, sme],
      )
      assert.equal(grant.rowCount, 1)
      console.log('ok')
      continue
    }
    const result = await admin.query(
      `INSERT INTO pilot.memberships(account_id, sme_id)
       SELECT reviewer.id, s.id FROM pilot.smes s
       JOIN pilot.accounts owner ON owner.id = s.created_by
       JOIN pilot.accounts reviewer ON reviewer.issuer = owner.issuer
       WHERE owner.issuer = $1 AND owner.subject = $2 AND reviewer.subject IN ($3,$4) AND s.id = $5`,
      [config.issuer, owner, reviewer, checker, sme],
    )
    assert.equal(result.rowCount, 2)
    console.log('ok')
  }
}

async function main() {
  const connection = process.env.TEST_DATABASE_URL
  assert.ok(
    connection && process.env.DATABASE_URL === undefined,
    'Use a disposable TEST_DATABASE_URL and unset DATABASE_URL.',
  )
  const port = Number(process.env.TEST_PILOT_PORT || 8767)
  assert.ok(Number.isInteger(port) && port > 0 && port <= 65535)
  const origin = 'http://127.0.0.1:' + port
  const admin = openPool(connection)
  const role = 'browser_' + randomUUID().replaceAll('-', '')
  const cleanup = new globalThis.AsyncDisposableStack()
  cleanup.defer(() => admin.end())
  try {
    await admin.query(`DO $$
      BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'valo_api') THEN
          CREATE ROLE valo_api NOLOGIN;
        END IF;
      END $$`)
    await migrate(admin)
    await admin.query(
      `INSERT INTO pilot.accounts (issuer, subject, role)
       VALUES ($1, $2, 'owner'), ($1, $3, 'reviewer'), ($1, $4, 'reviewer')`,
      [config.issuer, owner, reviewer, checker],
    )
    const runtime = new URL(connection)
    runtime.username = role
    runtime.password = randomUUID()
    await admin.query(`CREATE ROLE ${role} LOGIN NOINHERIT PASSWORD '${runtime.password}'`)
    cleanup.defer(async () => {
      await admin.query(`DROP ROLE ${role}`)
    })
    await admin.query(`GRANT valo_api TO ${role}`)
    const pool = openPool(runtime.href)
    cleanup.defer(() => pool.end())
    await checkRuntime(pool)
    const { approval, provider, authenticate } = await fixtureProvider(origin)
    cleanup.use(approval)
    const options = { pool, authenticate, web: { provider, origin } }
    const app = createServer(options)
    await listen(app, port)
    cleanup.use(app)
    await commands(admin, origin)
  } finally {
    // A Playwright parent may keep its end of the command pipe open while it waits for exit.
    process.stdin.destroy()
    await cleanup.disposeAsync()
  }
}

if (import.meta.main) await main()
