import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chargeBps, whole } from './ui/credit.mjs'
import { principal } from './ui/pilot-forms.mjs'
import { applications, detail } from './ui/pilot-views.mjs'
import { portfolioPage } from './ui/servicing.mjs'
import { prepareOutput, statementText } from './ui/pilot-outputs.mjs'

const owner = { role: 'owner' }
const store = { name: 'A & B', id: 'store-id' }
const check = { status: 'pending', documents: [{ status: 'pending' }] }
const loan = {
  id: 'loan-id',
  purpose: '<Test stock>',
  principalKobo: 25000050,
  consentedAt: '2026-12-01T10:00:00Z',
  status: 'in_review',
  events: [],
}
const listed = (records, unavailable = false) =>
  applications(owner, [store], store, records, check, unavailable)

test('money fields preserve exact kobo and enforce monthly credit limits before submission', () => {
  assert.equal(principal(' ₦1,000.01 '), 100001)
  assert.equal(principal('0.01'), 1)
  assert.equal(principal('90,071,992,547,409.91'), Number.MAX_SAFE_INTEGER)
  for (const value of ['0', '-1', '90,071,992,547,409.92', '1.001', '1,00', '1e4'])
    assert.throws(() => principal(value))
  assert.equal(whole('1,000,000,000'), 1000000000)
  assert.equal(whole('0'), 0)
  assert.throws(() => whole('1000000001'))
  assert.throws(() => whole('42.50'))
  assert.equal(chargeBps('1'), 100)
  assert.equal(chargeBps('9.25'), 925)
  assert.equal(chargeBps('12.0'), 1200)
  for (const value of ['0.99', '12.01', '0', '-1', '12.001', '10%'])
    assert.throws(() => chargeBps(value))
})

test('applications show corrections, pending files and Lagos offer deadlines', () => {
  const progress = documents => listed([{ ...loan, documents }])
  const html = progress({ uploaded: 4, verified: 2, rejected: 1 })
  assert.match(html, /Replace the documents/)
  assert.doesNotMatch(html, /<Test stock>|findApplication/)
  assert.match(html, /&lt;Test stock&gt;/)
  assert.match(progress({ uploaded: 2, verified: 1 }), /2 of 5 uploaded/)
  assert.match(progress({ uploaded: 5, verified: 4 }), /4 of 5 verified/)
  assert.match(detail(owner, store, loan, check, null), /All five documents are uploaded/)
  const offer = {
    ...loan,
    id: 'offer-id',
    status: 'approved',
    fundingStatus: 'offered',
    offerExpiresAt: '2026-12-01T23:30:00Z',
  }
  const open = listed([loan, offer], true)
  assert.match(open, /unavailable\. Showing A &amp; B instead/)
  assert.match(open, /Review the offer · Deadline 2 Dec 2026, 00:30 WAT/)
  assert.match(open, /findApplication/)
  assert.match(open, /data-stage="funding"/)
})

test('due now includes arrears once and disbursed loans alone contribute to balances', () => {
  const servicing = {
    status: 'overdue',
    outstandingKobo: 12345,
    dueKobo: 101,
    overdueKobo: 1,
    nextDueKobo: 1,
    nextDueDate: '2026-12-01',
    pendingKobo: 99,
  }
  const rows = [
    loan,
    { ...loan, id: 'first', status: 'approved', servicing },
    { ...loan, id: 'second', status: 'approved', servicing },
  ]
  const html = listed(rows)
  assert.match(html, /₦246\.90/)
  assert.match(html, /₦2\.02/)
  assert.match(html, /₦0\.02/)
  assert.match(html, /₦1\.01 due now/)
  assert.doesNotMatch(html, /₦0\.99/)
  assert.doesNotMatch(listed([loan]), /servicing-metrics/)
  const portfolio = portfolioPage([
    {
      ...servicing,
      loanId: loan.id,
      name: store.name,
      smeId: store.id,
      purpose: loan.purpose,
      reviewCount: 0,
      daysPastDue: 30,
      needsFollowUp: true,
      followUpOn: '2027-01-01',
    },
  ])
  assert.match(portfolio, /Follow-up due/)
})

const statement = {
  asOf: '2026-12-27',
  disbursedOn: '2026-11-27',
  principalKobo: 30000,
  chargeKobo: 3000,
  totalKobo: 33000,
  paidKobo: 2000,
  principalOutstandingKobo: 29000,
  chargeOutstandingKobo: 2000,
  outstandingKobo: 31000,
  dueKobo: 9000,
  overdueKobo: 0,
  schedule: [{ dueDate: '2026-12-27', amountKobo: 11000, paidKobo: 2000, outstandingKobo: 9000 }],
  followUps: [{ note: 'PRIVATE' }],
  payments: [
    { reference: 'PENDING', amountKobo: 1000, reconciledAt: null },
    {
      reference: 'PAY-1',
      amountKobo: 2000,
      receivedOn: '2026-12-27',
      reconciledAt: '2026-12-27T09:30Z',
      status: 'reversal_pending',
      history: [{ reason: 'PRIVATE' }],
      allocations: [{ chargeKobo: 1000, principalKobo: 1000 }],
    },
    {
      reference: 'PAY-2',
      amountKobo: 500,
      receivedOn: '2026-12-27',
      reconciledAt: '2026-12-27T09:31Z',
      reversedAt: '2026-12-27T09:32Z',
    },
  ],
}

test('statements contain only posted payments and approved reversals for both roles', () => {
  const text = statementText({ sme: store, loan, servicing: statement })
  assert.ok(text.includes('Outstanding balance  ₦310'))
  assert.ok(text.includes('PAY-1   ₦20'))
  assert.ok(text.includes('Principal ₦10   Flat charge ₦10'))
  assert.ok(text.includes('PAY-2   ₦5'))
  assert.match(text, /Reversed 27 Dec 2026, 10:32 WAT/)
  assert.doesNotMatch(text, /PRIVATE|PENDING|reversal_pending|rejection/)
})

test('exports require a fresh authorised copy that matches the displayed snapshot', async () => {
  const state = { account: owner, sme: store, loan, servicing: statement }
  const api = async (path, account) => {
    assert.equal(path, 'smes/store-id/loans/loan-id/servicing')
    assert.equal(account, owner)
    return statement
  }
  assert.equal(typeof (await prepareOutput(api, state, 'print-statement')), 'function')
  const changed = async () => ({ ...statement, paidKobo: 1000 })
  assert.equal(await prepareOutput(changed, state, 'download-statement'), null)
  const agreement = { text: 'Pilot terms' }
  const signed = async () => ({ agreement: { ...agreement, signedAt: '2026-12-27T10:00Z' } })
  const contract = { ...state, funding: { agreement } }
  assert.equal(await prepareOutput(signed, contract, 'download-agreement'), null)
  const financial = { from: statement.asOf, to: statement.asOf, loans: [loan] }
  const reassigned = async () => ({ ...financial, loans: [] })
  assert.equal(await prepareOutput(reassigned, { ...state, financial }, 'csv-loans'), null)
})
