// Memo triage example, from saved results. It has no path to a case, a quote or the network.
import { assess } from '../engine.mjs'
import { app, lead } from './app.mjs'
import {
  ng,
  btn,
  card,
  table,
  tag,
  notice,
  details,
  select,
  form,
  facts,
  pair,
  pairs,
} from './kit.mjs'
const kinds = {
  sale: 'Sale',
  internal: 'Internal transfer',
  financing: 'Loan or financing',
  reversal: 'Reversal',
  abstain: 'No suggestion',
}
// Only a match supports a sale. Every other reason keeps the credit out.
const reasons = {
  match: 'Matched to an invoice or till record',
  back: 'Money came back or was corrected',
  own: 'The owner moved their own money',
  loan: 'Borrowed money',
  more: 'Not enough evidence yet',
}
const ways = { classifier: 'Classifier', rules: 'Keyword rules', everything: 'Count every credit' }
// Decisions stay in this module. Never saved, sent or written to a case.
const decided = new Map()
let first = null
const total = rows => rows.reduce((n, r) => n + r.kobo, 0)
const example = ref => app.cache.triage.examples.find(r => r.ref === ref)
const waiting = () =>
  app.cache.triage.examples.filter(r => ['sale', 'abstain'].includes(r.suggestion))
const ignored = r =>
  (r.memo.toLowerCase().match(/[a-z]{2,}/g) || []).filter(w => !r.known_tokens.includes(w))
const confirmed = () => total(waiting().filter(r => decided.get(r.ref)?.count))
function outcome(r) {
  const d = decided.get(r.ref)
  const sale = r.actual === 'sale'
  const right = d.count === sale
  return `<p class="${d.count && !right ? 'loss' : ''}">${tag(
    d.count ? 'Counted as sales' : 'Excluded',
    right ? '' : d.count ? 'bad' : 'wait',
  )} ${reasons[d.reason]}. The answer is ${kinds[r.actual].toLowerCase()}.${
    right
      ? ''
      : ` ${d.count ? 'Counting it overstates' : 'Leaving it out understates'} receipts by ${ng(r.kobo)}.`
  }</p>`
}
const line = r =>
  `<li data-memo="${r.ref}"><div><b>“${r.memo}”</b><p class="small">${r.ref} · ${
    r.suggestion === 'sale' ? 'Suggested: ' : ''
  }${kinds[r.suggestion]}${r.flags.length ? ' · Amount flagged' : ''}</p>${
    decided.has(r.ref) ? outcome(r) : ''
  }</div><b class="num">${ng(r.kobo)}</b>${btn(
    'memo-decide:' + r.ref,
    decided.has(r.ref) ? 'Change' : 'Decide',
    {
      kind: 'light small',
      attrs: `aria-label="${decided.has(r.ref) ? 'Change' : 'Decide'} ${r.ref}"`,
    },
  )}</li>`
