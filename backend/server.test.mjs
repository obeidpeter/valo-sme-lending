import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { IdentityUnavailable } from './auth.mjs'
import { openPool } from './db.mjs'
import { createServer } from './server.mjs'

test('remote PostgreSQL connections require certificate verification', async () => {
  for (const url of [
    undefined,
    'postgresql://user:secret@',
    'postgresql://db.example.org/valo',
    'postgresql://db.example.org/valo?sslmode=no-verify',
    'postgresql://localhost/valo?host=db.example.org',
  ])
    assert.throws(
      () => openPool(url),
      err => !String(err).includes('secret'),
    )

  await openPool('postgresql://db.example.org/valo?sslmode=verify-full').end()
})

test('HTTP errors do not expose details or reach the database', async t => {
  const server = createServer({
    pool: null,
    authenticate: async header => {
      if (!header) throw Error('private token error')
      if (header === 'Bearer unavailable') throw new IdentityUnavailable('private provider error')
      return { issuer: 'test', subject: 'test', mfa: false, expiresAt: 1 }
    },
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const endpoint = 'http://127.0.0.1:' + address.port + '/v1/smes'
  for (const [authorization, status] of [
    ['', 401],
    ['Bearer unavailable', 503],
  ]) {
    const response = await fetch(endpoint, { headers: { authorization: String(authorization) } })
    assert.equal(response.status, status)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.doesNotMatch(await response.text(), /private/)
  }

  const headers = {
    Authorization: 'Bearer valid',
    'Idempotency-Key': randomUUID(),
    'Content-Type': 'application/json',
  }
  for (const [body, status] of [
    ['{}', 401],
    ['bad', 400],
    ['null', 400],
    ['[]', 400],
    ['x'.repeat(8193), 413],
  ]) {
    const response = await fetch(endpoint, { method: 'POST', headers, body: String(body) })
    assert.equal(response.status, status)
    await response.json()
  }
  const wrongType = await fetch(endpoint, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'text/plain' },
    body: '{}',
  })
  assert.equal(wrongType.status, 415)
  await wrongType.json()
})
