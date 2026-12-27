// Business owner screens: order, shop, statement, application, quotes, payments and support.
import {
  users,
  banks,
  months,
  sample,
  businesses,
  minAmount,
  assess,
  readStatement,
  receiptFor,
  terms,
  economics,
  timing,
  strain,
  allocate,
  choices,
} from '../engine.mjs'
import { app, nextCard } from './app.mjs'
import { ticketNo } from './guide.mjs'
import {
  esc,
  named,
  ng,
  kobo,
  pct,
  date,
  ico,
  card,
  table,
  facts,
  link,
  goto,
  act,
  btn,
  notice,
  pairs,
  pair,
  tag,
  details,
  field,
  money,
  area,
  select,
  tick,
  form,
  lender,
  bars,
  naira,
  words,
  typed as written,
} from './kit.mjs'
/** @type {(id: string) => any} */
const $ = s => document.querySelector('#' + s)
const set = (id, html) => {
  $('own-' + id).innerHTML = html
}
const stack = (...x) => `<div class="stack">${x.join('')}</div>`
const wide = (...x) => `<div class="own-two">${x.join('')}</div>`
const box = (title, html, kind) => card(`<h2>${title}</h2>${html}`, kind)
const sheet = (title, heads, rows, more, kind) => box(title, table(title, heads, rows, more), kind)
const row = (...x) => card(facts(...x), 'mint own-row')
const say = (bold, text, tone = '') => `<p><b>${bold}</b> <span class="${tone}">${text}</span></p>`
const tell = (bold, text, tone) => notice(`<b>${bold}</b> ${text}`, tone)
const to = (page, label) => link('#/app/' + page, label)
const open = (page, label) => `<div>${goto('#/app/' + page, label)}</div>`
// Lists of figures. A figure never breaks across two lines.
const sums = (...x) => `<div class="own-sums">${pairs(...x)}</div>`
const chip = (act, label, attrs = '') =>
  `<button type="button" class="chip" data-act="${act}" ${attrs}>${label}</button>`
const limit = n => `maxlength="${n}" autocomplete="off"`
const short = k => users[k].name.split(' ')[0]
const shortDay = d => date(d).slice(0, -5)
const late = n => n + ' day' + (n === 1 ? '' : 's') + ' late'
const exact = (...x) => x.map(k => ng(k, true))
const typed = k => ng(k).slice(1) // An amount as it stands in a field
const result = p => (p < 0 ? ng(-p) + ' loss' : p ? ng(p) + ' profit' : 'Breaks even')
const tone = p => (p < 0 ? 'loss' : '')
// Typed values. A problem is shown beside the field it belongs to.
const wrong = (message, at) => {
  throw Object.assign(Error(message), { field: at })
}
const amount = (d, name) => {
  if (!naira.test(d[name])) wrong('Enter an amount in naira, using numbers only.', name)
  const v = kobo(d[name])
  if (!(v <= 1e11)) wrong('Enter ₦1,000,000,000 or less.', name)
  return v
}
const dayRange = 'Choose a day from 1 to 180.'
const estimate = d => {
  const saleDay = Number(d.saleDay)
  if (!Number.isInteger(saleDay) || saleDay < 1 || saleDay > 180) wrong(dayRange, 'saleDay')
  return { sales: amount(d, 'sales'), costs: amount(d, 'costs'), saleDay }
}
const orderFields = o =>
  `<div class="pairform">${money('Sales you expect', 'sales', typed(o.sales))}${money(
    'Other costs',
    'costs',
    typed(o.costs),
  )}</div>${field('Day the sales arrive', 'saleDay', o.saleDay, {
    type: 'number',
    hint: 'Days after you receive the loan, from 1 to 180.',
    attrs: `min="1" max="180" data-missing="${dayRange}"`,
  })}`
const noOrder = { sales: 0, costs: 0, saleDay: 45 }

// Quotes
const fullTerms = t =>
  sums(
    pair('You receive', ng(t.amount)),
    pair(`90-day charge, ${t.bps / 100}% flat`, ng(t.charge)),
    pair('Borrower fees', '₦0'),
    pair('Total to repay', ng(t.total)),
    pair('Effective annual cost', pct(t.annual)),
    t.instalments.map(i => pair('Pay on ' + date(i.day), ...exact(i.amount))),
  )
const flat = live => {
  const each = ([k, t]) =>
    `${short(k)} charges ${t.bps / 100}% of ${ng(t.amount)}, which is ${ng(t.charge)}.`
  return details(
    'How the flat charge works',
    `<p>${live.map(each).join(' ')} You repay in three parts, ` +
      `so you owe less each month while the charge stays the same. ` +
      `That is why the effective annual cost is much higher.</p>`,
  )
}
const revised = (k, t) =>
  t.edition > 1 && t.was
    ? tell(
        short(k) + ' changed this quote.',
        t.was === t.total
          ? 'The price is the same. Read the new note.'
          : `The total was ${ng(t.was)}. It is now ${ng(t.total)}.`,
      )
    : ''
const profit = (t, o = app.state.case.order) =>
  o && economics({ amount: t.amount, bps: t.bps, ...o })
const heads = live => live.map(([k]) => short(k))
// The quotes an answer is worked out on: the open ones, or the ones on hold when none is open.
// A quote on hold still says what it would leave. Nobody can accept it until Operations restores the lender.
const quoted = (c = choices(app.state)) => {
  const offers = app.state.case.offers
  const held = c.held.map(k => [k, offers[k]]).sort((x, y) => x[1].total - y[1].total)
  return c.live.length ? { quotes: c.live, hold: false } : { quotes: held, hold: held.length > 0 }
}
// The prices of both quotes in two columns. Where the window is too narrow for the two quote cards to sit
// side by side, this keeps the figures to compare next to each other. The roles keep it a table for a
// screen reader after the styles turn its rows into a grid.
/** @type {[string, (t: any) => string][]} */
const sideRows = [
  ['Total to repay', t => ng(t.total)],
  ['90-day flat charge', t => `${ng(t.charge)} <small>${t.bps / 100}%</small>`],
  ['Effective annual cost', t => pct(t.annual)],
]
const side = live =>
  `<table class="own-side" role="table"><caption class="sr">Both quotes side by side</caption>` +
  `<thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader" class="sr">Figure</th>${heads(
    live,
  )
    .map(k => `<th scope="col" role="columnheader">${k}</th>`)
    .join('')}</tr></thead><tbody role="rowgroup">${sideRows
    .map(
      ([label, show]) =>
        `<tr role="row"><th scope="row" role="rowheader">${label}</th>${live.map(x => `<td role="cell">${show(x[1])}</td>`).join('')}</tr>`,
    )
    .join('')}</tbody></table>`
