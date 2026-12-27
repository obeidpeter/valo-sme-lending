// Lender screens for Cedar and Grove. The projection holds one lender's own work only.
import { users, months, assess, terms, economics, maxBps } from '../engine.mjs'
import { app, nextCard } from './app.mjs'
import {
  esc,
  ng,
  pct,
  date,
  card,
  table,
  facts,
  pairs,
  pair,
  link,
  goto,
  btn,
  notice,
  details,
  tag,
  form,
  field,
  area,
  select,
  tick,
  bars,
  words,
  typed,
} from './kit.mjs'
export const small = html => `<span class="lend-note">${html}</span>`
export const panel = (title, html, kind = '') => card(`<h2>${title}</h2>${html}`, kind)
// A card with one table. The heading is also the caption.
export const sheet = (
  title,
  heads,
  rows,
  after = '',
  opt = {},
  kind = heads[2] ? 'lend-wide' : 'lend-pair',
) => panel(title, (opt.top || '') + table(title, heads, rows, opt) + after, kind)
export const two = (a, b, kind = 'two') => `<div class="${kind}">${a}${b}</div>`
export const view = (title, sub, ...parts) => ({
  title,
  sub,
  body: `<div class="stack lend">${parts.join('')}</div>`,
})
export const missed = n =>
  ['No', 'One', 'Two', 'Three'][n] + ' missed payment' + (n === 1 ? '' : 's')
const usual = { cedar: 900, grove: 1050 } // Illustrative until the reviewer types a price.
const file = () => app.state.case
const own = () => file().offers[app.role]
const short = () => users[app.role].name.split(' ')[0]
const flat = bps => bps / 100 + '%'
const about = () =>
  `Case 024 · ${esc(app.state.org.name)} · ${esc(app.state.org.market)} · Shared with ${short()} by the owner`
const profit = bps => file().order && economics({ amount: file().amount, bps, ...file().order })
const outcome = e =>
  !e
    ? 'No estimate given'
    : e.profit
      ? ng(Math.abs(e.profit)) + (e.profit < 0 ? ' loss' : ' profit')
      : 'Breaks even'
const loses = e => (e?.profit < 0 ? 'bad' : '')
const pricing = () => file().status === 'Review' && !file().declines[app.role]
const refuse = (text, name) => {
  throw Object.assign(Error(text), { field: name })
}
const reason = (label, name, hint = 'Use invented details.', value = '', max = 120) =>
  area(label, name, value, { rows: 2, hint, attrs: `maxlength="${max}"` })
const rate = x => (/^\d+(\.\d\d?)?$/.test(x.trim()) ? Math.round(x * 100) : 0)
// Rounding can put the last kobo on the third payment.
const most = t => Math.max(...t.instalments.map(i => i.amount))
const price = bps => {
  try {
    return terms(file().amount, bps)
  } catch (e) {
    return e
  }
}
const seen = () => Math.max(0, ...file().reviews.map(r => r.inputs))
const changed = () => seen() && seen() < file().inputs
const versions = () =>
  changed()
    ? notice(
        `<b>Inputs changed since your review.</b> You reviewed version ${seen()}. ` +
          `The file is now at version ${file().inputs}. Check it again.`,
        'bad',
      )
    : ''
function status() {
  const a = file()
  const m = app.state.stats
  return a.funded
    ? m.outstanding
      ? tag('Collection due', m.lateDays ? 'bad' : '')
      : tag('Closed', 'quiet')
    : a.chosen
      ? tag('Ready to release')
      : !pricing()
        ? tag('Closed', 'quiet')
        : a.requests[app.role]
          ? tag('Needs evidence', 'wait')
          : own() && !changed()
            ? tag('Awaiting buyer', 'wait')
            : tag('Ready to price')
}
// The projection never says why a file is missing, so these words must fit every cause.
const page = draw => () =>
  file()
    ? draw()
    : view(
        app.next.title,
        '',
        nextCard({ label: [short() + '’s private list'], big: 'No open file' }),
        panel(
          'Did you have a file here?',
          '<p>It has closed. The buyer chose another lender or withdrew the order. Valo never shares another lender’s name or terms.</p>',
          'mint',
        ),
      )
