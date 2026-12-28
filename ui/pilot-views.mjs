// The hosted pilot shares Valo's presentation, without importing simulated users or balances.
import {
  accessLayout,
  act,
  area,
  btn,
  card,
  details,
  esc,
  eyebrow,
  field,
  form,
  goto,
  ico,
  link,
  logo,
  money,
  notice,
  select,
  table,
  tag,
  tick,
} from './widgets.mjs'
import { summary } from './verification.mjs'

const title = s => `<h1 tabindex="-1">${s}</h1>`
const sub = s => `<p class="sub">${s}</p>`
const signOut = act('logout', 'Sign out', 'out')
const isOwner = account => account.role === 'owner'
const role = account => (isOwner(account) ? 'SME owner' : 'Lender')
const frame = html =>
  accessLayout(html, {
    edition: 'Valo SME',
    label: 'Pilot',
    line: 'From stock order to repayment.',
    note: 'Try the lending process with fictional data. No money moves.',
  })

const messages = new Map([
  ['invite', 'This account has no active invitation. Contact your pilot coordinator for access.'],
  ['mfa', 'Lenders need multi-factor authentication. Sign in again using your second factor.'],
  ['cancelled', 'Sign-in cancelled. You can try again when you’re ready.'],
  ['login', 'We couldn’t verify your sign-in. Try again or contact your pilot coordinator.'],
  ['expired', 'Your session has expired. Sign in again to continue.'],
  [
    'logout',
    'You’ve signed out of Valo. On a shared device, sign out of your identity provider too.',
  ],
  ['changed', 'The active account has changed. Reload to continue.'],
])

export function signedOut(reason) {
  const message = messages.get(reason)
  return frame(
    eyebrow('SME lending', 'Private pilot') +
      title('Sign in to Valo') +
      sub('Use the account linked to your pilot invitation.') +
      (message
        ? notice(message, ['logout', 'cancelled'].includes(reason) ? '' : 'bad', 'role="status"')
        : '') +
      `<div class="audience">
      <div>${ico('store', 22)}<p><b>SME owners</b><br>Apply for stock finance and track each application.</p></div>
      <div>${ico('shield', 22)}<p><b>Lenders</b><br>Review applications and manage offers with multi-factor authentication.</p></div>
    </div>
    <form action="/auth/login" method="post">
      <button class="btn wide" type="submit"><span>Sign in</span>${ico('arrow')}</button>
    </form>
    <p class="small">Use fictional details only. Pilot applications are saved and cannot move money.</p>`,
  )
}

const steps = (account, stage) =>
  `<div class="access-top">${eyebrow(role(account), stage)}${signOut}</div>`

export function profile(account) {
  const owner = isOwner(account)
  return frame(
    steps(account, owner ? 'Step 1 of 2' : 'Pilot access') +
      title(owner ? 'Set up your SME profile' : 'Set up your lender profile') +
      sub(
        owner
          ? 'Choose a name to use in the pilot. Next, you’ll add your first business.'
          : 'Use fictional names. Your pilot coordinator assigns the businesses you can review.',
      ) +
      form(
        'profile',
        field('Display name', 'displayName', '', { attrs: 'autocomplete="off" maxlength="80"' }) +
          (owner
            ? ''
            : field('Institution name', 'institution', '', {
                attrs: 'autocomplete="off" maxlength="120"',
              })) +
          tick(
            'I’ll use fictional data only. I understand that no real loans or transfers are made.',
            'acknowledged',
          ) +
          '<p class="small">Check your details before saving. You can’t edit this profile later.</p>',
        owner ? 'Continue' : 'Open lender workspace',
        { kind: 'wide', icon: 'arrow' },
      ),
  )
}

