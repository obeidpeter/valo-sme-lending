import assert from 'node:assert/strict'
import { once } from 'node:events'
import { request } from 'node:http'
import { test } from 'node:test'
import { brotliDecompressSync, gunzipSync } from 'node:zlib'
import { createServer } from './server.mjs'

test('compressed assets revalidate without caching private responses', async t => {
  const host = 'pilot.example.test'
  const app = createServer({ pool: null, web: { origin: 'https://' + host }, authenticate: null })
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  t.after(() => app.close())
  const address = app.address()
  assert.ok(address && typeof address === 'object')
  const url = 'http://127.0.0.1:' + address.port
  async function read(path, accept, tag = '', method = 'GET') {
    const headers = { host, 'accept-encoding': accept, 'if-none-match': tag }
    const client = request(url + path, { method, headers })
    const [response] = await once(client.end(), 'response')
    const chunks = []
    for await (const item of response) chunks.push(item)
    return { status: response.statusCode, headers: response.headers, data: Buffer.concat(chunks) }
  }

  for (const path of ['/app.js', '/style.css']) {
    const original = await read(path, 'identity')
    const br = await read(path, 'br, gzip')
    const gzip = await read(path, 'gzip;q=1, br;q=0.4')
    assert.equal(original.status, 200)
    assert.equal(br.headers['content-encoding'], 'br')
    assert.equal(gzip.headers['content-encoding'], 'gzip')
    assert.deepEqual(brotliDecompressSync(br.data), original.data)
    assert.deepEqual(gunzipSync(gzip.data), original.data)
    assert.ok(gzip.data.length < original.data.length / 2)
    assert.ok(br.data.length < original.data.length / 2)
    console.log(path, 'bytes', original.data.length, 'gzip', gzip.data.length, 'br', br.data.length)
    assert.equal(br.headers.vary, 'Accept-Encoding')
    assert.equal(br.headers['cache-control'], 'private, no-cache, must-revalidate')
    assert.ok(br.headers.etag)
    const same = await read(path, 'br', 'W/' + br.headers.etag)
    assert.equal(same.status, 304)
    assert.equal(same.data.length, 0)
    assert.equal((await read(path, 'gzip', br.headers.etag)).status, 200)
    const head = await read(path, 'gzip', '', 'HEAD')
    assert.equal(head.data.length, 0)
    assert.equal(Number(head.headers['content-length']), gzip.data.length)
    assert.equal(head.headers.etag, gzip.headers.etag)
    const raw = await read(path, 'br;q=0, gzip;q=0')
    assert.deepEqual(raw.data, original.data)
    assert.equal((await read(path, '*;q=0')).status, 406)
  }

  const picture = await read('/assets/podium.avif', 'br, gzip')
  assert.equal(picture.headers['content-encoding'], undefined)
  assert.equal((await read('/assets/podium.avif', '', picture.headers.etag)).status, 304)
  for (const path of ['/', '/?error=login', '/app.js?query', '/auth/callback', '/v1/me']) {
    const { headers, status } = await read(path, 'br', '*')
    assert.notEqual(status, 304)
    assert.equal(headers.etag, undefined)
    assert.equal(headers['cross-origin-resource-policy'], 'same-origin')
    assert.equal(headers['x-robots-tag'], 'noindex, nofollow, noarchive')
    assert.equal(headers['cache-control'], 'no-store')
    if (path.startsWith('/v1/') || path.startsWith('/auth/'))
      assert.equal(headers['content-encoding'], undefined)
  }
})