// The answer to the page's main question, from the figures the owner saved. It states a result and never a choice.
const answer = (live, hold) => {
  const o = app.state.case.order
  return box(
    'Will this order pay off?',
    (o
      ? outcome(o, live, hold)[0] +
        `<p class="small">Your saved figures: sales ${ng(o.sales)}, other costs ${ng(o.costs)}, sales arrive on day ${o.saleDay}.</p>` +
        act('ownFigures', 'Test other figures')
      : tell('Add the sales you expect.', 'This page then shows what the order would leave you.') +
        act('ownFigures', 'Add your figures')) + (live[1] ? side(live) : ''),
    'own-answer',
  )
}
export function compareTable(live) {
  const t = live.map(o => o[1])
  return table(
    'Payments for each quote',
    ['Date', ...heads(live)],
    [
      ...t[0].instalments.map((i, n) => [
        date(i.day),
        ...exact(...t.map(o => o.instalments[n].amount)),
      ]),
      ['Annual cost', ...t.map(o => pct(o.annual))],
    ],
    { foot: ['Total to repay', ...t.map(o => ng(o.total))] },
  )
}
function standing(k) {
  const a = app.state.case
  return a.declines[k]
    ? ['Declined', 'quiet']
    : app.state.unavailable.includes(k)
      ? ['On hold', 'wait']
      : a.offers[k]
        ? ['Quote ready']
        : a.requests[k]
          ? ['Question for you', 'wait']
          : a.status === 'Review'
            ? ['No reply yet', 'quiet']
            : ['Not shared yet', 'quiet']
}
const past = () => {
  const a = app.state.case
  return a.defaulted
    ? tell(
        users[a.chosen].name + ' recorded a default.',
        `Its reason: ${esc(a.cause)} ${
          app.state.stats.outstanding
            ? 'You still owe the balance. You can pay it or <a href="#/app/support">ask for a review</a>.'
            : 'You have since paid it in full.'
        }`,
        app.state.stats.outstanding ? 'bad' : '',
      )
    : ''
}

// Each overdue payment keeps its own row, so two missed payments never read as one.
const overdue = (o, title) =>
  card(
    `${title}${table(
      'Overdue payments',
      ['Due', 'Interest', 'Principal', 'Amount', 'Help'],
      o.items.map(i => [
        date(i.day) + ' ' + tag(late(i.late), 'bad'),
        ...exact(i.interest, i.principal, i.open),
        `<a class="link" href="#/app/support/${i.no}">Query this payment</a>`,
      ]),
      { foot: ['Total overdue', ...exact(o.interest, o.principal, o.total), ''] },
    )}`,
    'own-due',
  )
const schedule = () => {
  const { day, stats: m } = app.state
  return (
    row(
      ['Paid so far', ng(m.paid)],
      ['Still owed', ng(m.outstanding)],
      ['Borrowed', ng(m.principal)],
      ['90-day charge', ng(m.projected)],
    ) +
    sheet(
      'Payment schedule',
      ['Due', 'Payment', 'Paid', 'Status'],
      m.plan.map(p => [
        date(p.day),
        ...exact(p.amount, p.received),
        !p.open
          ? tag('Paid')
          : p.day < day
            ? tag(late(day - p.day), 'bad')
            : tag(p.day === day ? 'Due today' : 'Due later', 'quiet'),
      ]),
    )
  )
}

// Order: where things stand and the one thing to do next.
// The figure on the dark card. The words and the action come from the shared guide.
// The label, the large words and the sentence of the card at the top of My order.
/** @returns {[string[], string, string?]} */
function headline() {
  const { case: a, stats: m } = app.state
  const c = choices(app.state)
  const k = a.chosen
  const at = 'Case 024'
  const whole = ng(a.amount) + ' order'
  const repay = t => ng(t.total) + ' to repay'
  if (a.funded) {
    const p = m.plan.find(p => p.open)
    return p
      ? m.overdue.count
        ? [['Total overdue', late(m.lateDays)], ng(m.overdue.total)]
        : [['Next payment', date(p.day)], ng(p.open)]
      : [['Paid in full'], ng(m.paid) + ' repaid']
  }
  if (k) return [[users[k].name, 'Accepted'], repay(a.offers[k])]
  if (app.next.state === 'question') return [[at, 'Question for you'], whole]
  if (c.state === 'declined')
    return [[at, 'Closed for quotes'], c.declined.length > 1 ? 'Two declines' : 'One decline']
  if (!c.live.length)
    return [
      [at, a.status === 'Review' ? (c.held.length ? 'On hold' : 'Under review') : 'Not shared yet'],
      whole,
    ]
  const [[x, t], y] = c.live
  const p = profit(t)?.profit
  return c.lowest
    ? [
        [users[x].name, 'Lower total'],
        repay(t),
        `${ng(c.saving)} less than ${short(y[0])}. ${
          p < 0
            ? 'This order still loses ' + ng(-p) + ' on your figures.'
            : 'Check the order’s profit before accepting.'
        }`,
      ]
    : [y ? ['Two quotes', 'Same total'] : [users[x].name, 'One quote'], repay(t)]
}
// The returned file, while a return is the last thing that happened to an order. A later order that ended another way makes it old news.
const returned = () => {
  const s = app.state
  const x =
    !s.case && s.audit.findLast(x => /^Application (submitted|returned|withdrawn)/.test(x.event))
  return x && /returned/.test(x.event) ? s.tickets.findLast(t => t.kind === 'return') : null
}
// A reply from Operations is news, so it sits above the next step.
function news() {
  const back = returned()
  const t = app.state.tickets.findLast(
    t => /Answered|Resolved/.test(t.status) && t.kind !== 'return',
  )
  return (
    (back
      ? tell(
          'Operations returned your last order.',
          esc(back.answer) + ' Correct it, then share it again.',
          'bad',
        )
      : '') +
    (t
      ? tell(
          `${ticketNo(t)} is ${t.status.toLowerCase()}.`,
          `${outcomes[t.outcome || 'answered']} <a href="#/app/support">Read the reply</a>`,
        )
      : '')
  )
}
function order() {
  const s = app.state
  const a = s.case
  const title = app.next.title
  const o = s.org
  if (!a) {
    const c = assess(s.rows)
    const low = c.max < minAmount
    return {
      title,
      sub: o ? esc(o.name + ' · ' + o.market) : 'Everything on this page is invented.',
      body: stack(
        news(),
        nextCard({
          label: low
            ? ['Below the minimum', ng(minAmount) + ' needed']
            : ['New order', 'Not shared yet'],
          big: !o ? 'No shop yet' : low ? ng(c.max) + ' limit' : 'No order yet',
        }),
        o
          ? `<div class="two">${box(
              'Your sample shop',
              pairs(
                pair('Shop', esc(o.name)),
                pair('Market', esc(o.market)),
                pair('Sample code', o.reg),
              ) + to('profile', 'Change the shop'),
            )}${box(
              'What the statement shows',
              facts(
                ['Median adjusted receipts', ng(c.inflow * 100)],
                ['Your limit', ng(c.max)],
                ['Evidence', 'Unverified'],
              ) + to('cash', 'Check the cash flow'),
              'mint',
            )}</div>`
          : '',
      ),
    }
  }
  const c = choices(s)
  const live = a.chosen ? [[a.chosen, a.offers[a.chosen]]] : c.live
  const t = live.map(x => x[1])
  const [label, big, text] = headline()
  const e = a.order
  const one = heads(live)[0]
  // Profit is shown for one lender at a time. A lower total never becomes advice to borrow.
  // With every quote on hold it is still worked out on a quote, and says that the quote is on hold.
  const held = one ? null : quoted(c).quotes[0]
  const priced = one ? t[0] : held?.[1]
  const p = e && (priced ? profit(priced).profit : e.sales - a.amount - e.costs)
  // "9% and 10.5% flat charges work", or "9% flat charge works" when the rates are one.
  const rates = [...new Set(t.map(x => x.bps / 100 + '%'))]
  const charges = `${rates.join(' and ')} flat charge${rates.length > 1 ? 's work' : ' works'}`
  return {
    title,
    sub:
      c.state === 'two'
        ? `Two illustrative offers for ${ng(a.amount)} of stock. Both give you the full amount on day one.`
        : `${ng(a.amount)} for 90 days · ${esc(a.purpose)}`,
    body: stack(
      news(),
      nextCard({ label, big, text }),
      a.funded
        ? s.stats.overdue.count
          ? overdue(s.stats.overdue, '<h2>Payments you missed</h2>') +
            to('loan', 'See the full loan')
          : schedule()
        : `<div class="two">${
            one
              ? box(
                  'Three payments over 90 days',
                  compareTable(live) + to('loan', `How the ${charges}`),
                )
              : box(
                  'Where each lender stands',
                  pairs(
                    s.selected.map(k => pair(lender(k), tag(...standing(k)))),
                    pair('Active quotes', 0),
                  ),
                )
          }${
            e
              ? box(
                  'Will this order pay off?',
                  facts(
                    ['Sales you expect', ng(e.sales)],
                    ['Other costs', ng(e.costs)],
                    [
                      c.state === 'tie'
                        ? 'After either charge'
                        : one
                          ? `After ${one}’s charge`
                          : held
                            ? `After ${short(held[0])}’s charge, on hold`
                            : 'Before any lender’s charge',
                      result(p),
                      p < 0 ? 'bad' : '',
                    ],
                  ) +
                    (priced && early(priced, e) ? `<p class="small">${early(priced, e)}</p>` : '') +
                    (one && !a.chosen ? to('loan/figures', 'Change the assumptions') : ''),
                  'mint',
                )
              : ''
          }</div>`,
    ),
  }
}

