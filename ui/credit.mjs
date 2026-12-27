// The lender enters trading figures from the verified statement. Only the server computes a report.
import {
  act,
  area,
  btn,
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
  select,
  tag,
  tick,
} from './widgets.mjs'
import { amount, workspace } from './pilot-views.mjs'
import { contextPath, documentCard } from './verification.mjs'

const columns = ['Gross credits', 'Excluded credits', 'Expenses', 'Debt payments']
const month = (last, offset = 0) => {
  const [year, index] = last.split('-').map(Number)
  return new Date(Date.UTC(year, index - 1 + offset, 1)).toLocaleDateString('en-GB', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}
const stamp = iso =>
  new Date(iso).toLocaleString('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Lagos',
  }) + ' WAT'
const money = value => (value < 0 ? '−' : '') + amount(Math.abs(value))
const riskTag = risk =>
  risk === 'high'
    ? tag('High risk', 'bad')
    : risk === 'watch'
      ? tag('Watch risk', 'wait')
      : tag('Lower risk')
const group = (a, b) => `<div class="pilot-group">${a}${b}</div>`
const back = (sme, loan) => link('#/' + contextPath(sme, loan), 'Back to application', 'back')

export function updateMonths(value) {
  document.querySelectorAll('[data-month-index]').forEach((el, i) => {
    el.textContent = month(value, i - 5)
  })
}

function entry(report, draft) {
  const lastMonth = draft?.lastMonth ?? report.periods[0]
  const key = `<div class="cash-row cash-head" aria-hidden="true"><span>Month</span>
    ${columns.map(c => `<span>${c}</span>`).join('')}</div>`
  const inputs = Array.from({ length: 6 }, (_, i) => {
    const cells = columns
      .map((label, j) => {
        const name = `m${i}-${j}`
        return `<label><span>${label}</span><input name="${name}" inputmode="numeric" autocomplete="off"
        maxlength="14" required value="${draft?.rows[i][j] ?? ''}"></label>`
      })
      .join('')
    return `<div class="cash-row" role="group" aria-labelledby="month-${i}">
      <b id="month-${i}" data-month-index="${i}">${month(lastMonth, i - 5)}</b>${cells}</div>`
  }).join('')
  return card(
    '<h2>Six months of cash flow</h2>' +
      '<p>Copy the monthly totals from the verified statement in whole naira. Enter 0 for an empty category.</p>' +
      form(
        'calculate',
        '<div class="credit-terms">' +
          select(
            'Last statement month',
            'lastMonth',
            report.periods.map(period => [period, month(period)]),
            lastMonth,
            { attrs: 'required' },
          ) +
          field('90-day charge (%)', 'rate', draft ? String(draft.rateBps / 100) : '', {
            attrs: 'inputmode="decimal" autocomplete="off" maxlength="5" placeholder="1 to 12"',
          }) +
          '</div>' +
          '<p class="small">Exclude transfers, duplicates, reversals and loan proceeds. Keep operating expenses separate from ' +
          'existing debt payments. Valo adds earlier pilot approvals separately.</p>' +
          `<div class="cash-grid">${key}${inputs}</div>`,
        'Calculate affordability',
        { icon: 'arrow' },
      ),
  )
}

function statement(data) {
  return details(
    'Statement figures',
    data.rows
      .map(
        (row, i) =>
          '<div><h3>' +
          month(data.lastMonth, i - 5) +
          '</h3>' +
          pairs(
            row.map((value, j) => pair(columns[j], amount(value * 100))),
            pair('Adjusted sales', amount(data.result.salesKobo[i])),
          ) +
          '</div>',
      )
      .join(''),
  )
}

