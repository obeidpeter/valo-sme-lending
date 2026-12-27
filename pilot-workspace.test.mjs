import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applications, detail } from './ui/pilot-views.mjs'
import { portfolioPage } from './ui/servicing.mjs'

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