// Shop
const blank = (title, sub, ...go) => ({ title, sub, body: open(...go) })
const saveShop = ({ name, market, reg }) =>
  app.act(
    { action: 'profile', name: words(name, 'name'), market: words(market, 'market'), reg },
    { note: 'Sample shop saved', go: 'order' },
  )
function profile() {
  const o = app.state.org || {}
  if (app.state.case)
    return blank(
      'Your sample shop',
      esc(o.name) + '. You cannot change the shop while an order is open.',
      'order',
      'Back to my order',
    )
  return {
    title: 'Choose a sample shop',
    sub: 'Every shop here is invented. Do not enter a real business.',
    body: (app.edition === 'demo' ? stack : wide)(
      box(
        'Pick a fictional shop',
        `<div class="own-shops">${businesses
          .map(
            (b, i) =>
              `<button type="button" class="role" data-act="ownShop:${i}" aria-pressed="${b.name === o.name}">` +
              `${ico('store', 22)}<span><b>${b.name}</b><small>${b.trade} · ${b.market}</small></span></button>`,
          )
          .join('')}</div>`,
      ),
      app.edition === 'demo'
        ? ''
        : box(
            'Or invent one',
            form(
              'ownShop',
              field('Shop name', 'name', o.name, { attrs: limit(55) }) +
                field('Market', 'market', o.market, { attrs: limit(45) }) +
                field('Sample code', 'reg', o.reg, {
                  hint: 'DEMO- and four numbers, such as DEMO-2048.',
                  attrs:
                    'pattern="DEMO-[0-9]{4}" data-missing="Use a fictional code such as DEMO-2048."',
                }),
              'Use this shop',
              { kind: 'light' },
            ),
          ),
    ),
  }
}

