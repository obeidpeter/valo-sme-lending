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

export function applications(account, smes, sme, loans, check) {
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
  const rows = loans
    .map(
      loan => `<a class="pilot-row" href="${home(sme)}/loans/${loan.id}">
    <div><b>${esc(loan.purpose)}</b><p class="small">${time(loan.consentedAt)}</p></div>
    <strong>${amount(loan.principalKobo)}</strong>${badge(loan.servicing?.status ?? loan.fundingStatus ?? loan.status)}${ico('arrow')}</a>`,
    )
    .join('')
  const list = rows
    ? `<div class="pilot-rows">${rows}</div>`
    : empty(
        'No applications yet',
        owner
          ? 'Choose “New application” to submit your first stock finance request.'
          : 'Applications will appear here when the business submits them.',
      )
  return (
    heading +
    `<div class="pilot-columns"><section class="stack">
    ${group(`<h2>Applications (${loans.length})</h2>`, refresh)}${list}</section>${sidebar}</div>`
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
          field('What will you buy?', 'purpose', '', {
            hint: 'Use fictional details only.',
            attrs: 'maxlength="240" autocomplete="off"',
          }) +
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
  const blocked =
    actions && !check.approvalRef
      ? notice(
          isOwner(account)
            ? 'Submit the business documents, invoice and financial statement for lender verification.'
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
    ${card(`<h2>History</h2><ol class="pilot-history">${events}</ol>`, 'mint')}</div>`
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
