// Each export uses the same dated snapshot and explicit fields as the report, never the DOM.
import { btn, card, esc, field, form, link, select, table } from './widgets.mjs'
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

// The printable summary uses the same totals as the ledger without copying
// names, loan IDs, bank references, notes or individual transactions.
export function reportText({ from, to, asOf, totals: t, smeId, loans, entries }) {
  const total = (principal, charge) => amount(BigInt(principal) + BigInt(charge))
  const lines = [
    'Valo SME · Financial summary',
    'Fictional pilot only. No real money movement.',
    '',
    'Reporting period  ' + date(from) + ' to ' + date(to) + ' · Lagos posting dates',
    'As of  ' + date(asOf) + ' WAT',
    smeId ? 'Business ID  ' + smeId : 'Scope  All assigned businesses',
    'Loans  ' + loans.length + '    Posted entries  ' + entries.length,
    '',
    'Opening balance  ' + total(t.openingPrincipalKobo, t.openingChargeKobo),
    '    Principal  ' + amount(t.openingPrincipalKobo),
    '    Flat charge  ' + amount(t.openingChargeKobo),
    '',
    'New principal disbursed  ' + amount(t.disbursedKobo),
    'New flat charges  ' + amount(t.newChargeKobo),
    'Reconciled receipts  ' + amount(t.receiptsKobo),
    'Approved reversals  ' + amount(t.reversalsKobo),
    'Net receipts  ' + amount(t.netKobo),
    '    Principal repaid  ' + amount(t.principalPaidKobo),
    '    Flat charges repaid  ' + amount(t.chargePaidKobo),
    '',
    'Closing balance  ' + total(t.closingPrincipalKobo, t.closingChargeKobo),
    '    Principal  ' + amount(t.closingPrincipalKobo),
    '    Flat charge  ' + amount(t.closingChargeKobo),
    '',
    'Amounts in naira. Flat charges are contractual. Earned income is not calculated.',
  ]
  return lines.join('\n') + '\n'
}

export function downloadReport(report, kind) {
  const blob = new Blob(['\uFEFF', reportCSV(report, kind)], { type: 'text/csv;charset=utf-8' })
  const anchor = document.createElement('a')
  const url = URL.createObjectURL(blob)
  anchor.href = url
  const scope = report.smeId ? '-' + report.smeId.slice(0, 8) : ''
  anchor.download = `valo-${kind}-${report.from}-${report.to}${scope}.csv`
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

export function reportQuery({ from, to, smeId }) {
  const params = new URLSearchParams({ from, to })
  if (smeId) params.set('smeId', smeId)
  return 'reports?' + params
}

export function reportPath(text, smeId = '') {
  const from = text('from')
  const to = text('to')
  if (from > to) throw Error('Choose an end date on or after the start date.')
  return '#/' + reportQuery({ from, to, smeId })
}

// Calendar days come from PostgreSQL in Lagos time. UTC arithmetic keeps
// shortcuts stable for reviewers whose device is in a different time zone.
function shortcuts(asOf, smeId) {
  const first = day => day.slice(0, 8) + '01'
  const shift = (day, n) => new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10)
  const previous = shift(first(asOf), -1)
  const period = (title, from, to) =>
    link('#/' + esc(reportQuery({ from, to, smeId })), title, 'calendar')
  return (
    '<div class="row report-periods">' +
    period('Month to date', first(asOf), asOf) +
    period('Previous month', first(previous), previous) +
    period('Last 30 days', shift(asOf, -29), asOf) +
    '</div>'
  )
}

function period({ from, to, asOf, smeId }, businesses) {
  const input = (label, name, value) =>
    field(label, name, value, { type: 'date', attrs: `min="1000-01-01" max="${asOf}"` })
  const options = businesses.map(item => [item.id, esc(item.name) + ' · ' + item.id.slice(0, 8)])
  const scope = select(
    'Business',
    'reportBusiness',
    [['', 'All assigned businesses'], ...options],
    smeId || '',
  )
  return card(
    form('period', scope + input('From', 'from', from) + input('To', 'to', to), 'Run report') +
      shortcuts(asOf, smeId) +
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

export function reportsPage(report, businesses = []) {
  const { from, to, totals: t, asOf, loans, entries, smeId } = report
  const business = businesses.find(item => item.id === smeId)
  if (smeId && !business) throw Error('This business is no longer assigned. Return home.')
  const label = business ? esc(business.name) + ' · ' + smeId.slice(0, 8) : 'Assigned businesses'
  return (
    header('Financial reports', asOf, btn('print-report', 'Print summary', { kind: 'light' })) +
    period(report, businesses) +
    group(
      '<h2>' + date(from) + ' – ' + date(to) + '</h2>',
      '<p class="small">' + label + ' · Simulated entries · NGN</p>',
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
