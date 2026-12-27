// Funding is a separate, versioned record. The server supplies every amount,
// the document shown to the signer and the actions available to this account.
import {
  act,
  area,
  card,
  details,
  esc,
  eyebrow,
  field,
  form,
  link,
  notice,
  pair,
  pairs,
  tick,
} from './widgets.mjs'
import { amount, badge, group, time } from './pilot-views.mjs'
import { contextPath, documentCard } from './verification.mjs'

const nextStep = {
  approved: 'The lender who approved this application can issue an offer.',
  offered: 'The SME applicant can review and accept or reject this offer.',
  accepted: 'The SME applicant needs to sign the loan agreement.',
  signed: 'The issuing lender can now prepare the supplier payment.',
  prepared: 'A second authorised lender must check the invoice and release the simulated payment.',
  rejected: 'The SME rejected this offer. No disbursement will take place.',
  cancelled: 'Funding was cancelled. No disbursement will take place.',
  expired: 'The seven-day window has closed. The SME can start a new application.',
}

function summary({ terms, offer, disbursement, status }) {
  const { principalKobo, chargeKobo, totalKobo, rateBps } = terms
  const ended = ['cancelled', 'expired', 'rejected'].includes(status)
  const label = ended ? 'Proposed payment' : disbursement ? 'Simulated payment' : 'Supplier payment'
  const figure = (title, value) =>
    `<div><dt>${title}</dt><dd class="figure">${amount(value)}</dd></div>`
  const figures = card(
    `<dl class="funding-figures">${figure(label, principalKobo)}${figure(
      rateBps / 100 + '% flat charge',
      chargeKobo,
    )}${figure(ended ? 'Proposed total' : 'Total to repay', totalKobo)}</dl>`,
    'pine funding-cost',
  )
  const parties = pairs(
    pair('Borrower', esc(terms.borrower)),
    pair('Registration number', esc(terms.registrationNumber)),
    pair('Lender', esc(terms.lender)),
    offer && pair('Supplier', esc(offer.supplier)),
    offer && pair('Invoice reference', esc(offer.invoiceRef)),
  )
  return figures + '<div class="funding-parties">' + parties + '</div>'
}

// Dates are already calendar days in Lagos. Keep the day unchanged in every browser.
export const date = value =>
  new Date(value + 'T00:00:00Z').toLocaleDateString('en-GB', {
    dateStyle: 'medium',
    timeZone: 'UTC',
  })

function repayments({ terms, disbursement, status }) {
  const dueDates = disbursement?.dueDates
  return card(
    '<h2>Repayment schedule</h2>' +
      (dueDates
        ? '<p class="small">Pilot due dates in Lagos time.</p>'
        : ['cancelled', 'expired', 'rejected'].includes(status)
          ? '<p class="small">Original proposal. No payments are due.</p>'
          : '<p class="small">Three instalments over 90 days, starting from simulated disbursement.</p>') +
      pairs(
        terms.instalmentsKobo.map((kobo, index) =>
          pair(dueDates ? date(dueDates[index]) : 'Day ' + (index + 1) * 30, amount(kobo)),
        ),
        pair('Total', amount(terms.totalKobo)),
      ),
    'mint funding-schedule',
  )
}

function receipt({ offer, disbursement }, path) {
  return card(
    '<h2>Simulated disbursement</h2>' +
      notice(
        `Recorded ${amount(disbursement.amountKobo)} to <b>${esc(offer.supplier)}</b>. No money moved.`,
        'good',
      ) +
      pairs(
        pair('Payment reference', esc(disbursement.reference)),
        pair('Recorded', time(disbursement.disbursedAt)),
      ) +
      link(path + '/servicing', 'Loan servicing'),
  )
}

function agreementCard({ agreement, actions }) {
  const signature = agreement.signedAt
    ? pairs(pair('Signed by', esc(agreement.signer)), pair('Signed on', time(agreement.signedAt)))
    : '<p class="small">Unsigned pilot agreement</p>'
  const original = `<div class="agreement-copy">${esc(agreement.text)}</div>`
  return card(
    '<h2>Loan agreement</h2>' +
      '<div class="row">' +
      act('download-agreement', 'Download agreement', 'down') +
      act('print-agreement', 'Print agreement', 'note') +
      '</div>' +
      (actions.includes('sign') ? original : details('Read agreement', original)) +
      signature +
      details('Agreement fingerprint', '<code>' + esc(agreement.digest) + '</code>'),
  )
}

function agreementCopy(agreement) {
  const record = agreement.signedAt
    ? 'Signed by ' + agreement.signer + ' on ' + agreement.signedAt
    : 'Unsigned pilot agreement'
  return `${agreement.text}\n\n${record}\nAgreement fingerprint (text only)\n${agreement.digest}\n`
}

// Use the same text for both copies. Print only this agreement, even with
// an invoice open. Rendering the next page also clears the transient copy.
export function printAgreement(root, agreement) {
  const copy = document.createElement('article')
  copy.className = 'print-agreement'
  copy.textContent = agreementCopy(agreement)
  root.prepend(copy)
  window.addEventListener('afterprint', () => copy.remove(), { once: true })
  window.print()
}

