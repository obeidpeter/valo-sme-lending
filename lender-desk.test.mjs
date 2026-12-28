import assert from 'node:assert/strict'
import test from 'node:test'
import { amount, workspace } from './ui/pilot-views.mjs'
import { reportCSV, reportPath, reportsPage, reportText } from './ui/reports.mjs'
import { casePage, saveCase } from './ui/collections.mjs'
import { balanceChart, saveControls } from './ui/lender-desk.mjs'

const totals = {
  openingPrincipalKobo: 21,
  openingChargeKobo: 0,
  disbursedKobo: 0,
  newChargeKobo: 0,
  receiptsKobo: 0,
  reversalsKobo: 109,
  netKobo: -109,
  principalPaidKobo: -102,
  chargePaidKobo: -7,
  closingPrincipalKobo: 123,
  closingChargeKobo: 7,
}
const ids = { smeId: 'business-id', name: '  =HYPERLINK("a","b")', loanId: 'loan-id' }
const postedOn = '2026-07-01'
const report = {
  from: postedOn,
  to: postedOn,
  asOf: postedOn,
  totals,
  loans: [{ ...ids, ...totals, note: 'private' }],
  entries: [
    {
      ...ids,
      postedOn,
      at: '2026-06-30T23:15:00.000Z',
      reference: '\t+3',
      action: 'reverse',
      amountKobo: 109,
      note: 'private',
    },
  ],
}

test('Pilot exports preserve kobo, handle negative periods and quote untrusted text', () => {
  const csv = reportCSV(report, 'loans')
  assert.ok(csv.includes(`"'  =HYPERLINK(""a"",""b"")"`))
  assert.ok(csv.endsWith(',0.21,0.00,0.00,0.00,0.00,1.09,-1.09,-1.02,-0.07,1.23,0.07\r\n'))
  const entries = reportCSV(report, 'entries')
  assert.ok(entries.endsWith(`"Reversal","'\t+3",1.09\r\n`))
  assert.doesNotMatch(csv + entries, /private/)
  assert.equal(amount(-102), '−₦1.02')
  assert.equal(amount(-7), '−₦0.07')
  assert.match(reportsPage(report), /−₦1.09/)
  for (const name of ['@name', '+SUM(1,2)', '-1', '＝3+4', '\u200b=10', '\n=1+2']) {
    const loan = { ...report.loans[0], name }
    assert.ok(reportCSV({ ...report, loans: [loan] }, 'loans').includes(`"'${name}"`))
  }
  assert.equal(
    reportPath(() => postedOn),
    '#/reports?from=2026-07-01&to=2026-07-01',
  )
  assert.throws(() => reportPath(key => (key === 'to' ? '2026-06-30' : postedOn)), /end date/)
})

test('print summary reconciles a negative period without exporting the detailed ledger', () => {
  const copy = reportText({ ...report, smeId: 'assigned-id' })
  assert.ok(copy.includes('Business ID  assigned-id'))
  assert.ok(copy.includes('Opening balance  ₦0.21'))
  assert.ok(copy.includes('Net receipts  −₦1.09'))
  assert.ok(copy.includes('Closing balance  ₦1.30'))
  assert.doesNotMatch(copy, /private|loan-id|HYPERLINK|\+3/)
})

test('Balance chart compares closing values on one scale with exact links across years', () => {
  const prior = { asOf: '2025-12-31', principalOutstandingKobo: 100, overdueKobo: 0 }
  const now = { asOf: '2026-01-03', principalOutstandingKobo: 75, overdueKobo: 125 }
  const chart = balanceChart([prior, now])
  assert.match(chart, /Principal down ₦0.25 since 31 Dec 2025/)
  assert.match(chart, /Jan 2026 report. Principal left ₦0.75, arrears ₦1.25/)
  assert.match(chart, /height="60.0000" class="principal"/)
  assert.match(chart, /height="100.0000" class="arrears"/)
  assert.match(chart, /from=2026-01-01&amp;to=2026-01-03/)
  assert.match(chart, /from=2025-12-01&amp;to=2025-12-31/)
  assert.match(balanceChart([prior, prior]), /Principal unchanged/)
  assert.equal(balanceChart([{ ...prior, principalOutstandingKobo: 0 }]), '')
  assert.equal(balanceChart([]), '')
})

test('Business filters are scoped, escaped and retained across Lagos calendar shortcuts', () => {
  const smeId = 'b8f51d0d-4820-4106-8ed4-518168827a50'
  const scope = { ...report, asOf: '2024-03-01', smeId }
  const list = [{ id: smeId, name: 'A <trader>' }]
  const html = reportsPage(scope, list)
  assert.ok(html.includes(`value="${smeId}" selected>A &lt;trader&gt;`))
  assert.doesNotMatch(html, /<trader>/)
  assert.ok(html.includes(`from=2024-02-01&amp;to=2024-02-29&amp;smeId=${smeId}`))
  assert.ok(html.includes(`from=2024-02-01&amp;to=2024-03-01&amp;smeId=${smeId}`))
  const january = reportsPage({ ...scope, asOf: '2026-01-07' }, list)
  assert.match(january, /from=2025-12-01&amp;to=2025-12-31/)
  assert.throws(() => reportsPage(scope, []), /no longer assigned/)
  assert.equal(
    reportPath(() => postedOn, smeId),
    `#/reports?from=2026-07-01&to=2026-07-01&smeId=${smeId}`,
  )
})

test('Owners have no lender navigation and case history escapes names and notes', () => {
  const profile = { displayName: 'Reviewer' }
  assert.doesNotMatch(workspace({ role: 'owner', profile }, ''), /Lender workspace|#\/operations/)
  assert.match(workspace({ role: 'reviewer', profile }, ''), /Lender workspace/)
  const html = casePage(
    {
      ...ids,
      asOf: postedOn,
      actions: [],
      overdueKobo: 0,
      outstandingKobo: 0,
      history: [
        {
          action: 'claim',
          actorId: 'lender-id',
          actorName: '<script>',
          note: '<img>',
          at: postedOn,
        },
      ],
    },
    false,
  )
  assert.match(html, /&lt;script&gt;/)
  assert.match(html, /&lt;img&gt;/)
  assert.doesNotMatch(html, /data-form="case"/)
})

test('Only the selected case action sends promise terms. Removing a cap sends an explicit null.', async () => {
  const put = (_path, _account, body) => body
  const item = { version: 8, servicingVersion: 5 }
  const state = { item }
  const data = { caseAction: 'promise', note: 'Test', followUpOn: postedOn, promised: '100' }
  const read = name => data[name]
  assert.deepEqual(await saveCase(put, state, read, Number), {
    ...item,
    action: 'promise',
    note: 'Test',
    amountKobo: 100,
    followUpOn: postedOn,
  })
  data.caseAction = 'release'
  assert.deepEqual(await saveCase(put, state, read, Number), {
    ...item,
    action: 'release',
    note: 'Test',
  })
  const fields = new Map([
    ['paused', 'on'],
    ['limit', ''],
  ])
  assert.deepEqual(
    await saveControls(put, { controls: { version: 3 } }, fields, () => 'Trial', Number),
    {
      version: 3,
      paused: true,
      limitKobo: null,
      reason: 'Trial',
    },
  )
})