// Cash flow and the stress test
let shock = 10
// The payment tested against the ceiling: the accepted quote, the lowest live one, or a labelled example.
function tested() {
  const s = app.state
  const a = s.case
  const k = a?.chosen || choices(s).live[0]?.[0]
  return k
    ? [a.offers[k], short(k) + '’s first payment']
    : [
        terms(a?.amount || Math.max(minAmount, Math.min(200000000, assess(s.rows).max)), 900),
        'Example first payment at 9%',
      ]
}
const steps = c => [
  pair(`Sales after a ${c.shock}% fall`, ng(c.stressed)),
  pair('Costs plus existing debt', ng((c.outflow + c.debt) * 100)),
  pair('Free cash', ng(c.stress), c.stress < 0 ? 'bad' : ''),
  pair('Payment ceiling (two-thirds)', ng(c.cap)),
]
const figures = () => {
  const [t, name] = tested()
  return sums(steps(assess(app.state.rows, shock)), pair(name, ...exact(t.instalments[0].amount)))
}
const verdict = () => {
  const [{ day, gap }] = strain(app.state.rows, tested()[0], shock)
  return gap < 0
    ? tell(
        `${ng(-gap)} short on ${date(day)}`,
        '<br>The first payment is above the ceiling.',
        'bad',
      )
    : tell(ng(gap) + ' inside the ceiling', `<br>The first payment on ${date(day)} fits.`, 'good')
}
// Names the figure that matters most when no request fits, so the owner knows what to check.
function blocked() {
  const c = assess(app.state.rows)
  const need = minAmount * 0.545 + 1
  if (c.max >= minAmount) return ''
  const [what, size] =
    c.outflow >= c.debt ? ['Monthly costs', c.outflow] : ['Existing debt payments', c.debt]
  return tell(
    `Your limit is ${ng(c.max)}. The smallest request is ${ng(minAmount)}.`,
    c.stressed < need
      ? `Receipts matter most here. A typical month shows ${ng(c.inflow * 100)}. Check gross credits and the amounts left out.`
      : `${what} matter most here. They take ${ng(size * 100)} from ${ng(c.stressed)} of receipts after a 10% fall. You need about ${ng(
          Math.ceil((need - c.stress) / 100) * 100,
        )} more free cash a month.`,
    'bad',
  )
}
const out = [
  ['Transfers', 'Moved between your own accounts'],
  ['Duplicates', 'A receipt listed twice'],
  ['Reversals', 'A payment that was sent back'],
  ['Loan proceeds', 'Borrowed money, not sales'],
]
function cash() {
  const s = app.state
  const stop = blocked()
  const total = out.map((_, i) => s.rows.reduce((t, r) => t + r[i + 1], 0) * 100)
  return {
    title: 'Business cash flow',
    sub: 'Six months of invented figures. Nobody has checked them.',
    body: stack(
      stop,
      wide(
        stack(
          card(
            `<div class="between"><h2>Adjusted receipts by month</h2>${tag('Unverified', 'wait')}</div><div><p class="figure">${ng(
              assess(s.rows).inflow * 100,
            )}</p><p>Median adjusted receipts</p></div>${bars(s.rows)}`,
          ),
          box(
            'What we left out',
            table(
              'Receipts left out',
              ['Left out', 'Why', 'Six months'],
              out.map((r, i) => [...r, ng(total[i])]),
              {
                right: [2],
                foot: ['Total', 'Not counted as sales', ng(total.reduce((a, b) => a + b))],
              },
            ) + btn('ownMonths', 'See every month', { kind: 'light small' }),
            'own-why',
          ),
        ),
        stack(
          box(
            'What if sales fall?',
            `<div class="chips" role="group" aria-label="Fall in sales">${[10, 20]
              .map(x => chip('ownShock:' + x, x + '% fall', `aria-pressed="${x === shock}"`))
              .join('')}</div><div id="own-figures">${figures()}</div>` +
              `<div id="own-verdict" aria-live="polite">${verdict()}</div>` +
              `<p class="small">Only sales change in this test. Costs and existing debt stay the same.</p>`,
            'mint',
          ),
          box(
            'Is a figure wrong?',
            s.case
              ? `<p>The statement is fixed once you share an order.</p>${to('support', 'Ask about a figure')}`
              : `<p>You can ${
                  app.edition === 'demo' ? 'use another sample statement' : 'change the figures'
                } until you share an order.</p>${btn(
                  'ownEdit',
                  app.edition === 'demo' ? 'Choose another sample' : 'Edit the statement',
                  { kind: stop ? '' : 'light' },
                )}`,
          ),
        ),
      ),
    ),
  }
}
// The browser demo takes no figures or file from a visitor. It offers these supplied statements.
const fixtures = {
  slow: [
    () => csv(sample.map(([g, ...r]) => [g - 900000, ...r])),
    'A slower season is loaded. Save to use it.',
  ],
  tight: [
    () => csv(sample.map(r => [...r.slice(0, 5), 5100000, r[6]])),
    'These months leave nothing to repay with. Save to see what Valo says.',
  ],
  broken: [
    () => csv(sample).replace('Sep,', 'Oct,').replace('5700000', '5.7m'),
    'This copy has two mistakes. Press Save to see what Valo reports.',
  ],
}
const csv = rows => rows.map((r, i) => [months[i], ...r].join()).join('\n')
// Lists every problem at once and moves the reader to the list. An empty list hides it.
function problems(list) {
  const x = $('own-rows')
  x.hidden = !list.length
  $('f-csv').setAttribute('aria-invalid', String(!x.hidden))
  x.innerHTML = `<h3>${
    app.edition === 'demo'
      ? `Valo found ${list.length === 1 ? 'a mistake' : list.length + ' mistakes'}. Nothing was saved.`
      : `Fix ${list.length === 1 ? 'one row' : list.length + ' rows'} before saving`
  }</h3><ul>${list
    .map(e => `<li>${esc(`Row ${e.line} · ${e.month}: ${e.problem} ${e.fix}`)}</li>`)
    .join('')}</ul>${
    app.edition === 'demo'
      ? '<p>This sample is read-only here. Restore the sample or load another one to go on.</p>'
      : ''
  }`
  x.focus()
}

// Application
let last = null // Figures from an order the owner chose to change. Kept in this tab only.
function apply() {
  const s = app.state
  const c = assess(s.rows)
  const stop = blocked()
  if (s.case)
    return blank(
      'Your order is already open',
      'Withdraw it first if you want to change it.',
      'loan',
      'See my order',
    )
  if (!s.org)
    return blank(
      'Add a sample shop first',
      'An order needs a fictional shop.',
      'profile',
      'Add a sample shop',
    )
  if (stop)
    return {
      title: 'This statement cannot support a request',
      sub: 'This is a rule applied to sample figures. It is not a lender’s decision.',
      body: stack(
        stop,
        box(
          'How the limit was reached',
          sums(
            pair('Median adjusted receipts', ng(c.inflow * 100)),
            steps(c),
            pair('Your limit', ng(c.max), 'bad'),
          ) + open('cash', 'Check the statement'),
        ),
      ),
    }
  // A changed or returned order opens with the owner's own figures.
  const back = returned()?.file
  const o =
    (last?.reg === s.org.reg && last) ||
    (!!back && {
      ...noOrder,
      ...back,
      ...(back.reg === s.org.reg || back.shop === s.org.name ? {} : { purpose: '' }),
    })
  const sum = Math.min(o.amount || 200000000, c.max)
  const part = x => Math.floor((sum * x) / 100) * 100
  return {
    title: 'Start your stock order',
    sub: esc(s.org.name) + ' · Use invented figures only.',
    body: wide(
      card(
        form(
          'ownApply',
          money('Order value', 'amount', typed(sum), {
            hint: `From ${ng(minAmount)} to ${ng(c.max)}. You borrow this amount.`,
          }) +
            field(
              'What will you buy?',
              'purpose',
              o.purpose ||
                businesses.find(b => b.name === s.org.name)?.purpose ||
                'Restock goods for retail orders',
              { hint: 'Use invented details.', attrs: limit(120) },
            ) +
            orderFields(o || { sales: part(1.12), costs: part(0.04), saleDay: 45 }) +
            `<fieldset><legend>Who may see this order?</legend>${banks
              .map(k =>
                tick(users[k].name, k, { checked: !o || o.selected.includes(k), required: false }),
              )
              .join('')}</fieldset>` +
            tick(
              'Share my sample shop, statement and order with the lenders I ticked. Operations checks them first.',
              'consent',
            ),
          'Share this order',
        ),
      ),
      box(
        'What you can ask for',
        facts(
          ['Your limit', ng(c.max)],
          ['Smallest request', ng(minAmount)],
          ['Payment ceiling each month', ng(c.cap)],
        ) +
          (`<p class="small">This is an estimate from unverified figures. ` +
            `Lenders decide for themselves.</p>${to('cash', 'See how it works')}`),
        'mint',
      ),
    ),
  }
}

