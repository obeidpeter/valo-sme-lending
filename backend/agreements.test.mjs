import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { agreementFor } from './agreements.mjs'

const terms = {
  lender: 'Example finance',
  borrower: 'Example store',
  registrationNumber: 'RC100',
  representative: 'Sample owner',
  purpose: 'Packing boxes',
  principalKobo: 25000050,
  rateBps: 900,
  chargeKobo: 2250005,
  totalKobo: 27250055,
  instalmentsKobo: [9083352, 9083352, 9083351],
}
const offer = {
  id: 'pilot-offer',
  supplier: 'Cedar Supplies',
  invoiceRef: 'INV-42',
  issuedAt: new Date('2026-05-01T09:00:00Z'),
  expiresAt: new Date('2026-05-08T09:00:00Z'),
}

test('the download discloses the agreed naira price and final kobo adjustment', () => {
  const { text, digest } = agreementFor(
    'application',
    { ...terms, rationale: 'Internal notes' },
    offer,
  )
  for (const value of [
    'Fictional exercise',
    terms.lender,
    terms.borrower,
    terms.representative,
    terms.registrationNumber,
    offer.supplier,
    offer.invoiceRef,
    offer.issuedAt.toISOString(),
    offer.expiresAt.toISOString(),
    '₦250,000.50',
    '9%',
    '₦22,500.05',
    '₦272,500.55',
    'Day 30  •  ₦90,833.52',
    'Day 60  •  ₦90,833.52',
    'Day 90  •  ₦90,833.51',
  ])
    assert.ok(text.includes(value), value)
  assert.ok(!text.includes('Internal notes'))
  assert.equal(digest, createHash('sha256').update(text, 'utf8').digest('hex'))
})

test('the agreement fingerprint binds each application, offer, recipient and repayment', () => {
  const original = agreementFor('application', terms, offer)
  assert.deepEqual(agreementFor('application', terms, offer), original)
  for (const changed of [
    agreementFor('other', terms, offer),
    agreementFor('application', terms, { ...offer, id: 'revision' }),
    agreementFor('application', terms, { ...offer, supplier: 'Other supplier' }),
    agreementFor('application', { ...terms, instalmentsKobo: [9083351, 9083352, 9083352] }, offer),
  ])
    assert.notEqual(original.digest, changed.digest)
})
