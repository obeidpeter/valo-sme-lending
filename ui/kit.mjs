// Shared markup helpers. Pure string builders with no DOM access at load time, so the landing page can be prerendered.
import { users, months, assess, contact, desk } from '../engine.mjs'
import { calendar } from './guide.mjs'
export const esc = s =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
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
export const kobo = x => Math.round(Number(String(x).replace(/[₦,\s]/g, '')) * 100)
// Artwork. The demo page carries its own copies and swaps these paths for them.
const art = name => globalThis.VALO_ART?.[name] || 'assets/' + name + '.avif'
// A picture in AVIF, with a WebP copy for a browser that cannot show AVIF, such as Safari before 16.
// The WebP copy stays a separate file beside the page, in the demo too, so no visitor carries both.
export const picture = (name, attrs) =>
  `<picture data-art="${name}"><source type="image/avif" srcset="${art(name)}"><img src="assets/${name}.webp" ${attrs}></picture>`
export const pct = (x, n = 2) => (x * 100).toFixed(n) + '%'
export const date = calendar
// Naira as people type it: digits, commas, spaces and at most two decimals.
export const naira = /^\s*₦?[\d,\s]*\d(\.\d{1,2})?\s*$/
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
const icons = {
  arrow: 'M4 12h15m-6-6 6 6-6 6',
  back: 'M20 12H5m6-6-6 6 6 6',
  down: 'M12 4v15m-6-6 6 6 6-6',
  out: 'M7 17 17 7M8 7h9v9',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  refresh: 'M21 4v6h-6M3 20v-6h6M20 10a8.5 8.5 0 0 0-16-2m0 6a8.5 8.5 0 0 0 16 2',
  menu: 'M3 7h18M3 12h18M3 17h18',
  x: 'M6 6l12 12M6 18 18 6',
  tip: 'M12 8h.01M12 12v4M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  warn: 'M12 4 3 20h18ZM12 10v4M12 17h.01',
  done: 'm5 12 4 4L19 6',
  shield: 'M12 3 4 6v6q1 6 8 9 7-3 8-9V6ZM8 12l3 3 5-6',
  lock: 'M6 11h12v9H6ZM9 11V8a3 3 0 0 1 6 0v3',
  calendar:
    'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 3v5M17 3v5M3 11h18',
  store: 'M4 11v9h16v-9M3 10l2-6h14l2 6q-3 4-6 0-3 4-6 0-3 4-6 0ZM10 20v-5h4v5',
  note: 'M6 3h9l4 4v14H5V3h1ZM9 11h6M9 15h4',
  chart: 'M5 18v-5M12 18V4M19 18V8',
  cedar: 'M4 15 12 3l8 12H4ZM12 3v18M5 19h14',
  grove: 'M4 13q11 0 15-10 3 19-11 15M4 21l10-10',
  chain: 'M9 15l6-6M11 6l1-1a5 5 0 0 1 7 7l-2 2m-4 4-1 1a5 5 0 0 1-7-7l2-2',
  full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  wait: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
}
export const ico = (name, size = 18) =>
  `<svg class="ico" aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" ` +
  `fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" ` +
  `stroke-linejoin="round"><path d="${icons[name]}"/></svg>`
