// The landing page. landing() is a pure string, so bundle.mjs can write it into the file.
import {
  users,
  economics,
  assess,
  summary,
  seed,
  project,
  sample,
  months,
  minAmount,
} from '../engine.mjs'
import { next } from './guide.mjs'
import { app } from './app.mjs'
import {
  ico,
  logo,
  btn,
  goto,
  link,
  act,
  eyebrow,
  simulation,
  picture,
  ng,
  kobo,
  pct,
  date,
  card,
  pair,
  pairs,
  money,
  select,
  bars,
  table,
  details,
  notice,
} from './kit.mjs'
const loans = { cedar: 900, grove: 1050 }
const start = { amount: 200000000, sales: 224000000, costs: 8000000 }
const fields = Object.keys(start)
/** @type {(id: string) => any} */
const by = id => document.getElementById(id)
// What the visitor typed. Never saved.
const entry = { amount: '2,000,000', loan: 'cedar', sales: '2,240,000', costs: '80,000' }
let timer
// Kobo, or null when the entry cannot be used.
function read(name) {
  const text = entry[name].replace(/[₦,\s]/g, '')
  const k = kobo(text)
  return /^\d+(\.\d\d?)?$/.test(text) &&
    (name === 'amount' ? k % 100 === 0 && k >= minAmount && k <= 1e9 : k <= 1e11)
    ? k
    : null
}
// A figure that cannot be worked out becomes a dash.
function figures() {
  /** @type {any} */
  const v = {}
  const bad = {}
  for (const n of fields) {
    v[n] = read(n) ?? start[n]
    if (read(n) === null)
      bad[n] =
        n === 'amount'
          ? `Enter whole naira from ${ng(minAmount)} to ${ng(1e9)}.`
          : `Enter an amount from ₦0 to ${ng(1e11)}.`
  }
  const e = economics({ ...v, bps: loans[entry.loan] })
  const p = e.profit
  const ok = !Object.keys(bad).length
  const f = {
    bad,
    e,
    other: 'Compare with ' + (entry.loan === 'cedar' ? 'Grove' : 'Cedar'),
    total: ng(e.total),
    charge: ng(e.charge),
    annual: pct(e.annual),
    receive: `You receive ${ng(e.amount)}. Borrower fees are ₦0.`,
    profit: ng(p),
    tone: ok && p < 0 ? 'loss' : '',
    say: `This order ${
      p ? `makes a ${p < 0 ? 'loss' : 'profit'} of ${ng(Math.abs(p))}` : 'breaks even'
    }. Break-even sales are ${ng(e.breakEven)}.`,
  }
  e.instalments.forEach((i, n) => {
    f['p' + n] = ng(i.amount)
  })
  const hide = (keys, text) => {
    for (const k of keys) f[k] = '–'
    f[text] = 'Correct the marked amount to see this.'
  }
  if (!ok) hide(['profit'], 'say')
  if (bad.amount) hide(['total', 'charge', 'annual', 'p0', 'p1', 'p2'], 'receive')
  return f
}
function calculator() {
  const f = figures()
  const out = k => `<span data-out="${k}">${f[k]}</span>`
  const live = 'data-input="landcalc"'
  const input = (label, name) =>
    `<div>${money(label, name, entry[name], {
      attrs: live + ` aria-describedby="land-${name}" maxlength=20`,
    })}<p class="wrong" id="land-${name}" hidden></p></div>`
  return (
    `<div class="even land-calc"><form class="card stack" autocomplete="off" aria-label="Order and loan figures">
    ${input('Order value', 'amount')}${select(
      '90-day loan option',
      'loan',
      Object.keys(loans).map(k => [k, `${users[k].name} · ${loans[k] / 100}% flat`]),
      entry.loan,
      { attrs: live },
    )}
    <div class="pairform">${input('Expected sales', 'sales')}${input('Other costs', 'costs')}</div>
    <div class="land-profit"><h3>Expected profit after financing</h3>` +
    `<p class="figure ${f.tone}">${out('profit')}</p><p>${out('say')}</p></div></form>
  <section class="card pine dark" aria-label="Sample loan">${eyebrow('Total repayment')}` +
    `<p class="figure">${out('total')}</p><p>${out('receive')}</p>
    ${pairs(
      pair('90-day charge', out('charge')),
      pair('Effective annual cost', out('annual')),
      [0, 1, 2].map(n => pair(date(30 * n + 30), out('p' + n))),
    )}
    <div class="row"><button type="button" class="btn leaf" data-act="landswap">${out('other')}${ico('arrow', 17)}</button>${act(
      'landmethod',
      'How it’s calculated',
      'out',
    )}</div></section></div>
  <p class="small">Example only. No credit decision. ` +
    `Both sample loans start on ${date(0)} and are repaid in three payments, 30 days apart.</p>
  <p class="sr" role="status" id="land-live"></p><noscript><p>The calculator needs JavaScript. These are the sample figures.</p></noscript>`
  )
}
function refresh(tell) {
  const f = figures()
  /** @type {NodeListOf<HTMLElement>} */
  const outputs = document.querySelectorAll('[data-out]')
  for (const x of outputs) x.textContent = f[x.dataset.out]
  document.querySelector('.land-profit .figure').className = 'figure ' + f.tone
  for (const n of fields) {
    const p = by('land-' + n)
    p.textContent = f.bad[n] || ''
    p.hidden = !f.bad[n]
    by('f-' + n).setAttribute('aria-invalid', String(!p.hidden))
  }
  clearTimeout(timer)
  // Announce after a pause, not at each key.
  if (tell)
    timer = setTimeout(() => {
      const p = by('land-live')
      if (p)
        p.textContent =
          Object.values(f.bad)[0] ||
          `${users[entry.loan].name}. ${f.receive} Total repayment ${f.total}. ${f.say}`
    }, 700)
  return f
}
function method() {
  const { e: x, bad } = figures()
  const hint = Object.keys(bad).length
    ? notice('These are the sample figures. Correct the marked amount to see your own.')
    : ''
  const charge =
    `<b>The 90-day charge is flat.</b> ${x.bps / 100}% of the ${ng(x.amount)} you borrow is ` +
    `${ng(x.charge)}. It does not fall as you repay.`
  const yearly =
    `<b>The effective annual cost is a yearly rate.</b> You start repaying after 30 days, ` +
    `so you never hold the full loan for 90 days. Compounded over a year, that is ${pct(x.annual)}. ` +
    `Use it to compare loans of different lengths. ` +
    `It is not what you pay here, and not an official APR.`
  const profit =
    `<b>Profit after financing</b> is expected sales less the order value, ` +
    `other costs and the charge: ${ng(x.sales)} − ${ng(x.amount)} − ${ng(x.costs)} − ${ng(x.charge)} ` +
    `= <span class="whole">${ng(x.profit)}</span>.`
  const assumes = [
    `The loan covers the whole order and arrives in full on ${date(0)}.`,
    `There are no late charges and no discount for paying early.`,
    `Sales are your own estimate, before tax. ` +
      `If the stock sells after ${date(30)}, the first payment must come from other cash.`,
  ]
  app.popup(
    'How it’s calculated',
    `<div class="stack">${hint}<p>${charge}</p>
  <p>${yearly}</p>
  <p>${profit}</p>
  <h3>This example assumes</h3><ul>${assumes.map(a => `<li>${a}</li>`).join('')}</ul></div>`,
    { wide: true },
  )
}
const receipts = assess(sample)
// Previews only. They grant no access.
const views = () => {
  const c = economics({ ...start, bps: 900 })
  const g = economics({ ...start, bps: 1050 })
  const late = summary(seed('late'))
  const q = seed('dispute').tickets[0]
  return [
    [
      'Owner',
      0,
      'Compare the offers',
      c.total,
      `Cedar costs ${ng(g.total - c.total)} less than Grove. The order still loses ${ng(-c.profit)} on these figures.`,
      ['Grove total', ng(g.total)],
      ['First Cedar payment', ng(c.instalments[0].amount)],
      ['First due date', date(30)],
    ],
    [
      'Lender',
      0,
      'Check the evidence',
      c.amount,
      'Read the sample statement and the order costs before you set terms.',
      ['Statement', 'Unverified'],
      ['Monthly ceiling', ng(receipts.cap)],
      ['Owner’s consent', 'Given for this order'],
    ],
    [
      'Treasury',
      151,
      late.lateDays + ' days overdue',
      late.overdue.principal,
      'This principal is overdue. No default has been recorded.',
      ['Total overdue', ng(late.overdue.total)],
      ['Collected interest', ng(late.earned)],
      ['Principal written off', ng(late.loss)],
    ],
    [
      'Operations',
      151,
      'Match a payment',
      q.receipt.amount,
      'The owner reported a missing payment. The overdue balance stays the same until it is matched.',
      ['Receipt reference', q.receipt.ref],
      ['Case status', q.status],
      ['Reply due', date(q.due)],
    ],
  ]
}
const steps = (cls, ...list) =>
  `<ol class="${cls}">${list.map((t, i) => `<li><span aria-hidden="true">0${i + 1}</span>${t}</li>`).join('')}</ol>`
