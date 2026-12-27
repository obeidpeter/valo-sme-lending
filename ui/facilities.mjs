// Three sample facilities (V19). The host decides what each role receives.
import { app } from './app.mjs'
import { ng, date, card, table, notice, tag, eyebrow } from './kit.mjs'
const full = k => ng(k, true)
const badge = k =>
  tag(
    ...({
      current: ['On schedule'],
      reserved: ['Accepted, not released', 'wait'],
      written: ['Written off, still owed', 'bad'],
    }[k] || [k]),
  )
const sheet = (title, ...rest) => card(`<h2>${title}</h2>` + table(title, ...rest), 'five')
const grid = (caption, rows, cases, name, totals, foot) => {
  const row = ([label, k]) => [
    label,
    ...cases.map(c => full(c[k])),
    ...(totals ? [full(totals[k])] : []),
  ]
  return sheet(
    caption,
    ['Amount', ...cases.map(name), ...(totals ? ['Total'] : [])],
    rows.map(row),
    { foot: foot && row(foot) },
  )
}
const flows = [
  ['Interest collected', 'interest'],
  ['Fees paid by the lender', 'fees'],
  ['Principal written off', 'losses'],
  ['Principal recovered later', 'recoveries'],
  ['Still owed, with interest', 'claims'],
]
const book = ['Out on loan, at book value', 'deployed']
function sums(v) {
  const gap = x => ({ ...x, gap: x.losses - x.recoveries })
  const t = gap(v.totals)
  const cases = (v.cases || []).map(gap)
  const name = c => 'Case ' + c.letter
  return {
    title: 'Three sample facilities, one set of totals',
    sub: 'A facility is money set aside for one lender to use. These three are separate from your open example.',
    body: `<div class="stack">
  ${card(
    `${eyebrow(
      v.count + ' sample cases',
      'Added together',
    )}<p class="figure">${ng(t.commitments)} committed</p>` +
      `<p>${full(t.available)} is available. The rest is reserved, out on loan or lost.</p>`,
    'pine',
  )}
  ${notice(
    v.cases
      ? '<b>You can trace each total to its case.</b> Treasury receives the totals only.'
      : '<b>Three loans is a small group.</b> A total can still point to one of them. ' +
          'You receive no names, dates or count by status, because each would describe one loan.',
  )}
  ${v.cases ? `<div class="row">${v.cases.map(c => `<p><b>Case ${c.letter}</b> ${badge(c.status)}</p>`).join('')}</div>` : ''}
  ${grid(
    'Where the committed money is',
    [
      ['Available', 'available'],
      ['Reserved for accepted quotes', 'reserved'],
      book,
      ['Written off, not recovered', 'gap'],
    ],
    cases,
    name,
    t,
    ['Committed', 'commitments'],
  )}
  ${grid('What came in and what was lost', flows, cases, name, t)}
  <p>Each case stops on its own sample date, so the totals do not show one day. What buyers owe stays open after a write-off.</p></div>`,
  }
}
const own = v => ({
  title: 'Your sample cases, and no one else’s',
  sub: 'These loans are separate from your open example.',
  body: `<div class="stack">${notice('<b>You see your own cases only.</b> This page is sent nothing about another lender.')}
  ${v.cases
    .map(c =>
      card(
        `<div class="between"><h2>Case ${c.no} · ${c.shop}</h2>${badge(c.status)}</div>` +
          `<p>${ng(c.amount)} for 90 days at ${c.bps / 100}% flat. ${c.market}.</p>${
            c.plan.length
              ? table(
                  'Payments for case ' + c.no,
                  ['Date', 'Due', 'Received', 'Still owed'],
                  c.plan.map(p => [date(p.day), full(p.amount), full(p.received), full(p.open)]),
                  { foot: ['Total', full(c.total), full(c.received), full(c.claims)] },
                )
              : `<p>The buyer accepted a total of ${ng(c.total)}. The sample funds are not released, so no payment is due.</p>`
          }`,
      ),
    )
    .join('')}
  ${grid('Your figures', [book, ...flows], v.cases, c => 'Case ' + c.no)}</div>`,
})
const explain = () => ({
  title: 'Three sample loans, kept apart',
  sub: 'This test checks that no lender can see another’s files.',
  body: `<div class="stack">${notice('<b>You receive no figures here.</b> Owners and visitors have no need to see other shops’ loans.')}
  <div class="routes-prose">${sheet(
    'What each role receives',
    ['Role', 'Receives', 'Never receives'],
    [
      ['Lender', 'Its own cases', 'Another lender’s case'],
      ['Treasury', 'Totals', 'Names, dates or a count by status'],
      ['Operations', 'Totals and the case behind each', 'Shop or lender names'],
      ['Owner or visitor', 'This page', 'Any amount'],
    ],
    { right: [] },
  )}</div>
  ${card(
    `<h2>How the test works</h2><p>The three loans are at different stages. Totals match all three to the kobo.</p><p>${
      app.edition === 'demo'
        ? 'In this demo one person can play every role, so it is not a security boundary.'
        : 'The local server sends each account its own part only.'
    }</p>`,
    'mint',
  )}</div>`,
})
export const facilities = () => {
  const v = app.cache.facilities
  return v?.totals ? sums(v) : v?.cases ? own(v) : explain()
}
facilities.needs = ['facilities']
app.use({
  help: {
    facilities:
      '<p>Treasury sees totals. Each lender sees its own cases. ' +
      '<b>Book value</b> is the principal still out on loan. A write-off takes it to zero.</p>',
  },
})