function review() {
  const rows = waiting()
  const group = k => rows.filter(r => r.suggestion === k)
  const said = group('sale')
  const left = rows.length - decided.size
  const list = (title, k) =>
    `<h3>${title}: ${group(k).length}</h3><ul class="memos">${group(k).map(line).join('')}</ul>`
  return card(
    `<h2 id="memos" tabindex="-1">Decide which credits are sales</h2>` +
      `<p>Nothing counts until a person decides and gives a reason. ` +
      `The answer appears after you decide.</p>
  ${facts(
    ['Confirmed sales', ng(confirmed())],
    ['Still need a decision', left + ' of ' + rows.length],
    [
      'If all suggestions counted',
      ng(total(said)) + ', with ' + ng(total(said.filter(r => r.actual !== 'sale'))) + ' wrong',
      'bad',
    ],
  )}
  ${list('Suggested as sales', 'sale')}${list('No suggestion, so a person must check', 'abstain')}${
    decided.size
      ? btn('memo-clear', 'Clear my decisions', { kind: 'light small', icon: 'refresh' })
      : ''
  }`,
    'memo-review',
  )
}
// Compares the open case with how it stood before the first decision here.
function untouched() {
  const s = app.state
  const c = s.rows && assess(s.rows)
  const q = Object.values(s.case?.offers || {})
  const now = {
    raw: JSON.stringify([s.case, s.rows]),
    rows: [
      ['Limit for each payment', c && ng(c.cap)],
      ['Quotes', q.map(o => ng(o.total)).join(' and ') || 'None'],
      ['Typical monthly adjusted receipts', c && ng(c.inflow * 100)],
    ],
  }
  if (!first || !decided.size) first = now
  if (!c) return ''
  const same = first.raw === now.raw
  return card(
    `<div class="between"><h2>Quotes, limits and the statement</h2>${
      same ? tag('Unchanged') : tag('Changed elsewhere', 'wait')
    }</div><p>Your decisions stay on this page. ${
      same ? 'The open case has not changed.' : 'Someone changed the open case in another view.'
    }</p>${table(
      'The open case before and after your decisions',
      ['Figure', 'Before', 'Now'],
      now.rows.map(([k, v], i) => [k, first.rows[i][1], v]),
    )}`,
    'memo-case',
  )
}
function second(h) {
  if (!h) return ''
  const m = h.methods
  const [c, r] = m
  const row = (label, f) => [label, ...m.map(f)]
  const by = k => [
    kinds[k],
    ...m.map(x => {
      const v = x.by_class[k]
      return `${v.correct} right, ${v.incorrect} wrong, ${v.abstained} left`
    }),
  ]
  return card(
    `<h2>Does the classifier beat simple rules?</h2>` +
      `<p>A second test used ${h.holdout_count} messier memos with abbreviations, ` +
      `misspellings and traps. Each method was scored once. ` +
      `One person wrote the rules, the memos and the answers for both tests, ` +
      `so the results say nothing about real bank memos.</p>
  ${table(
    'Three methods on ' + h.holdout_count + ' new invented memos',
    ['Measure', ...m.map(x => ways[x.id])],
    [
      row('Correct', x => x.correct),
      row('Incorrect', x => x.incorrect),
      row('No suggestion', x => x.abstained),
      row('False sales: other money called a sale', x => x.false_sales),
      row('Value of false sales', x => ng(x.false_sale_kobo)),
      row('Value of genuine sales missed', x => ng(x.missed_sale_kobo)),
      row('Decisions left for a person', x => x.reviewer_decisions),
    ],
  )}
  ${notice(
    `<b>The simple rules did slightly better.</b> They labelled ${r.correct} memos correctly and the ` +
      `classifier ${c.correct}. Most sales they suggested were wrong: ` +
      `${r.false_sales} of ${r.suggested_sales} for the rules and ${c.false_sales} of ` +
      `${c.suggested_sales} for the classifier. The test is too small to rank them. ` +
      `It gives no reason to add the classifier, and both need a person to check.`,
  )}
  <p>Counting every credit asks nobody to check. It treats ${ng(h.other_kobo)} of other money as sales.</p>
  <p><b>A field study needs separate permission. No reviewer time saving has been measured.</b></p>
  <div>${details(
    'Results for each class',
    table(
      'Results for each class',
      ['Class', ...m.map(x => ways[x.id])],
      Object.keys(c.by_class).map(k => by(k)),
      { right: [] },
    ),
  )}
  ${details(
    'Credits wrongly suggested as sales',
    table(
      'Credits wrongly suggested as sales',
      ['Memo', 'Amount', 'Really', 'Suggested by'],
      h.false_sales.map(x => [
        '“' + x.memo + '”',
        ng(x.kobo),
        kinds[x.actual],
        x.methods.length > 1 ? 'Both' : ways[x.methods[0]],
      ]),
    ),
  )}
  ${details(
    'How this test was run',
    `<ol>${h.protocol.map(x => `<li>${x}</li>`).join('')}</ol><p><b>Limits</b></p><ul>${h.limits
      .map(x => `<li>${x}</li>`)
      .join('')}</ul><p><b>Keyword rules, first match wins</b></p>${pairs(
      h.keywords.map(k => pair(kinds[k.class], k.words.join(', '))),
    )}`,
  )}</div>`,
  )
}
export function triage() {
  const t = app.cache.triage
  const wrong = example(t.mislabelled_as_sales[0])
  const big = example(t.flags[0])
  const m = t.confusion_actual_rows
  const sales = t.examples.filter(r => r.actual === 'sale')
  const rows = Object.keys(m).map(k => {
    const n = Object.values(m[k]).reduce((a, b) => a + b)
    return [kinds[k], m[k][k], n - m[k][k] - m[k].abstain, m[k].abstain]
  })
  return {
    title: 'Where memo suggestions fail',
    sub:
      'A small word classifier read ' +
      t.holdout_count +
      ' invented bank memos. This page shows its saved results, including the mistake.',
    body: `<div class="stack">
  ${lead({
    label: ['Memo ' + wrong.ref, 'Suggested as a sale'],
    big: ng(wrong.kobo) + ' was not a sale',
    text: `“${wrong.memo}” is a reversal: money coming back to the shop. Counting it would overstate receipts by ${ng(wrong.kobo)}.`,
    action: btn('memo-start', 'Review the suggestions', { kind: 'leaf', icon: 'down' }),
  })}
  ${notice(
    'This example is separate from every order. ' +
      'It cannot approve, price or decline anything, or change a quote, limit or statement. ' +
      'It sends memos nowhere.',
  )}
  <div class="two">${card(
    `<h2>${t.correct} correct, ${t.incorrect} incorrect, ${t.abstained} with no suggestion</h2>` +
      `<p>It made a suggestion on ${t.holdout_count - t.abstained} of ${t.holdout_count} memos. ` +
      `It found ${m.sale.sale} of the ${sales.length} genuine sales.</p>${table(
        'Results for each kind of credit',
        ['Really a', 'Correct', 'Incorrect', 'No suggestion'],
        rows,
        { foot: ['Total', t.correct, t.incorrect, t.abstained] },
      )}`,
  )}
  ${card(
    `<h2>Two memos to question</h2><p>` +
      `<b>${wrong.ref}, ${ng(wrong.kobo)}.</b> The classifier knew “${wrong.known_tokens.join(' ')}” ` +
      `from the 40 invented memos it learned from. ` +
      `It had never seen “${ignored(wrong).join(' ')}”, so it ignored that word.</p><p>` +
      `<b>${big.ref}, ${ng(big.kobo)}.</b> “${big.memo}” is a genuine sale. ` +
      `A separate rule flagged it because it is over five times the usual recent amount. ` +
      `A flag asks for a check. It does not prove a fault.</p>`,
    'mint',
  )}</div>
  ${review()}${untouched()}${second(app.cache.holdout)}
  ${details(
    'All ' + t.holdout_count + ' memos and their answers',
    table(
      'All memos in the first test',
      ['Memo', 'Amount', 'Suggested', 'Really'],
      t.examples.map(r => [
        r.ref + ' · ' + r.memo,
        ng(r.kobo),
        kinds[r.suggestion],
        kinds[r.actual],
      ]),
    ),
  )}</div>`,
  }
}
triage.needs = ['triage', 'holdout']
app.use({
  leave(all) {
    if (!all || !app.role) {
      decided.clear()
      first = null
    }
  }, // A new sample leaves this example alone.
  actions: {
    'memo-start'() {
      const h = document.getElementById('memos')
      h.scrollIntoView()
      h.focus({ preventScroll: true })
    },
    'memo-decide'(ref) {
      const r = example(ref)
      const d = decided.get(ref)
      const pick = (v, label) =>
        `<label class="check"><input type="radio" name="choice" value="${v}" required aria-invalid="false" data-missing="Choose one." ${
          d && d.count === (v === 'count') ? 'checked' : ''
        }><span>${label}</span></label>`
      app.popup(
        'Is ' + ref + ' a sale?',
        `<div class="stack">${pairs(
          pair('Memo', '“' + r.memo + '”'),
          pair('Amount', ng(r.kobo)),
          pair('Suggestion', kinds[r.suggestion]),
          pair('Words it knew', r.known_tokens.join(', ') || 'None'),
          pair('Words it ignored', ignored(r).join(', ') || 'None'),
        )}${
          r.flags.length
            ? notice(
                'This amount is over five times the usual recent amount. Check it, even if it is a sale.',
              )
            : ''
        }
      ${form(
        'memo-record:' + ref,
        `<fieldset><legend>Your decision</legend>${pick(
          'count',
          'Count as sales',
        )}${pick('exclude', 'Exclude')}</fieldset>${select(
          'Your reason',
          'reason',
          [['', 'Choose a reason'], ...Object.entries(reasons)],
          d?.reason || '',
          { attrs: 'required data-missing="Choose a reason."' },
        )}`,
        'Record my decision',
      )}</div>`,
      )
    },
    async 'memo-clear'() {
      decided.clear()
      app.say('Decisions cleared. Confirmed sales ' + ng(0))
      await app.render()
    },
  },
  forms: {
    async 'memo-record'(d, ref) {
      const count = d.choice === 'count'
      if (count !== (d.reason === 'match'))
        throw Object.assign(
          Error(
            count
              ? 'Only a match to an invoice or till record supports a sale.'
              : 'A match supports a sale. Choose why you are leaving it out.',
          ),
          { field: 'reason' },
        )
      decided.set(ref, { count, reason: d.reason })
      app.close()
      app.say(ref + (count ? ' counted' : ' excluded') + '. Confirmed sales ' + ng(confirmed()))
      await app.render()
    },
  },
  help: {
    triage:
      '<p>A bank memo is the short note beside a credit. ' +
      'A small program guessed which credits were sales. ' +
      'This page shows where it was right, wrong or unsure.</p>' +
      '<p>Choose <b>Decide</b> beside a memo, then count it or exclude it with a reason. ' +
      'Your choices never reach an order, quote or limit.</p>',
  },
})