export const answers = rows =>
  `<dl class="land-faqs">${rows.map(([q, a]) => `<div><dt>${q}</dt><dd>${a}</dd></div>`).join('')}</dl>`
const nav = [
  ['how', 'How it works'],
  ['costs', 'Check costs'],
  ['lenders', 'For lenders'],
  ['faqs', 'FAQs'],
]
  .map(([k, l]) => `<a href="#${k}">${l}</a>`)
  .join('')
const login = '<a href="#/login">Demo login</a>'
const home = `<a class="home" href="#/" aria-label="Valo home">${logo()}</a>`
export const shell = main =>
  `<div class="land"><header class="land-in"><div class="land-top">${home}<nav aria-label="Main">${nav}</nav>${login}${btn(
    'try',
    'Try the demo',
    { icon: 'arrow' },
  )}<button type="button" class="icon" data-act="landmenu" aria-label="Open menu" ` +
  `aria-haspopup="dialog">${ico('menu', 26)}</button></div></header>
<main id="workspace">${main}</main>
<footer class="land-foot"><div class="land-in">${home}<nav aria-label="About this demo">` +
  `<a href="#/limits">Demo limits</a><a href="#/data">Local data</a>` +
  `<a href="#/accessibility">Accessibility</a><a href="#/clear">Clear demo</a>` +
  `<a href="https://github.com/obeidpeter/valo-sme-lending" target="_blank" ` +
  `rel="noopener">Source${ico('out', 15)}<span class="sr"> on GitHub, opens in a new tab</span>` +
  `</a>${act('try', 'Try the demo')}</nav></div></footer></div>`