export function business(account, first) {
  return frame(
    steps(account, first ? 'Step 2 of 2' : 'Business setup') +
      title(first ? 'Add your first business' : 'Add another business') +
      sub('Each business has its own applications. Assigned lenders can see and review them.') +
      form(
        'business',
        field('Business name', 'name', '', {
          hint: 'Use a fictional business name.',
          attrs: 'autocomplete="off" maxlength="120"',
        }),
        'Add business',
        { kind: 'wide', icon: 'arrow' },
      ) +
      (first ? '' : link('#/', 'Back to applications', 'back')),
  )
}

function navigation(hash) {
  const pages = [
    ['operations', 'Operations', 'chart'],
    ['', 'Applications', 'note'],
    ['servicing', 'Loan portfolio', 'store'],
    ['collections', 'Collections', 'calendar'],
    ['reports', 'Financial reports', 'down'],
  ]
  const area = hash.split('?')[0].split('/').at(-1)
  const current = pages.some(([path]) => path === area)
    ? area
    : area === 'administration'
      ? 'operations'
      : ''
  const links = pages.map(
    ([path, label, icon]) =>
      `<a href="#/${path}"${path === current ? ' aria-current="page"' : ''}>${ico(icon, 17)}${label}</a>`,
  )
  return (
    '<nav class="pilot-width lender-nav" aria-label="Lender workspace">' + links.join('') + '</nav>'
  )
}

export function workspace(account, html) {
  const { displayName, institution } = account.profile
  return `<header class="pilot-header"><div class="pilot-width">
    <a href="#/" aria-label="Valo home">${logo()}</a>
    <div class="pilot-account"><div><b>${esc(displayName)}</b>
      <p class="small">${role(account)}${institution ? ' · ' + esc(institution) : ''}</p></div>${signOut}</div>
  </div>${isOwner(account) ? '' : navigation(globalThis.location?.hash ?? '')}</header>
  <main class="pilot-width" id="workspace">${html}</main>
  <footer class="pilot-width">${ico('shield')}Private pilot · Fictional data only · No money moves</footer>`
}

const statuses = {
  submitted: ['Submitted', 'wait'],
  in_review: ['In review', 'wait'],
  approved: ['Approved', ''],
  declined: ['Declined', 'bad'],
  withdrawn: ['Withdrawn', 'quiet'],
  offered: ['Offer issued', 'wait'],
  accepted: ['Offer accepted', 'wait'],
  signed: ['Agreement signed', 'wait'],
  prepared: ['Awaiting release', 'wait'],
  disbursed: ['Disbursed', ''],
  rejected: ['Offer rejected', 'quiet'],
  cancelled: ['Cancelled', 'quiet'],
  expired: ['Expired', 'quiet'],
  current: ['Current', ''],
  due_today: ['Due today', 'wait'],
  overdue: ['Overdue', 'bad'],
  repaid: ['Repaid', ''],
  paid: ['Paid', ''],
}
export const badge = status => tag(statuses[status][0], statuses[status][1])
export const amount = kobo => {
  const value = BigInt(kobo)
  if (value < 0n) return '−' + amount(-value)
  const whole = (value / 100n).toLocaleString('en-GB')
  return '₦' + whole + (value % 100n ? '.' + String(value % 100n).padStart(2, '0') : '')
}
export const calendarDate = value =>
  new Date(value + 'T00:00:00Z').toLocaleDateString('en-GB', {
    dateStyle: 'medium',
    timeZone: 'UTC',
  })
export const time = value =>
  new Date(value).toLocaleString('en-GB', {
    timeZone: 'Africa/Lagos',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }) + ' WAT'
export const group = (left, right) => `<div class="pilot-group">${left}${right}</div>`
const refresh = act('refresh', 'Refresh', 'refresh')
const home = sme => '#/smes/' + sme.id
const back = sme => link(home(sme), 'All applications', 'back')
const empty = (heading, note) =>
  card(`${ico('note', 32)}<h2>${heading}</h2><p>${note}</p>`, 'pilot-empty')