// Names every payment that falls before the sales arrive.
const early = (t, o) => {
  const x = t.instalments.filter(i => i.day < o.saleDay).map(i => shortDay(i.day))
  const n = x.length
  return n
    ? `Sales from this order arrive after the ${
        n > 2 ? x.slice(0, -1).join(', ') + ' and ' + x[2] : x.join(' and ')
      } payment${n > 1 ? 's' : ''}. You would need other money.`
    : ''
}
// Loan: quotes, acceptance, then the schedule. Returns a summary and a table for one set of figures.
// hold: every quote given is on hold. The result is still true for its terms, and nobody can accept it for now.
function outcome(o, live, hold = false) {
  if (!live.length) {
    const p = o.sales - app.state.case.amount - o.costs
    return [tell(result(p), 'before any lender’s charge.', p < 0 ? 'bad' : ''), '']
  }
  const e = live.map(x => profit(x[1], o))
  const cover = live.map(x => timing(x[1], o))
  const n = early(live[0][1], o)
  const wait =
    hold &&
    (live[1]
      ? 'Both quotes are on hold, so you cannot accept either for now.'
      : 'This quote is on hold, so you cannot accept it for now.')
  return [
    tell(
      heads(live)
        .map((k, i) => `${k}: ${result(e[i].profit)}.`)
        .join(' '),
      [n, wait]
        .filter(Boolean)
        .map(x => '<br>' + x)
        .join(''),
      n || e.some(x => x.profit < 0) ? 'bad' : hold ? '' : 'good',
    ),
    table(
      'What this order earns with each quote',
      ['Figure', ...heads(live)],
      [
        ['Profit or loss', ...e.map(x => `<b class="${tone(x.profit)}">${result(x.profit)}</b>`)],
        ['Break-even sales', ...e.map(x => ng(x.breakEven))],
        ['Mark-up to break even', ...e.map(x => pct(x.markup, 1))],
        ...cover[0].map((i, n) => [
          'Payment on ' + shortDay(i.day),
          ...cover.map(l =>
            l[n].covered
              ? 'Covered by sales'
              : i.day < o.saleDay
                ? 'Before sales arrive'
                : ng(l[n].short) + ' short',
          ),
        ]),
      ],
    ),
  ]
}
// One card for each lender. Neither card uses the primary style while two quotes are open.
function quote(k, c) {
  const a = app.state.case
  const t = a.offers[k]
  const mark = standing(k)
  const off = mark[0] === 'On hold'
  const p = t && profit(t)?.profit
  const name = short(k)
  return card(
    `<div class="between">${lender(k)}${c.lowest === k ? tag('Lower total') : tag(...mark)}</div>` +
      (a.declines[k]
        ? say(name + '’s reason:', esc(a.declines[k]))
        : t
          ? (off
              ? notice(
                  'Operations paused this lender. You cannot accept this quote for now.',
                  'bad',
                )
              : '') +
            revised(k, t) +
            fullTerms(t) +
            say(name + '’s note:', esc(t.reason)) +
            // The result stays beside the total and the dates, also for a quote that is on hold.
            (a.order ? say('On your figures:', result(p), tone(p)) : '') +
            (off
              ? ''
              : btn('ownReview:' + k, `Review ${name}’s offer`, {
                  kind: c.live[1] ? 'light' : '',
                  icon: 'arrow',
                }))
          : a.requests[k]
            ? say(name + ' asks:', esc(a.requests[k])) +
              form(
                'ownReply:' + k,
                area('Your answer to ' + name, 'text-' + k, '', {
                  rows: 3,
                  hint: 'Up to 120 characters. Use invented details.',
                  attrs: limit(120),
                }),
                'Send the answer',
              )
            : `<p>${name} ${
                off
                  ? 'is paused, so it cannot reply for now.'
                  : 'has your file. It can reply with a quote, a question or a decline.'
              }</p>`),
  )
}
const leave = btn('ownSure:order', 'Withdraw the order', { kind: 'danger' })
function loan() {
  const s = app.state
  const a = s.case
  const n = app.next
  const c = choices(s)
  const k = a?.chosen
  if (!a) return blank('My loan', 'You have no open order. Quotes will appear here.', n.go, n.label)
  if (k) {
    const taken = box('Terms you accepted', fullTerms(a.offers[k]) + flat([[k, a.offers[k]]]))
    return a.funded
      ? {
          title: 'Your loan with ' + short(k),
          sub: esc(a.purpose),
          body: stack(
            past(),
            schedule(),
            open('payments', s.stats.outstanding ? 'Preview a payment' : 'See the receipts'),
            taken,
          ),
        }
      : {
          title: `You accepted ${short(k)}’s offer`,
          sub:
            (s.unavailable.includes(k)
              ? `The release is on hold while ${short(k)} is paused. Operations can restore access.`
              : `${users[k].name} must release the sample funds before the loan starts.`) +
            ' You owe nothing yet.',
          body: wide(
            taken,
            box(
              'Changed your mind?',
              `<p>You can cancel at no cost until ${short(k)} releases the funds.</p>${btn(
                'ownSure:cancel',
                'Cancel my acceptance',
                { kind: 'danger' },
              )}`,
              'mint',
            ),
          ),
        }
  }
  if (a.status !== 'Review')
    return {
      title: n.title,
      sub: n.text,
      body: box(
        'What you shared',
        pairs(
          pair('Order value', ng(a.amount)),
          pair('For', esc(a.purpose)),
          pair('Lenders', s.selected.map(short).join(' and ')),
        ) + leave,
      ),
    }
  const live = c.live
  const [x, y] = heads(live)
  const o = a.order || noOrder
  const shown = quoted(c)
  const [title, sub] = c.lowest
    ? [
        'Compare both quotes',
        `${x}’s total is ${ng(c.saving)} lower than ${y}’s. That is a price difference, not advice to borrow.`,
      ]
    : y
      ? ['Both quotes cost the same in total', 'Read the lenders’ notes before you decide.']
      : x
        ? [
            'One quote is available',
            s.selected
              .filter(k => short(k) !== x)
              .map(k => `${short(k)}: ${standing(k)[0].toLowerCase()}. `) +
              'Read this quote on its own terms.',
          ]
        : [n.title, n.text]
  // The owner's own figures, with the result beside them as they type.
  const testCard = () => {
    const focus = app.route.arg === 'figures' ? ' data-focus="show"' : ''
    const fields = form(
      'ownEstimate',
      `<div class="stack" data-input="ownEstimate">${orderFields(o)}</div>` +
        `<p class="small">Saving tells the lenders your figures changed. Their quotes stay the same.</p>`,
      'Save these figures',
      { kind: 'light' },
    )
    const parts = a.order
      ? outcome(o, shown.quotes, shown.hold)
      : [tell('Enter the sales you expect.', 'The result appears here as you type.'), '']
    const slot = (h, i) => `<div id="own-out${i}" ${i ? '' : 'aria-live="polite"'}>${h}</div>`
    return card(
      `<h2 id="own-figures"${focus}>Test other figures</h2>` +
        `<p>The stock costs ${ng(a.amount)}. Change your figures to test it.</p>` +
        `<div class="own-even">${fields}<div>${parts.map(slot).join('')}</div></div>` +
        (shown.quotes.length ? flat(shown.quotes) : ''),
    )
  }
  return {
    title,
    sub,
    body: stack(
      c.state === 'declined' ? '' : answer(shown.quotes, shown.hold),
      `<div class="even own-quotes">${[...new Set([...live.map(o => o[0]), ...s.selected])].map(k => quote(k, c)).join('')}</div>`,
      c.state === 'declined'
        ? box(
            'What you can do now',
            `<p>Check the figures you shared against the reasons.</p><div class="row">${btn(
              'ownSure:apply',
              'Change the order',
            )}${leave}${to('cash', 'Check the statement')}</div>`,
          )
        : testCard() + `<div>${leave}</div>`,
    ),
  }
}