export const landing = () => {
  const all = views()
  return shell(
    `<div class="land-in">
<section class="even land-hero"><div><div class="row"><p class="pill">${simulation}</p>${eyebrow('Inventory finance', 'Nigeria')}</div>
  <h1>Will the next stock order <em>pay off?</em></h1>
  <p class="land-lead">Compare two sample loans. See what you’ll repay in naira and how much profit your stock could leave you.</p>
  <div class="land-do">${btn('try', 'Try the demo', { icon: 'arrow' })}${goto('#costs', 'Check costs', { kind: 'light' })}</div>
  <p class="land-note"><span>Simulation only. No real loans or personal details.</span>` +
      `<span>Demo only. No real loans or sign-up needed.</span></p></div>
<div class="land-photo">${picture(
        'hero',
        'width="900" height="900" fetchpriority="high" decoding="async" alt="Illustrative picture of a ' +
          'woman checking her phone beside shelves of stock. Behind her, two people carry boxes."',
      )}
  <div class="card pine">${eyebrow('Sample order')}<p class="figure">${ng(start.amount)}</p>` +
      `<p>Two offers to compare</p></div></div></section>
${steps('land-strip', 'Choose a sample order', 'Compare the total cost', 'Check your profit')}
<section id="costs" class="stack land-part">${eyebrow(
        'Sample calculator',
        'Fictional offers',
      )}<h2>Check what the stock could earn.</h2>${calculator()}</section></div>
<section id="how" class="dark land-dark"><div class="land-in even land-split"><div>${eyebrow(
        'How it works',
        'Four steps',
      )}<h2>One order, from quote to final payment.</h2>
  <p class="land-lead">Follow a fictional stock order. See what the lender checks and what you would owe after delivery.</p>
  ${steps('land-steps', 'Read the supplier’s invoice', 'Compare the funding options', 'Check what arrived', 'Match the repayments')}
  <div class="row">${goto('#/tour', 'Explore the order', { kind: 'leaf' })}${link('#/tour/text', 'Read as text')}</div></div>
${picture(
  'scene',
  'width="820" height="820" loading="lazy" decoding="async" alt="Illustration of a small shop ' +
    'joined by lit paths to stock, a bank and a receipt."',
)}</div></section>
<div class="land-in"><section class="stack land-part"><div class="even land-choose">` +
      `<div>${eyebrow('Choose a view')}<h2>What would you check?</h2></div>
  <div class="land-tabs" role="tablist" aria-label="Choose a view">${all
    .map(
      ([k], i) =>
        `<button type="button" class="chip" role="tab" id="tab-${k}" aria-controls="view-${k}" ` +
        `aria-selected="${!i}" tabindex="${i ? -1 : 0}" data-act="landtab:${k}">${k}</button>`,
    )
    .join('')}</div></div>
  ${all
    .map(
      ([k, day, title, figure, text, ...rows], i) =>
        `<div class="card even land-view" role="tabpanel" id="view-${k}" aria-labelledby="tab-${k}" ` +
        `tabindex="0" ${i ? 'hidden' : ''}>` +
        `<div class="card pine">${eyebrow(k, date(day))}<h3>${title}</h3>` +
        `<p class="figure">${ng(figure)}</p><p>${text}</p></div>${pairs(
          rows.map(r => pair(...r)),
        )}</div>`,
    )
    .join('')}
  <p class="small">Preview only, with sample figures. Choosing a view does not sign you in.</p></section>
<section id="lenders" class="land-part even land-split"><div>${eyebrow('For lenders', 'Preview')}<h2>What counts as sales?</h2>
  <p class="land-lead">Check six sample months of receipts. ` +
      `See what was excluded and ask the owner about the cost of the order before setting terms.</p>
  <div class="row">${btn('lenderexample', 'View lender example', { icon: 'arrow' })}${link(
    '#/library/lab',
    'Evidence guide',
    'out',
  )}</div></div>
  ${card(
    `${eyebrow(
      'Sample figures',
      'Unverified',
    )}<p class="figure">${ng(receipts.inflow * 100)}</p><p>Median adjusted monthly receipts</p>${bars(sample)}${details(
      'See what was excluded',
      '<p>Transfers, duplicates, reversals and loan proceeds are excluded.</p>' +
        table(
          'Sample receipts by month',
          ['Month', 'All receipts', 'Excluded', 'Adjusted'],
          sample.map((r, i) => [
            months[i],
            ...[r[0], r[0] - receipts.sales[i], receipts.sales[i]].map(n => ng(n * 100)),
          ]),
        ),
    )}`,
  )}</section>
<section id="faqs" class="stack land-part"><h2>Before you try Valo</h2>${answers([
        ['Can I borrow here?', 'No. These loans are fictional. No money moves.'],
        ['Who decides?', 'A sample lender reviews the order. AI cannot approve an application.'],
        [
          'Do I need a wallet?',
          'No. You can check a sample receipt separately, without connecting a wallet.',
        ],
        [
          'What will you ask me for?',
          'Nothing personal. You pick a sample shop and a sample statement, then try invented figures for the order.',
        ],
        [
          'Is anything saved?',
          'Only in this tab, unless you ask the demo to remember it. <a href="#/data">See what is stored</a>.',
        ],
      ])}</section></div>`,
  )
}
function tab(k) {
  /** @type {NodeListOf<HTMLElement>} */
  const tabs = document.querySelectorAll('[role=tab]')
  for (const t of tabs) {
    const on = t.id === 'tab-' + k
    t.setAttribute('aria-selected', String(on))
    t.tabIndex = on ? 0 : -1
    by('view-' + t.id.slice(4)).hidden = !on
    if (on) t.focus()
  }
}
app.use({
  views: { home: () => ({ title: '', html: landing() }) },
  after() {
    /** @type {HTMLElement} */
    const tabs = document.querySelector('.land-tabs')
    if (!tabs) return
    refresh()
    tabs.onkeydown = ev => {
      const all = [...tabs.children]
      const i = all.indexOf(/** @type {Element} */ (ev.target))
      const to = all.at({ ArrowRight: (i + 1) % 4, ArrowLeft: i - 1, Home: 0, End: 3 }[ev.key] ?? 9)
      if (to) {
        ev.preventDefault()
        tab(to.id.slice(4))
      }
    }
  },
  inputs: {
    landcalc(el, ev) {
      entry[el.name] = el.value
      if (!refresh(true).bad[el.name] && ev.type === 'change' && el.name !== 'loan')
        entry[el.name] = el.value = ng(kobo(el.value)).slice(1)
    },
  },
  actions: {
    landtab: tab,
    landmethod: method,
    landswap() {
      by('f-loan').value = entry.loan = entry.loan === 'cedar' ? 'grove' : 'cedar'
      refresh(true)
    },
    landmenu: () =>
      app.popup(
        'Menu',
        `<nav class="drawer" aria-label="Main">${nav}${login}<button type="button" data-act="try">Try the demo</button></nav>`,
      ),
    lenderexample: () =>
      app.enter({ slot: 'lender', role: 'cedar', stage: 'review', go: 'evidence' }),
    // Never replaces a changed order without asking.
    try() {
      const s = app.store
      s?.reload()
      const old = s?.list().find(x => x.id === 'tour')
      const full = old && s.read('tour')
      if (!old || (old.profile?.stage === 'offers' && full.version === seed().version))
        return app.enter()
      app.popup(
        'Carry on with your order?',
        `<div class="stack">${pairs(
          pair('Status', next(project(full, 'sme')).title),
          pair('Date in the example', date(full.day)),
          pair(
            'Last saved',
            new Date(old.saved).toLocaleString('en-GB', {
              dateStyle: 'medium',
              timeStyle: 'short',
            }),
          ),
        )}
      ${notice(
        'Starting fresh replaces this order with the two sample offers. You cannot undo this.',
      )}<div class="row">${btn('resumetour', 'Resume')}${btn('freshtour', 'Start fresh', {
        kind: 'light',
      })}</div></div>`,
      )
    },
    resumetour: () => app.enter(),
    freshtour: () => app.enter({ fresh: true }),
  },
})
