// Follow-up notes remain on the servicing statement. Structured promises and assignments live here.
import {
  area,
  card,
  esc,
  field,
  form,
  ico,
  link,
  money,
  notice,
  pair,
  pairs,
  select,
  tag,
  tick,
} from './widgets.mjs'
import { amount, group, time } from './pilot-views.mjs'
import { date } from './funding.mjs'
import { actor, header, metrics, queue } from './lender-desk.mjs'

const promiseLabels = { open: 'Open promise', broken: 'Broken promise', kept: 'Kept promise' }
const actions = {
  claim: 'Claim case',
  contacted: 'Record contact',
  promise: 'Record promise',
  escalated: 'Escalate case',
  release: 'Release case',
}
const past = {
  claim: 'Case claimed',
  contacted: 'Contact recorded',
  promise: 'Promise to pay',
  escalated: 'Escalated',
  release: 'Case released',
}
const followUp = action => ['contacted', 'promise', 'escalated'].includes(action)
const assigned = item =>
  !item.assigneeId
    ? 'Unassigned'
    : (item.mine ? 'You' : esc(item.assigneeName || 'Reviewer')) +
      ' · ' +
      item.assigneeId.slice(0, 8)
const due = item => (item.followUpOn ? date(item.followUpOn) : 'Unscheduled')
const promiseTag = status =>
  tag(promiseLabels[status], status === 'broken' ? 'bad' : status === 'open' ? 'wait' : '')
const late = count => count + (count === 1 ? ' day' : ' days') + ' late'

function caseRow(item) {
  const { smeId, loanId, name, purpose, overdueKobo, daysPastDue, needsFollowUp, promise } = item
  const categories = [
    needsFollowUp && 'due',
    item.mine && 'mine',
    !item.assigneeId && 'unassigned',
    item.kind === 'escalated' && 'escalated',
    promise?.status,
  ]
    .filter(Boolean)
    .join(' ')
  return `<a class="desk-task" data-category="${categories}" data-ids="${smeId} ${loanId}"
    href="#/smes/${smeId}/loans/${loanId}/collections">
    <div><b>${esc(name)}</b><p class="small">${esc(purpose)} · ${loanId.slice(0, 8)}</p>
    <p class="small">${assigned(item)}</p></div>
    <div><b class="loss">${amount(overdueKobo)} · ${late(daysPastDue)}</b>
    <p class="small">Follow-up · ${due(item)}</p></div>
    <div>${needsFollowUp ? tag('Follow-up due', 'wait') : ''}
    ${item.kind === 'escalated' ? tag('Escalated', 'bad') : ''}
    ${promise ? promiseTag(promise.status) : ''}</div>
    ${ico('arrow')}</a>`
}

export function collectionsPage({ asOf, cases, totals }, dueOnly = false) {
  const filters = [
    ['all', 'All cases'],
    ['due', 'Follow-up due'],
    ['mine', 'My cases'],
    ['unassigned', 'Unassigned'],
    ['escalated', 'Escalated'],
    ['open', 'Open promises'],
    ['broken', 'Broken promises'],
    ['kept', 'Kept promises'],
  ]
  const count = condition => cases.filter(condition).length
  return (
    header('Collections', asOf) +
    metrics([
      ['In arrears', amount(totals.overdueKobo), 'Across assigned businesses'],
      ['Follow-up due', count(c => c.needsFollowUp), 'Includes unscheduled cases'],
      ['Unassigned', count(c => !c.assigneeId), 'Available to claim'],
      ['Broken promises', count(c => c.promise?.status === 'broken'), 'Based on posted payments'],
    ]) +
    queue(
      'Loans in arrears',
      'Show cases',
      filters,
      cases.map(caseRow),
      'No loans in arrears.',
      dueOnly ? 'due' : 'all',
    ) +
    '<p class="small">After arrears clear, case history is still available from loan servicing.</p>'
  )
}