export function downloadAgreement({ offer, agreement }) {
  const file = new Blob([agreementCopy(agreement)], { type: 'text/plain;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file)
  a.download = 'valo-agreement-' + offer.id + '.txt'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

function actionForm({ actions, terms, offer }) {
  const confirm = (action, title, hint, label, button, inputs = '') =>
    card(
      '<h2>' +
        title +
        '</h2><p>' +
        hint +
        '</p>' +
        form('funding-' + action, inputs + tick(label, 'confirmed'), button, { icon: 'arrow' }),
    )

  if (actions.includes('issue'))
    return confirm(
      'issue',
      'Issue a loan offer',
      'Open the verified invoice and copy the supplier details. Use fictional data only. ' +
        'All steps through disbursement must be completed within seven days of issue.',
      'I checked every invoice page. The supplier, order and amount match the approved loan.',
      'Issue offer',
      field('Supplier name', 'supplier', '', { attrs: 'autocomplete="off" maxlength="120"' }) +
        field('Invoice reference', 'invoiceRef', '', {
          attrs: 'autocomplete="off" maxlength="60"',
        }),
    )

  if (actions.includes('accept'))
    return confirm(
      'accept',
      'Review your offer',
      'Check the supplier and the repayment schedule. After accepting, you’ll sign the agreement separately.',
      'I accept the pilot offer and its repayment terms on behalf of ' + esc(terms.borrower) + '.',
      'Accept offer',
    )

  if (actions.includes('sign'))
    return confirm(
      'sign',
      'Sign the agreement',
      'Use the verified representative’s name. This fictional agreement creates no real debt.',
      'I have read this agreement and I’m authorised to sign it for the SME in this pilot.',
      'Sign agreement',
      field('Representative name', 'signer', '', {
        hint: 'Enter the name exactly as verified — ' + esc(terms.representative),
        attrs: 'autocomplete="off" maxlength="120"',
      }),
    )

  if (actions.includes('prepare'))
    return confirm(
      'prepare',
      'Prepare supplier payment',
      'A separate authorised lender must review and release the simulated payment.',
      'I checked the signed agreement and the supplier details against the verified invoice.',
      'Prepare disbursement',
    )

  if (actions.includes('disburse'))
    return confirm(
      'disburse',
      'Authorise supplier payment',
      'Open every page of the verified invoice. This final step records a simulated payment and sets the repayment dates.',
      `I verified the signed agreement and invoice and authorise the simulated payment of ${amount(
        terms.principalKobo,
      )} to ${esc(offer.supplier)}. No money will move.`,
      'Simulate disbursement',
    )

  return ''
}

function stopForm({ actions, offer }) {
  const action = actions.find(name => name === 'reject' || name === 'cancel')
  if (!action) return ''
  const title = action === 'reject' ? 'Reject offer' : offer ? 'Cancel offer' : 'Cancel funding'
  return card(
    details(
      title,
      form(
        'funding-' + action,
        area('Reason', 'reason', '', {
          hint: 'The SME and assigned lenders will see this reason.',
          attrs: 'maxlength="500" autocomplete="off"',
        }) + tick('I understand this permanently ends funding for this application.', 'confirmed'),
        title,
        { kind: 'danger' },
      ),
    ),
  )
}

function history(events) {
  const rows = events
    .map(
      event =>
        `<li>${badge(event.status)}<p class="small">${time(event.at)}</p>` +
        (event.reason ? '<p>' + esc(event.reason) + '</p>' : '') +
        '</li>',
    )
    .join('')
  return rows ? card('<h2>Offer history</h2><ol class="pilot-history">' + rows + '</ol>') : ''
}

export function fundingPage({ account, sme, loan, check, funding }) {
  const { status, offer, terms, agreement, blocked, events, disbursement } = funding
  const header =
    group(
      link('#/' + contextPath(sme, loan), 'Back to application', 'back'),
      act('refresh', 'Refresh', 'refresh'),
    ) +
    '<div class="stack">' +
    eyebrow(esc(sme.name), 'Private pilot') +
    group('<h1 tabindex="-1">Offer and disbursement</h1>', badge(status)) +
    `<p class="sub">${esc(loan.purpose)} · Fictional data only. No money moves.</p></div>`
  const invoice = check.documents.find(doc => doc.kind === 'invoice')
  const scan = invoice?.id ? documentCard(invoice, account.role === 'owner', false) : ''
  const action = actionForm(funding)
  const active = ['offered', 'accepted', 'signed', 'prepared'].includes(status)
  const deadline = active
    ? `Complete all steps including disbursement by <b>${time(offer.expiresAt)}</b>.`
    : ''
  const message = [nextStep[status], deadline].filter(Boolean).join(' ')
  const note = blocked
    ? notice(esc(blocked), 'bad')
    : disbursement
      ? receipt(funding, '#/' + contextPath(sme, loan))
      : message
        ? notice(message)
        : ''
  if (!terms)
    return (
      header +
      note +
      '<div class="pilot-form stack">' +
      scan +
      stopForm(funding) +
      history(events) +
      '</div>'
    )
  const contract = agreement ? agreementCard(funding) : ''
  const primary = summary(funding) + contract + action + stopForm(funding)
  const sidebar = repayments(funding) + scan + history(events)
  return (
    header +
    note +
    `<div class="pilot-columns funding"><div class="stack">${primary}</div><aside class="stack">${sidebar}</aside></div>`
  )
}

export function saveFunding(post, { sme, loan, funding }, action, text, confirmed) {
  const body = { action, version: funding.version, confirmed }
  if (action === 'issue') {
    body.supplier = text('supplier')
    body.invoiceRef = text('invoiceRef')
  } else if (funding.offer) body.offerId = funding.offer.id
  if (action === 'sign') {
    body.signer = text('signer')
    body.digest = funding.agreement.digest
  }
  if (action === 'reject' || action === 'cancel') body.reason = text('reason')
  return post(contextPath(sme, loan) + '/funding', body)
}
