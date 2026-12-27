import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { createProvider } from './provider.mjs'

const config = {
  issuer: 'https://login.example.org',
  authorizationUrl: 'https://login.example.org/authorize',
  tokenUrl: 'https://login.example.org/token',
  jwksUrl: 'https://login.example.org/keys',
  clientId: 'valo-web',
  clientSecret: 'example-secret',
  audience: 'valo-api',
  origin: 'https://app.example.org',
}
const redirect = config.origin + '/auth/callback'

test('requires trusted HTTPS endpoints, a confidential client and a canonical callback origin', () => {
  assert.doesNotThrow(() => createProvider({ ...config, origin: 'http://127.0.0.1:8766' }))
  for (const bad of [
    { origin: 'http://app.example.org' },
    { origin: config.origin + '/' },
    { origin: 'https://example.org/path' },
    { authorizationUrl: 'http://login.example.org/authorize' },
    { tokenUrl: 'https://user:pass@login.example.org/token' },
    { jwksUrl: 'http://login.example.org/keys' },
    { clientSecret: '' },
    { audience: config.clientId },
    { scope: 'profile' },
  ])
    assert.throws(() => createProvider({ ...config, ...bad }))
})

test('authorization code exchange binds the callback, PKCE verifier and signed ID token to one attempt', async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256')
  const jwks = { keys: [{ ...(await exportJWK(publicKey)), kid: 'test' }] }
  let calls = 0
  let idToken
  const provider = createProvider(config, async (url, init) => {
    if (url === config.jwksUrl) return Response.json(jwks)
    calls++
    assert.equal(url, config.tokenUrl)
    assert.equal(init.method, 'POST')
    const auth = new Headers(init.headers).get('authorization')
    assert.match(auth, /^Basic /)
    const credentials = Buffer.from(auth.slice(6), 'base64').toString()
    assert.equal(decodeURIComponent(credentials), config.clientId + ':' + config.clientSecret)
    const body = new URLSearchParams(init.body)
    assert.equal(body.get('code'), 'sample-code')
    assert.equal(body.get('code_verifier'), pending.verifier)
    assert.equal(body.get('redirect_uri'), redirect)
    return Response.json({ token_type: 'Bearer', access_token: 'api-token', id_token: idToken })
  })
  const { url, pending } = await provider.start()
  const params = new URL(url).searchParams
  assert.equal(params.get('client_id'), config.clientId)
  assert.equal(params.get('scope'), 'openid')
  assert.equal(params.get('response_type'), 'code')
  assert.equal(params.get('audience'), config.audience)
  assert.equal(params.get('redirect_uri'), redirect)
  assert.equal(params.get('state'), pending.state)
  assert.equal(params.get('nonce'), pending.nonce)
  assert.equal(params.get('code_challenge_method'), 'S256')
  assert.equal(
    params.get('code_challenge'),
    createHash('sha256').update(pending.verifier).digest('base64url'),
  )
  assert.ok(!url.includes(config.clientSecret) && !url.includes(pending.verifier))

  const callback = new URL(redirect + '?code=sample-code&state=' + pending.state)
  await assert.rejects(provider.finish(callback, (await provider.start()).pending))
  await assert.rejects(provider.finish(new URL('/wrong' + callback.search, config.origin), pending))
  await assert.rejects(
    provider.finish(new URL('https://other.example.org/auth/callback' + callback.search), pending),
  )
  assert.equal(calls, 0)

  const signed = (nonce, key = privateKey) =>
    new SignJWT({ nonce })
      .setProtectedHeader({ alg: 'RS256', kid: 'test' })
      .setIssuer(config.issuer)
      .setAudience(config.clientId)
      .setSubject('owner-1')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(key)
  await assert.rejects(provider.finish(callback, pending))
  idToken = await signed('another-attempt')
  await assert.rejects(provider.finish(callback, pending))
  idToken = await signed(pending.nonce, (await generateKeyPair('RS256')).privateKey)
  await assert.rejects(provider.finish(callback, pending))
  idToken = await signed(pending.nonce)
  assert.deepEqual(await provider.finish(callback, pending), {
    accessToken: 'api-token',
    subject: 'owner-1',
  })
})
