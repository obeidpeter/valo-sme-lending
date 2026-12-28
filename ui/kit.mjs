// Shared markup helpers. Pure string builders with no DOM access at load time, so the landing page can be prerendered.
import { users, months, assess, contact, desk } from '../engine.mjs'
import { calendar } from './guide.mjs'
import * as widgets from './widgets.mjs'

// Keep the original imports of the demo and local screens working.
export const esc = widgets.esc
export const picture = widgets.picture
export const ico = widgets.ico
export const logo = widgets.logo
export const btn = widgets.btn
export const goto = widgets.goto
export const link = widgets.link
export const act = widgets.act
export const eyebrow = widgets.eyebrow
export const tag = widgets.tag
export const card = widgets.card
export const pair = widgets.pair
export const pairs = widgets.pairs
export const facts = widgets.facts
export const notice = widgets.notice
export const details = widgets.details
export const table = widgets.table
export const field = widgets.field
export const money = widgets.money
export const area = widgets.area
export const select = widgets.select
export const tick = widgets.tick
export const form = widgets.form
export const accessLayout = widgets.accessLayout

// A handler's name stays in one piece when a line has to break. named does that for every name in a text.
export const whole = name => `<span class="whole">${name}</span>`
export const named = html => desk.reduce((s, n) => s.replaceAll(n, whole(n)), html)
// Kobo to naira. Kobo digits appear only when they are not zero, or when full is true.
export const ng = (k, full = false) =>
  (k < 0 ? '−₦' : '₦') +
  (Math.abs(k) / 100).toLocaleString('en-GB', {
    minimumFractionDigits: full || k % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  })
export const kobo = x =>
  naira.test(x) ? Math.round(Number(String(x).replace(/[₦,\s]/g, '')) * 100) : Number.NaN
export const pct = (x, n = 2) => (x * 100).toFixed(n) + '%'
export const date = calendar
// Accept plain digits or consistent groups of three. Check before removing separators.
export const naira = /^\s*(?:₦\s*)?(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,3}(?:\s\d{3})+)(?:\.\d{1,2})?\s*$/
// Text someone typed. It may wrap anywhere, so it never widens a page. Figures and labels stay whole.
export const typed = x => `<span class="typed">${esc(x)}</span>`
export const oneLine = x =>
  String(x ?? '')
    .replace(/\s+/g, ' ')
    .trim()
// A few invented words from one field. When they cannot be used, the message names the field and the fix.
export const words = (x, field, lead = '') => {
  const t = oneLine(x)
  const no =
    t.length < 2 || /[<>]/.test(t)
      ? 'Use a few plain words, without < or >.'
      : contact(t)
        ? 'Leave out email addresses and long numbers. Use invented details only.'
        : ''
  if (no) throw Object.assign(Error(no), { field })
  return lead + t
}
export const simulation = 'Simulation only · No money moves'
export const lender = k =>
  `<span class="lender"><span class="mark ${k}">${ico(k, 18)}</span>${users[k].name}</span>`
// Monthly bars with the figure inside each bar. The matching table carries the same numbers for everyone else.
export const bars = rows => {
  const c = assess(rows)
  const max = Math.max(...c.sales, 1)
  return `<div class="bars" role="img" aria-label="Adjusted receipts by month. ${c.sales
    .map((v, i) => months[i] + ' ' + ng(v * 100))
    .join(', ')}.">${c.sales
    .map(
      (v, i) =>
        `<div><i style="height:${Math.max(26, Math.round((118 * v) / max))}px"><b>${(
          v / 1e6
        ).toFixed(v < 1e8 ? 1 : 0)}m</b></i><span>${months[i]}</span></div>`,
    )
    .join('')}</div>`
}
export const crumbs = (...parts) =>
  `<p class="crumbs">${parts
    .filter(Boolean)
    .map(p => `<span>${p}</span>`)
    .join('<i aria-hidden="true">·</i>')}</p>`