// Payments. The reference starts empty, so a second press on the redrawn form cannot record a second payment.
// Returns the split table and one sentence for the amount typed.
function split(value) {
  const m = app.state.stats
  const k = kobo(value)
  if (!(k > 0)) return ['', 'Enter an amount to see how it splits.']
  if (k > m.outstanding)
    return ['', `<b class="loss">You owe ${ng(m.outstanding)}. Enter that amount or less.</b>`]
  const s = allocate(m.plan, k)
  return [
    table(
      'How this payment splits',
      ['Payment due', 'Interest', 'Principal', 'Left to pay'],
      s.rows.map(r => [date(r.day), ...exact(r.interest, r.principal, r.open)]),
      { show: true },
    ),
    `${ng(s.interest)} interest and ${ng(s.principal)} principal. ${
      s.left ? `You will still owe <b>${ng(s.left)}</b>.` : '<b>This pays the loan in full.</b>'
    }`,
  ]
}
function payments() {
  const s = app.state
  const a = s.case
  const m = s.stats
  const o = m.overdue
  const n = o.count
  if (!a?.funded)
    return blank(
      'Payments',
      'Payments appear here after a lender releases the sample funds.',
      'order',
      'Back to my order',
    )
  const p = m.plan.find(p => p.open)
  const got = a.receipts || []
  const bank = users[a.chosen].name
  const receipts = got.length
    ? sheet(
        'Receipts',
        ['Reference', 'Received', 'Amount', 'Interest', 'Principal'],
        got.map(r => [written(r.ref), date(r.day), ...exact(r.amount, r.interest, r.principal)]),
        '',
        'five',
      )
    : ''
  if (!p)
    return {
      title: app.next.title,
      sub: `You repaid ${ng(m.paid)} to ${bank}.`,
      body: stack(tell('Settled.', 'The balance is ₦0. Nothing more is due.', 'good'), receipts),
    }
  const [rows, words] = split(typed(p.open))
  return {
    title: n ? app.next.title : 'Payments',
    sub: `${bank} · Today is ${date(s.day)}. ${n ? 'The oldest payment is settled first.' : 'Nothing is overdue.'}`,
    body: stack(
      past(),
      m.disputes
        ? tell(
            'You have an open payment query.',
            'The balance stays the same until Operations matches the payment. <a href="#/app/support">See the query</a>',
          )
        : '',
      n
        ? overdue(
            o,
            `<p class="figure own-total">${ico('warn', 28)}<span>${ng(o.total)} overdue</span></p>`,
          )
        : row(
            [p.day === s.day ? 'Due today' : 'Next payment, ' + date(p.day), ng(p.open)],
            ['Interest', ng(p.openInterest)],
            ['Principal', ng(p.openPrincipal)],
            ['Still owed in total', ng(m.outstanding)],
          ),
      box(
        'Preview a payment',
        form(
          'ownPay',
          `<div class="own-even"><div class="stack"><div>${money(
            'Amount',
            'amount',
            typed(p.open),
            {
              attrs: 'data-input="ownPay"',
              hint: 'It covers interest first, then principal, on the oldest unpaid payment.',
            },
          )}<div class="chips">${chip(
            'ownAmount:' + p.open,
            n ? 'Oldest payment' : 'Next payment',
          )}${n > 1 ? chip('ownAmount:' + o.total, 'Everything overdue') : ''}${
            m.outstanding > Math.max(p.open, o.total)
              ? chip('ownAmount:' + m.outstanding, 'Everything you owe')
              : ''
          }</div></div>${field('Receipt reference', 'ref', '', {
            hint: `Use an invented reference, such as REC-00${got.length + 1}. Each one works once.`,
            attrs: limit(45),
          })}</div><div><div id="own-split">${rows}</div><p id="own-left" aria-live="polite">${words}</p></div></div>`,
          'Record sample payment',
        ),
      ),
      receipts,
    ),
  }
}