export function unassigned() {
  return (
    group(title('Assigned businesses'), refresh) +
    empty(
      'No businesses assigned yet',
      'Your pilot coordinator will give you access. Refresh this page after they confirm your assignment.',
    )
  )
}

const stageOf = loan => loan.servicing?.status ?? loan.fundingStatus ?? loan.status
const stages = [
  ['all', 'All stages'],
  ['review', 'Submitted or in review'],
  ['funding', 'Approved or funding'],
  ['active', 'In repayment'],
  ['repaid', 'Repaid'],
  ['closed', 'Closed without funding'],
]

function stageGroup(loan) {
  if (loan.servicing) return loan.servicing.status === 'repaid' ? 'repaid' : 'active'
  if (['submitted', 'in_review'].includes(loan.status)) return 'review'
  const open = ['approved', 'offered', 'accepted', 'signed', 'prepared']
  return open.includes(stageOf(loan)) ? 'funding' : 'closed'
}

function nextStep(loan, owner) {
  const { documents, servicing, offerExpiresAt } = loan
  if (servicing) {
    if (servicing.status === 'repaid') return 'Paid in full'
    if (servicing.dueKobo) return amount(servicing.dueKobo) + ' due now'
    return amount(servicing.nextDueKobo) + ' due ' + calendarDate(servicing.nextDueDate)
  }
  if (documents) {
    const { uploaded, rejected, verified } = documents
    if (rejected) {
      return owner ? 'Replace the documents marked for changes' : 'Waiting for replacements'
    }
    if (!owner && loan.status === 'submitted') return 'Start review'
    if (!owner && uploaded > verified) return 'Documents to review'
    if (uploaded < 5) {
      const action = owner ? 'Complete the file' : 'Waiting for the SME'
      return uploaded + ' of 5 uploaded · ' + action
    }
    return verified < 5 ? verified + ' of 5 verified · Under review' : 'All documents verified'
  }
  const hints = {
    approved: 'Waiting for an offer',
    offered: owner ? 'Review the offer' : 'Awaiting SME acceptance',
    accepted: owner ? 'Review the agreement' : 'Awaiting signature',
    signed: 'Awaiting payment preparation',
    prepared: 'Awaiting independent release',
  }
  const step = hints[stageOf(loan)]
  if (!step) return ''
  return offerExpiresAt ? step + ' · Deadline ' + time(offerExpiresAt) : step
}

// Only outstanding scheduled instalments after today count. Pending receipts
// cannot reduce them. Group identical dates without rounding portfolio totals.
export function repaymentPlan(accounts) {
  const dates = new Map()
  let total = 0n
  let week = 0n
  for (const { upcoming } of accounts) {
    if (!upcoming) continue
    const { dueDate, amountKobo, daysAhead } = upcoming
    const item = dates.get(dueDate) || { loans: 0, kobo: 0n }
    item.kobo += BigInt(amountKobo)
    item.loans++
    dates.set(dueDate, item)
    total += BigInt(amountKobo)
    if (daysAhead <= 7) week += BigInt(amountKobo)
  }
  if (!dates.size) return ''
  const days = [...dates.keys()].sort()
  const rows = days.map(day => {
    const { loans, kobo } = dates.get(day)
    return [calendarDate(day), loans, amount(kobo)]
  })
  const rest = amount(total - week)
  const note = `<p>Next 7 days · <b>${amount(week)}</b> &nbsp; Days 8–30 · <b>${rest}</b></p>`
  const grid = table('Future instalments by Lagos date', ['Due date', 'Loans', 'Unpaid'], rows)
  const basis =
    '<p class="small">From tomorrow in Lagos. Excludes arrears and amounts due today. Only confirmed payments reduce these amounts.</p>'
  return details('Due in the next 30 days · ' + amount(total), note + grid + basis)
}

