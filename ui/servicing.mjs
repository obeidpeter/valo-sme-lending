// All balances, due dates, allocations and available actions come from the pilot API.
// Dates are Lagos calendar days. Pending receipts never count towards the progress bar.
import {
  act,
  area,
  card,
  details,
  esc,
  eyebrow,
  field,
  form,
  ico,
  link,
  money,
  notice,
  pair,
  pairs,
  select,
  table,
  tag,
  tick,
} from './widgets.mjs'
import { amount, badge, group, repaymentPlan, time } from './pilot-views.mjs'
import { date } from './funding.mjs'
import { contextPath } from './verification.mjs'

const refresh = act('refresh', 'Refresh', 'refresh')
const days = n => n + (n === 1 ? ' day' : ' days')
const value = (label, figure) => `<div><dt>${label}</dt><dd class="figure">${figure}</dd></div>`
const followDate = loan =>
  loan.followUpOn ? 'Follow-up ' + date(loan.followUpOn) : 'No follow-up scheduled'

function portfolioRow(loan) {
  const href = '#/smes/' + loan.smeId + '/loans/' + loan.loanId + '/servicing'
  const overdue = loan.status === 'overdue'
  const upcoming = loan.nextDueDate
    ? date(loan.nextDueDate) + ' · ' + amount(loan.nextDueKobo)
    : 'Paid in full'
  const today = loan.dueKobo - loan.overdueKobo
  const next = loan.upcoming
  const later = next ? amount(next.amountKobo) + ' on ' + date(next.dueDate) : ''
  const attention = [
    overdue && today > 0 && tag(amount(today) + ' due today', 'wait'),
    loan.dueKobo && later && `<p class="small">Next · ${later}</p>`,
    loan.reviewCount && tag(loan.reviewCount + ' awaiting review', 'wait'),
    loan.needsFollowUp && tag('Follow-up due', 'wait'),
    overdue && `<p class="small">${followDate(loan)}</p>`,
  ]
    .filter(Boolean)
    .join('')
  const due = overdue
    ? `<p class="loss">${amount(loan.overdueKobo)} · ${days(loan.daysPastDue)} late</p>`
    : `<p>${upcoming}</p>`
  return `<a href="${href}" class="portfolio-loan" data-status="${loan.status}"
    data-today="${today > 0}" data-ahead="${next?.daysAhead ?? ''}"
    data-ids="${loan.smeId} ${loan.loanId}" data-review="${loan.reviewCount}" data-follow="${loan.needsFollowUp}">
    <div><b>${esc(loan.name)}</b><p class="small">${esc(loan.purpose)} · ${loan.loanId.slice(0, 8)}</p></div>
    <div><p class="small">Outstanding</p><b>${amount(loan.outstandingKobo)}</b></div>
    <div><p class="small">${overdue ? 'Arrears' : loan.nextDueDate ? 'Next payment' : 'Repayment'}</p>${due}</div>
    <div>${badge(loan.status)}${attention}</div>${ico('arrow')}</a>`
}