// The wordmark is an outline, so no logo font is loaded.
export const logo = (dark = false) =>
  `<span class="brand${dark ? ' dark' : ''}">` +
  `<svg viewBox="0 0 122 34" width="122" height="34" role="img" aria-label="Valo">` +
  `<path class="v1" d="M0 3h9l13 27h-9Z"/><path class="v2" d="M25 3h10L22 30h-9Z"/>` +
  `<path class="v3" d="m13 30 4.55-9.48L22 30Z"/>` +
  `<path class="vw" transform="translate(42 5) scale(.0365)" d="M274 700 17 0H146L347 577L551 ` +
  `0H678L420 700ZM890 712Q828 712 787 691Q746 670 726 635Q706 600 706 559Q706 511 730 476Q755 441 ` +
  `803 422Q851 402 921 402H1048Q1048 362 1037 336Q1026 309 1003 296Q980 283 944 283Q903 283 874 ` +
  `302Q845 320 838 358H720Q726 304 756 266Q786 227 836 206Q885 184 944 184Q1015 184 1065 208Q1115 ` +
  `233 1142 278Q1168 324 1168 388V700H1066L1054 619Q1044 639 1028 656Q1013 673 993 686Q973 698 948 ` +
  `705Q922 712 890 712ZM917 617Q946 617 968 606Q991 596 1008 576Q1024 557 1033 533Q1042 509 1045 ` +
  `482V480H934Q899 480 876 488Q853 497 843 513Q833 529 833 550Q833 571 843 586Q853 601 872 609Q891 ` +
  `617 917 617ZM1288 700V-20H1408V700ZM1769 712Q1697 712 1640 678Q1582 645 1550 586Q1517 526 1517 ` +
  `449Q1517 370 1550 310Q1583 251 1640 218Q1698 184 1770 184Q1842 184 1900 218Q1957 251 1990 ` +
  `310Q2022 369 2022 448Q2022 527 1989 586Q1956 645 1898 678Q1841 712 1769 712ZM1769 609Q1805 609 ` +
  `1834 591Q1864 573 1882 537Q1900 501 1900 448Q1900 395 1882 360Q1865 324 1836 306Q1806 288 1770 ` +
  `288Q1735 288 1705 306Q1675 324 1657 360Q1639 395 1639 448Q1639 501 1657 537Q1675 573 1704 ` +
  `591Q1734 609 1769 609Z"/></svg></span>`
// data-act="name:arg" runs an action. href goes to a page. Use a link for navigation and a button for everything else.
export const btn = (act, label, { kind = '', icon = '', wide = false, attrs = '' } = {}) =>
  `<button type="button" class="btn ${kind}${wide ? ' wide' : ''}" data-act="${act}" ${attrs}>` +
  `<span>${label}</span>${icon ? ico(icon, 17) : ''}</button>`
export const goto = (href, label, { kind = '', icon = 'arrow', wide = false, attrs = '' } = {}) =>
  `<a class="btn ${kind}${wide ? ' wide' : ''}" href="${href}" ${attrs}><span>${label}</span>${icon ? ico(icon, 17) : ''}</a>`
export const link = (href, label, icon = 'arrow') =>
  `<a class="link" href="${href}">${label}${icon ? ico(icon, 15) : ''}</a>`
export const act = (name, label, icon = 'arrow') =>
  `<button type="button" class="link" data-act="${name}">${label}${icon ? ico(icon, 15) : ''}</button>`
export const eyebrow = (...parts) =>
  `<p class="eyebrow">${parts
    .filter(Boolean)
    .map(p => `<span>${p}</span>`)
    .join('<i aria-hidden="true">/</i>')}</p>`
// Every tag carries words as well as colour. tone: '', 'bad', 'wait' or 'quiet'.
export const tag = (text, tone = '') => `<span class="tag ${tone}">${text}</span>`
export const card = (html, kind = '') => `<section class="card ${kind}">${html}</section>`
export const pair = (k, v, tone = '') =>
  `<div class="entry ${tone}"><dt>${k}</dt><dd>${v}</dd></div>`
export const pairs = (...rows) => `<dl class="pairs">${rows.flat().filter(Boolean).join('')}</dl>`
// Stacked figures for a mint side card.
export const facts = (...rows) =>
  `<dl class="facts">${rows
    .filter(Boolean)
    .map(([k, v, tone = '']) => `<div class="${tone}"><dt>${k}</dt><dd>${v}</dd></div>`)
    .join('')}</dl>`
// tone: '' for information, 'bad' for a problem, 'good' for success.
export const notice = (html, tone = '', attrs = '') =>
  `<div class="notice ${tone}" ${attrs}>${ico(tone === 'bad' ? 'warn' : tone === 'good' ? 'done' : 'tip')}<div>${html}</div></div>`
export const details = (summary, html, open = false) =>
  `<details ${open ? 'open' : ''}><summary>${summary}${ico('plus', 16)}</summary><div class="inner">${html}</div></details>`