// Support
const kinds = {
  payment: 'Payment query',
  decision: 'Decision query',
  other: 'General query',
  return: 'Order returned',
}
const outcomes = {
  matched: 'Your payment was found. Your balance already includes it.',
  unmatched: 'Your payment was not matched as you reported it. The reply explains why.',
  answered: 'Operations answered your question.',
  returned: 'Operations returned your order.',
}
function ticket(t, i) {
  const done = t.status === 'Resolved'
  const mine = t.kind !== 'return'
  const slow = t.due < app.state.day
  // Oldest first. Once a reopened query has its new reply, that reply is the later of the two.
  const said = [
    !done && t.answer ? say('Reply from Operations:', esc(t.answer)) : '',
    t.again ? say('Why you reopened it:', esc(t.again)) : '',
  ]
  if (t.status === 'Answered') said.reverse()
  return card(`<div class="between"><h2>${ticketNo(t)} · ${kinds[t.kind]}</h2>${tag(
    t.status,
    /pen/.test(t.status) ? 'wait' : '',
  )}</div>${
    done
      ? tell(outcomes[t.outcome], '<br>' + esc(t.answer), /un|ret/.test(t.outcome) ? '' : 'good')
      : ''
  }${mine ? say('You asked:', esc(t.q)) : ''}${said.join('')}
  ${pairs(
    t.receipt && pair('Receipt', esc(t.receipt.ref) + ' · ' + ng(t.receipt.amount)),
    mine && pair('Case handler', t.owner || 'Not assigned yet'),
    pair('Opened', date(t.day)),
    !/Answered|Resolved/.test(t.status) &&
      pair('Reply due', date(t.due) + (slow ? ' · late' : ''), slow ? 'bad' : ''),
  )}
  ${details(
    'Case history',
    `<ol class="own-log">${t.log.map(x => `<li><span>${date(x.day)}</span> ${named(esc(x.event))}</li>`).join('')}</ol>`,
  )}${done && mine ? btn('ownReopen:' + i, 'Reopen this query', { kind: 'light' }) : ''}`)
}
function support() {
  const s = app.state
  const p = s.stats.plan.find(p => p.no === Number(app.route.arg))
  const kind = s.case?.funded ? 'payment' : s.case ? 'decision' : 'other'
  const list = s.tickets.length ? stack(...s.tickets.map(ticket).reverse()) : ''
  const ask = box(
    p ? `Query the ${shortDay(p.day)} payment` : 'Ask Operations',
    form(
      'ownTicket',
      select(
        'What is it about?',
        'kind',
        [
          ['payment', 'A payment'],
          ['decision', 'A decision'],
          ['other', 'Something else'],
        ],
        kind,
        { attrs: 'data-input="ownKind"' },
      ) +
        `<fieldset id="own-receipt" ${kind === 'payment' ? '' : 'hidden disabled'}>${field(
          'Receipt reference',
          'ref',
          '',
          { hint: 'Use an invented reference, such as REF-2407.', attrs: limit(45) },
        )}${money('Amount you paid', 'amount', p ? typed(p.amount) : '')}</fieldset>` +
        area(
          'What happened?',
          'text',
          p ? `I paid the amount due on ${date(p.day)}, but it still shows as unpaid.` : '',
          { hint: 'Up to 240 characters. Use invented details.', attrs: limit(240) },
        ),
      'Send the query',
    ),
  )
  return {
    title: 'Get support',
    sub: 'Ask about a payment, a decision or anything else in this example.',
    body: wide(...(p || !list ? [ask, list] : [list, ask])),
  }
}