function queue() {
  const { rows, org, stats: m } = app.state
  const a = file()
  const n = app.next
  const o = own()
  const c = assess(rows)
  const t = o || terms(a.amount, usual[app.role])
  const e = profit(t.bps)
  const at = `at ${o ? 'your' : 'an illustrative'} ${flat(t.bps)}`
  const due = m.plan.find(p => p.open)
  const [label, big, text] = !a.funded
    ? a.chosen
      ? [['Accepted', 'Not released'], ng(a.amount)]
      : o
        ? [['Your offer', flat(o.bps) + ' flat', '90 days'], ng(o.total) + ' to repay']
        : [
            ['Requested', '90 days'],
            ng(a.amount),
            n.state === 'review'
              ? `The sample ${most(t) > c.cap ? 'does not meet' : 'meets'} the cash-flow rule ${at}. Evidence still needs your review.`
              : null,
          ]
    : !due
      ? [['Repaid'], ng(m.paid) + ' received']
      : a.defaulted
        ? [[m.loss ? 'Written off' : 'Default recorded', 'Claim open'], ng(m.claim) + ' owed']
        : m.lateDays
          ? [['Overdue', m.lateDays + ' days'], ng(m.overdue.total)]
          : [['Next collection', date(due.day)], ng(due.open)]
  return view(
    n.title,
    about(),
    pricing() ? versions() : '',
    nextCard({ label, big, text }),
    card(
      `<div class="row"><h2>${short()}’s private list</h2>` +
        `<p>Case 024 · ${esc(org.name)}</p>${status()}<p>Acts next: <b>${n.who}</b></p></div>`,
      'lend-list',
    ),
    a.funded
      ? schedule()
      : two(
          sheet(
            'Affordability test',
            ['Monthly figures', 'Sample case'],
            [
              ['Adjusted median receipts', ng(c.inflow * 100)],
              ['Receipts after 10% stress', ng(c.stressed)],
              ['Costs plus existing debt', ng((c.outflow + c.debt) * 100)],
              ['Payment ceiling', ng(c.cap)],
              [
                (o ? 'First payment ' : 'Illustrative first payment ') + 'at ' + flat(t.bps),
                ng(t.instalments[0].amount),
              ],
            ],
            link('#/app/evidence', 'Inspect six months and excluded receipts'),
          ),
          panel(
            'Review checks',
            facts(
              ['Sample statement', 'Unverified'],
              [
                'Order margin',
                (loses(e) ? 'Costs need checking' : 'Unconfirmed') +
                  small(outcome(e) + (e ? ' ' + at : '')),
                loses(e),
              ],
              [
                'Next decision',
                a.chosen || (pricing() && !o)
                  ? 'Yours to make'
                  : pricing()
                    ? 'The buyer’s'
                    : 'None',
              ],
            ) +
              (pricing() && !o
                ? link('#/app/evidence', 'Request clarification')
                : link('#/app/offers', 'See your decision record')),
            'mint',
          ),
        ),
  )
}
function evidence() {
  const a = file()
  const { rows } = app.state
  const c = assess(rows)
  const o = own()
  const t = o || terms(a.amount, usual[app.role])
  const e = profit(t.bps)
  // Figures of ₦10 million or more use smaller type, so six columns still fit.
  const long = rows.flat().some(v => v >= 1e7)
  const n = x => ng(x * 100)
  const falls = [10, 20].map(x => assess(rows, x))
  const each = f => falls.map(f)
  const asked = a.requests[app.role]
  const open = pricing()
  const talk = a.reviews
    .filter(r => r.action === 'request')
    .map(
      (r, i) =>
        `<p><b>You asked: ${esc(r.reason)}</b></p><p>${a.notes[i] ? 'The buyer answered: ' + esc(a.notes[i].text) : 'No answer yet.'}</p>`,
    )
    .join('')
  return view(
    'Check the evidence',
    about(),
    versions(),
    two(
      panel(
        'The order',
        pairs(
          pair('For', esc(a.purpose)),
          pair('Requested for 90 days', ng(a.amount)),
          a.order
            ? [
                pair('Expected sales', ng(a.order.sales)),
                pair('Other costs', ng(a.order.costs)),
                pair('Stock sold after', a.order.saleDay + ' days'),
              ]
            : '',
          pair(
            `Buyer’s result at ${o ? 'your' : 'an illustrative'} ${flat(t.bps)}`,
            outcome(e),
            loses(e),
          ),
        ),
      ),
      panel(
        'What is not proven',
        `<p>The receipts are unverified. The sales and costs are the buyer’s estimate.</p>` +
          `<p class="small">This is input version ${a.inputs}.</p>${
            open && !asked
              ? goto('#/app/offers', o ? 'Review your offer' : 'Set your terms', { wide: true })
              : link('#/app/offers', 'See your decision record')
          }`,
        'mint',
      ),
    ),
    sheet(
      'Six months of receipts',
      ['Month', 'Gross', 'Excluded', 'Adjusted', 'Costs', 'Debt'],
      rows.map((r, i) => [
        months[i],
        n(r[0]),
        n(r[0] - c.sales[i]),
        n(c.sales[i]),
        n(r[5]),
        n(r[6]),
      ]),
      details(
        'What was excluded',
        table(
          'Excluded receipts',
          ['Month', 'Transfers', 'Duplicates', 'Reversals', 'Loan proceeds'],
          rows.map((r, i) => [months[i], ...r.slice(1, 5).map(n)]),
        ),
      ),
      {
        top: two(
          '<p>Adjusted receipts leave out money that is not from sales. The bars show millions of naira.</p>',
          bars(rows),
          'even',
        ),
        foot: [
          'Used in the test',
          '',
          '',
          n(c.inflow) + small('Middle value'),
          n(c.outflow) + small('Middle value'),
          n(c.debt) + small('Highest value'),
        ],
      },
      long ? 'lend-long' : 'lend-wide',
    ),
    two(
      sheet(
        'If receipts fall',
        ['Each month', '10% fall', '20% fall'],
        [
          ['Receipts', ...each(f => ng(f.stressed))],
          ['After costs and debt', ...each(f => ng(f.stress))],
          ['Payment ceiling', ...each(f => ng(f.cap))],
        ],
        '',
        {
          foot: [
            'First payment',
            ...each(f => {
              const gap = f.cap - t.instalments[0].amount
              return gap < 0
                ? `<span class="loss">${ng(-gap)}</span>` + small('short')
                : ng(gap) + small('inside')
            }),
          ],
        },
      ),
      panel(
        'The cash-flow rule',
        `<p>The ceiling is two thirds of what is left after a 10% fall. ` +
          `The first payment is ${ng(t.instalments[0].amount)}.</p><p>The rule is a guide. You decide.</p>`,
        'mint',
      ),
    ),
    two(
      panel(
        'Notes from the buyer',
        `${
          talk || '<p>Answers to your questions appear here.</p>'
        }<p>An isolated example shows software sorting invented memos. It is not connected to this case and sets no price.</p>${link(
          '#/app/triage',
          'Open the memo triage example',
        )}`,
      ),
      panel(
        'Request evidence',
        open && !asked && !o
          ? form(
              'lendask',
              select(
                'What is missing?',
                'item',
                ['Expected sales', 'Other costs', 'Excluded receipts', 'Existing debt'].map(x => [
                  x,
                  x,
                ]),
              ) +
                reason(
                  'What do you need to know?',
                  'note',
                  'The buyer sees this. Ask for an invented detail, never a real document.',
                  '',
                  98,
                ),
              'Request evidence',
              { kind: 'light' },
            )
          : `<p>${
              asked
                ? 'Wait for the buyer’s answer. Pricing is paused until then.'
                : 'Questions close once you send an offer or decline.'
            }</p>`,
      ),
      'even',
    ),
  )
}
function preview(bps) {
  const t = price(bps)
  const { cap } = assess(app.state.rows)
  if (!t.total) return `<p>${t.message}</p>`
  const gap = cap - most(t)
  const e = profit(bps)
  return `<div><p class="figure">${ng(t.total)}</p><p>to repay, with a ${ng(t.charge)} charge</p></div>${pairs(
    dates(t),
    pair('Effective annual cost', pct(t.annual)),
  )}${facts(
    [
      'Payment ceiling of ' + ng(cap),
      gap < 0 ? 'Fails by ' + ng(-gap) : `Passes with ${ng(gap)} to spare`,
      gap < 0 ? 'bad' : '',
    ],
    ['Buyer’s result on this order', outcome(e), loses(e)],
    ['Your platform fee', ng(t.fee) + small('You pay this. The buyer does not.')],
  )}`
}
const dates = t => t.instalments.map(p => pair(date(p.day), ng(p.amount, true)))
const verbs = {
  request: 'Question',
  offer: 'Offer',
  revise: 'Revised offer',
  decline: 'Decline',
  release: 'Release',
  default: 'Default',
}
const stamp = r =>
  date(r.day) +
  small(
    r.at
      ? 'Recorded ' +
          new Date(r.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
      : 'Part of the sample',
  )
// Never print r.no. It counts both lenders' decisions.
const record = () =>
  sheet(
    'Decision record',
    ['Decision', 'Reviewer', 'Input version', 'Date', 'Terms', 'Reason'],
    file().reviews.map(r => [
      verbs[r.action],
      r.reviewer,
      r.inputs,
      stamp(r),
      r.bps ? flat(r.bps) + ' flat, ' + ng(r.total) : 'No new terms',
      typed(r.reason),
    ]),
    `<p class="small">${
      file().reviews.length ? '' : 'No decision yet. '
    }The other lender’s quote is never shown here. Yours is never shown to them.</p>`,
    { right: [] },
  )
const leave = (name, summary, label) =>
  details(
    summary,
    form(
      name,
      reason('Reason', 'why', 'The buyer sees this. You cannot quote again on this case.'),
      label,
      { kind: 'danger' },
    ),
  )
const decline = summary => leave('lenddecline', summary, 'Decline and share the reason')
function offers() {
  const a = file()
  const o = own()
  const asked = a.requests[app.role]
  const put = (title, ...top) => view(title, about(), ...top, record())
  if (a.chosen) return put('The buyer accepted your terms', agreed())
  if (!pricing())
    return put(
      'You declined this order',
      notice('<b>The buyer has your reason.</b> ' + esc(a.declines[app.role])),
    )
  if (asked)
    return put(
      'Pricing is paused',
      panel(
        'Waiting for the buyer',
        `<p>You asked: ${esc(asked)}</p><p>You can price the order when the answer arrives.</p>${decline('Decline this order')}`,
      ),
    )
  const start = o?.bps || usual[app.role]
  return put(
    o ? 'Your offer is live' : 'Set your terms',
    versions(),
    two(
      panel(
        o ? 'Revise your price' : 'Your price',
        `${
          o
            ? `<p>Offer ${o.edition}: ${flat(o.bps)} flat, ${ng(o.total)} to repay. ` +
              `The buyer can accept it until you revise or decline.</p>`
            : ''
        }${form(
          'lendoffer',
          field('Flat rate for 90 days (%)', 'rate', start / 100, {
            hint: `Between 1 and ${maxBps / 100}. This is a share of the amount, not an annual rate.`,
            attrs: 'inputmode="decimal" autocomplete="off" data-input="lendrate"',
          }) +
            reason('Reason for this price', 'reason', 'The buyer sees this with the offer.') +
            tick(`I have reviewed the order and receipts, input version ${a.inputs}.`, 'reviewed'),
          o ? 'Send revised offer' : 'Send offer',
        )}${decline(o ? 'Withdraw this offer and decline' : 'Decline this order')}`,
      ),
      panel(
        'What this price means',
        `<div class="stack" id="lend-preview">${preview(start)}</div><p class="sr" id="lend-say" role="status"></p>`,
        'mint',
      ),
    ),
  )
}
const agreed = (after = '') => {
  const o = own()
  return panel(
    'Accepted terms',
    pairs(
      pair('The buyer receives', ng(o.amount)),
      pair('Flat charge', flat(o.bps) + ', ' + ng(o.charge)),
      pair('Total to repay', ng(o.total)),
      pair('Effective annual cost', pct(o.annual)),
      dates(o),
      pair('Your platform fee', ng(o.fee)),
    ) + after,
  )
}
function releases() {
  const a = file()
  const o = own()
  if (!a.chosen)
    return view(
      'Nothing to release yet',
      about(),
      panel(
        'Waiting for an accepted offer',
        '<p>A release opens only after the buyer accepts your terms.</p>',
      ),
    )
  if (a.funded)
    return view(
      'Released once',
      about(),
      notice(
        `<b>${ng(a.amount)} is recorded as released.</b> A second release is blocked.`,
        'good',
      ),
      agreed(link('#/app/collections', 'Open collections')),
      record(),
    )
  return view(
    'Ready to release',
    about(),
    versions(),
    two(
      agreed(),
      panel(
        'Checks before release',
        facts(
          ['Shop', 'Checked by Operations'],
          ['Terms', `Offer ${o.edition}, accepted by the buyer`],
          [
            'Inputs',
            (changed() ? 'Changed' : 'Unchanged') + ' since your review',
            changed() ? 'bad' : '',
          ],
        ),
        'mint',
      ),
    ),
    panel(
      'Record the release',
      `${form(
        'lendrelease',
        reason(
          'What did you check?',
          'reason',
          '',
          changed() ? '' : 'Accepted terms and sample evidence checked',
        ) +
          (changed()
            ? notice(
                'The buyer changed the figures after your review. ' +
                  link('#/app/evidence', 'Read the new figures'),
                'bad',
              ) +
              tick(`I have reviewed the order and receipts, input version ${a.inputs}.`, 'reviewed')
            : ''),
        'Release once',
      )}${leave('lendcancel', 'Decline to fund instead', 'Decline to fund')}`,
    ),
  )
}
function schedule() {
  const { day, stats: m } = app.state
  const o = m.overdue
  return (
    panel(
      'What is unpaid',
      facts(
        ['Overdue now', ng(o.total), o.total ? 'bad' : ''],
        ['Overdue principal', ng(o.principal)],
        ['Overdue interest', ng(o.interest)],
        ['Everything still owed', ng(m.claim)],
      ),
      'mint lend-owed',
    ) +
    sheet(
      'Payment schedule',
      ['Due', 'Amount', 'Received', 'Unpaid'],
      m.plan.map(p => [
        date(p.day) +
          ' &ensp;' +
          (!p.open
            ? tag('Paid')
            : p.day < day
              ? tag(day - p.day + ' days late', 'bad')
              : tag(p.day > day ? 'Not due yet' : 'Due today', 'wait')),
        ng(p.amount, true),
        ng(p.received),
        ng(p.open),
      ]),
    )
  )
}
function collections() {
  const a = file()
  const m = app.state.stats
  const late = m.lateDays
  const got = a.receipts || []
  const fell = a.defaulted
  if (!a.funded)
    return view(
      'Nothing to collect yet',
      about(),
      panel('No payment is due', '<p>The schedule starts when you release the loan.</p>'),
    )
  return view(
    !m.claim
      ? 'Paid in full'
      : m.loss
        ? 'Written off, still owed'
        : fell
          ? 'Default recorded'
          : late
            ? missed(m.overdue.count)
            : 'Payments are on schedule',
    about(),
    m.disputes
      ? notice(
          '<b>A payment query is open.</b> The buyer has asked about a payment and Operations is checking ' +
            'it. These figures count recorded receipts only.',
          'bad',
        )
      : '',
    schedule(),
    !m.claim
      ? ''
      : fell
        ? panel(
            'The claim stays open',
            `<p>${
              m.loss
                ? 'A write-off changes the accounts, not the debt.'
                : 'No loss is booked. Operations can now review a write-off.'
            } The buyer still owes ${ng(m.claim)}, and each payment reduces it.</p>${pairs(
              pair('Principal written off', ng(m.loss)),
              pair('Principal recovered since', ng(m.recovered)),
            )}`,
          )
        : late >= 90
          ? panel(
              'Record a default',
              `<p>The oldest payment is ${late} days late. A default is your decision. ` +
                `It does not change the debt or book a loss.</p>${form(
                  'lenddefault',
                  reason('Reason', 'cause', 'Say what you checked.') +
                    (m.disputes
                      ? tick('I have checked the open payment query with Operations.', 'reviewed')
                      : ''),
                  'Record a default',
                  { kind: 'danger' },
                )}`,
            )
          : late
            ? panel(
                'Too early for a default',
                `<p>A payment must be at least 90 days late. The oldest is ${late} days late.</p>`,
              )
            : '',
    !got.length
      ? ''
      : sheet(
          'Receipts',
          ['Reference', 'Date', 'Interest', 'Principal', 'Received'],
          got.map(r => [
            `<p>${esc(r.ref)}</p>`,
            date(r.day),
            ng(r.interest),
            ng(r.principal),
            ng(r.amount),
          ]),
          '',
          { foot: ['Total', '', ng(m.earned), ng(m.paid - m.earned), ng(m.paid)] },
          'lend-wide five',
        ),
    fell ? record() : '',
  )
}
let checks = ''
let speak
app.use({
  pages: {
    lender: {
      queue: page(queue),
      evidence: page(evidence),
      offers: page(offers),
      releases: page(releases),
      collections: page(collections),
    },
  },
  inputs: {
    lendrate(el) {
      const box = document.getElementById('lend-preview')
      box.innerHTML = preview(rate(el.value))
      clearTimeout(speak)
      // Announce the result after a pause, not at each key.
      speak = setTimeout(() => {
        const p = document.getElementById('lend-say')
        const f = box.querySelector('.figure')
        const d = box.querySelector('.facts')
        if (p)
          p.textContent = f
            ? `${f.textContent} to repay. Payment ceiling: ${d.querySelector('dd').firstChild.textContent}.`
            : box.textContent
      }, 700)
    },
  },
  actions: {
    lendpay: () => app.act({ action: 'release', reason: checks }, { note: 'Released once' }),
  },
  forms: {
    lendask: d =>
      app.act(
        { action: 'request', reason: words(d.note, 'note', d.item + ': ') },
        { note: 'Question sent' },
      ),
    lendoffer(d) {
      const bps = rate(d.rate)
      const t = price(bps)
      if (!t.total) refuse(t.message, 'rate')
      if (most(t) > assess(app.state.rows).cap)
        refuse('This rate fails the payment ceiling. Lower it or decline.', 'rate')
      return app.act(
        { action: 'offer', bps, reason: words(d.reason, 'reason') },
        { note: 'Offer sent' },
      )
    },
    lenddecline: d =>
      app.act({ action: 'decline', reason: words(d.why, 'why') }, { note: 'Order declined' }),
    lendcancel: d =>
      app.act({ action: 'cancel', reason: words(d.why, 'why') }, { note: 'Funding declined' }),
    lendrelease(d) {
      checks = words(d.reason, 'reason')
      app.popup(
        'Release this order once?',
        `<div class="stack"><p>You cannot undo this. No money moves.</p><div class="row">${btn(
          'lendpay',
          'Release ' + ng(file().amount),
        )}${btn('close', 'Go back', { kind: 'light' })}</div></div>`,
      )
    },
    lenddefault: d =>
      app.act(
        { action: 'default', reason: words(d.cause, 'cause'), reviewed: !!d.reviewed },
        { note: 'Default recorded' },
      ),
  },
  help: {
    'cedar.queue':
      '<p>The test cuts the middle month’s receipts by 10% and lets a payment use two thirds of what is left. It is a guide.</p>',
    'cedar.evidence':
      '<p>Check the order and receipts before you price. Ask one question at a time.</p>',
    'cedar.offers':
      '<p>Type a rate to see what it means. Nothing is sent until you press the button.</p>',
    'cedar.releases': '<p>Release once after the buyer accepts, or decline to fund.</p>',
    'cedar.collections':
      '<p>Overdue, default and loss are separate steps. You may record a default from 90 days late. Operations books a loss.</p>',
  },
})