// caption is read by screen readers. The first column is the row header. Numbers go in columns named in right (default: all but the first).
// Every table stacks into labelled rows on a phone, so nothing scrolls sideways.
export const table = (caption, heads, rows, { right = null, show = false, foot = null } = {}) => {
  const r = i => ((right ? right.includes(i) : i > 0) ? ' class="num"' : '')
  const line = (row, cls = '') =>
    `<tr${cls}>${row
      .map((v, i) =>
        i
          ? `<td${r(i)} data-label="${esc(String(heads[i]).replace(/<[^>]+>/g, ''))}">${v}</td>`
          : `<th scope="row">${v}</th>`,
      )
      .join('')}</tr>`
  return `<table class="table"><caption${show ? '' : ' class="sr"'}>${caption}</caption><thead><tr>${heads
    .map((h, i) => `<th scope="col"${r(i)}>${h}</th>`)
    .join('')}</tr></thead><tbody>${rows.map(x => line(x)).join('')}</tbody>${
    foot ? `<tfoot>${line(foot)}</tfoot>` : ''
  }</table>`
}
// An empty required field is not an error yet, so it starts as valid for assistive software.
const need = 'required aria-invalid="false"'
// Form fields. Every field keeps its label, an optional hint and an error slot that app.fail(error) can fill by name.
/**
 * A labelled input.
 * @param {string} label
 * @param {string} name
 * @param {string | number} [value]
 * @param {{type?: string, hint?: string, attrs?: string, required?: boolean}} [options]
 */
export const field = (
  label,
  name,
  value = '',
  { type = 'text', hint = '', attrs = '', required = true } = {},
) =>
  `<div class="field"><label for="f-${name}">${label}</label>${
    hint ? `<p class="hint" id="h-${name}">${hint}</p>` : ''
  }<input id="f-${name}" name="${name}" type="${type}" value="${esc(value)}" ${required ? need : ''} ${
    hint ? `aria-describedby="h-${name}"` : ''
  } ${attrs}></div>`
export const money = (label, name, value, { hint = '', attrs = '', required = true } = {}) =>
  `<div class="field"><label for="f-${name}">${label}</label>${
    hint ? `<p class="hint" id="h-${name}">${hint}</p>` : ''
  }<div class="naira"><span aria-hidden="true">₦</span>` +
  `<input id="f-${name}" name="${name}" inputmode="decimal" autocomplete="off" ` +
  `value="${esc(value)}" ${required ? need : ''} ${
    hint ? `aria-describedby="h-${name}"` : ''
  } ${attrs}></div></div>`
export const area = (
  label,
  name,
  value = '',
  { hint = '', attrs = '', rows = 4, required = true } = {},
) =>
  `<div class="field"><label for="f-${name}">${label}</label>${
    hint ? `<p class="hint" id="h-${name}">${hint}</p>` : ''
  }<textarea id="f-${name}" name="${name}" rows="${rows}" ${required ? need : ''} ${
    hint ? `aria-describedby="h-${name}"` : ''
  } ${attrs}>${esc(value)}</textarea></div>`
export const select = (label, name, options, value = '', { hint = '', attrs = '' } = {}) =>
  `<div class="field"><label for="f-${name}">${label}</label>${
    hint ? `<p class="hint" id="h-${name}">${hint}</p>` : ''
  }<div class="pick"><select id="f-${name}" name="${name}" ${
    hint ? `aria-describedby="h-${name}"` : ''
  } ${attrs.replace('required', need)}>${options
    .map(([v, t]) => `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${t}</option>`)
    .join('')}</select>${ico('down', 16)}</div></div>`
export const tick = (label, name = 'confirm', { checked = false, required = true } = {}) =>
  `<label class="check">` +
  `<input type="checkbox" name="${name}" ${checked ? 'checked' : ''} ${required ? need : ''}>` +
  `<span>${label}</span></label>`
// data-form="name:arg" runs a form handler. novalidate keeps messages in the page, where app.fail can place them.
export const form = (name, inside, label, { kind = '', icon = '', extra = '' } = {}) =>
  `<form data-form="${name}" class="stack" novalidate><div class="error" role="alert" hidden>` +
  `</div>${inside}<div class="row"><button class="btn ${kind}" type="submit">` +
  `<span>${label}</span>${icon ? ico(icon, 17) : ''}</button>${extra}</div></form>`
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