export function portfolioPage(loans) {
  const header =
    group(link('#/', 'Applications', 'back'), refresh) +
    '<div class="stack">' +
    eyebrow('Lender', 'Assigned businesses') +
    '<h1 tabindex="-1">Loan portfolio</h1></div>'
  if (!loans.length)
    return (
      header +
      card(
        '<h2>No disbursed loans yet</h2><p>Loans will appear here after simulated disbursement.</p>',
        'pilot-empty',
      )
    )
  const total = key => loans.reduce((sum, loan) => sum + BigInt(loan[key]), 0n)
  const metrics = card(
    '<dl class="servicing-metrics">' +
      value('Outstanding balance', amount(total('outstandingKobo'))) +
      value('In arrears', amount(total('overdueKobo'))) +
      value('Awaiting review', String(total('reviewCount'))) +
      '</dl><p class="small">Across all assigned loans. Reviews include pending receipts and reversal requests.</p>',
    'pine',
  )
  const filters = select(
    'Show loans',
    'portfolio',
    [
      ['all', 'All loans'],
      ['overdue', 'In arrears'],
      ['follow', 'Needs follow-up'],
      ['review', 'Awaiting review'],
      ['due_today', 'Due today'],
      ['week', 'Due in 1–7 days'],
      ['month', 'Due in 1–30 days'],
      ['current', 'Current'],
      ['repaid', 'Repaid'],
    ],
    'all',
  )
  const heading = group(
    `<h2>Loans <span id="portfolio-count" aria-live="polite">(${loans.length})</span></h2>`,
    '<div class="portfolio-filters">' +
      field('Search', 'findLoan', '', {
        type: 'search',
        required: false,
        attrs: 'autocomplete="off" placeholder="Business, purpose or ID"',
      }) +
      filters +
      act('clear-portfolio', 'Clear filters', 'x') +
      '</div>',
  )
  const rank = loan =>
    loan.daysPastDue ? 0 : loan.reviewCount ? 1 : loan.status === 'repaid' ? 3 : 2
  const sorted = [...loans].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      b.daysPastDue - a.daysPastDue ||
      (a.nextDueDate ?? '').localeCompare(b.nextDueDate ?? ''),
  )
  return (
    header +
    metrics +
    repaymentPlan(loans) +
    '<section class="portfolio stack">' +
    heading +
    sorted.map(portfolioRow).join('') +
    '<p id="portfolio-empty" hidden>No loans match this filter.</p></section>'
  )
}

export function filterPortfolio(root) {
  const selected = root.querySelector('[name="portfolio"]').value
  const query = root.querySelector('[name="findLoan"]').value.toLowerCase().trim()
  let count = 0
  for (const row of root.querySelectorAll('.portfolio-loan')) {
    const { status, review, follow, today, ahead } = row.dataset
    const include =
      selected === 'all' ||
      status === selected ||
      (selected === 'due_today' && today === 'true') ||
      (selected === 'week' && Number(ahead) > 0 && Number(ahead) <= 7) ||
      (selected === 'month' && Number(ahead) > 0 && Number(ahead) <= 30) ||
      (selected === 'review' && Number(review) > 0) ||
      (selected === 'follow' && follow === 'true')
    const content = row.dataset.ids + ' ' + row.firstElementChild.textContent
    row.hidden = !include || !content.toLowerCase().includes(query)
    if (!row.hidden) count++
  }
  root.querySelector('#portfolio-count').textContent = '(' + count + ')'
  root.querySelector('#portfolio-empty').hidden = !!count
}

function balance(loan) {
  const { paidKobo, totalKobo, overdueKobo, daysPastDue, dueKobo, nextDueDate, nextDueKobo } = loan
  const remaining = card(
    '<dl class="servicing-balance">' +
      value('Outstanding balance', amount(loan.outstandingKobo)) +
      '</dl>' +
      `<progress aria-label="Repaid" value="${paidKobo}" max="${totalKobo}"></progress>` +
      group('<b>' + amount(paidKobo) + ' repaid</b>', 'of ' + amount(totalKobo)) +
      pairs(
        pair('Principal left', amount(loan.principalOutstandingKobo)),
        pair('Flat charge left', amount(loan.chargeOutstandingKobo)),
      ),
    'pine servicing-progress',
  )
  const due = overdueKobo
    ? notice(
        `<b>${amount(overdueKobo)} in arrears</b><br>Oldest unpaid instalment is ${days(daysPastDue)} past due.`,
        'bad',
      )
    : dueKobo
      ? notice('<b>' + amount(dueKobo) + ' due today</b>')
      : nextDueDate
        ? notice('Next payment on <b>' + date(nextDueDate) + '</b>')
        : notice('<b>Paid in full.</b> All scheduled instalments are covered.', 'good')
  const original = card(
    '<h2>Original loan terms</h2>' +
      pairs(
        pair('Disbursed on', date(loan.disbursedOn)),
        pair('Principal', amount(loan.principalKobo)),
        pair('Flat charge', amount(loan.chargeKobo)),
      ),
    'mint servicing-terms',
  )
  const schedule = card(
    group('<h2>Repayment schedule</h2>', badge(loan.status)) +
      due +
      table(
        'Payment amounts by instalment',
        ['Due date', 'Scheduled', 'Paid', 'Unpaid'],
        loan.schedule.map(row => [
          date(row.dueDate) +
            '<br>' +
            (row.status === 'current' ? tag('Upcoming', 'quiet') : badge(row.status)),
          amount(row.amountKobo),
          amount(row.paidKobo),
          amount(row.outstandingKobo),
        ]),
      ) +
      (nextDueDate
        ? group(
            '<b>' + (dueKobo ? 'Due now' : 'Next payment') + '</b>',
            '<b>' + amount(dueKobo || nextDueKobo) + '</b>',
          )
        : ''),
    'servicing-schedule',
  )
  return remaining + schedule + original
}

