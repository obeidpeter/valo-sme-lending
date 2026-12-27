// One next action, or one waiting reason, for every role and state. Pure, so it can be tested without a browser.
import {
  users,
  choices,
  assess,
  minAmount,
  matchReceipt,
  checked,
  reviewed,
  desk as handlers,
} from '../engine.mjs'
const name = k => users[k].name
// Operations sees the account ID of an owner who joined by invitation, not the supplied sample name.
// The local edition names the account of an owner who joined by invitation. The demo has only Ada.
export const ownerName = ({ owner = 'sme' }) =>
  owner === 'sme' ? name('sme') : owner ? 'Owner account ' + owner : 'The owner'
const names = list => list.map(name).join(' and ')
const plural = (n, word) => ['No', 'One', 'Two', 'Three'][n] + ' ' + word + (n === 1 ? '' : 's')
export const calendar = d =>
  new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(Date.UTC(2027, 0, 1 + d))
// Starting points a visitor can load. The keys match seed() in the engine.
export const samples = {
  draft: 'New stock order',
  review: 'Waiting for quotes',
  offers: 'Two offers ready',
  accepted: 'Offer accepted, not released',
  active: 'One payment made',
  late: 'Two missed payments',
  dispute: 'Payment query open',
  settled: 'Paid in full',
}
// who: the person who must act. go: the page that holds the action. wait: true when this role can only wait.
const act = (state, who, title, text, go, label) => ({
  state,
  who,
  title,
  text,
  go,
  label,
  wait: false,
})
const turns = { sme: 'The owner', ops: 'Operations', lender: 'The lender', none: 'No one' }
const wait = (state, who, title, text) => ({
  state,
  who,
  title,
  text,
  go: null,
  label: null,
  wait: true,
})
export function next(view) {
  const r = view.actor
  const m = view.stats || {}
  const a = view.case
  if (view.denied)
    return wait(
      'paused',
      'Operations',
      'Workspace paused',
      'Operations paused this workspace. Operations can restore it.',
    )
  const late = m.overdue?.count
  const days = m.lateDays
  if (r === 'sme') {
    if (!view.org)
      return act(
        'draft',
        'You',
        'Set up a sample shop',
        'Choose a fictional shop to start an order.',
        'profile',
        'Add a sample shop',
      )
    if (!a && assess(view.rows).max < minAmount)
      return act(
        'blocked',
        'You',
        'This statement cannot support a request',
        'The payment limit is below the smallest request. Check the monthly figures.',
        'cash',
        'Check the statement',
      )
    if (!a)
      return act(
        'draft',
        'You',
        'Start your stock order',
        'Enter the order, the sales you expect and the lenders who may see it.',
        'apply',
        'Start the order',
      )
    if (a.status === 'Verification')
      return wait(
        'verification',
        'Operations',
        'Your order is being checked',
        'Operations checks the sample shop before any lender can see the file.',
      )
    if (!a.funded && !a.chosen) {
      const c = choices(view)
      const asked = Object.keys(a.requests).filter(k => !view.unavailable.includes(k)) // a paused lender cannot use an answer yet
      if (asked.length)
        return act(
          'question',
          'You',
          name(asked[0]) + ' needs more detail',
          'Answer the question so the lender can finish the review.',
          'loan',
          'Answer the question',
        )
      if (c.state === 'declined')
        return act(
          'declined',
          'You',
          'No offers this time',
          (c.declined.length > 1
            ? 'Both reasons are on file. Check them'
            : 'The reason is on file. Check it') + ', then change the order or withdraw it.',
          'loan',
          'Review the reasons',
        )
      if (c.state === 'paused')
        return wait(
          'paused-offer',
          'Operations',
          c.held.length ? 'Your quotes are on hold' : 'Your request is on hold',
          names(c.stopped) + ' cannot act while access is paused. Operations can restore it.',
        )
      if (c.state === 'waiting')
        return wait(
          'waiting',
          names(c.waiting),
          'Waiting for a quote',
          names(c.waiting) +
            (c.waiting.length > 1 ? ' have' : ' has') +
            ' your file and can reply with terms, a question or a decline.' +
            (c.held.length ? ' ' + names(c.held) + ' is paused, so that quote is on hold.' : ''),
        )
      if (c.state === 'two')
        return act(
          'offers',
          'You',
          'Which offer suits this order?',
          'Two illustrative quotes are ready. Check the order’s profit before you choose.',
          'loan',
          'Review both offers',
        )
      if (c.state === 'tie')
        return act(
          'offers',
          'You',
          'Two quotes cost the same',
          'The totals match. Compare the dates and the lenders’ terms.',
          'loan',
          'Review both offers',
        )
      return act(
        'offers',
        'You',
        'One quote to consider',
        'Check whether this order pays for it. You can also wait or withdraw.',
        'loan',
        'Review the offer',
      )
    }
    if (a.chosen && !a.funded && view.unavailable.includes(a.chosen))
      return wait(
        'paused-release',
        'Operations',
        'The release is on hold',
        name(a.chosen) + ' cannot act while access is paused. Operations can restore it.',
      )
    if (a.chosen && !a.funded)
      return wait(
        'release',
        name(a.chosen),
        'Waiting for the release',
        'You accepted ' +
          name(a.chosen) +
          '’s terms. Only that lender can release the sample funds.',
      )
    if (!m.outstanding)
      return act(
        'settled',
        'No one',
        'This order is paid in full',
        'All three payments are recorded.',
        'payments',
        'See the receipts',
      )
    if (a.defaulted)
      return act(
        'default',
        'You',
        'The lender recorded a default',
        'You still owe the unpaid balance. You can pay or ask for a review.',
        'payments',
        'Check the balance',
      )
    if (late)
      return act(
        'late',
        'You',
        plural(late, 'missed payment'),
        'Check each amount before you pay. The oldest payment is settled first.',
        'payments',
        'Preview a payment',
      )
    const due = m.plan.find(p => p.open)
    return act(
      'current',
      'You',
      'Next payment on ' + calendar(due.day),
      'Preview how the payment splits before you record it.',
      'payments',
      'Preview a payment',
    )
  }
  if (r === 'cedar' || r === 'grove') {
    // Only Operations can move a case whose owner is paused.
    const buyer = view.held ? 'Operations' : 'The owner'
    const hold = view.held ? ' Operations must restore the buyer’s access first.' : ''
    if (!a)
      return view.turn === 'none'
        ? wait(
            'closed',
            'No one',
            'No application to review',
            'The owner chose another quote, so your access to that file has ended.',
          )
        : wait(
            'empty',
            turns[view.turn],
            'No application to review',
            'Files appear here after Operations checks them and the owner shares them with ' +
              name(r) +
              '.',
          )
    if (a.funded) {
      if (!m.outstanding)
        return act(
          'settled',
          'No one',
          'This loan is repaid',
          'All three payments are recorded.',
          'collections',
          'See the receipts',
        )
      if (a.written)
        return act(
          'written',
          'You',
          'The claim is still open',
          'The book value is zero. Recoveries still reduce what the buyer owes.',
          'collections',
          'Open the claim',
        )
      if (a.defaulted)
        return wait(
          'default',
          'Operations',
          'Default recorded',
          'Operations can now review a write-off. The claim stays open.',
        )
      if (late)
        return act(
          'late',
          'You',
          plural(late, 'missed payment'),
          'The oldest payment is ' + days + ' days late. Check for open queries first.',
          'collections',
          'Review collections',
        )
      return wait(
        'current',
        buyer,
        'Next collection on ' + calendar(m.plan.find(p => p.open).day),
        'The buyer’s next payment is not overdue.' + hold,
      )
    }
    if (a.chosen)
      return act(
        'release',
        'You',
        'Ready to release',
        'The buyer accepted your terms. Confirm the sample evidence, then release once.',
        'releases',
        'Review the release',
      )
    if (a.declines[r])
      return wait(
        'declined',
        'No one',
        'You declined this order',
        'The buyer has your reason. Nothing more is needed.',
      )
    if (a.requests[r])
      return wait(
        'question',
        buyer,
        'Waiting for the buyer’s answer',
        'You asked: ' + a.requests[r] + hold,
      )
    if (a.offers[r]) {
      const seen = Math.max(0, ...a.reviews.map(x => x.inputs))
      if (seen && seen < a.inputs)
        return act(
          'changed',
          'You',
          'The buyer changed the order',
          'Your quote used earlier inputs. Check the new figures and revise if needed.',
          'evidence',
          'Review the change',
        )
      return wait(
        'offers',
        buyer,
        'Waiting for the buyer',
        'Your quote is live. You can still revise or withdraw it under My offers.' + hold,
      )
    }
    return act(
      'review',
      'You',
      'One application needs review',
      'The cash-flow rule is a guide. Check the evidence before you set terms.',
      'evidence',
      'Review evidence',
    )
  }
  if (r === 'fund') {
    if (m.reserved)
      return wait(
        'reserved',
        turns[view.turn],
        'Capital is reserved',
        'The buyer accepted a quote. The lender has not released it yet.',
      )
    if (!m.principal)
      return wait(
        'empty',
        turns[view.turn],
        'No capital is deployed',
        'Nothing has been accepted against this fictional facility.',
      )
    if (!m.outstanding)
      return act(
        'settled',
        'No one',
        'One loan is repaid',
        'The principal is available again.',
        'receipts',
        'See the receipts',
      )
    if (m.loss)
      return act(
        'written',
        'You',
        'One loan is written off',
        'The book value is zero and the claim stays open.',
        'losses',
        'Review the loss',
      )
    if (m.status === 'Default')
      return act(
        'default',
        'Operations',
        'One loan is in default',
        'A lender recorded the default. No loss is booked. Operations decides on a write-off.',
        'losses',
        'Review the default',
      )
    if (late)
      return act(
        'late',
        'You',
        'One loan is ' + days + ' days overdue',
        'No default or loss is recorded.',
        'exposure',
        'Inspect exposure',
      )
    return act(
      'current',
      'You',
      'One loan is on schedule',
      'Compare what is out with what has been repaid.',
      'exposure',
      'Inspect exposure',
    )
  }
  const n = operations(view)
  // Work that waits for a paused owner only moves when Operations restores access.
  return n.who === 'The owner' && view.paused.includes('sme')
    ? act(
        'paused',
        'You',
        'Paused access is holding up this order',
        ownerName(view) + ' cannot act until you restore access.',
        'access',
        'Review access',
      )
    : n
}
// The steps of a ticket in the order the desk works them, each with whether it is finished.
export const ticketNo = t => 'Ticket ' + String(t.no).padStart(3, '0')
export function ticketSteps(t, receipts) {
  const c = t.checks
  // A receipt posted after the journal check makes that check out of date.
  const old = c.journal && c.journal !== matchReceipt(receipts, t.receipt)
  // The rules decide which check and which review count. The steps follow them.
  return [
    ['ack', !['Open', 'Reopened'].includes(t.status)],
    ['assign', !!t.owner],
    ...(t.kind === 'payment'
      ? [
          ['journal', checked(t) && !old],
          ['receipt', !!c.receipt],
          ['second', reviewed(t)],
        ]
      : []),
    ['reply', t.status === 'Answered'],
    ['resolve', false],
  ]
}
// The step an open ticket waits for, and the handler who must take it. One handler holds a ticket,
// and its second review belongs to the other one. who is null while nobody holds the ticket.
export function ticketTurn(t, receipts) {
  const key = ticketSteps(t, receipts).find(x => !x[1])[0]
  const who = !t.owner ? null : key === 'second' ? handlers.find(x => x !== t.owner) : t.owner
  return { key, who }
}
// The ticket to handle first. One this handler can move comes before one that waits for the other handler.
// Within each, a query that still needs a reply comes before a reply that only needs closing.
export const firstTicket = (list, view = {}) => {
  const me = handlers[view.seat ?? 0]
  const ranks = list.map(t => {
    if (t.status === 'Resolved') return 4
    const { who } = ticketTurn(t, view.case?.receipts)
    return (who && who !== me ? 2 : 0) + (t.status === 'Answered' ? 1 : 0)
  })
  const best = Math.min(4, ...ranks)
  return best === 4 ? -1 : ranks.indexOf(best)
}
function operations(view) {
  const m = view.stats
  const a = view.case
  const late = m.overdue?.count
  const list = view.tickets || []
  const open = firstTicket(list, view)
  if (open >= 0) {
    const t = list[open]
    const pay = t.kind === 'payment'
    const go = 'complaints/' + t.no
    const { key, who } = ticketTurn(t, a?.receipts)
    // The other handler has the next step. This one can only wait, or take the ticket over.
    // Other pages show these sentences too, so each one names its ticket.
    if (who && who !== handlers[view.seat ?? 0])
      return key === 'second'
        ? wait(
            'ticket',
            who,
            'A payment query waits for its second review',
            'You hold ' + ticketNo(t) + ', so ' + who + ' must record the second review.',
          )
        : wait(
            'ticket',
            who,
            pay ? 'A payment query is with ' + who : 'A support case is with ' + who,
            who + ' holds ' + ticketNo(t) + ' and takes the next step.',
          )
    if (key === 'second')
      return act(
        'ticket',
        'You',
        'A payment query needs your second review',
        t.owner + ' holds ' + ticketNo(t) + '. You are the different handler who checks it.',
        go,
        'Open the ticket',
      )
    // A reply can go out while a payment query is still being checked. Then the checks come first.
    if (t.status === 'Answered' && (!pay || key === 'resolve'))
      return act(
        'ticket',
        'You',
        'A reply is sent. Close the ticket',
        'The owner has your answer. Record the outcome when nothing is left to check.',
        go,
        'Open the ticket',
      )
    return act(
      'ticket',
      'You',
      pay ? 'A payment needs matching' : 'A support case needs a reply',
      pay
        ? 'The buyer reported a payment. The balance stays the same until it is matched.'
        : 'The owner is waiting for an answer.',
      go,
      pay ? 'Check payment reference' : 'Open the case',
    )
  }
  if (a?.status === 'Verification')
    return act(
      'verification',
      'You',
      'One shop needs checking',
      'Lenders cannot see the file until you verify or return it.',
      'verification',
      'Check the shop',
    )
  if (a?.defaulted && !a.written && m.outstanding)
    return act(
      'default',
      'You',
      'A default needs a decision',
      'The lender recorded a default. Decide whether to write off the book value.',
      'reconciliation',
      'Review the write-off',
    )
  if (!a)
    return wait('empty', 'The owner', 'Nothing needs attention', 'No order has been submitted.')
  // Work that waits for a paused lender can only move when Operations restores access.
  const due = a.chosen
    ? !a.funded || (late && !a.defaulted)
      ? [a.chosen]
      : []
    : Object.keys(users).filter(k => view.selected.includes(k) && !a.declines[k])
  if (due.length && due.every(k => view.paused.includes(k)))
    return act(
      'paused',
      'You',
      'Paused access is holding up this order',
      names(due) + ' cannot act until you restore access.',
      'access',
      'Review access',
    )
  const quiet = 'Nothing needs attention'
  if (!a.funded && !a.chosen && !due.length)
    return wait(
      'declined',
      'The owner',
      'Nothing needs attention',
      'Every lender declined. The owner decides what happens next.',
    )
  if (a.chosen && !a.funded)
    return wait(
      'release',
      name(a.chosen),
      quiet,
      'The chosen lender has not released the sample funds yet.',
    )
  if (!a.funded) {
    const held = due.filter(k => view.paused.includes(k))
    const hold = held.length ? ' ' + names(held) + ' is paused, so its reply is on hold.' : ''
    const on = due.filter(k => !view.paused.includes(k))
    const asks = on.filter(k => a.requests[k])
    const quoted = on.filter(k => a.offers[k])
    return asks.length
      ? wait('offers', 'The owner', quiet, names(asks) + ' asked the owner a question.' + hold)
      : quoted.length
        ? wait(
            'offers',
            'The owner',
            quiet,
            'The owner has ' +
              (quoted.length > 1 ? 'two quotes' : 'a quote') +
              ' to consider.' +
              hold,
          )
        : wait(
            'offers',
            names(on),
            quiet,
            names(on) +
              (on.length > 1 ? ' have' : ' has') +
              ' the file and can quote, ask or decline.' +
              hold,
          )
  }
  if (!m.outstanding)
    return wait(
      'settled',
      'No one',
      'Nothing needs attention',
      'The loan is repaid and the journal balances.',
    )
  if (a.written)
    return wait(
      'written',
      'The owner',
      quiet,
      'The loss is booked. The claim stays open until the buyer pays.',
    )
  if (late)
    return wait(
      'late',
      name(a.chosen),
      plural(late, 'missed payment'),
      'The lender must review collections. No payment query is open.',
    )
  return wait(
    'current',
    'The owner',
    'Nothing needs attention',
    'The next payment is due on ' + calendar(m.plan.find(p => p.open).day) + '.',
  )
}