function stress(result, reserved) {
  const { scenarios, peakKobo } = result
  const combined = peakKobo + reserved
  const rows = scenarios
    .map(
      ({ shock, ceilingKobo, gapKobo }) =>
        `<div class="stress-line${shock === 10 ? ' binding' : ''}">
      <span>${shock ? shock + '% fall' : 'Base case'}</span><b>${amount(ceilingKobo)}</b>
      <b class="${gapKobo < 0 ? 'shortfall' : ''}">${money(gapKobo)}</b></div>`,
    )
    .join('')
  return card(
    '<h2>Sales stress test</h2>' +
      `<p>Compare the combined monthly payment of <b>${amount(combined)}</b> with the repayment ceiling as sales fall.</p>` +
      `<div class="stress-lines"><div class="stress-line small"><span>Sales</span><span>Ceiling</span>
      <span>Room left</span></div>${rows}</div>` +
      '<p class="small">The ceiling is two thirds of cash left after expenses and debt. A negative amount is a shortfall. ' +
      'The 10% fall determines whether approval is available.</p>' +
      pairs(
        pair('Median adjusted sales', amount(result.medianSalesKobo)),
        pair('Median expenses', amount(result.medianExpensesKobo)),
        pair('Highest existing debt payment', amount(result.peakDebtKobo)),
        pair('Reserved for pilot approvals', amount(reserved)),
      ),
  )
}

function reportBody(data) {
  const { result, committedKobo } = data
  const scenario = result.scenarios[1]
  const risk = result.flags.length
    ? `<ul>${result.flags.map(flag => `<li>${esc(flag)}</li>`).join('')}</ul>`
    : '<p>Payments fit the ceiling even with a 20% sales fall and were covered in all six historical months.</p>'
  const headline = card(
    group(eyebrow('10% sales fall'), riskTag(result.risk)) +
      `<p class="figure">${amount(Math.abs(scenario.gapKobo))}</p>
    <h2>${result.eligible ? 'Monthly room left' : 'Monthly shortfall'}</h2>${risk}` +
      '<p class="small">This is a cash-flow test. The risk label does not predict default.</p>',
    result.eligible ? 'mint' : '',
  )
  const terms = card(
    group('<h2>Proposed repayments</h2>', tag(data.rateBps / 100 + '% over 90 days', 'quiet')) +
      pairs(
        pair('Flat charge', amount(result.chargeKobo)),
        result.instalmentsKobo.map((payment, i) => pair('Day ' + (i + 1) * 30, amount(payment))),
        pair('Total repayment', amount(result.totalKobo)),
      ) +
      statement(data),
  )
  return headline + stress(result, committedKobo) + terms
}

function confirmation(data) {
  return card(
    '<h2>Record your assessment</h2>' +
      notice(
        data.result.eligible
          ? 'Saving records your assessment. Return to the application to decide.'
          : 'This assessment blocks approval. You can save the findings or revise the proposed terms.',
      ) +
      form(
        'record-credit',
        area('Underwriting rationale', 'rationale', '', {
          hint: 'Explain the terms, repayment risks and any concerns. Do not include personal details.',
          attrs: 'maxlength="1000" autocomplete="off"',
        }) +
          tick(
            'I checked all six months against the verified statement and reviewed the stress test.',
            'confirmed',
          ),
        'Save assessment',
        { icon: 'done', extra: act('revise-credit', 'Edit figures', 'back') },
      ),
  )
}

function saved(data, editable) {
  return card(
    group(
      '<h2>Recorded assessment</h2>',
      editable ? btn('revise-credit', 'Revise assessment', { kind: 'small light' }) : '',
    ) +
      `<p>${esc(data.rationale)}</p><p class="small">${stamp(data.createdAt)} · ${esc(data.policy)}</p>`,
  )
}

function previous(report) {
  const entries = report.history.filter(record => record.id !== report.current?.id)
  if (!entries.length) return ''
  return card(
    details(
      'Earlier assessments (' + entries.length + ')',
      entries
        .map(
          data =>
            '<section class="stack">' +
            group('<h3>' + stamp(data.createdAt) + '</h3>', riskTag(data.result.risk)) +
            `<p>${data.rateBps / 100}% charge · ${money(data.result.scenarios[1].gapKobo)} after the 10% stress test</p>
     <p>${esc(data.rationale)}</p>${statement(data)}</section>`,
        )
        .join(''),
    ),
  )
}

