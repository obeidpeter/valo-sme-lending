// Confirm current account and resource access at the point of export. A
// stale tab must never silently export different figures from the page.
import { agreementCopy, date } from './funding.mjs'
import { amount, time } from './pilot-views.mjs'
import { downloadReport, reportQuery, reportText } from './reports.mjs'
import { contextPath } from './verification.mjs'

export function statementText({ sme, loan, servicing: s }) {
  const lines = [
    'Valo SME · Loan statement',
    'Fictional pilot only. No real debt or money movement.',
    '',
    'Business  ' + sme.name,
    'Application  ' + loan.id,
    'Statement date  ' + date(s.asOf) + ' WAT',
    'Simulated disbursement  ' + date(s.disbursedOn),
    '',
    'Original principal  ' + amount(s.principalKobo),
    'Flat charge  ' + amount(s.chargeKobo),
    'Total scheduled  ' + amount(s.totalKobo),
    'Confirmed repayments less reversals  ' + amount(s.paidKobo),
    'Outstanding principal  ' + amount(s.principalOutstandingKobo),
    'Outstanding charge  ' + amount(s.chargeOutstandingKobo),
    'Outstanding balance  ' + amount(s.outstandingKobo),
    'Due now  ' + amount(s.dueKobo) + ' including ' + amount(s.overdueKobo) + ' overdue',
    '',
    'Instalments · Lagos dates',
  ]
  for (const row of s.schedule)
    lines.push(
      date(row.dueDate) +
        '   Scheduled ' +
        amount(row.amountKobo) +
        '   Paid ' +
        amount(row.paidKobo) +
        '   Unpaid ' +
        amount(row.outstandingKobo),
    )

  // Both roles receive the borrower-safe copy. A proposed reversal has no
  // effect until approved. Never include reasons, collector notes or pending receipts.
  lines.push('', 'Posted payments · Most recent reconciliation first')
  const posted = s.payments
    .filter(payment => payment.reconciledAt)
    .sort((a, b) => Date.parse(b.reconciledAt) - Date.parse(a.reconciledAt))
  if (!posted.length) lines.push('No confirmed payments.')
  for (const payment of posted) {
    lines.push(
      time(payment.reconciledAt) +
        '   ' +
        payment.reference +
        '   ' +
        amount(payment.amountKobo) +
        '   Received ' +
        date(payment.receivedOn),
    )
    if (payment.reversedAt) lines.push('  Reversed ' + time(payment.reversedAt))
    else {
      const charge = payment.allocations.reduce((sum, row) => sum + row.chargeKobo, 0)
      lines.push(
        '  Principal ' + amount(payment.amountKobo - charge) + '   Flat charge ' + amount(charge),
      )
    }
  }
  lines.push('', 'Only confirmed receipts count. Reversed receipts are excluded.')
  return lines.join('\n') + '\n'
}

function printCopy(root, kind, text) {
  root.querySelector('.print-copy')?.remove()
  const copy = document.createElement('article')
  copy.className = 'print-copy print-' + kind
  copy.textContent = text
  root.prepend(copy)
  window.addEventListener('afterprint', () => copy.remove(), { once: true })
  window.print()
}

function downloadText(filename, text) {
  const file = new Blob([text], { type: 'text/plain;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file)
  a.download = filename + '.txt'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export async function prepareOutput(api, state, action) {
  const { account, sme, loan, financial, funding, servicing } = state
  if (financial && ['csv-loans', 'csv-entries', 'print-report'].includes(action)) {
    const fresh = await api(reportQuery(financial), account)
    if (JSON.stringify(fresh) !== JSON.stringify(financial)) return null
    if (action === 'print-report') return root => printCopy(root, 'report', reportText(fresh))
    return () => downloadReport(fresh, action === 'csv-loans' ? 'loans' : 'entries')
  }
  const [method, kind] = action.split('-')
  function copy(filename, text) {
    return root => {
      if (method === 'print') printCopy(root, kind, text)
      else downloadText(filename, text)
    }
  }
  if (kind === 'agreement' && funding?.agreement) {
    const fresh = await api(contextPath(sme, loan) + '/funding', account)
    if (JSON.stringify(fresh.agreement) !== JSON.stringify(funding.agreement)) return null
    return copy('valo-agreement-' + fresh.offer.id, agreementCopy(fresh.agreement))
  }
  if (kind === 'statement' && servicing) {
    const fresh = await api(contextPath(sme, loan) + '/servicing', account)
    const text = statementText({ sme, loan, servicing: fresh })
    if (text !== statementText(state)) return null
    return copy('valo-statement-' + loan.id + '-' + fresh.asOf, text)
  }
  return null
}