// Sum only confirmed balances for this business. Arrears are already in the
// due amount, which can also include an instalment falling due today.
function businessBalance(loans) {
  const accounts = loans.map(loan => loan.servicing).filter(Boolean)
  if (!accounts.length) return ''
  const sum = key => amount(accounts.reduce((total, item) => total + BigInt(item[key]), 0n))
  const value = (label, key) => `<div><dt>${label}</dt><dd class="figure">${sum(key)}</dd></div>`
  const balance = card(
    '<dl class="servicing-metrics">' +
      value('Outstanding balance', 'outstandingKobo') +
      value('Due now', 'dueKobo') +
      value('In arrears', 'overdueKobo') +
      '</dl><p class="small">This business only. Due now includes arrears and instalments due today in Lagos.</p>',
    'pine',
  )
  return balance + repaymentPlan(accounts)
}

function applicationRow(loan, sme, owner) {
  const stage = stageOf(loan)
  const next = nextStep(loan, owner)
  const urgent = loan.documents?.rejected || loan.servicing?.dueKobo
  const tone = urgent ? 'small next loss' : 'small next'
  const hint = next ? `<p class="${tone}">${next}</p>` : ''
  return `<a class="pilot-row" href="${home(sme)}/loans/${loan.id}" data-stage="${stageGroup(loan)}" data-id="${loan.id}">
    <div><b>${esc(loan.purpose)}</b><p class="small">${time(loan.consentedAt)} · ${loan.id.slice(0, 8)}</p>
    ${hint}</div>
    <strong><span class="small">Requested</span>${amount(loan.principalKobo)}</strong>${badge(stage)}${ico('arrow')}</a>`
}

function applicationSearch(count) {
  if (count < 2) return ''
  return (
    '<div class="app-filters">' +
    field('Find an application', 'findApplication', '', {
      type: 'search',
      required: false,
      attrs: 'autocomplete="off" placeholder="Purpose or loan ID"',
    }) +
    select('Stage', 'applicationStage', stages, 'all') +
    act('clear-applications', 'Clear filters', 'x') +
    '</div>'
  )
}

export function filterApplications(root) {
  const input = root.querySelector('[name="findApplication"]')
  const stage = root.querySelector('[name="applicationStage"]').value
  const search = input.value.trim().toLowerCase()
  const rows = root.querySelectorAll('.pilot-row')
  let shown = 0
  for (const row of rows) {
    const purpose = row.querySelector('b').textContent.toLowerCase()
    const matches = purpose.includes(search) || row.dataset.id.includes(search)
    row.hidden = !matches || (stage !== 'all' && row.dataset.stage !== stage)
    if (!row.hidden) shown++
  }
  const count = shown === rows.length ? shown : shown + ' of ' + rows.length
  root.querySelector('#application-count').textContent = '(' + count + ')'
  root.querySelector('#applications-empty').hidden = !!shown
}

export function applications(account, smes, sme, loans, check, unavailable = false) {
  const owner = isOwner(account)
  const counts = new Map()
  for (const { name } of smes) counts.set(name, (counts.get(name) || 0) + 1)
  const destinations = smes.map(({ id, name }) => [
    id,
    esc(name) + (counts.get(name) > 1 ? ' · ' + id.slice(0, 8) : ''),
  ])
  const picker = select(
    owner ? 'Your businesses' : 'Assigned businesses',
    'sme',
    destinations,
    sme.id,
  )
  const sidebar = `<aside class="pilot-picker">${card(
    picker +
      summary(check, home(sme) + '/verification') +
      (owner ? link('#/add', 'Add another business', 'plus') : '') +
      '<p class="small">' +
      (owner
        ? 'Only assigned lenders can review applications from this business.'
        : 'Contact your pilot coordinator to change your assignments.') +
      '</p>' +
      details(
        'Business ID',
        '<p class="small">Your pilot coordinator uses this ID to assign lenders.</p>' +
          '<code>' +
          esc(sme.id) +
          '</code>',
      ),
    'mint',
  )}</aside>`
  const heading = group(
    '<div>' +
      eyebrow(owner ? 'SME owner' : 'Lender', 'Applications') +
      title(esc(sme.name)) +
      '</div>',
    owner
      ? goto(home(sme) + '/new', 'New application', { icon: 'plus' })
      : goto('#/operations', 'View work queue', { icon: 'chart' }),
  )
  const count = `<span id="application-count" aria-live="polite">(${loans.length})</span>`
  const rows = loans.map(loan => applicationRow(loan, sme, owner)).join('')
  const list = rows
    ? applicationSearch(loans.length) +
      `<div class="pilot-rows">${rows}<p id="applications-empty" hidden>No matching applications. Try clearing the filters.</p></div>`
    : empty(
        'No applications yet',
        owner
          ? 'Choose “New application” to submit your first stock finance request.'
          : 'Applications will appear here when the business submits them.',
      )
  return (
    heading +
    (unavailable
      ? notice(
          'That business link is unavailable. Showing ' + esc(sme.name) + ' instead.',
          'bad',
          'role="status"',
        )
      : '') +
    businessBalance(loans) +
    `<div class="pilot-columns"><section class="stack">
    ${group(`<h2>Applications ${count}</h2>`, refresh)}
    ${list}</section>${sidebar}</div>`
  )
}

