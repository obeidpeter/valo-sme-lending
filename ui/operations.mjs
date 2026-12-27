// Operations: open work, shop checks, tickets, the sample books and access.
// A ticket never changes a balance. Only a receipt recorded under Reconciliation does.
import {
  users,
  businesses,
  desk,
  allocate,
  receiptFor,
  matchReceipt,
  checked,
  reviewed,
} from '../engine.mjs'
import { app, nextCard, lead } from './app.mjs'
import { firstTicket, ownerName, ticketNo, ticketSteps, ticketTurn } from './guide.mjs'
import {
  esc,
  whole,
  ico,
  ng,
  kobo,
  date,
  card,
  table,
  facts,
  link,
  act,
  btn,
  tag,
  notice,
  pairs,
  pair,
  details,
  field,
  money,
  area,
  tick,
  form,
  eyebrow,
  naira,
  words,
  typed,
} from './kit.mjs'
const kinds = {
  payment: 'Payment query',
  decision: 'Decision query',
  other: 'Support query',
  return: 'Returned file',
}
const outcomes = {
  matched: 'Matched to an entry',
  unmatched: 'Not matched',
  answered: 'Answered',
  returned: 'Returned with a reason',
}
const live = t => t.status !== 'Resolved'
const many = (n, word) => (n || 'No') + ' ' + word + (n === 1 ? '' : 's')
const stop = (text, field) => {
  throw Object.assign(Error(text), { field })
}
// The owner account made with an invitation is not the supplied sample person.
const by = k => (k === 'sme' ? ownerName(app.state) : users[k].name)
// Operations has two handlers. This account or persona is one of them.
const seat = () => app.state.seat ?? 0
const me = () => desk[seat()]
const other = () => desk[1 - seat()]
const holder = t => (t.owner ? t.owner + (t.owner === me() ? ' (you)' : '') : 'No one yet')
// The latest decision of one kind that a handler signed. Records made before there were two carry no name.
const signed = event => app.state.audit.findLast(x => x.event === event && x.by)
// Words, so nobody has to compare two dates to see that a reply is late.
const due = t => {
  const n = t.due - app.state.day
  return t.status === 'Answered'
    ? 'Reply sent'
    : n < 0
      ? many(-n, 'day') + ' late'
      : n > 1
        ? 'Due in ' + n + ' days'
        : n
          ? 'Due tomorrow'
          : 'Due today'
}
const trail = (title, rows) =>
  table(
    title,
    ['Event', 'By', 'Case date', 'Recorded at'],
    // A name may break here. Kept whole, it would push a narrow table out of its card.
    rows.map(x => [
      esc(x.event),
      x.by || by(x.actor),
      date(x.day),
      x.at
        ? new Date(x.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
        : 'Part of the sample',
    ]),
    { right: [] },
  )
const entry = t => t.receipt && receiptFor(app.state.case?.receipts, t.receipt.ref)
// What to do, what the finished step says, why, and the button, for each step of a ticket.
function steps(t) {
  const c = t.checks
  const ref = typed(t.receipt?.ref)
  const receipts = app.state.case?.receipts
  const old = c.journal && c.journal !== matchReceipt(receipts, t.receipt)
  // What has happened since the ticket was opened or last reopened.
  const round = t.log.slice(t.log.findLastIndex(x => x.event.startsWith('Reopened')) + 1)
  // A hand-over drops the journal check, and a new finding drops the review of the old one.
  // lost and past are the rows of the check and the review that no longer count.
  const lost = !checked(t) && round.findLast(x => x.event === 'Case journal checked')
  const past = !reviewed(t) && round.findLast(x => x.event.startsWith('Second review'))
  // A case saved before each handler had an account holds checks that name nobody. They do not count.
  const unnamed = 'recorded before each handler had an account, so it names nobody'
  const words = {
    ack: ['Acknowledge the ticket', 'Acknowledged', 'Tells the buyer it has been read.'],
    assign: [
      'Assign a handler',
      'Assigned to ' + whole(t.owner),
      'One handler keeps the ticket until it closes.',
    ],
    journal: [
      'Check the case journal',
      'Case journal: ' + c.journal,
      old
        ? ref + ' was posted after the last check. Look again.'
        : !lost
          ? 'Looks for the reference in this case. Nothing changes.'
          : !lost.by
            ? `The earlier check was ${unnamed}. Check again.`
            : lost.by === me()
              ? 'Your earlier check was dropped when the ticket changed hands. Check again.'
              : `The check made before the hand-over went with ${whole(lost.by)}. ` +
                `Check again, so ${whole(lost.by)} reviews your finding and not their own.`,
      'Check for ' + ref,
    ],
    receipt: [
      'Request an independent receipt',
      'Independent receipt requested',
      'Asks for a record that is not from the buyer. This is simulated, so none will arrive.',
      'Request a receipt',
    ],
    second: [
      'Record a second review',
      'Second review by ' + whole(c.second),
      (!past
        ? ''
        : !past.by
          ? `The earlier review was ${unnamed}. `
          : 'The journal check found something new, so it needs a new review. ') +
        (t.owner === me()
          ? `You hold this ticket, so ${whole(other())} must check it.`
          : whole(t.owner) + ' holds this ticket, so you are the different handler who checks it.'),
      'Record my second review',
    ],
    reply: [
      'Reply to the buyer',
      'Reply sent',
      'Preview the reply before you send it.',
      'Write the reply',
    ],
    resolve: [
      'Resolve the ticket',
      '',
      'Record the outcome and a final answer. This never posts money.',
    ],
  }
  // [key, what to do, done, what the finished step says, why, button]. The first unfinished step is the next one.
  const list = ticketSteps(t, receipts).map(([key, done]) => {
    const [title, said, why, label] = words[key]
    return [key, title, done, said, why, label]
  })
  // who: the handler this step waits for. can: whether that is the handler looking at the page.
  const { who } = ticketTurn(t, receipts)
  return { list, now: list.find(x => !x[2]), who, can: !who || who === me() }
}
// The step belongs to the other handler. Only the demo's host offers a way to go on as them.
const waiting = (t, who) =>
  `<p class="ops-wait">${ico('wait', 18)}<span><b>Waiting for ${whole(who)}</b>${
    app.host.other?.('complaints/' + t.no, 'Continue as ' + whole(who)) ??
    'They sign in with the other Operations account.'
  }</span></p>`
// Either handler can move a ticket to the other one. The second reviewer cannot become its handler.
function hand(t, id) {
  if (!t.owner) return ''
  const mine = t.owner === me()
  const to = mine ? other() : me()
  // Two names, so that focus never stays on a link that now does the opposite.
  return reviewed(t) && t.checks.second === to
    ? `<p class="small">${mine ? to + ' recorded' : 'You recorded'} the second review, so ${
        mine ? 'this ticket stays with you' : 'you cannot take this ticket over'
      }.</p>`
    : `<p>${
        mine
          ? act('ops-hand:' + id, 'Hand over to ' + to, '')
          : act('ops-take:' + id, 'Take over this ticket', '')
      }</p>`
}
let hop = null
let draft = {} // hop: the ticket whose next step takes focus after a decision.
const step = async (id, d, note) => {
  hop = +id
  try {
    await app.act({ ...d, id: +id }, { note })
  } finally {
    hop = null
  }
}
// Moves a ticket to a handler. A journal check that nobody has reviewed goes with the handler who made it,
// so the handler who moves the ticket agrees to that first.
function move(id, to, agreed = false) {
  const t = app.state.tickets[id]
  const mine = to === me()
  const drops = checked(t) && !reviewed(t)
  if (drops && !agreed) {
    const label = mine ? 'Take over ' + ticketNo(t) : 'Hand over ' + ticketNo(t)
    return app.popup(
      label + '?',
      `<div class="stack"><p>${
        mine
          ? `The journal check that ${whole(t.owner)} made does not move with the ticket. ` +
            'You check again, and they review your finding.'
          : 'Your journal check does not move with the ticket. ' +
            `${whole(to)} checks again, and you review their finding.`
      }</p><div class="row">${btn(`ops-move:${id}:${desk.indexOf(to)}`, label)}${btn(
        'close',
        'Leave it as it is',
        { kind: 'light' },
      )}</div></div>`,
    )
  }
  return step(
    id,
    { action: 'assign', owner: to },
    mine
      ? 'You now hold ' + ticketNo(t) + (drops ? '. Check the journal again' : '')
      : ticketNo(t) + ' handed over to ' + to,
  )
}
const posted = t => {
  const p = entry(t)
  const odd = p && p.amount !== t.receipt.amount
  return [
    'Amount posted for ' + typed(t.receipt.ref),
    ng(p?.amount || 0) + (odd ? ' · differs from the query' : ''),
    odd ? 'bad' : '',
  ]
}
const said = t => {
  const quote = (who, text) =>
    text
      ? `<blockquote class="ops-said"><p class="small">${who}</p><p>${esc(text)}</p></blockquote>`
      : ''
  const old = quote('Operations replied', t.answer)
  const again = quote('New message from the buyer', t.again)
  return (
    (t.kind === 'return' ? '' : quote('The buyer wrote', t.q)) +
    (['Answered', 'Resolved'].includes(t.status) ? again + old : old + again)
  )
}
const about = t =>
  said(t) +
  pairs(
    t.receipt && [
      pair('Reported receipt', esc(t.receipt.ref) + ' · ' + date(t.receipt.day)),
      pair(...posted(t)),
    ],
    pair('Opened', date(t.day)),
    live(t)
      ? pair('Reply due', date(t.due) + ' · ' + due(t), /late/.test(due(t)) ? 'bad' : '')
      : pair('Outcome', outcomes[t.outcome]),
    pair('Handler', holder(t)),
  )
const history = t => trail('History of ' + ticketNo(t), t.log)
function queue() {
  const s = app.state
  const a = s.case
  const m = s.stats
  const n = app.next
  const id = firstTicket(s.tickets, s)
  const t = s.tickets[id]
  const late = m.overdue.total
  const rows = s.tickets
    .filter(live)
    .map(x => [
      ticketNo(x),
      kinds[x.kind] + ' · ' + x.status + (x.owner ? ' · ' + holder(x) : ''),
      due(x),
      link('#/app/complaints/' + x.no, 'Open the ticket'),
    ])
  if (a?.status === 'Verification')
    rows.push([
      'Shop file',
      typed(s.org.name),
      'Before any quote',
      link('#/app/verification', 'Check the shop'),
    ])
  if (m.defaulted)
    rows.push([
      'Default',
      ng(m.book) + ' on the books',
      'Needs a decision',
      link('#/app/reconciliation', 'Review the write-off'),
    ])
  let sub = ''
  let top
  let detail = ''
  if (t) {
    const r = t.receipt
    const c = t.checks
    const none = c.journal && c.journal !== 'Entry found'
    const { now, who, can } = steps(t)
    sub = [
      'Case 024 / ' + ticketNo(t),
      kinds[t.kind],
      t.owner || 'No handler yet',
      due(t).replace(/^(Due|\d)/, x => 'Reply ' + x.toLowerCase()),
    ].join(' · ')
    top = nextCard(
      r
        ? {
            label: ['Disputed payment', 'Reported by the buyer'],
            big: ng(r.amount),
            text: entry(t)
              ? esc(r.ref) + ' is in the journal. Check the amount before you reply.'
              : `No matching posting yet. Keep the ${late ? 'overdue ' : ''}balance unchanged.`,
          }
        : { label: [ticketNo(t), kinds[t.kind]], big: due(t), text: esc(t.again || t.q) },
    )
    detail = `<div class="two">${card(
      r
        ? `<h2>Reconciliation checklist</h2>${table(
            'Reconciliation checklist',
            ['Evidence', 'Status'],
            [
              ['Sample reference', typed(r.ref)],
              [
                'Case journal',
                none ? `<span class="loss">${c.journal}</span>` : c.journal || 'Not checked yet',
              ],
              ['Independent receipt', c.receipt || 'Not requested'],
              ['Second review', c.second || 'Pending'],
              posted(t).slice(0, 2),
            ],
          )}${link('#/app/reconciliation', 'Open the balanced journal')}`
        : `<h2>What the buyer asked</h2>${about(t)}`,
      'ops-check',
    )}${card(
      `<h2>Reply to the buyer</h2>${facts(
        ['Ticket status', t.status],
        ['Assigned to', holder(t)],
        ['Next step', now[1]],
        !can && ['Waiting for', who],
      )}${
        can && now[0] === 'reply'
          ? act(`ops-write:${id}:reply`, 'Preview reply')
          : link('#/app/complaints/' + t.no, 'Open the ticket')
      }`,
      'mint',
    )}</div>`
  } else
    top = nextCard({
      label: ['Case 024'],
      big:
        n.state === 'verification'
          ? esc(s.org.name)
          : n.state === 'default'
            ? ng(m.book) + ' on the books'
            : n.state === 'paused'
              ? 'Access is paused'
              : late
                ? ng(late) + ' overdue'
                : 'No open work',
    })
  return {
    title: n.title,
    sub,
    body: `<div class="stack">${top}${detail}${card(
      `<h2>Everything open</h2>${
        rows.length
          ? table('Everything open', ['Item', 'Details', 'Due', 'Action'], rows, { right: [3] })
          : '<p>Nothing is open. Shop files, tickets and write-off decisions appear here.</p>'
      }`,
      'ops-mid',
    )}</div>`,
  }
}
// Compares the shop file with the invented registry. No outside register is contacted.
const match = o => businesses.find(x => x.reg === o.reg)
const fault = o => {
  const b = match(o)
  return !b
    ? o.reg + ' is not in the simulated registry.'
    : b.name !== o.name
      ? `${o.reg} belongs to ${b.name}, not ${o.name}.`
      : ''
}
function verification() {
  const s = app.state
  const a = s.case
  const o = s.org
  const sub = 'This identity check is simulated. No real register or bank is contacted.'
  if (!o || !a) {
    // How the last file left: returned by a handler, or withdrawn by the buyer. The row names who returned it.
    const end = s.audit.findLast(x => /^Application (returned|withdrawn)/.test(x.event))
    const back = end?.event.startsWith('Application returned')
      ? s.tickets.findLast(t => t.kind === 'return')
      : null
    const who = !end?.by ? '' : end.by === me() ? 'You' : whole(end.by)
    return {
      title: 'No shop file to check',
      sub,
      body: card(
        `<h2>${
          !back
            ? 'Waiting for the buyer'
            : who
              ? who + ' returned the last file'
              : 'The last file was returned'
        }</h2>${back ? said(back) : ''}<p>A file appears here when the buyer submits an order.</p>`,
      ),
    }
  }
  const b = match(o)
  const bad = fault(o)
  const open = a.status === 'Verification'
  const checked = signed('Business verified for demo')
  return {
    title: open ? 'Check the shop file' : 'This shop was checked',
    sub,
    body: `<div class="two">${card(
      `<h2>Submitted shop file</h2>${table(
        'Shop file and simulated registry',
        ['Detail', 'Shop file', 'Registry', 'Result'],
        [
          ['Demo code', 'reg'],
          ['Shop name', 'name'],
          ['Market', 'market'],
        ].map(([l, k]) => [
          l,
          typed(o[k]),
          b?.[k] || 'Not found',
          b?.[k] === o[k] ? 'Matches' : '<span class="loss">Different</span>',
        ]),
        { right: [3] },
      )}${notice(
        bad
          ? `<b>${esc(bad)}</b> Return the file unless you can explain this.`
          : `<b>${o.reg} matches ${esc(o.name)}</b> in the fictional registry.`,
        bad ? 'bad' : 'good',
      )}${pairs(
        pair('Order', ng(a.amount) + ' for 90 days'),
        pair('Purpose', esc(a.purpose)),
        pair('Shared with', s.selected.map(k => users[k].name).join(' and ')),
      )}`,
      'ops-wide',
    )}
  ${card(
    open
      ? `<h2>Your decision</h2><p>Lenders cannot see this file until you verify it. Your decision is recorded as ${me()}.</p>${form(
          'ops-verify',
          tick('I have compared this file with the simulated registry.', 'verified'),
          'Verify this shop',
        )}${act('ops-return', 'Return it with a reason')}`
      : `<h2>Nothing to decide</h2><p>${app.next.text}</p>${
          checked ? pairs(pair('Verified by', whole(checked.by) + ' · ' + date(checked.day))) : ''
        }`,
    'mint',
  )}</div>`,
  }
}
function ticket(t, id, first) {
  const { list, now, who, can } = steps(t)
  const [key, title, , , why, label = title] = now
  const kind = first ? '' : 'light'
  const go = (l, x, kind) => btn(`ops-do:${id}:${key}:${x}`, l, { kind })
  const button = !can
    ? waiting(t, who)
    : key === 'assign'
      ? go('Take this ticket', seat(), kind) + go('Assign to ' + other(), 1 - seat(), 'light')
      : /^re(ply|solve)/.test(key)
        ? btn(`ops-write:${id}:${key}`, label, { kind, icon: 'arrow' })
        : go(label, '', kind)
  return `<section class="two" aria-label="${ticketNo(t)}">${card(
    `<div class="between">${eyebrow('Case 024', ticketNo(t))}${tag(
      t.status,
      { Open: 'wait', Reopened: 'bad' }[t.status],
    )}</div><h2>${kinds[t.kind]}${
      t.receipt ? ' for ' + ng(t.receipt.amount) : ''
    }</h2>${about(t)}${details('Ticket history', history(t))}`,
  )}${card(
    `<h2>What to do next</h2><ol class="ops-steps">${list
      .map(x =>
        x === now
          ? `<li class="now" aria-current="step" ${hop === id ? 'data-focus' : ''}><h3>${title}</h3><p>${
              can || key === 'second' ? why : whole(who) + ' holds this ticket and takes this step.'
            }</p><div class="row do">${button}</div></li>`
          : `<li ${x[2] ? `class="done"><span class="sr">Done: </span>${x[3]}` : '>' + x[1]}</li>`,
      )
      .join('')}</ol>${hand(t, id)}`,
    'mint',
  )}</section>`
}
function complaints() {
  const all = app.state.tickets.map((t, id) => ({ t, id }))
  const at = +app.route.arg
  const open = all
    .filter(x => live(x.t))
    .sort((x, y) => Number(y.t.no === at) - Number(x.t.no === at))
  const shut = all.filter(x => !live(x.t))
  return {
    title: many(open.length, 'open ticket'),
    sub: 'Closing a query never posts money. Record a missing payment under Reconciliation with its own reference.',
    body: `<div class="stack">${open.map((x, i) => ticket(x.t, x.id, !i)).join('')}${
      shut.length || !open.length
        ? card(
            `<h2>Closed tickets</h2>${
              shut
                .map(({ t }) =>
                  details(
                    ticketNo(t) + ' · ' + outcomes[t.outcome],
                    about(t) + history(t),
                    t.no === at,
                  ),
                )
                .join('') ||
              '<p>None yet. The buyer can query a payment or ask a question from their own pages.</p>'
            }`,
          )
        : ''
    }<div>${link('#/app/reconciliation', 'Go to Reconciliation')}</div></div>`,
  }
}
// The draft reply never says more than the checks found, and the outcome always follows the journal check.
function write(arg) {
  const [id, kind] = arg.split(':')
  const t = app.state.tickets[id]
  // The handler is part of it: words one handler typed are never offered to the other.
  const about = [arg, t.no, t.q, t.again, me()].join()
  const key = [about, app.state.version].join()
  const ref = t.receipt?.ref
  const seen = t.checks.journal && matchReceipt(app.state.case?.receipts, t.receipt)
  // An answer someone wrote stays with its ticket until it is sent, even when the case changes in between.
  const own = draft.about === about ? draft.own : ''
  const late = own && draft.key !== key
  if (draft.key !== key)
    draft = {
      key,
      about,
      own,
      answer:
        own ||
        (!ref
          ? ''
          : !seen
            ? `We are checking ${ref}. Your balance stays the same until we find a match.`
            : seen === 'Entry found'
              ? `We found ${ref} in your case. Your balance already includes it.`
              : entry(t)
                ? `We found ${ref} for ${ng(entry(t).amount)}, not ${ng(t.receipt.amount)}. Your balance includes the amount we found.`
                : `We found no entry for ${ref}, so your balance has not changed. Reopen this ticket if you have new details.`),
      outcome: !ref ? 'answered' : seen === 'Entry found' ? 'matched' : 'unmatched',
    }
  app.popup(
    (kind === 'reply' ? 'Reply on ' : 'Resolve ') + ticketNo(t),
    form(
      'ops-draft:' + arg,
      (late
        ? notice(
            'The case changed before you sent this answer. Check that it is still right.',
            'bad',
          )
        : '') +
        (kind === 'reply' ? '' : pairs(pair('Outcome', outcomes[draft.outcome]))) +
        area('Answer to the buyer', 'answer', draft.answer, {
          hint: 'Up to 240 characters. Use invented details.',
          attrs: 'maxlength="240"',
        }),
      'Preview the reply',
    ),
  )
}
function preview(d, arg) {
  const [id, kind] = arg.split(':')
  const t = app.state.tickets[id]
  const text = words(d.answer, 'answer')
  if (text !== draft.answer) draft.own = text
  draft.answer = text
  app.popup(
    'Preview the reply',
    `<div class="stack"><p>The buyer will see this under Get support.</p>${card(
      `${eyebrow(
        ticketNo(t),
        kind === 'reply' ? 'Answered' : 'Resolved',
        kind === 'reply' ? '' : outcomes[draft.outcome],
      )}<p>${esc(draft.answer)}</p>`,
    )}${
      t.receipt
        ? notice(`No money is posted. The buyer still owes <b>${ng(app.state.stats.claim)}</b>.`)
        : ''
    }<div class="row">${btn(
      'ops-send:' + arg,
      kind === 'reply' ? 'Send this reply' : 'Resolve and send',
    )}${btn('ops-write:' + arg, 'Edit the reply', { kind: 'light' })}</div></div>`,
  )
}
function reconciliation() {
  const s = app.state
  const a = s.case
  const m = s.stats
  const late = m.overdue
  if (!a?.funded)
    return {
      title: 'Nothing is on the books yet',
      sub: 'The journal starts when a lender releases a loan.',
      body: nextCard({ big: 'No entries to compare' }),
    }
  const sum = (side, name = '') =>
    s.journal.reduce((n, x) => n + (x[side].includes(name) ? x.amount : 0), 0)
  const side = k => x => x[k] + '<br>' + ng(x.amount)
  const word = a.defaulted ? 'recovery' : 'receipt'
  const held = sum('dr', 'Principal') - sum('cr', 'Principal')
  const same = held === m.book
  const wrote = signed('Principal written off')
  return {
    title:
      same && sum('dr') === sum('cr')
        ? 'The sample books balance'
        : 'The sample books do not balance',
    sub: `Case 024 · ${esc(s.org.name)} · ${users[a.chosen].name}. Invented records. They do not show that money was paid.`,
    body: `<div class="stack">${
      m.defaulted
        ? lead({
            label: ['Default recorded', 'Your decision'],
            big: ng(m.book) + ' on the books',
            text: `A write-off books this as a loss. The buyer still owes ${ng(m.claim)} either way.`,
            action: btn('ops-loss', 'Review the write-off', { kind: 'leaf', icon: 'arrow' }),
          })
        : ''
    }
  <div class="two">${card(
    `<h2>Balanced journal</h2>${table(
      'Balanced journal',
      ['Entry', 'Debit', 'Credit'],
      s.journal.map(x => [
        x.kind + `<br><span class="small">${date(x.day)}</span>`,
        side('dr')(x),
        side('cr')(x),
      ]),
      { foot: ['Total', ng(sum('dr')), ng(sum('cr'))] },
    )}${notice(
      `Principal in the journal is ${ng(held)}. It ${same ? 'agrees with' : 'differs from'} the book value.`,
      same ? 'good' : 'bad',
    )}`,
    'ops-wide',
  )}${card(
    `<h2>Balances today</h2>${facts(
      [
        late.count
          ? many(late.count, 'overdue payment') + ', oldest ' + m.lateDays + ' days late'
          : 'Overdue',
        ng(late.total),
        late.count ? 'bad' : '',
      ],
      ['Still owed by the buyer', ng(m.claim)],
      ['Book value, the principal still counted as an asset', ng(m.book)],
      m.loss && ['Loss booked', ng(m.loss), 'bad'],
    )}${
      m.loss && wrote
        ? `<p class="small">Written off by ${whole(wrote.by)} on ${date(wrote.day)}.</p>`
        : ''
    }`,
    'mint',
  )}</div>
  ${card(
    m.claim
      ? `<h2>Record a sample ${word}</h2><p>${
          m.loss
            ? 'The book value is zero, so principal posts as recovery income.'
            : 'The oldest payment is covered first, interest before principal.'
        }</p>${form(
          'ops-post',
          `<div class="pairform">${
            field('New sample reference', 'ref', '', {
              attrs: 'maxlength="45" autocomplete="off"',
            }) + money('Amount', 'amount', '', { attrs: 'data-input="ops-split"' })
          }</div><div id="ops-split" aria-live="polite">${split(0)}</div>`,
          'Record this sample ' + word,
          { kind: m.defaulted ? 'light' : '' },
        )}`
      : '<h2>Nothing is owed</h2><p>There is nothing left to record.</p>',
    'ops-post',
  )}
  ${card(
    `<h2>Receipts recorded</h2>${
      a.receipts
        ? table(
            'Receipts recorded',
            ['Reference', 'Interest', 'Principal', 'Amount'],
            a.receipts.map(r => [
              typed(r.ref) + `<br><span class="small">${date(r.day)}</span>`,
              ng(r.interest),
              ng(r.principal),
              ng(r.amount),
            ]),
          )
        : '<p>None yet.</p>'
    }<h3>If a reference is repeated</h3>` +
      `<p>Valo refuses the second entry and keeps the first, ` +
      `so one receipt cannot reduce the balance twice.</p>`,
  )}</div>`,
  }
}
const wrong = x =>
  x > 0
    ? x > app.state.stats.claim &&
      `The buyer owes ${ng(app.state.stats.claim)}. Enter that or less.`
    : 'Enter an amount in naira to see how it would split.'
function split(amount) {
  const no = wrong(amount)
  if (no) return `<p class="hint">${no}</p>`
  const x = allocate(app.state.stats.plan, amount)
  return (
    '<h3>How this would split</h3>' +
    table(
      'How this would split',
      ['Payment due', 'Interest', 'Principal', 'Left to pay'],
      x.rows.map(r => [date(r.day), ng(r.interest), ng(r.principal), ng(r.open)]),
    ) +
    `<p class="small">The buyer would still owe ${ng(x.left)}. Nothing is recorded yet.</p>`
  )
}
// What pausing or restoring does to the quote or loan this role holds in the open case.
function effect(k, off) {
  const a = app.state.case
  const o = !a?.chosen && a?.offers[k]
  const mine = a?.chosen === k
  return off
    ? 'The workspace opens again' +
        (o ? ` and its quote of ${ng(o.total)} is live on the same terms.` : '.')
    : o
      ? `Its live quote of ${ng(o.total)} goes on hold. The buyer cannot accept it until you restore access.`
      : mine && !a.funded
        ? 'It cannot release the accepted order. The buyer can still cancel.'
        : 'The workspace closes until you restore it. No live quote is affected.'
}
function access() {
  const s = app.state
  const demo = app.edition === 'demo'
  const log = [...s.audit].reverse()
  return {
    title: 'Access and audit',
    sub: 'Pause or restore a workspace, and see who decided what.',
    body: `<div class="stack">
  ${card(
    `<h2>Access directory</h2>${table(
      'Access directory',
      ['Workspace', 'Role', 'Access', 'Change'],
      Object.keys(users)
        .slice(0, 4)
        .map(k => {
          const off = s.paused.includes(k)
          return [
            k === 'sme' && s.owner === null ? 'No owner account yet' : by(k),
            users[k].label,
            off ? tag('Paused', 'bad') : tag('Active'),
            btn(
              'ops-access:' + k,
              (off ? 'Restore' : 'Pause') + `<span class="sr"> ${by(k)}</span>`,
              { kind: 'light small' },
            ),
          ]
        }),
      { right: [3] },
    )}<p class="small">Operations has two handlers, ${desk.join(' and ')}. You are ${me()}. Neither can be paused here.</p>`,
    'ops-mid',
  )}
  ${card(
    `<h2>Audit trail</h2>${trail('Latest decisions, newest first', log.slice(0, 8))}${
      log[8] ? details('Earlier decisions', trail('Earlier decisions', log.slice(8))) : ''
    }`,
  )}
  ${card(
    `<h2>What survives a reset?</h2><p>Loading a sample replaces ${
      demo ? 'this example' : 'the case for every account'
    }, with its tickets, journal and audit trail. ${
      demo
        ? 'Nothing from it is kept.'
        : 'Any access pause is lifted. Accounts, open sessions and request receipts stay. ' +
          'The receipts mean an old request cannot post twice.'
    }</p>`,
    'mint',
  )}</div>`,
  }
}
app.use({
  leave(all) {
    if (all) draft = {}
  },
  pages: { ops: { queue, verification, complaints, reconciliation, access } },
  actions: {
    'ops-do'(arg) {
      const [id, k, n] = arg.split(':')
      const x = steps(app.state.tickets[id]).list.find(x => x[0] === k)
      return step(
        id,
        k === 'ack'
          ? { action: 'acknowledge' }
          : k === 'assign'
            ? { action: k, owner: desk[n] }
            : { action: 'investigate', step: k },
        'Done: ' + x[1],
      )
    },
    'ops-hand': id => move(id, other()),
    'ops-take': id => move(id, me()),
    'ops-move'(arg) {
      const [id, n] = arg.split(':')
      return move(id, desk[n], true)
    },
    'ops-write': write,
    async 'ops-send'(arg) {
      const [id, kind] = arg.split(':')
      const { answer, outcome } = draft
      await step(
        id,
        kind === 'reply' ? { action: 'respond', answer } : { action: kind, answer, outcome },
        kind === 'reply' ? 'Reply sent' : 'Ticket resolved. No money was posted',
      )
      draft = {}
    },
    'ops-return': () =>
      app.popup(
        'Return this file?',
        form(
          'ops-return',
          '<p>This closes the request. The buyer sees your reason and can send a corrected file.</p>' +
            area('Reason', 'reason', fault(app.state.org), {
              hint: 'Up to 120 characters. Use invented details.',
              attrs: 'maxlength="120"',
            }),
          'Return the file',
          { kind: 'danger' },
        ),
      ),
    'ops-loss'() {
      const m = app.state.stats
      app.popup(
        'Write off this loan?',
        form(
          'ops-writeoff',
          pairs(
            pair('Loss to book', ng(m.book), 'bad'),
            pair('Book value after', '₦0'),
            pair('Still owed by the buyer', ng(m.claim)),
          ) +
            (`<p>The claim stays open and recoveries can still be recorded. This cannot be undone. ` +
              `Your decision is recorded as ${me()}.</p>`) +
            (m.disputes ? notice('A payment query is open. Check it first.', 'bad') : '') +
            tick('I have checked the default and the balance.'),
          'Write off ' + ng(m.book),
          { kind: 'danger', extra: btn('close', 'Keep it on the books', { kind: 'light' }) },
        ),
      )
    },
    'ops-access'(k) {
      const off = app.state.paused.includes(k)
      const name = (off ? 'Restore ' : 'Pause ') + by(k).replace(/^The/, 'the')
      app.popup(
        name + '?',
        `<div class="stack"><p>${effect(k, off)} Nothing is deleted.</p><div class="row">${btn('ops-set:' + k, name)}${btn(
          'close',
          'Leave it as it is',
          { kind: 'light' },
        )}</div></div>`,
      )
    },
    'ops-set'(user) {
      const pause = !app.state.paused.includes(user)
      return app.act(
        { action: 'access', user, pause },
        { note: by(user) + (pause ? ' is paused' : ' is active again') },
      )
    },
  },
  forms: {
    'ops-verify': () =>
      app.act(
        { action: 'verify', verified: true },
        { note: 'Shop verified. Lenders can see the file', go: 'queue' },
      ),
    'ops-return': d =>
      app.act(
        { action: 'return', reason: words(d.reason, 'reason') },
        { note: 'File returned to the buyer' },
      ),
    'ops-draft': preview,
    'ops-post'(d) {
      if (!naira.test(d.amount)) stop('Enter an amount in naira, using numbers only.', 'amount')
      const ref = words(d.ref, 'ref')
      const amount = kobo(d.amount)
      const old = app.state.case.receipts?.find(r => r.ref === ref)
      const no = wrong(amount)
      if (old)
        stop(
          `${ref} is already recorded for ${ng(old.amount)} on ${date(old.day)}. Nothing was posted.`,
          'ref',
        )
      if (no) stop(no, 'amount')
      return app.act(
        { action: 'payment', ref, amount },
        { note: ref + ' recorded for ' + ng(amount) },
      )
    },
    'ops-writeoff': () =>
      app.act({ action: 'writeoff' }, { note: 'Loss booked. The claim stays open' }),
  },
  inputs: {
    'ops-split'(el) {
      document.getElementById('ops-split').innerHTML = split(kobo(el.value))
    },
  },
  help: {
    'ops.queue':
      '<p>The top card shows what needs you first, or who acts next. Everything open is listed below it.</p>',
    'ops.verification':
      '<p>Compare the file with a registry of invented shops. Verify it, or return it with a reason.</p>',
    'ops.complaints':
      '<p>Each ticket shows one next step. One handler holds a ticket until it closes. ' +
      'A payment query needs a journal check, a receipt request and a second review, ' +
      'which only the other handler can record, and it cannot close without that review. ' +
      'Either handler can move a ticket to the other one, ' +
      'unless that one has already recorded its second review. ' +
      'The new handler then checks the journal again, so nobody reviews their own finding.</p>',
    'ops.reconciliation':
      '<p>Compare the journal with the case, and record a missing receipt under a new reference. ' +
      'A write-off books a loss for the lender. The buyer still owes the balance.</p>',
    'ops.access':
      '<p>Pausing a role closes its workspace and puts its live quote on hold. ' +
      'The audit trail shows who decided what, and when. ' +
      'Operations decisions carry the name of the handler who made them.</p>',
  },
})