export function creditPage({ account, sme, loan, check, report, proposal, editing }) {
  const base = '#/' + contextPath(sme, loan)
  const active = loan.status === 'in_review'
  const ready = active && !!check.approvalRef
  const current = report.current
  const statementDoc = check.documents.find(doc => doc.kind === 'statement')
  const header =
    group(back(sme, loan), act('refresh', 'Refresh', 'refresh')) +
    `<div class="stack">${eyebrow(esc(sme.name), 'Lender review')}<h1 tabindex="-1">Credit assessment</h1>
    <p class="sub"><b>${amount(loan.principalKobo)}</b> · ${esc(loan.purpose)}</p></div>`
  const source = card(
    '<h2>Evidence for this application</h2>' +
      (check.profile
        ? pairs(
            pair('Registered business', esc(check.profile.legalName)),
            pair('Registration number', esc(check.profile.registrationNumber)),
          )
        : '') +
      link(base + '/verification', 'Application documents') +
      '<p class="small">Your figures and rationale are private to your reviewer account.</p>',
    'mint',
  )
  const evidence =
    statementDoc && statementDoc.status === 'verified'
      ? documentCard(statementDoc, false, false)
      : ''
  let body
  if (report.legacy)
    body = notice('This application was approved before credit assessments were introduced.')
  else if (active && !ready)
    body = notice(
      'Verify all five documents, including the financial statement, before assessing cash flow.',
    )
  else if (loan.status === 'submitted')
    body = notice('Start a review on the application before assessing cash flow.')
  else if (proposal && !editing) body = reportBody(proposal) + confirmation(proposal)
  else if (ready && (!current || editing)) {
    const draft = proposal ?? (!report.stale ? current : null)
    body = entry(report, draft)
  } else if (current)
    body =
      (report.stale
        ? notice(
            'This assessment is out of date. Check the current statement and recalculate before approval.',
            'bad',
          )
        : '') +
      saved(current, ready) +
      reportBody(current)
  else body = notice('There is no saved assessment for your account on this closed application.')
  const entering = ready && (editing || (!current && !proposal))
  return workspace(
    account,
    header +
      `<div class="pilot-columns credit"><div class="stack">${body}${previous(report)}</div>
      <aside class="stack credit-source${entering ? ' source-first' : ''}">${source}${evidence}</aside></div>`,
  )
}

export function whole(value) {
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(value))
    throw Error('Use whole naira amounts, such as 120,000. Enter 0 where there is no activity.')
  const n = Number(value.replaceAll(',', ''))
  if (n > 1e9) throw Error('Enter up to ₦1,000,000,000 for this month.')
  return n
}

export function chargeBps(value) {
  const match = /^(\d{1,2})(?:\.(\d{1,2}))?$/.exec(value)
  const error = 'Enter a charge from 1% to 12% with up to two decimal places.'
  if (!match) throw Error(error)
  const rate = Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'))
  if (rate < 100 || rate > 1200) throw Error(error)
  return rate
}

export async function calculatePreview(api, { account, sme, loan, check }, text) {
  const rateBps = chargeBps(text('rate'))
  const rows = Array.from({ length: 6 }, (_, i) => columns.map((_, j) => whole(text(`m${i}-${j}`))))
  const inputs = {
    version: loan.version,
    approvalRef: check.approvalRef,
    rateBps,
    lastMonth: text('lastMonth'),
    rows,
  }
  const preview = await api(contextPath(sme, loan) + '/underwriting/preview', account, inputs)
  return { ...inputs, ...preview }
}

export async function recordCredit(api, { account, sme, loan, report, proposal }, text, confirmed) {
  const { version, approvalRef, rateBps, lastMonth, rows, previewRef } = proposal
  await api(contextPath(sme, loan) + '/underwriting', account, {
    version,
    approvalRef,
    rateBps,
    lastMonth,
    rows,
    previewRef,
    confirmed,
    previous: report.current?.id ?? null,
    rationale: text('rationale'),
  })
}