function costExample() {
  const options = [1, 3, 6, 9, 12].map(rate => [String(rate), rate + '%'])
  return details(
    'Estimate repayments before applying',
    '<p>Try a flat charge for the full 90 days. Only a lender can make an offer. ' +
      'This example stays on your device and has no effect on the application.</p>' +
      select('Example 90-day charge', 'sampleRate', [['', 'Choose an example'], ...options]) +
      '<div id="example-costs" role="status" aria-atomic="true"></div>' +
      '<p class="small">Days are counted from the simulated supplier payment. Check the actual charge and dates in any offer.</p>',
  )
}

export function applicationForm(sme) {
  return (
    back(sme) +
    `<div class="pilot-form stack">${eyebrow(esc(sme.name))}${title('New application')}` +
    card(
      form(
        'loan',
        money('Amount in naira', 'amount', '', {
          hint: 'For example, 250,000.50',
          attrs: 'maxlength="25"',
        }) +
          costExample() +
          field('What will you buy?', 'purpose', '', {
            hint: 'Use fictional details only.',
            attrs: 'maxlength="240" autocomplete="off"',
          }) +
          details(
            'What happens after submission?',
            '<p>Open Application documents to check your business registration, representative ID and proof of address. ' +
              'Add a supplier invoice and a six-month financial statement for this order.</p>' +
              '<p>Use fictional JPEG, PNG or PDF files only, up to 5 MiB and five pages each. ' +
              'An assigned lender reviews the documents and assesses the application.</p>',
          ) +
          tick(
            'I agree to share this pilot application with assigned lenders for review.',
            'consent',
          ),
        'Submit application',
        { icon: 'arrow' },
      ),
    ) +
    '</div>'
  )
}

function decision(owner, loan, ready) {
  const review = loan.status === 'in_review'
  if (!review && loan.status !== 'submitted') return ''
  if (owner)
    return form(
      'withdrawn',
      tick('I understand that withdrawing ends this application.'),
      'Withdraw application',
      { kind: 'danger' },
    )
  if (!review)
    return form(
      'in_review',
      '<p>Start a review to record a decision for this application.</p>',
      'Start review',
    )
  return form(
    'decision',
    select(
      'Decision',
      'decision',
      [
        ['', 'Choose a decision'],
        ...(ready ? [['approved', 'Approve']] : []),
        ['declined', 'Decline'],
      ],
      '',
      { attrs: 'required' },
    ) +
      '<div id="reason" hidden>' +
      area('Reason for declining', 'reason', '', {
        required: false,
        hint: 'The SME owner will see this reason.',
        attrs: 'maxlength="500"',
      }) +
      '</div>' +
      tick('I confirm this decision is final for this pilot application.'),
    'Record decision',
  )
}

