// The snapshot is scoped to the signed-in reviewer. Keep commitments distinct from money outstanding.
import {
  act,
  area,
  card,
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
import { amount, badge, group, time } from './pilot-views.mjs'
import { date } from './funding.mjs'

export const header = (title, asOf, extra = '') =>
  group(
    '<div>' +
      eyebrow('Lender', 'As of ' + date(asOf) + ' WAT') +
      '<h1 tabindex="-1">' +
      title +
      '</h1></div>',
    '<div class="row">' + extra + act('refresh', 'Refresh', 'refresh') + '</div>',
  )

export const metrics = rows =>
  card(
    '<dl class="desk-metrics">' +
      rows
        .map(
          ([title, figure, note]) =>
            `<div><dt>${title}</dt><dd class="figure">${figure}</dd><dd class="small">${note}</dd></div>`,
        )
        .join('') +
      '</dl>',
    'pine',
  )

export const actor = entry => esc(entry.actorName || 'Reviewer') + ' · ' + entry.actorId.slice(0, 8)

const stages = {
  submitted: 'Start review',
  in_review: 'Review application',
  approved: 'Issue offer',
  offered: 'Awaiting SME acceptance',
  accepted: 'Awaiting SME signature',
  signed: 'Prepare payment',
  prepared: 'Check release',
  reconciliation: 'Check payments',
}
const workRow = (item, blocked) => {
  const { name, smeId, loanId, stage, principalKobo, reviewCount, purpose, since, expiresAt } = item
  const review = stage === 'reconciliation'
  const funding = !review && stage !== 'submitted' && stage !== 'in_review'
  const path =
    '#/smes/' + smeId + '/loans/' + loanId + (review ? '/servicing' : funding ? '/funding' : '')
  const label = review ? tag(reviewCount + ' awaiting review', 'wait') : badge(stage)
  return `<a class="desk-task" href="${path}" data-category="${stage}" data-ids="${smeId} ${loanId}">
    <div><b>${esc(name)}</b><p class="small">${esc(purpose)} · ${loanId.slice(0, 8)}</p>
    <p class="small">Principal ${amount(principalKobo)}</p></div>
    <div><b>${stages[stage]}</b><p class="small">Since ${time(since)}</p>
    ${expiresAt ? '<p class="small">Expires ' + time(expiresAt) + '</p>' : ''}</div>
    <div>${label}${blocked && !review ? '<p class="loss">Lending restricted</p>' : ''}</div>
    ${ico('arrow')}</a>`
}

export function filterDesk(root) {
  const query = root.querySelector('[name="deskQuery"]').value.trim().toLowerCase()
  const category = root.querySelector('[name="category"]').value
  let count = 0
  for (const row of root.querySelectorAll('[data-category]')) {
    const matches = category === 'all' || row.dataset.category.split(' ').includes(category)
    const content = row.dataset.ids + ' ' + row.textContent
    row.hidden = !matches || !content.toLowerCase().includes(query)
    if (!row.hidden) count++
  }
  root.querySelector('#desk-count').textContent = '(' + count + ')'
  root.querySelector('#desk-empty').hidden = !!count
}

export function queue(title, filter, options, rows, empty, initial = 'all') {
  if (!rows.length) return card('<h2>' + title + '</h2><p>' + empty + '</p>')
  return (
    '<section class="portfolio stack">' +
    group(
      `<h2>${title} <span id="desk-count" aria-live="polite">(${rows.length})</span></h2>`,
      '<div class="portfolio-filters">' +
        field('Search', 'deskQuery', '', {
          type: 'search',
          required: false,
          attrs: 'autocomplete="off" placeholder="Business, purpose or ID"',
        }) +
        select(filter, 'category', options, initial) +
        act('clear-desk', 'Clear filters', 'x') +
        '</div>',
    ) +
    '<div class="pilot-rows">' +
    rows.join('') +
    '<p id="desk-empty" hidden>No matches. Try a different search or filter.</p></div></section>'
  )
}

const cap = kobo => (kobo === null ? 'No limit' : amount(kobo))
const blocked = business =>
  business.paused || (business.limitKobo !== null && business.committedKobo > business.limitKobo)
const lending = business => {
  if (business.paused) return tag('Paused', 'bad')
  if (blocked(business)) return tag('Above limit', 'bad')
  if (business.committedKobo === business.limitKobo) return tag('At limit', 'wait')
  return tag('Open')
}

const monthReport = (day, smeId = '') => {
  const query = 'from=' + day.slice(0, 8) + '01&amp;to=' + day
  return '#/reports?' + query + (smeId ? '&amp;smeId=' + smeId : '')
}

function exposure(businesses, principal, asOf) {
  return card(
    '<h2 id="exposure" tabindex="-1">Exposure by business</h2>' +
      '<p class="small">Share uses outstanding principal. Commitments also include active approvals awaiting funding.</p>' +
      table(
        'Assigned businesses and credit limits',
        [
          'Business',
          'Active loans',
          'Principal left',
          'Share',
          'Arrears',
          'Committed / limit',
          'Lending',
        ],
        businesses.map(b => [
          '<a href="#/smes/' +
            b.smeId +
            '">' +
            esc(b.name) +
            '</a><p class="small">' +
            b.smeId.slice(0, 8) +
            '</p>' +
            link(monthReport(asOf, b.smeId), 'Monthly report'),
          b.activeCount,
          amount(b.principalOutstandingKobo),
          principal ? ((100 * b.principalOutstandingKobo) / principal).toFixed(2) + '%' : '—',
          amount(b.overdueKobo),
          amount(b.committedKobo) + '<br><span class="small">' + cap(b.limitKobo) + '</span>',
          lending(b) +
            (b.canAdmin
              ? '<br>' + link('#/smes/' + b.smeId + '/administration', 'Pilot administration')
              : ''),
        ]),
        { right: [1, 2, 3, 4, 5] },
      ),
    'desk-table',
  )
}

function ageingTable(ageing, totals) {
  return card(
    '<h2>Arrears by days past due</h2>' +
      '<p class="small">Active loans by oldest unpaid instalment. Current includes loans due today.</p>' +
      table(
        'Ageing of active loans',
        ['Days late', 'Loans', 'Principal left', 'Total owed', 'Arrears'],
        ageing.map(row => [
          row.band === 'current' ? 'Current' : esc(row.band).replace('-', '–'),
          row.count,
          amount(row.principalOutstandingKobo) +
            `<progress aria-hidden="true" value="${row.principalOutstandingKobo}" ` +
            `max="${totals.principalOutstandingKobo || 1}"></progress>`,
          amount(row.outstandingKobo),
          amount(row.overdueKobo),
        ]),
      ),
    'desk-table',
  )
}

const ratio = bps => (bps === null ? '—' : (bps / 100).toFixed(2) + '%')

// Closing balances share a zero baseline and a scale. The table below
// provides the exact figures even when one month dwarfs the others.
export function balanceChart(trend) {
  const scale = Math.max(...trend.flatMap(t => [t.principalOutstandingKobo, t.overdueKobo]))
  if (!(scale > 0)) return ''
  const last = trend.at(-1)
  const previous = trend.at(-2)
  let change = ''
  if (previous) {
    const delta = last.principalOutstandingKobo - previous.principalOutstandingKobo
    const direction = delta > 0 ? 'up ' : 'down '
    const diff = delta ? direction + amount(Math.abs(delta)) : 'unchanged'
    change = 'Principal ' + diff + ' since ' + date(previous.asOf) + '. '
  }
  const column = (value, x, kind) => {
    const height = ((value / scale) * 100).toFixed(4)
    return `<rect x="${x}" y="${100 - Number(height)}" width="32" height="${height}" class="${kind}" />`
  }
  const bars = trend.map(({ asOf, principalOutstandingKobo, overdueKobo }) => {
    const month = new Date(asOf).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' })
    const principal = 'Principal left ' + amount(principalOutstandingKobo)
    const summary = principal + ', arrears ' + amount(overdueKobo)
    const label = month + ' ' + asOf.slice(0, 4) + ' report. ' + summary
    return `<a href="${monthReport(asOf)}" aria-label="${label}" title="${summary}">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        ${column(principalOutstandingKobo, 14, 'principal')}
        ${column(overdueKobo, 54, 'arrears')}
      </svg><span>${month}</span></a>`
  })
  return `<figure class="balance-chart">
    <figcaption><b>Principal left</b><b>Arrears</b><span>Scale · ₦0 to ${amount(scale)}</span></figcaption>
    <div>${bars.join('')}</div>
    <p class="small">${change}Select a month to reconcile its entries.</p>
  </figure>`
}

function performance(trend) {
  return card(
    '<h2>Performance over time</h2>' +
      '<p class="small">Monthly disbursements and net receipts use Lagos posting dates for currently assigned businesses. ' +
      'PAR30 is the share of outstanding principal on loans over 30 days late. A dash means no principal was outstanding.</p>' +
      balanceChart(trend) +
      table(
        'Monthly movements and closing balances',
        ['Period ending', 'Disbursed', 'Net receipts', 'Principal left', 'Arrears', 'PAR30'],
        trend.map((row, index) => [
          date(row.asOf) + (index === trend.length - 1 ? '<p class="small">Month to date</p>' : ''),
          amount(row.disbursedKobo),
          amount(row.netKobo),
          amount(row.principalOutstandingKobo),
          amount(row.overdueKobo),
          ratio(row.par30Bps) +
            (row.par30Bps === null
              ? ''
              : `<progress aria-hidden="true" value="${row.par30Bps}" max="10000"></progress>`),
        ]),
      ),
    'desk-table',
  )
}

export function operationsPage({
  asOf,
  totals: t,
  businesses,
  ageing,
  work,
  cases: arrears,
  trend,
}) {
  const top = header(
    'Lender operations',
    asOf,
    businesses.length ? act('exposure', 'Exposure and limits', 'down') : '',
  )
  if (!businesses.length)
    return (
      top + card('<h2>No businesses assigned yet</h2><p>Ask your pilot coordinator for access.</p>')
    )
  const restricted = new Set(businesses.filter(blocked).map(b => b.smeId))
  const alerts = arrears.filter(item => item.needsFollowUp).length
  const summary = metrics([
    [
      'Outstanding balance',
      amount(t.outstandingKobo),
      amount(t.principalOutstandingKobo) + ' principal',
    ],
    [
      'In arrears',
      amount(t.overdueKobo),
      t.overdueCount +
        ' of ' +
        t.activeCount +
        (t.activeCount === 1 ? ' active loan' : ' active loans'),
    ],
    [
      'Portfolio at risk · PAR30',
      ratio(t.par30Bps),
      amount(t.par30Kobo) + ' on loans over 30 days late',
    ],
    ['Repaid', amount(t.paidKobo), amount(t.pendingKobo) + ' pending receipt checks'],
  ])
  const activity = card(
    '<h2>Portfolio activity</h2>' +
      pairs(
        pair('Assigned businesses', t.smeCount),
        pair('Applications', t.applicationCount),
        pair('Ever approved', t.approvedCount),
        pair('Disbursed loans', t.disbursedCount),
        pair('Fully repaid', t.repaidCount),
        pair('Principal disbursed', amount(t.disbursedKobo)),
        pair('Flat charges left', amount(t.chargeOutstandingKobo)),
      ),
    'mint',
  )
  const tasks = queue(
    'Work queue',
    'Stage',
    [['all', 'All stages'], ...Object.entries(stages)],
    work.map(item => workRow(item, restricted.has(item.smeId))),
    'No applications or payments awaiting action.',
  )
  return (
    top +
    summary +
    group(
      link('#/collections?due', 'Collections due (' + alerts + ')', 'calendar'),
      '<p class="small">Tasks across assigned businesses. Some steps require the SME or a second authorised lender.</p>',
    ) +
    tasks +
    '<div class="pilot-columns desk-breakdown">' +
    ageingTable(ageing, t) +
    activity +
    '</div>' +
    exposure(businesses, t.principalOutstandingKobo, asOf) +
    performance(trend)
  )
}

export function controlsPage(controls, saved) {
  const { name, smeId, asOf, paused, limitKobo, committedKobo, history } = controls
  const formBody =
    tick('Pause lending', 'paused', { checked: paused, required: false }) +
    money(
      'Commitment limit in naira',
      'limit',
      limitKobo === null ? '' : amount(limitKobo).slice(1),
      {
        required: false,
        hint: 'Leave blank to remove the limit.',
        attrs: 'maxlength="25"',
      },
    ) +
    area('Reason for change', 'reason', '', {
      attrs: 'maxlength="500" autocomplete="off"',
      rows: 3,
    }) +
    tick('I confirm the lending settings for this business.', 'confirmed')
  const log = history
    .map(
      row =>
        `<li><b>${row.paused ? 'Paused' : 'Unpaused'} · ${cap(row.limitKobo)}</b>
    <p class="small">${time(row.at)} · ${actor(row)}</p><p>${esc(row.reason)}</p></li>`,
    )
    .join('')
  return (
    header('Pilot administration', asOf, link('#/operations', 'Back to operations', 'back')) +
    (saved ? notice('Pilot controls saved.', 'good', 'role="status"') : '') +
    '<div class="even">' +
    card(
      group('<h2>' + esc(name) + '</h2>', lending(controls)) +
        '<p class="small">Business ID ' +
        smeId +
        '</p>' +
        pairs(
          pair('Committed principal', amount(committedKobo)),
          pair('Current limit', cap(limitKobo)),
        ) +
        notice(
          'Pausing or exceeding the limit blocks approvals and further funding. Applications and servicing remain available.',
        ) +
        form('controls', formBody, 'Save controls'),
    ) +
    card(
      '<h2>Change history</h2>' +
        (log ? '<ol class="pilot-history">' + log + '</ol>' : '<p>No changes recorded.</p>'),
      'mint',
    ) +
    '</div>'
  )
}

export function saveControls(api, { account, resource, controls }, fields, text, parseNaira) {
  const value = String(fields.get('limit')).trim()
  return api(resource, account, {
    version: controls.version,
    paused: fields.has('paused'),
    limitKobo: value ? parseNaira(value) : null,
    reason: text('reason'),
  })
}
