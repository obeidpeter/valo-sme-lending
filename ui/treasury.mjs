// Treasury screens: one fictional facility. The projection holds figures only.
import { app, nextCard } from './app.mjs'
import { ng, pct, date, table, facts, pairs, pair, link, notice, tag } from './kit.mjs'
import { small, panel, sheet, two, view, missed } from './lender.mjs'
const facility = x =>
  `One fictional facility · ${ng(x.commitment)} ceiling · ${ng(x.available)} available · ${ng(x.reserved)} reserved`
const page = draw => () => draw(app.state.stats)
// Interest is settled first, so the plan is enough to split each receipt.
const history = (x, title, top) =>
  sheet(
    title,
    ['Due', 'Interest', 'Principal', 'Received', 'Unpaid'],
    x.plan.map(p => {
      const i = p.interest - p.openInterest
      return [date(p.day), ng(i), ng(p.received - i), ng(p.received), ng(p.open)]
    }),
    '',
    { top, foot: ['Total', ng(x.earned), ng(x.paid - x.earned), ng(x.paid), ng(x.claim)] },
  )
function capital(x) {
  const o = x.overdue
  const due = x.plan.find(p => p.open)
  const behind = `${missed(o.count)} total${o.count === 1 ? 's' : ''} ${ng(o.total)} including unpaid interest.`
  const [label, big, text] = !x.principal
    ? x.reserved
      ? [['Reserved', 'Not released'], x.reserved]
      : [['Available', 'Nothing deployed'], x.available]
    : x.loss
      ? [
          ['Principal written off', x.claim ? 'Claim open' : 'Fully recovered'],
          x.loss,
          `The book value is ₦0. ${
            x.claim ? ng(x.claim) + ' is still owed.' : 'Nothing is owed now.'
          } ${ng(x.recovered)} of principal has been recovered.`,
        ]
      : !due
        ? [['Principal repaid', 'Nothing owed'], x.principal]
        : x.defaulted
          ? [
              ['Defaulted principal', 'No loss booked'],
              x.defaulted,
              (o.count ? behind : 'The unpaid balance is still owed.') +
                ' Operations decides on a write-off.',
            ]
          : o.count
            ? [['Overdue principal', 'No default recorded'], o.principal, behind]
            : [
                ['Principal out', 'On schedule'],
                x.deployed,
                `The next payment is ${ng(due.open)} on ${date(due.day)}.`,
              ]
  return view(
    app.next.title,
    facility(x),
    nextCard({ label, big: ng(big), text }),
    two(
      sheet(
        'What has been received?',
        ['Measure', 'Amount'],
        [
          ['Interest over full term', ng(x.projected)],
          ['Interest collected', ng(x.earned)],
          ['Lender fee expense', ng(x.fee)],
          ['Defaulted principal', ng(x.defaulted)],
          ['Principal written off', ng(x.loss)],
        ],
        link('#/app/exposure', 'Show changes in the capital balance'),
      ),
      panel(
        'Age of unpaid amounts',
        facts(
          ...o.items.map(i => [`${date(i.day)} · ${i.late} days late`, ng(i.open)]),
          ['Total overdue', ng(o.total), o.count ? 'bad' : ''],
          !o.count && due ? ['Next payment, ' + date(due.day), ng(due.open)] : null,
        ) + link('#/app/receipts', 'See payment history'),
        'mint',
      ),
    ),
  )
}
function exposure(x) {
  const o = x.overdue
  const use = pct(x.deployed / x.commitment)
  const held = pct(x.reserved / x.commitment)
  return view(
    'What is still out',
    facility(x),
    two(
      panel(
        'Share of the ceiling in use',
        `<p class="figure">${use}</p>` +
          `<div class="fund-bar" role="img" aria-label="${use} out, ${held} reserved">` +
          `<i style="width:${use}"></i><i class="held" style="width:${held}"></i></div>` +
          `<p>${ng(x.deployed)} of ${ng(x.commitment)} is out.${
            x.reserved ? ` ${held} is reserved for an accepted offer.` : ''
          }</p>${table(
            'Changes in the balance',
            ['Capital balance', 'Amount'],
            [
              ['Ceiling', ng(x.commitment)],
              ['Reserved, not released', ng(-x.reserved)],
              ['Principal released', ng(-x.principal)],
              ['Principal repaid or recovered', ng(x.paid - x.earned)],
            ],
            { foot: ['Available', ng(x.available)] },
          )}`,
        'lend-pair',
      ),
      panel(
        'Exposure now',
        facts(
          [
            'Principal out',
            ng(x.deployed) + (x.loss && x.claim ? small('Written off, still claimed.') : ''),
          ],
          ['Overdue principal', ng(o.principal), o.count ? 'bad' : ''],
          ['Overdue interest', ng(o.interest), o.count ? 'bad' : ''],
          [
            'Open payment queries',
            x.disputes + (x.disputes ? small('Nothing changes until Operations matches it.') : ''),
          ],
        ) + link('#/app/losses', 'Compare default and loss'),
        'mint',
      ),
    ),
    !o.count
      ? ''
      : sheet(
          'Age of each unpaid amount',
          ['Due', 'Age', 'Interest', 'Principal', 'Unpaid'],
          o.items.map(i => [
            date(i.day),
            tag(i.late + ' days late', 'bad'),
            ng(i.interest),
            ng(i.principal),
            ng(i.open),
          ]),
          '',
          { foot: ['Total', '', ng(o.interest), ng(o.principal), ng(o.total)] },
        ),
  )
}
function receipts(x) {
  const open = x.loss - x.recovered
  const margin = x.earned - x.fee - open
  return view(
    'What has been received',
    facility(x),
    two(
      panel(
        'Gross receipts',
        `<p class="figure">${ng(x.paid)}</p>${pairs(
          pair('Interest', ng(x.earned)),
          pair('Principal', ng(x.paid - x.earned)),
        )}<p class="small">Gross means before fees and losses. Repaid principal is not income.</p>`,
      ),
      panel(
        'Forecast and collected interest',
        facts(['Over the full term', ng(x.projected)], ['Collected so far', ng(x.earned)]),
        'mint',
      ),
    ),
    x.principal ? history(x, 'Payment history') : '',
    sheet(
      'Margin before funding costs',
      ['Measure', 'Amount'],
      [
        ['Interest collected', ng(x.earned)],
        ['Lender fee expense', ng(-x.fee)],
        ['Loss not recovered', ng(-open)],
      ],
      notice(
        '<b>This is not profit or an investment result.</b> It leaves out funding, staff, tax and any loss still to come.',
      ),
      { foot: ['Margin before funding costs', ng(margin)] },
    ),
  )
}
function losses(x) {
  return view(
    x.loss
      ? 'One loan is written off'
      : x.defaulted
        ? 'One default, no loss booked'
        : 'No loss is booked',
    'Four figures answer four different questions.',
    `<div class="even">${[
      ['Overdue', x.overdue.total, 'Unpaid amounts past their due date, with interest.'],
      ['Declared default', x.defaulted, 'Unpaid principal once a lender records a default.'],
      ['Book value', x.book, 'Unpaid principal still in the accounts. A write-off sets it to ₦0.'],
      ['Open claim', x.claim, 'Everything still owed, with interest, even after a write-off.'],
    ]
      .map(([k, v, text]) => panel(k, `<p class="figure">${ng(v)}</p><p>${text}</p>`))
      .join('')}</div>`,
    sheet(
      'Loss and recovery',
      ['Measure', 'Amount'],
      [
        ['Loss booked', ng(x.loss)],
        ['Principal recovered since', ng(-x.recovered)],
      ],
      '',
      { foot: ['Loss not recovered', ng(x.loss - x.recovered)] },
    ),
    x.recovered
      ? history(
          x,
          'Recorded receipts',
          '<p>Interest is settled before principal. Only principal reduces the loss.</p>',
        )
      : '',
  )
}
const evidence = () =>
  view(
    'Evidence behind the figures',
    'No page here holds live or real data.',
    panel(
      'How these totals are made',
      '<p>They come from one invented loan. This workspace receives no names or query text. ' +
        'A matching receipt cannot prove payment.</p><div class="links">' +
        [
          ['lab', 'Receipt replay'],
          ['facilities', 'Three sample facilities'],
          ['routes', 'Funding routes compared'],
          ['decisions', 'Before any live pilot'],
        ]
          .map(x => link('#/app/' + x[0], x[1]))
          .join('') +
        '</div>',
    ),
  )
app.use({
  pages: {
    fund: {
      capital: page(capital),
      exposure: page(exposure),
      receipts: page(receipts),
      losses: page(losses),
      evidence,
    },
  },
  help: {
    'fund.capital':
      '<p>The ceiling is a fixed example. Overdue, default and loss are separate steps.</p>',
    'fund.exposure': '<p>How much principal is out, how much is late and for how long.</p>',
    'fund.receipts': '<p>Gross receipts include repaid principal. Only interest is income.</p>',
    'fund.losses': '<p>After a write-off the book value is ₦0 but the claim stays open.</p>',
    'fund.evidence': '<p>Short explanations of the method.</p>',
  },
})
