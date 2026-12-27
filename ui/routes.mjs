// Funding routes and evidence (V20). A desk comparison, not a feature.
import { terms } from '../engine.mjs'
import { app } from './app.mjs'
import { ng, pct, card, table, notice, tag, eyebrow, link } from './kit.mjs'
// The lab measured the gas. The rest are assumptions.
export const inputs = {
  principal: 200000000,
  parts: 3,
  days: 30,
  basis: 360,
  naira: 2200,
  dollar: 1200,
  charges: 2000000,
  gas: 412048,
  ether: 3000,
  rate: 1500,
  gwei: [1, 10, 30],
  work: [2000000, 3500000],
}
export function carry(x = inputs) {
  const opening = Array.from({ length: x.parts }, (_, i) =>
    Math.round((x.principal * (x.parts - i)) / x.parts),
  )
  const balance = opening.reduce((a, b) => a + b, 0)
  const interest = bps => Math.round((balance * bps * x.days) / (10000 * x.basis))
  const naira = interest(x.naira)
  const dollar = interest(x.dollar)
  const saving = naira - dollar - x.charges
  const exposed = x.principal + dollar
  return {
    opening,
    balance,
    naira,
    dollar,
    total: dollar + x.charges,
    saving,
    exposed,
    move: saving / exposed,
  }
}
export const network = (gwei, x = inputs) => Math.round((x.gas * gwei * x.ether * x.rate) / 1e7)
export const cedar = terms(inputs.principal, 900)
export const left = cost => cedar.fee - cost
const L = 'the lender'
const I = 'the institution'
const P = 'the pool operator'
const N = 'Nigerian counsel'
// For each route: what is assumed, what is unknown and who must answer.
export const compared = {
  Cost: [
    ['The owner sees one naira price.', 'The lender’s cost of money', L],
    ['Assumed below at 22% a year.', 'The real rate, fees and reserves', I],
    ['Assumed below at 12% a year in dollars.', 'The real rate, custody and network fees', P],
  ],
  Currency: [
    ['The owner borrows and repays naira.', 'Whether the lender borrows in another currency', L],
    ['A domestic line would be in naira.', 'Whether a naira line is on offer', I],
    ['The pool holds dollar tokens.', 'Who carries exchange losses', L],
  ],
  Liquidity: [
    ['No money is committed.', 'How much it could lend each month', L],
    ['No money is committed.', 'Size, end date and what happens in arrears', I],
    ['No money is committed.', 'How long withdrawals wait', P],
  ],
  Controls: [
    ['The lender checks evidence and releases money.', 'Who checks the receipts independently', L],
    ['The institution sets which loans count.', 'Its rules and reports', I],
    ['Code cannot check stock or a bank payment.', 'Who holds the keys and who can pause', P],
  ],
  Permissions: [
    ['The lender must hold a licence.', 'Which licence covers this loan and Valo’s part in it', N],
    ['A signed contract comes first.', 'Whether the line needs approval', N],
    [
      'Nigerian law lists digital assets as securities.',
      'Whether a pool may be offered, and to whom',
      N,
    ],
  ],
  Losses: [
    ['The lender bears an agreed risk.', 'The share it would accept in writing', L],
    ['The lender owes the institution.', 'How much the lender must put in first', I],
    ['Pool holders could lose money.', 'Who covers a shortfall, and in which order', P],
  ],
}
const cell = ([known, gap, who]) =>
  `<p>${known}</p><p>${tag('Unknown', 'wait')} ${gap}.</p><p class="small">Who must answer: ${who}</p>`
const row = (kind, no, labels, badge, title, steps) =>
  `<section class="stack"><div class="between">${eyebrow(no, ...labels)}${badge}</div>` +
  `<h2>${title}</h2><ol class="routes-flow routes-${kind}" role="list">${steps
    .map(([h, t]) => `<li><h3>${h}</h3><p>${t}</p></li>`)
    .join('')}</ol>`
const sum = (title, html) =>
  card(`${tag('Assumptions, not quotes or forecasts', 'wait')}<h2>${title}</h2>${html}`)
