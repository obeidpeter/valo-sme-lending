// Each export uses the same dated snapshot and explicit fields as the report, never the DOM.
import { btn, card, esc, field, form, link, table } from './widgets.mjs'
import { amount, group, time } from './pilot-views.mjs'
import { date } from './funding.mjs'
import { header, metrics } from './lender-desk.mjs'

const actions = { disbursed: 'Disbursement', reconcile: 'Receipt', reverse: 'Reversal' }
const loanColumns = {
  openingPrincipalKobo: 'Opening principal',
  openingChargeKobo: 'Opening charge',
  disbursedKobo: 'Disbursed',
  newChargeKobo: 'New charge',
  receiptsKobo: 'Receipts',
  reversalsKobo: 'Reversals',
  netKobo: 'Net receipts',
  principalPaidKobo: 'Principal repaid',
  chargePaidKobo: 'Charge repaid',
  closingPrincipalKobo: 'Closing principal',
  closingChargeKobo: 'Closing charge',
}

// Quote delimiters and double quotes. Neutralise text spreadsheet software could run as a formula,
// including full-width operators and leading whitespace. Numeric cells are generated separately.
function csvText(value) {
  const text = String(value)
  const unsafe = /^[\s\p{C}]*[=+@-]|^[\t\r\n]/u.test(text.normalize('NFKC'))
  return '"' + (unsafe ? "'" : '') + text.replaceAll('"', '""') + '"'
}

const decimal = kobo => {
  const n = BigInt(kobo)
  const value = n < 0n ? -n : n
  return (n < 0n ? '-' : '') + value / 100n + '.' + String(value % 100n).padStart(2, '0')
}

export function reportCSV(report, kind) {
  const ledger = kind === 'entries'
  const columns = ledger
    ? ['Posted WAT', 'Recorded timestamp', 'Action', 'Reference', 'Amount NGN']
    : Object.values(loanColumns).map(name => name + ' NGN')
  const rows = [
    ['Pilot', 'From WAT', 'To WAT', 'SME ID', 'Business', 'Loan ID', ...columns].map(csvText),
  ]
  for (const item of report[kind]) {
    const identity = ['Simulated', report.from, report.to, item.smeId, item.name, item.loanId]
    const amounts = ledger
      ? [decimal(item.amountKobo)]
      : Object.keys(loanColumns).map(key => decimal(item[key]))
    if (ledger) identity.push(item.postedOn, item.at, actions[item.action], item.reference)
    rows.push([...identity.map(csvText), ...amounts])
  }
  return rows.map(row => row.join(',') + '\r\n').join('')
}

export function downloadReport(report, kind) {
  const blob = new Blob(['\uFEFF', reportCSV(report, kind)], { type: 'text/csv;charset=utf-8' })
  const anchor = document.createElement('a')
  const url = URL.createObjectURL(blob)
  anchor.href = url
  anchor.download = 'valo-' + kind + '-' + report.from + '-' + report.to + '.csv'
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

export function reportPath(text) {
  const from = text('from')
  const to = text('to')
  if (from > to) throw Error('Choose an end date on or after the start date.')
  return '#/reports?' + new URLSearchParams({ from, to })
}

function period({ from, to, asOf }) {
  const input = (label, name, value) =>
    field(label, name, value, { type: 'date', attrs: `min="1000-01-01" max="${asOf}"` })
  return card(
    form('period', input('From', 'from', from) + input('To', 'to', to), 'Run report') +
      '<p class="small">Inclusive Lagos dates. Only simulated disbursements, reconciled receipts and completed reversals count. ' +
      'Payments use the posting date, even when received earlier.</p>',
  )
}

function balances(t) {
  const row = (label, principal, charge) => [
    label,
    amount(principal),
    amount(charge),
    amount(BigInt(principal) + BigInt(charge)),
  ]
  return card(
    '<h2>Outstanding balances</h2>' +
      table(
        'Movement of principal and contractual flat charges',
        ['Movement', 'Principal', 'Flat charge', 'Total'],
        [
          row('Opening balance', t.openingPrincipalKobo, t.openingChargeKobo),
          row('New loans', t.disbursedKobo, t.newChargeKobo),
          row('Less net repayments', t.principalPaidKobo, t.chargePaidKobo),
        ],
        { foot: row('Closing balance', t.closingPrincipalKobo, t.closingChargeKobo) },
      ) +
      '<p class="small">Charges show contractual obligations. Earned income is not calculated. ' +
      'Net repayments can be negative when reversals exceed receipts.</p>',
    'desk-table',
  )
}

const loan = row =>
  link('#/smes/' + row.smeId + '/loans/' + row.loanId + '/servicing', esc(row.name)) +
  '<p class="small">' +
  row.loanId.slice(0, 8) +
  '</p>'

function byLoan(loans) {
  const title = '<h2>Loan balances</h2>'
  if (!loans.length) return card(title + '<p>No loans disbursed through this date.</p>')
  return card(
    group(title, btn('csv-loans', 'Download CSV', { kind: 'light', icon: 'down' })) +
      '<p class="small">Includes fully repaid loans. Download all movement and balance columns in naira.</p>' +
      table(
        'Balances by loan',
        [
          'Business and loan',
          'Opening balance',
          'Disbursed',
          'Net receipts',
          'Principal left',
          'Charge left',
        ],
        loans.map(row => [
          loan(row),
          amount(BigInt(row.openingPrincipalKobo) + BigInt(row.openingChargeKobo)),
          amount(row.disbursedKobo),
          amount(row.netKobo),
          amount(row.closingPrincipalKobo),
          amount(row.closingChargeKobo),
        ]),
      ),
    'desk-table',
  )
}

function ledger(entries) {
  const title = '<h2>Posted entries</h2>'
  if (!entries.length) return card(title + '<p>No entries posted in this period.</p>')
  return card(
    group(title, btn('csv-entries', 'Download entries', { kind: 'light', icon: 'down' })) +
      table(
        'Entries by posting time',
        ['Business and loan', 'Posted', 'Type', 'Reference', 'Amount'],
        entries.map(row => [
          loan(row),
          time(row.at),
          actions[row.action],
          esc(row.reference),
          amount(row.amountKobo),
        ]),
        { right: [4] },
      ),
    'desk-table',
  )
}

export function reportsPage(report) {
  const { from, to, totals: t, asOf, loans, entries } = report
  return (
    header('Financial reports', asOf) +
    period(report) +
    group(
      '<h2>' + date(from) + ' – ' + date(to) + '</h2>',
      '<p class="small">Assigned businesses · Simulated entries · NGN</p>',
    ) +
    metrics([
      ['Disbursed', amount(t.disbursedKobo), 'Principal only'],
      ['Receipts', amount(t.receiptsKobo), 'Reconciled'],
      ['Reversals', amount(t.reversalsKobo), 'Approved'],
      ['Net receipts', amount(t.netKobo), 'After reversals'],
    ]) +
    balances(t) +
    byLoan(loans) +
    ledger(entries)
  )
}
