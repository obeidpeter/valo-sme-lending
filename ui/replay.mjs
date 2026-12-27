// Cedar receipt replay. Recalculates four saved fingerprints in this browser. It never changes a case.
import { users } from '../engine.mjs'
import { app, lead } from './app.mjs'
import {
  ng,
  date,
  btn,
  goto,
  link,
  notice,
  card,
  pair,
  pairs,
  tag,
  details,
  eyebrow,
} from './kit.mjs'
// Keccak-256 as Ethereum uses it: 64-bit lanes, a 136-byte block and 0x01 padding.
const mask = (1n << 64n) - 1n
/** @type {(lane: bigint, by: bigint) => bigint} */
const turn = (v, n) => ((v << n) | (v >> (64n - n))) & mask
export function keccak(bytes) {
  /** @type {bigint[]} */
  const s = Array(25).fill(0n)
  const size = 136
  const data = new Uint8Array((Math.floor(bytes.length / size) + 1) * size)
  data.set(bytes)
  data[bytes.length] = 1
  data[data.length - 1] |= 128
  for (let at = 0; at < data.length; at += size) {
    for (let i = 0; i < size; i++) s[i >> 3] ^= BigInt(data[at + i]) << BigInt((i % 8) * 8)
    for (let round = 0, bit = 1; round < 24; round++) {
      const c = [0, 1, 2, 3, 4].map(x => s[x] ^ s[x + 5] ^ s[x + 10] ^ s[x + 15] ^ s[x + 20])
      for (let i = 0; i < 25; i++) s[i] ^= c[(i + 4) % 5] ^ turn(c[(i + 1) % 5], 1n)
      for (let t = 1, x = 1, y = 0, v = s[1]; t < 25; t++) {
        ;[x, y] = [y, (2 * x + 3 * y) % 5]
        const k = x + 5 * y
        const w = s[k]
        s[k] = turn(v, BigInt(((t * (t + 1)) / 2) % 64))
        v = w
      }
      for (let y = 0; y < 25; y += 5) {
        const r = s.slice(y, y + 5)
        for (let x = 0; x < 5; x++) s[y + x] = r[x] ^ (~r[(x + 1) % 5] & mask & r[(x + 2) % 5])
      }
      for (let j = 0; j < 7; j++) {
        bit = ((bit << 1) ^ ((bit >> 7) * 113)) & 255
        if (bit & 2) s[0] ^= 1n << BigInt((1 << j) - 1)
      }
    }
  }
  return (
    '0x' +
    Array.from({ length: 32 }, (_, i) =>
      Number((s[i >> 3] >> BigInt((i % 8) * 8)) & 255n)
        .toString(16)
        .padStart(2, '0'),
    ).join('')
  )
}
const id = text => keccak(new TextEncoder().encode(text))
// Nine 32-byte words in the order that seal() in ethereum/src/lab.mjs uses. Every field is fixed length.
const domain = 'VALO/LOCAL-ONLY/DEMO/v1/'
export function seal(lab, index, r) {
  const words = [
    id(domain),
    lab.chainId,
    lab.contract,
    id(domain + 'test-salt/' + index),
    id(r.type),
    id(r.date),
    r.principalKobo,
    r.interestKobo,
    r.feeKobo,
  ]
  const hex = words.map(w => BigInt(w).toString(16).padStart(64, '0')).join('')
  return keccak(Uint8Array.from(hex.match(/../g), x => parseInt(x, 16)))
}
// Records with one extra kobo. A reload restores them.
const altered = new Set()
const label = i => (i ? 'Payment ' + i : 'Release')
const day = r => date(Math.round((Date.parse(r.date) - Date.UTC(2027, 0, 1)) / 864e5))
function record(lab, r, i) {
  const more = altered.has(i)
  const principal = r.principalKobo + (more ? 1 : 0)
  const now = seal(lab, i, { ...r, principalKobo: principal })
  const ok = now === r.commitment
  return {
    ok,
    html:
      `<section class="card replay-record" data-ok="${ok}"><div class="between"><h2>Cedar example · ${label(i)}</h2>${tag(
        ok ? 'Match' : 'Mismatch',
        ok ? '' : 'bad',
      )}</div>
  ${pairs(
    pair('Date', day(r)),
    pair(
      'Principal' + (more ? ' with one kobo added' : ''),
      ng(principal, true),
      more ? 'bad' : '',
    ),
    pair('Interest', ng(r.interestKobo, true)),
    pair(
      'Separate lender fee' + (r.feeKobo ? ', not charged to the buyer' : ''),
      ng(r.feeKobo, true),
    ),
  )}
  <dl class="prints"><div><dt>Stored fingerprint</dt><dd>${r.commitment}</dd></div>` +
      `<div class="${ok ? '' : 'bad'}"><dt>Recalculated in this browser</dt><dd>${now}</dd></div></dl>
  <p>${ok ? 'The two copies of this record agree.' : 'One kobo changed the whole fingerprint. The two copies no longer agree.'}</p>
  ${btn('kobo:' + i, more ? 'Restore the record' : 'Add one kobo', {
    kind: 'light small',
    icon: more ? 'refresh' : 'plus',
    attrs: `aria-label="${more ? 'Restore the record: ' : 'Add one kobo: '}${label(i)}"`,
  })}</section>`,
  }
}
// The sample never follows the open case, so say how the totals compare.
function compare(total) {
  const a = app.state.case
  const own = app.role === 'sme'
  const apart = 'These four records are a separate Cedar loan that totals ' + ng(total) + '.'
  if (!a) return `<b>This is a separate example.</b> ${apart} No order in the demo changes them.`
  const list = a.chosen ? [[a.chosen, a.offers[a.chosen]]] : Object.entries(a.offers)
  const same = list.length && list.every(([k, o]) => k === 'cedar' && o.total === total)
  const now = list.map(([k, o]) => ng(o.total) + ' with ' + users[k].name).join(' and ')
  return `<b>${same ? 'Same total, separate loan.' : 'Why the figures differ.'}</b> ${
    own ? 'Your order' : 'The open case'
  } is for ${ng(a.amount)}${now ? ' and totals ' + now : ' and has no quote yet'}. ${apart} ${
    same ? 'Payments you record are not added here.' : 'No choice of lender or amount changes them.'
  }`
}
const steps = [
  ['Cedar sample', 'One simulated release and three receipts. No live case data.'],
  ['Lender submits', 'A test account records each fingerprint. No tokens move.'],
  ['Reconciler confirms', 'A second test account confirms the same fingerprint.'],
  ['You check', 'Change one kobo. The match fails until you restore it.'],
]
export function replay() {
  const lab = app.cache.lab
  const total = lab.amounts.paidKobo
  const records = lab.receipts.map((r, i) => record(lab, r, i))
  const bad = records.flatMap((r, i) => (r.ok ? [] : [label(i)]))
  const n = lab.checks.length
  return {
    title: 'Check the Cedar receipts',
    sub: 'Four saved records from a fictional loan. Change one by a single kobo and see whether the check notices.',
    body: `<div class="stack">
  ${lead({
    label: ['Cedar example', 'Local Ethereum lab', 'No payment rail'],
    state: bad.length ? 'mismatch' : 'match',
    big:
      bad.length > 1
        ? bad.length + ' records do not match'
        : bad.length
          ? bad[0] + ' does not match'
          : 'All four records match',
    text: 'A match shows that two copies agree. It cannot prove payment, delivery, identity or ownership.',
    action: btn('kobo:lead', bad.length ? 'Restore every record' : 'Add one kobo to payment 1', {
      kind: 'leaf',
      icon: bad.length ? 'refresh' : 'plus',
    }),
  })}
  ${notice(compare(total) + (app.role ? ' ' + link(app.home(), 'Back to the workspace') : ''))}
  <div class="even">${records.map(r => r.html).join('')}</div>
  <div class="two">${card(
    `<h2>What a match can and cannot show</h2>` +
      `<p>A fingerprint is a short code worked out from every field in a record. ` +
      `Change any field and the code changes.</p><p>` +
      `<b>It shows</b> that the stored copy and this page hold the same date and amounts.</p><p>` +
      `<b>It cannot show</b> that the invoice is genuine, the goods arrived, ` +
      `the people are who they say, money moved or anyone owns the stock.</p>` +
      `<p>Two accounts could also agree on a wrong entry. ` +
      `Ask for a bank record and proof of delivery.</p>` +
      `<p>The sums run in this browser and the records never leave it. ` +
      `No network, wallet or token is involved.</p>`,
  )}
  ${card(
    `<h2>${lab.summary.passed} of ${n} recorded checks passed</h2>` +
      `<p>The lab is a separate offline page. ` +
      `It repeats every check on a private test chain inside your browser.</p>${goto(
        'ethereum/Valo-Ethereum-Lab.html',
        'Rerun all ' + n + ' checks',
        { kind: 'light', icon: 'out', attrs: 'target="_blank" rel="noopener"' },
      )}<p class="small">Opens a new tab.${
        app.edition === 'demo' ? ' Keep the ethereum folder beside this file.' : ''
      }</p>${details(
        'See the ' + n + ' checks',
        `<p class="small">Names as the lab recorded them. A “commitment” is a fingerprint. ` +
          `An expected refusal counts as a pass.</p><ol class="replay-checks">${lab.checks
            .map(c => `<li>${c}</li>`)
            .join('')}</ol>`,
      )}`,
    'mint',
  )}</div>
  <section class="stack">${eyebrow(
    'How the example was made',
    'Test chain ' + lab.chainId,
  )}<ol class="replay-steps">${steps
    .map(([h, t]) => `<li><b>${h}</b><p>${t}</p></li>`)
    .join('')}</ol></section></div>`,
  }
}
replay.needs = ['lab']
app.use({
  leave(all) {
    if (!all || !app.role) altered.clear()
  },
  actions: {
    async kobo(arg) {
      const all = arg === 'lead'
      const i = all ? 1 : Number(arg)
      if (all && altered.size) altered.clear()
      else if (!altered.delete(i)) altered.add(i)
      app.say(
        !altered.size
          ? 'Match. All four records agree again.'
          : altered.has(i)
            ? label(i) + ': mismatch'
            : label(i) + ': match',
      )
      await app.render()
    },
  },
  help: {
    lab:
      '<p>This page recalculates four saved records from a fictional Cedar loan. ' +
      'Add one kobo to a record and it no longer matches. Restore it and it matches again.</p>' +
      '<p>The records belong to a separate example. They do not follow your order.</p>',
  },
})