export function routes() {
  const c = carry()
  const x = inputs
  const each = f => x.work.map(f)
  return {
    title: 'Who provides funding? What counts as evidence?',
    sub: 'The first row shows a possible future structure. No capital is committed. The second row describes the local experiment.',
    body:
      `<div class="stack routes">
  ${row(
    'later',
    '01',
    ['Proposed commercial route'],
    tag('Not a current feature', 'wait'),
    'Who would provide the money, if this were built',
    [
      [
        'Capital sources',
        'Institutional credit line or later, a separately assessed Ethereum pool.',
      ],
      [
        'Licensed lender',
        'Checks evidence, sets terms, bears agreed risk and funds an approved order.',
      ],
      ['Supplier', 'Receives proposed naira proceeds against the authorised invoice.'],
      ['Business owner', 'Receives stock and repays the lender in naira on agreed dates.'],
    ],
  )}<p class="routes-back"><span>Scheduled repayments to the lender</span></p></section>
  ${row(
    'now',
    '02',
    ['Current local Ethereum lab', 'No payment rail'],
    tag('Runs today on one computer'),
    'What the evidence experiment checks',
    [
      ['Cedar sample', 'One simulated draw and three receipts. No live case data.'],
      ['Lender submits', 'Records a fingerprint of the sample, with no tokens transferred.'],
      ['Reconciler confirms', 'A separate local role confirms the record on chain 31337.'],
      ['Visitor checks', 'Change one kobo. The match fails. Restore the record to compare again.'],
    ],
  )}<p class="routes-claim">A matching fingerprint cannot prove payment, delivery, ` +
      `identity or legal ownership.</p>` +
      `<p>The lab always uses Cedar’s ${ng(cedar.total)} sample. Grove’s total differs. ${link(
        (app.route.view === 'library' ? '#/library/' : '#/app/') + 'lab',
        'Open the Cedar receipt replay',
      )}</p></section>
  <section class="stack"><h2>Three routes on paper</h2>` +
      `<p>No one has been approached. ` +
      `Reject a route if it is unclear who bears losses or which law allows it.</p>
  ${card(
    table(
      'Three funding routes, with each unknown and who must answer it',
      ['Question', 'Licensed lender', 'Institutional credit line', 'Ethereum pool scenario'],
      Object.entries(compared).map(([k, v]) => [k, ...v.map(cell)]),
      { right: [] },
    ),
    'routes-prose',
  )}</section>
  <section class="stack"><h2>What the sums show</h2>
  ${sum(
    'A lower rate can still cost more',
    `<p>A ${ng(x.principal)} order repaid in three equal parts starts each 30-day period owing ${c.opening
      .map(k => ng(k))
      .join(', then ')}. That adds up to ${ng(c.balance)}. A year is 360 days here.</p>${table(
      'Cost of money for three 30-day periods',
      ['Cost', 'Naira at 22% a year', 'Dollars at 12% a year'],
      [
        ['Interest', ng(c.naira), ng(c.dollar)],
        ['Assumed fees', ng(0), ng(x.charges)],
      ],
      { foot: ['Total', ng(c.naira), ng(c.total)] },
    )}<p>Dollars look ${ng(c.saving)} cheaper. ` +
      `If a dollar costs ${pct(c.move, 3)} more naira before the first payment, ` +
      `the saving on ${ng(c.exposed)} of dollar debt is gone.</p>`,
  )}
  <div class="even">${sum(
    'What eight network calls could cost',
    `<p>The local lab used ${x.gas.toLocaleString('en-GB')} units of gas, ` +
      `a measure of computer work, for four receipts. Only a public network would charge.</p>${table(
        'Cost of recording one loan',
        ['Gas price', 'Cost', 'Share of ' + ng(cedar.fee) + ' fee'],
        x.gwei.map(g => [g + ' gwei', ng(network(g)), pct(network(g) / cedar.fee, 1)]),
      )}<p class="small">Assumes $3,000 for one ETH and ₦1,500 for a dollar. ` +
      `A gwei is a billionth of an ETH. ` +
      `Leaves out set-up, failed calls, monitoring, key management and review.</p>`,
  )}
  ${sum(
    'What would Valo keep from one order?',
    table(
      'Fee less assumed cost',
      ['One order', ...each(k => 'Cost of ' + ng(k))],
      [
        ['Fee paid by the lender', ...each(() => ng(cedar.fee))],
        ['Processing and support', ...each(k => ng(k))],
      ],
      {
        foot: [
          'Left before fixed costs',
          ...each(k =>
            left(k) < 0 ? `<span class="loss">${ng(-left(k))} loss</span>` : ng(left(k)),
          ),
        ],
      },
    ) + '<p class="small">Neither cost has been measured. No lender has agreed the fee.</p>',
  )}</div></section>
  ${card(
    `<h2>Four risks a pool would add</h2><div class="even">${[
      [
        'Exchange rate',
        'If naira falls, the owner’s repayments buy fewer dollars. Someone must cover the gap.',
      ],
      ['Redemption', 'Pool holders may want their money before owners repay, and have to wait.'],
      ['Custody', 'Someone holds the keys to the tokens. A lost key can mean lost money.'],
      ['Credit', 'An owner can still fail to repay. A blockchain record does not change that.'],
    ]
      .map(([h, t]) => `<div><h3>${h}</h3><p>${t}</p></div>`)
      .join('')}</div>`,
    'mint',
  )}
  ${notice('<b>This page is not an offer.</b> It has no wallets, deposits or transfers, and does not invite anyone to invest.')}</div>`,
  }
}
app.use({
  help: {
    routes:
      '<p>The first row is an idea for later. The second is an experiment that runs today.</p>',
  },
})
