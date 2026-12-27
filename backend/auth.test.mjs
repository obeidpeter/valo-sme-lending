import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose'
import { createAuthenticator, IdentityUnavailable } from './auth.mjs'

const config = {
  issuer: 'https://login.example.org/tenant',
  audience: 'valo-pilot',
  jwksUrl: 'https://login.example.org/tenant/keys',
}
const { publicKey, privateKey } = await generateKeyPair('RS256')
const jwks = { keys: [{ ...(await exportJWK(publicKey)), kid: 'pilot' }] }
const authenticate = createAuthenticator(config, createLocalJWKSet(jwks))

async function bearer(claims = {}, typ = 'at+jwt', key = privateKey) {
  const now = Math.floor(Date.now() / 1000)
  const token = await new SignJWT({
    iss: config.issuer,
    sub: 'shop-17',
    aud: config.audience,
    iat: now,
    exp: now + 900,
    ...claims,
  })
    .setProtectedHeader({ alg: 'RS256', typ, kid: 'pilot' })
    .sign(key)
  return 'Bearer ' + token
}

test('requires explicit HTTPS identity configuration and a dedicated API audience', () => {
  assert.doesNotThrow(() => createAuthenticator(config))
  for (const invalid of [
    { issuer: undefined },
    { issuer: 'http://login.example.org' },
    { issuer: 'https://login.example.org/?tenant=one' },
    { jwksUrl: 'http://login.example.org/keys' },
    { jwksUrl: 'https://user:pass@login.example.org/keys' },
    { jwksUrl: '' },
    { audience: '' },
    { audience: config.issuer },
  ])
    assert.throws(() => createAuthenticator({ ...config, ...invalid }))
})

test('only the verified identity, expiry and MFA signal are returned', async () => {
  const exp = Math.floor(Date.now() / 1000) + 300
  const who = { issuer: config.issuer, subject: 'shop-17', mfa: false, expiresAt: exp }
  assert.deepEqual(await authenticate(await bearer({ exp, role: 'staff', mfa: true })), who)
  assert.deepEqual(await authenticate(await bearer({ exp, amr: ['pwd'] })), who)
  const staff = await bearer({ exp, aud: [config.audience], amr: ['pwd', 'mfa'] })
  assert.deepEqual(await authenticate(staff), { ...who, mfa: true })
})

test('remote key lookup fails closed and reuses the configured issuer’s key set', async t => {
  let requests = 0
  t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(url, config.jwksUrl)
    requests++
    return requests === 1 ? new Response(null, { status: 503 }) : Response.json(jwks)
  })
  const verify = createAuthenticator(config)
  const token = await bearer()
  await assert.rejects(verify(token), IdentityUnavailable)
  assert.equal((await verify(token)).subject, 'shop-17')
  assert.equal((await verify(token)).subject, 'shop-17')
  assert.equal(requests, 2)
})

test('rejects missing or malformed credentials, provider ID tokens and wrong signing keys', async () => {
  const other = await generateKeyPair('RS256')
  for (const value of [
    undefined,
    'Basic abc',
    'Bearer nonsense',
    'Bearer abc.def.ghi',
    await bearer({}, 'JWT'),
    await bearer({}, 'at+jwt', other.privateKey),
  ])
    await assert.rejects(authenticate(value))
})

test('rejects signed tokens with invalid identity, audience, dates or authentication methods', async () => {
  const now = Math.floor(Date.now() / 1000)
  for (const invalid of [
    { iss: config.issuer + '/' },
    { aud: 'other-api' },
    { aud: [config.audience, 'other-api'] },
    { sub: undefined },
    { sub: ' ' },
    { sub: 'x'.repeat(256) },
    { exp: undefined },
    { iat: undefined },
    { iat: now - 100, exp: now - 1 },
    { exp: now + 3600 },
    { iat: now + 120 },
    { nbf: now + 120 },
    { amr: 'mfa' },
    { amr: ['mfa', 3] },
  ])
    await assert.rejects(authenticate(await bearer(invalid)), JSON.stringify(invalid))
})