const paymentStates = {
  pending: ['Pending review', 'wait'],
  rejected: ['Rejected', 'quiet'],
  reconciled: ['Reconciled', ''],
  reversal_pending: ['Reversal pending', 'wait'],
  reversed: ['Reversed', 'bad'],
}
const historyLabels = {
  record: 'Payment recorded',
  reconcile: 'Reconciled',
  reject: 'Rejected',
  request_reversal: 'Reversal requested',
  reverse: 'Reversed',
  decline_reversal: 'Reversal declined',
}
const savedMessages = {
  record:
    'Payment recorded. The balance stays the same until another authorised reviewer reconciles it.',
  follow_up: 'Follow-up saved for assigned lenders.',
  reconcile: 'Payment reconciled. The new balance includes this payment.',
  reject: 'Payment rejected. You can record the corrected details using the same reference.',
  request_reversal:
    'Reversal requested. The payment still counts until an authorised colleague approves the reversal.',
  reverse: 'Payment reversed. Valo recalculated the allocation of later payments.',
  decline_reversal: 'Reversal declined. The payment still counts towards the balance.',
}
const kinds = { contacted: 'Contacted SME', promise: 'Promise to pay', escalated: 'Escalated' }
const confirm = (action, label, inputs, ack, kind = '') =>
  form('servicing-' + action, inputs + tick(ack, 'confirmed'), label, { kind })

function receiptFields(loan, id = '') {
  return (
    field(id ? 'Statement reference' : 'Payment reference', 'reference' + id, '', {
      hint: id ? '' : 'Use the unique reference from the fictional statement.',
      attrs: 'autocomplete="off" maxlength="60"',
    }) +
    money(id ? 'Statement amount in naira' : 'Amount in naira', 'amount' + id, '', {
      hint: id
        ? ''
        : 'Up to ' + amount(loan.outstandingKobo - loan.pendingKobo) + ' after pending receipts.',
      attrs: 'maxlength="25"',
    }) +
    field(id ? 'Statement date' : 'Date received', 'received' + id, id ? '' : loan.asOf, {
      type: 'date',
      attrs: `min="${loan.disbursedOn}" max="${loan.asOf}" autocomplete="off"`,
    })
  )
}

function record(loan) {
  if (!loan.actions.includes('record')) return ''
  return card(
    '<h2>Record repayment</h2>' +
      confirm(
        'record',
        'Record repayment',
        receiptFields(loan),
        'I checked this receipt. A second reviewer must reconcile it before the balance changes.',
      ),
  )
}

