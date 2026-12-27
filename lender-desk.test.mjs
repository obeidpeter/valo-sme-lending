import assert from 'node:assert/strict'
import test from 'node:test'
import { amount, workspace } from './ui/pilot-views.mjs'
import { reportCSV, reportPath, reportsPage } from './ui/reports.mjs'
import { casePage, saveCase } from './ui/collections.mjs'
import { saveControls } from './ui/lender-desk.mjs'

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