export function detail(account, sme, loan, check, report) {
  const events = loan.events
    .map(
      event => `<li>${badge(event.status)}
    <p class="small">${time(event.at)}</p>${event.reason ? `<p>${esc(event.reason)}</p>` : ''}</li>`,
    )
    .join('')
  const ready = report?.ready && report.current?.approvalRef === check.approvalRef
  const actions = decision(isOwner(account), loan, ready)
  const funding =
    loan.status === 'approved'
      ? group(
          link(home(sme) + '/loans/' + loan.id + '/funding', 'Offer and disbursement'),
          loan.fundingStatus && loan.fundingStatus !== loan.status ? badge(loan.fundingStatus) : '',
        )
      : ''
  const servicing = loan.servicing
    ? '<div class="kyc-summary">' +
      group(
        link(home(sme) + '/loans/' + loan.id + '/servicing', 'Loan servicing'),
        badge(loan.servicing.status),
      ) +
      `<p class="small">Outstanding balance ${amount(loan.servicing.outstandingKobo)}</p></div>`
    : ''
  const assessed = report?.current
  const creditStatus = report?.legacy
    ? 'Legacy approval'
    : report?.stale
      ? 'Reassess'
      : ready
        ? 'Meets cash-flow test'
        : assessed?.result.eligible === false
          ? 'Cash-flow shortfall'
          : assessed
            ? 'Recorded'
            : 'No assessment'
  const credit = report
    ? '<div class="kyc-summary">' +
      group(
        link(home(sme) + '/loans/' + loan.id + '/underwriting', 'Credit assessment'),
        tag(creditStatus, ready ? '' : actions ? 'wait' : 'quiet'),
      ) +
      (assessed && !report.stale
        ? `<p class="small">${assessed.rateBps / 100}% over 90 days · Peak payment ${amount(assessed.result.peakKobo)}</p>` +
          `<p class="small">Total repayment ${amount(assessed.result.totalKobo)} · ${esc(assessed.result.risk)} risk</p>`
        : '') +
      '</div>'
    : ''
  const guidance = {
    rejected: 'Open the documents to see what needs replacing and why.',
    pending: 'All five documents are uploaded. Your lender is reviewing the file.',
    incomplete: 'Open Application documents to provide the remaining files.',
  }
  const blocked =
    actions && !check.approvalRef
      ? notice(
          isOwner(account)
            ? guidance[check.status] || guidance.incomplete
            : 'Approval requires five verified documents and a current credit assessment.',
        )
      : actions && report && !ready && loan.status === 'in_review'
        ? notice(
            'Complete a credit assessment that meets the 10% stress test to enable approval. You can still decline.',
          )
        : ''
  return (
    group(back(sme), refresh) +
    `<div class="stack">${eyebrow(esc(sme.name), 'Application')}
    ${title(amount(loan.principalKobo))}<p class="sub">${esc(loan.purpose)}</p></div>
    <div class="pilot-columns">
    ${card(
      group('<h2>Application status</h2>', badge(loan.status)) +
        summary(check, home(sme) + '/loans/' + loan.id + '/verification', true) +
        credit +
        blocked +
        `<p class="small">Consent recorded on ${time(loan.consentedAt)}.</p>` +
        (funding ||
          actions ||
          notice('This application is closed. No funds will be transferred.')) +
        servicing,
    )}
    ${card(
      details(
        'Application ID',
        '<p class="small">Use this ID to find this application in Valo.</p><code>' +
          esc(loan.id) +
          '</code>',
      ) + `<h2>History</h2><ol class="pilot-history">${events}</ol>`,
      'mint',
    )}</div>`
  )
}

export function problem(text) {
  return frame(
    title('Unable to open this page') +
      notice(esc(text), 'bad', 'role="alert"') +
      btn('refresh', 'Try again', { icon: 'refresh' }) +
      link('#/', 'Home', 'back') +
      signOut,
  )
}