export function caseFields(formNode) {
  const action = formNode.elements.caseAction.value
  const display = (name, visible) => {
    const input = formNode.elements[name]
    input.disabled = !visible
    input.closest('.field').hidden = !visible
  }
  display('followUpOn', followUp(action))
  display('promised', action === 'promise')
}

function caseForm(item) {
  const options = Object.entries(actions).filter(([key]) => item.actions.includes(key))
  if (!options.length) return ''
  const start = options[0][0]
  return card(
    '<h2>Update case</h2>' +
      form(
        'case',
        select('Case action', 'caseAction', options, start) +
          area('Case note', 'note', '', {
            attrs: 'maxlength="500" autocomplete="off"',
            rows: 3,
            hint: 'For assigned lenders only.',
          }) +
          field('Follow-up date', 'followUpOn', '', {
            type: 'date',
            attrs: `min="${item.asOf}"`,
            hint: 'For a promise, use the promised payment date.',
          }) +
          money('Promised amount in naira', 'promised', '', {
            attrs: 'maxlength="25"',
            hint: 'Up to ' + amount(item.outstandingKobo) + ' outstanding.',
          }) +
          tick('I confirm this fictional case update. No message will be sent.', 'confirmed'),
        'Save case update',
      ),
  )
}

export function casePage(item, saved) {
  const { asOf, smeId, loanId, purpose, overdueKobo, daysPastDue, promise, history } = item
  const path = '#/smes/' + smeId + '/loans/' + loanId
  const log = history
    .map(
      entry =>
        `<li><b>${past[entry.action]}${entry.action === 'promise' && !entry.amountKobo ? ' (note only)' : ''}
    ${entry.amountKobo ? ' · ' + amount(entry.amountKobo) : ''}</b>
    <p class="small">${time(entry.at)} · ${actor(entry)}</p><p>${esc(entry.note)}</p>
    ${entry.followUpOn ? '<p class="small">Follow-up ' + date(entry.followUpOn) + '</p>' : ''}</li>`,
    )
    .join('')
  const summary = card(
    group(
      '<h2>' + esc(item.name) + '</h2>',
      overdueKobo ? tag(late(daysPastDue), 'bad') : tag('No arrears'),
    ) +
      '<p>' +
      esc(purpose) +
      ' · ' +
      loanId.slice(0, 8) +
      '</p>' +
      pairs(
        pair('In arrears', amount(overdueKobo)),
        pair('Outstanding', amount(item.outstandingKobo)),
        pair('Assigned to', assigned(item)),
        overdueKobo ? pair('Follow-up', due(item)) : '',
      ) +
      (promise
        ? group('<b>Latest promise</b>', promiseTag(promise.status)) +
          pairs(
            pair('By ' + date(promise.dueOn), amount(promise.amountKobo)),
            pair('Paid towards promise', amount(promise.paidKobo)),
          ) +
          '<p class="small">Counts payments posted after the promise through its due date, less reversals.</p>'
        : '') +
      link(path + '/servicing', 'Loan servicing'),
    'mint',
  )
  return (
    header('Collections case', asOf, link('#/collections', 'All cases', 'back')) +
    (saved ? notice('Case update saved.', 'good', 'role="status"') : '') +
    '<div class="even desk-case">' +
    summary +
    caseForm(item) +
    card(
      '<h2>Case history</h2>' +
        (log ? '<ol class="pilot-history">' + log + '</ol>' : '<p>No updates recorded.</p>'),
    ) +
    '</div>'
  )
}

export function saveCase(api, { account, resource, item }, text, parseNaira) {
  const action = text('caseAction')
  const body = {
    action,
    version: item.version,
    servicingVersion: item.servicingVersion,
    note: text('note'),
    ...(followUp(action) ? { followUpOn: text('followUpOn') } : {}),
    ...(action === 'promise' ? { amountKobo: parseNaira(text('promised')) } : {}),
  }
  return api(resource, account, body)
}