function followUps(loan) {
  const write = loan.actions.includes('follow_up')
  if (!write && !loan.followUps.length) return ''
  const action = write
    ? confirm(
        'follow_up',
        'Save follow-up',
        select('Action taken', 'kind', Object.entries(kinds), 'contacted', {
          hint: 'These are notes only. Track a payment promise in the collections case.',
        }) +
          area('Private note', 'note', '', {
            rows: 3,
            attrs: 'maxlength="500" autocomplete="off"',
          }) +
          field('Follow-up date', 'followUpOn', '', { type: 'date', attrs: `min="${loan.asOf}"` }),
        'I confirm this is a fictional follow-up. No message will be sent.',
        'light',
      )
    : ''
  const history = loan.followUps
    .map(
      item => `<li><b>${kinds[item.kind]}</b><p class="small">${time(item.at)}</p>
    <p>${esc(item.note)}</p><p class="small">Follow-up ${date(item.followUpOn)}</p></li>`,
    )
    .join('')
  return card(
    '<h2>Arrears follow-up</h2><p class="small">Visible to assigned lenders only.</p>' +
      (write ? '<p><strong>' + followDate(loan) + '</strong></p>' : '') +
      (write && history ? details('Add follow-up', action) : action) +
      (history
        ? details('Follow-up history', '<ol class="pilot-history">' + history + '</ol>', true)
        : ''),
    'mint',
  )
}

function checks(loan, payment) {
  const { id, actions } = payment
  const step = (action, title, copy) =>
    details(
      title,
      confirm(
        action,
        title,
        action === 'reverse'
          ? ''
          : area('Reason', action + id, '', {
              rows: 2,
              attrs: 'maxlength="500" autocomplete="off"',
            }),
        copy,
        action === 'reverse' || action === 'reject' ? 'danger' : 'light',
      ),
    )
  let html = ''
  if (actions.includes('reconcile')) {
    const match =
      '<p>Independently enter the matching line from the fictional statement.</p>' +
      confirm(
        'reconcile',
        'Reconcile payment',
        '<div class="servicing-inputs">' + receiptFields(loan, id) + '</div>',
        'I confirm the statement matches this payment. Apply it to the balance.',
      )
    html += loan.pendingCount > 1 ? details('Match statement entry', match) : match
  }
  if (actions.includes('reject'))
    html += step(
      'reject',
      'Reject payment',
      'This closes the receipt without changing the balance.',
    )
  if (actions.includes('request_reversal'))
    html += step(
      'request_reversal',
      'Request reversal',
      'I want a second reviewer to check this correction. The balance stays unchanged until approval.',
    )
  if (actions.includes('reverse'))
    html += step(
      'reverse',
      'Approve reversal',
      'I checked the request. Remove this payment from the balance and reallocate later payments.',
    )
  if (actions.includes('decline_reversal'))
    html += step(
      'decline_reversal',
      'Decline reversal',
      'I checked the request. Keep the payment and its allocation.',
    )
  return html
}

function paymentRow(loan, payment, reviewer) {
  const { id, status, reference, amountKobo, receivedOn, allocations, history, reconciledAt } =
    payment
  const heading = group(
    '<h3>' + esc(reference) + '</h3>',
    tag(paymentStates[status][0], paymentStates[status][1]),
  )
  const paid = group(
    '<b>' + amount(amountKobo) + '</b>',
    '<span class="small">Received ' + date(receivedOn) + '</span>',
  )
  const split = allocations.length
    ? table(
        'Payment allocation',
        ['Instalment', 'Flat charge', 'Principal'],
        allocations.map(row => [
          'No. ' + row.no,
          amount(row.chargeKobo),
          amount(row.principalKobo),
        ]),
      )
    : ''
  const recorded = reconciledAt ? '<p class="small">Reconciled ' + time(reconciledAt) + '</p>' : ''
  const review =
    reviewer && history.length
      ? details(
          'Review history',
          '<ol class="pilot-history">' +
            history
              .map(
                item =>
                  `<li><b>${historyLabels[item.action]}</b><p class="small">${time(item.at)}</p>` +
                  (item.reason ? '<p>' + esc(item.reason) + '</p>' : '') +
                  '</li>',
              )
              .join('') +
            '</ol>',
          status === 'reversal_pending',
        )
      : ''
  const note =
    status === 'reversed'
      ? 'Reversed ' +
        time(payment.reversedAt) +
        '. This payment no longer counts towards the balance.'
      : status === 'rejected'
        ? 'Rejected receipts can be recorded again with the correct details.'
        : ''
  return (
    `<article data-payment="${id}" class="card servicing-payment">` +
    heading +
    paid +
    recorded +
    split +
    (note ? '<p class="small">' + note + '</p>' : '') +
    review +
    (reviewer ? checks(loan, payment) : '') +
    '</article>'
  )
}

