import assert from 'node:assert/strict'
import { test } from 'node:test'
import sharp from 'sharp'
import { pdf } from './sample-pdf.mjs'
import { normalizeScan, ScanError } from './scans.mjs'

const photo = (width = 120, height = 80) =>
  sharp({
    create: { width, height, channels: 3, background: '#156e5d' },
  })

test('normalises PNG and oriented JPEG images, dropping metadata', async () => {
  const png = await photo(4000, 2000).png().toBuffer()
  const [scan] = await normalizeScan(png, 'image/png')
  const resized = await sharp(scan).metadata()
  assert.equal(resized.width, 2000)
  assert.equal(resized.height, 1000)
  assert.equal(resized.format, 'jpeg')
  const input = await photo().withMetadata({ orientation: 6 }).jpeg().toBuffer()
  const [output] = await normalizeScan(input, 'image/jpeg')
  const info = await sharp(output).metadata()
  assert.equal(info.format, 'jpeg')
  assert.equal(info.width, 80)
  assert.equal(info.height, 120)
  assert.equal(info.exif, undefined)
  assert.equal(info.icc, undefined)
  assert.equal(info.orientation, undefined)
})

test('rejects oversized, corrupt and mislabeled inputs without reflecting the content', async () => {
  const png = await photo().png().toBuffer()
  const jpeg = await photo().jpeg().toBuffer()
  const broken = Buffer.from(png)
  broken[broken.indexOf('IDAT') + 5] ^= 0xff
  for (const [bytes, mime] of [
    [Buffer.alloc(0), 'image/png'],
    [Buffer.alloc(5 * 1024 * 1024 + 1), 'image/jpeg'],
    [Buffer.from('<svg>sample</svg>'), 'image/png'],
    [Buffer.from('fake passport'), 'application/pdf'],
    [Buffer.concat([jpeg, Buffer.from('extra')]), 'image/jpeg'],
    [png, 'image/jpeg'],
    [jpeg, 'image/png'],
    [jpeg, 'text/html'],
    [jpeg.subarray(0, -10), 'image/jpeg'],
    [broken, 'image/png'],
    [await photo(10001, 1).png().toBuffer(), 'image/png'],
    [await photo(5000, 5000).png().toBuffer(), 'image/png'],
  ]) {
    assert.ok(Buffer.isBuffer(bytes) && typeof mime === 'string')
    await assert.rejects(normalizeScan(bytes, mime), error => {
      assert.ok(error instanceof ScanError)
      assert.doesNotMatch(error.message, /passport|<svg>|libvips|poppler/i)
      return true
    })
  }
})

test('renders PDF pages in order and refuses encrypted, corrupt and overlong PDFs', async () => {
  const input = pdf(2)
  const pages = await normalizeScan(input, 'application/pdf')
  assert.equal(pages.length, 2)
  for (const [index, page] of pages.entries()) {
    const info = await sharp(page).metadata()
    assert.equal(info.format, 'jpeg')
    assert.equal(info.height, 2000)
    assert.equal(info.width, 800 + index * 200)
    assert.ok(!page.includes('%PDF'))
    assert.ok((await sharp(page).stats()).channels[0].min < 100)
  }
  await assert.rejects(normalizeScan(input.subarray(0, -16), 'application/pdf'), ScanError)
  await assert.rejects(
    normalizeScan(Buffer.from('%PDF-1.4\ninvalid\n%%EOF\n'), 'application/pdf'),
    ScanError,
  )
  await assert.rejects(normalizeScan(pdf(6), 'application/pdf'), /one to five/)
  await assert.rejects(normalizeScan(pdf(1, true), 'application/pdf'), /unencrypted/)
})