const preview = value => {
  const x = split(value)
  set('split', x[0])
  set('left', x[1])
}
// Questions the owner answers before anything is cancelled.
const sure = {
  apply: [
    'Change the order?',
    'This closes the declined order. You can then edit the figures and share it again.',
    'Close it and edit',
  ],
  order: [
    'Withdraw the order?',
    'Lenders stop seeing your file and every quote is removed.',
    'Withdraw the order',
  ],
  cancel: [
    'Cancel your acceptance?',
    'No sample funds have moved, so there is nothing to repay. Open quotes become available again.',
    'Cancel my acceptance',
  ],
}
app.use({
  leave(all) {
    if (all) {
      last = null
      shock = 10
    }
  },
  pages: { sme: { order, cash, apply, loan, payments, support, profile } },
  actions: {
    ownShop: i => saveShop(businesses[i]),
    // Brings the form for the owner's figures into view. The page is not redrawn, so figures typed there stay.
    ownFigures() {
      const h = $('own-figures')
      h.tabIndex = -1
      h.scrollIntoView()
      h.focus({ preventScroll: true })
    },
    ownShock(x, el) {
      shock = Number(x)
      for (const b of el.parentNode.children) b.setAttribute('aria-pressed', b === el)
      set('figures', figures())
      set('verdict', verdict())
    },
    ownMonths() {
      const { rows } = app.state
      const c = assess(rows)
      const n = v => v.toLocaleString('en-GB')
      app.popup(
        'Every month',
        stack(
          table(
            'Amounts in naira',
            ['Month', 'Gross credits', ...out.map(r => r[0]), 'Adjusted receipts'],
            rows.map((r, i) => [months[i], ...r.slice(0, 5).map(n), n(c.sales[i])]),
            { show: true },
          ),
          `<p class="small">The test uses the median month for costs, ${ng(c.outflow * 100)}, ` +
            `and the highest month for debt, ${ng(c.debt * 100)}.</p>`,
        ),
        { wide: true },
      )
    },
    ownEdit: () =>
      app.popup(
        app.edition === 'demo' ? 'Choose a sample statement' : 'Edit the statement',
        stack(
          `<p>These figures are invented and unverified. ${
            app.edition === 'demo'
              ? 'The demo does not take your own.'
              : 'Do not paste a real statement.'
          }</p>`,
          form(
            'ownStatement',
            `<div id="own-rows" class="error" tabindex="-1" role="group" aria-label="Rows to fix" hidden></div>${area(
              'Six months, July to December',
              'csv',
              csv(app.state.rows),
              {
                rows: 8,
                attrs: app.edition === 'demo' ? 'readonly' : '',
                hint: 'Month, gross credits, transfers, duplicates, reversals, loan proceeds, expenses, debt. Whole naira.',
              },
            )}${
              app.edition === 'demo'
                ? `<div class="row">${btn('ownFixture:slow', 'Load a slower season', {
                    kind: 'light small',
                  })}${btn('ownFixture:tight', 'Load months with nothing left', {
                    kind: 'light small',
                  })}${btn('ownFixture:broken', 'Load one with mistakes', {
                    kind: 'light small',
                  })}</div><p id="own-file" role="status"></p>`
                : '<div class="field"><label for="f-file">Or open a sample .csv file, up to 4 KB</label>' +
                  '<input id="f-file" type="file" accept=".csv" data-input="ownFile">' +
                  '<p id="own-file" role="status"></p></div>'
            }`,
            'Save the statement',
            { extra: btn('ownSample', 'Restore the sample', { kind: 'light' }) },
          ),
        ),
        { wide: true },
      ),
    ownFixture(k) {
      $('f-csv').value = fixtures[k][0]()
      problems([])
      set('file', fixtures[k][1])
    },
    ownSample() {
      $('f-csv').value = csv(sample)
      problems([])
      set('file', 'The sample is back. Save to use it.')
    },
    ownAmount(k) {
      preview(($('f-amount').value = typed(Number(k))))
    },
    ownReview(k) {
      const {
        offers: { [k]: t },
        order: o,
      } = app.state.case
      const e = profit(t)
      const name = short(k)
      const lost = e?.profit < 0
      app.popup(
        `Review ${name}’s offer`,
        stack(
          revised(k, t),
          fullTerms(t),
          `<p class="small">Version ${t.edition}, reference ${name}-${t.revision}, sent ${date(t.day)}.</p>`,
          lost
            ? tell(
                `This order loses ${ng(-e.profit)} on your figures.`,
                `You expect ${ng(e.sales)} of sales and need ${ng(e.breakEven)} to break even.`,
                'bad',
              )
            : '',
          o && early(t, o) ? notice(early(t, o)) : '',
          form(
            `ownAccept:${k}:${t.revision}`,
            tick(
              `I have read the total, the charge and the three dates${lost ? ', and I understand the expected loss' : ''}.`,
            ),
            `Accept ${name}’s offer`,
          ),
        ),
      )
    },
    ownSure(k) {
      const [title, text, label] = sure[k]
      app.popup(
        title,
        stack(
          `<p>${text}</p>`,
          form('ownSure:' + k, '', label, {
            kind: 'danger',
            extra: btn('close', 'Keep it', { kind: 'light' }),
          }),
        ),
      )
    },
    ownReopen: i =>
      app.popup(
        'Reopen this query',
        form(
          'ownReopen:' + i,
          area('Why is this not settled?', 'why', '', {
            hint: 'Up to 240 characters. Use invented details.',
            attrs: limit(240),
          }),
          'Reopen this query',
        ),
      ),
  },
  forms: {
    ownShop: saveShop,
    ownStatement(d) {
      const { rows, errors } = readStatement(d.csv)
      return rows
        ? app.act({ action: 'statement', rows }, { note: 'Statement saved' })
        : problems(errors)
    },
    async ownApply(d) {
      const { max } = assess(app.state.rows)
      const sum = amount(d, 'amount')
      const selected = banks.filter(k => d[k])
      if (sum < minAmount || sum > max || sum % 100)
        wrong(`Enter whole naira from ${ng(minAmount)} to ${ng(max)}.`, 'amount')
      if (!selected.length) wrong('Tick at least one lender.', 'grove')
      await app.act(
        {
          action: 'apply',
          amount: sum,
          purpose: words(d.purpose, 'purpose'),
          ...estimate(d),
          selected,
          consent: !!d.consent,
        },
        { note: 'Order shared with Operations', go: 'order' },
      )
      last = null
    },
    ownEstimate(d) {
      const x = estimate(d)
      const old = app.state.case.order
      return old && Object.keys(x).every(k => x[k] === old[k])
        ? app.say('These figures are already saved')
        : app.act({ action: 'estimate', ...x }, { note: 'Your figures are saved' })
    },
    ownReply: (d, bank) =>
      app.act(
        { action: 'reply', bank, text: words(d['text-' + bank], 'text-' + bank) },
        { note: 'Answer sent to ' + short(bank) },
      ),
    ownAccept(d, arg) {
      const [bank, revision] = arg.split(':')
      return app.act(
        { action: 'accept', bank, revision: Number(revision), confirm: !!d.confirm },
        { note: short(bank) + '’s offer accepted', go: 'loan' },
      )
    },
    ownSure(_, k) {
      const { org, case: a, selected } = app.state
      if (k === 'cancel')
        return app.act({ action: k }, { note: 'Acceptance cancelled', go: 'loan' })
      last =
        k === 'apply'
          ? { ...noOrder, ...a.order, reg: org.reg, amount: a.amount, purpose: a.purpose, selected }
          : null
      return app.act({ action: 'withdraw' }, { note: 'Order withdrawn', go: k })
    },
    async ownPay(d) {
      const k = amount(d, 'amount')
      const owed = app.state.stats.outstanding
      const ref = words(d.ref, 'ref')
      const same = receiptFor(app.state.case.receipts, ref)
      if (same)
        wrong(`This receipt is already recorded: ${ng(same.amount)} on ${date(same.day)}.`, 'ref')
      if (!k || k > owed)
        wrong(
          k ? `You owe ${ng(owed)}. Enter that amount or less.` : 'Enter an amount above ₦0.',
          'amount',
        )
      try {
        await app.act(
          { action: 'payment', amount: k, ref },
          { note: `Sample payment of ${ng(k)} recorded` },
        )
      } catch (e) {
        if (/already been applied/.test(e.message)) e.field = 'ref'
        throw e
      }
    },
    ownTicket(d) {
      const paid = d.kind === 'payment' && { ref: words(d.ref, 'ref'), amount: amount(d, 'amount') }
      if (paid && !(paid.amount > 0 && paid.amount <= 1000000000))
        wrong('Enter an amount from ₦0.01 to ₦10,000,000.', 'amount')
      return app.act(
        { action: 'ticket', kind: d.kind, text: words(d.text, 'text'), ...paid },
        { note: 'Your query is open', go: 'support' },
      )
    },
    ownReopen: (d, i) =>
      app.act(
        { action: 'reopen', id: Number(i), text: words(d.why, 'why') },
        { note: 'Query reopened' },
      ),
  },
  inputs: {
    ownEstimate(el) {
      let x
      try {
        const { quotes, hold } = quoted()
        x = outcome(estimate(Object.fromEntries(new FormData(el.closest('form')))), quotes, hold)
      } catch (e) {
        x = [notice(e.message), '']
      }
      set('out0', x[0])
      set('out1', x[1])
    },
    ownPay: el => preview(el.value),
    ownKind(el) {
      const x = $('own-receipt')
      x.hidden = x.disabled = el.value !== 'payment'
    },
    async ownFile(el, ev) {
      const f = el.files[0]
      if (ev.type !== 'change' || !f) return
      if (!/\.csv$/i.test(f.name) || f.size > 4096) {
        el.value = ''
        return set('file', '<b class="loss">Choose a .csv file up to 4 KB.</b>')
      }
      $('f-csv').value = (await f.text()).trimEnd()
      problems([])
      set('file', 'File opened. Check the rows, then save.')
    },
  },
  help: {
    'sme.order': '<p>This page shows where your order stands and the one thing to do next.</p>',
    'sme.profile':
      '<p>Every shop here is invented. You cannot change it while an order is open.</p>',
    'sme.apply':
      '<p>The limit comes from the sample statement. You choose which lenders may see the order.</p>',
    'sme.cash':
      '<p>Adjusted receipts leave out money that is not sales. The test then cuts sales by 10% or 20%. ' +
      'A payment should fit inside two-thirds of the free cash.</p>',
    'sme.loan':
      '<p>Read the total, the dates and your own profit together. You accept nothing until you open one offer and tick the box.</p>',
    'sme.payments':
      '<p>Each missed payment has its own row. Check the split, then record a payment with an invented reference.</p>',
    'sme.support':
      '<p>Each query gets a ticket number, a reply date and a case handler. You can reopen it if the answer does not settle it.</p>',
  },
})