function ledger(loan, reviewer) {
  const waiting = payment => payment.status === 'pending' || payment.status === 'reversal_pending'
  const rows = selected => selected.map(payment => paymentRow(loan, payment, reviewer)).join('')
  const pending = loan.pendingCount
    ? 'Pending receipts of <b>' +
      amount(loan.pendingKobo) +
      '</b> need an independent check before they reduce the balance. '
    : ''
  const reversals =
    loan.reviewCount > loan.pendingCount
      ? 'A reversal request leaves the payment in place until another authorised reviewer approves it.'
      : ''
  const queue =
    reviewer && loan.reviewCount
      ? '<h2>Awaiting review</h2>' +
        notice(pending + reversals) +
        rows(loan.payments.filter(waiting))
      : ''
  const payments = loan.payments.filter(p => !waiting(p))
  const list = payments.length ? rows(payments) : card('<p>No other payment entries.</p>')
  return (
    '<section class="stack servicing-ledger">' +
    queue +
    '<h2>Payment history</h2>' +
    '<p class="small">Reconciled payments cover the oldest unpaid instalment first. ' +
    'Within each instalment the flat charge is paid before the principal.</p>' +
    list +
    '</section>'
  )
}

export function servicingPage({ account, sme, loan, servicing }, savedAction = '') {
  const base = '#/' + contextPath(sme, loan)
  const reviewer = account.role === 'reviewer'
  const message = savedMessages[savedAction.slice('servicing-'.length)]
  const nav = group(
    link(base, 'Back to application', 'back'),
    '<div class="row">' +
      (reviewer ? link(base + '/collections', 'Collections case', 'calendar') : '') +
      refresh +
      '</div>',
  )
  const header =
    '<div class="stack">' +
    eyebrow(esc(sme.name), loan.id.slice(0, 8)) +
    '<h1 tabindex="-1">Loan servicing</h1>' +
    group(
      '<p>' + esc(loan.purpose) + ' · As of ' + date(servicing.asOf) + ' WAT</p>',
      link(base + '/funding', 'Offer and disbursement'),
    ) +
    '<div class="row">' +
    act('download-statement', 'Download statement', 'down') +
    act('print-statement', 'Print statement', 'note') +
    '</div></div>'
  const side = reviewer ? record(servicing) + followUps(servicing) : ''
  return (
    nav +
    header +
    (message ? notice(message, 'good', 'role="status"') : '') +
    '<div class="pilot-columns servicing-top">' +
    balance(servicing) +
    '</div>' +
    '<div class="pilot-columns servicing-main">' +
    ledger(servicing, reviewer) +
    (side ? '<aside class="stack">' + side + '</aside>' : '') +
    '</div>'
  )
}

export async function saveServicing(post, { sme, loan, servicing }, formNode, text, parseNaira) {
  const action = formNode.dataset.form.slice('servicing-'.length)
  const paymentId = formNode.closest('[data-payment]')?.dataset.payment
  const body = {
    action,
    version: servicing.version,
    confirmed: new FormData(formNode).has('confirmed'),
  }
  if (paymentId) body.paymentId = paymentId
  if (action === 'record' || action === 'reconcile') {
    const id = paymentId || ''
    body.reference = text('reference' + id)
    body.amountKobo = parseNaira(text('amount' + id))
    body.receivedOn = text('received' + id)
  } else if (action === 'follow_up') {
    body.kind = text('kind')
    body.note = text('note')
    body.followUpOn = text('followUpOn')
  } else if (action !== 'reverse') body.reason = text(action + paymentId)
  return post(contextPath(sme, loan) + '/servicing', body)
}
