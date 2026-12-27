// All money in integer kobo. This module is also bundled into the offline sandbox.
export const users = {
  sme: { label: 'SME owner', name: 'Ada Okoro' },
  cedar: { label: 'Lender A', name: 'Cedar Finance' },
  grove: { label: 'Lender B', name: 'Grove Credit' },
  fund: { label: 'Capital provider', name: 'Naira Treasury' },
  ops: { label: 'Operations', name: 'Operations desk' },
}
export const banks = ['cedar', 'grove']
export const months = ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const fields = [
  'credits',
  'transfers',
  'duplicates',
  'reversals',
  'loans',
  'expenses',
  'debt',
]
// Sandbox price ceiling. 12% flat for 90 days is about 100% effective annual cost on three instalments.
// A placeholder policy. Live pricing limits need lender and counsel approval.
export const maxBps = 1200
export const minAmount = 10000000
// Fictional shops for the sample profiles. The simulated registry holds these codes only.
export const businesses = [
  {
    name: 'Wuse Stockroom',
    market: 'Wuse Market, Abuja',
    trade: 'Household goods',
    reg: 'DEMO-2048',
    purpose: 'Restock household goods for retail orders',
  },
  {
    name: 'Karu Home Supplies',
    market: 'Gudu Market, Abuja',
    trade: 'Bathroom fittings',
    reg: 'DEMO-3160',
    purpose: 'Restock bathroom fittings for retail orders',
  },
  {
    name: 'Garki Pantry',
    market: 'Garki Market, Abuja',
    trade: 'Dry groceries',
    reg: 'DEMO-4275',
    purpose: 'Restock rice, beans and cooking oil',
  },
]
export const stages = [
  'new',
  'draft',
  'review',
  'offers',
  'accepted',
  'active',
  'late',
  'dispute',
  'settled',
]
// Named reviewers and case handlers are placeholders. No real staff.
export const reviewers = { cedar: 'Cedar reviewer 01', grove: 'Grove reviewer 01' }
// Operations has two handlers, so the one who checks a payment query is never the one who holds it.
export const desk = ['Operations · 01', 'Operations · 02']
// A journal check counts while the handler who made it holds the ticket. One that names nobody does not count:
// a case saved before each handler had an account holds such checks.
export const checked = t => !!t.checks.journal && !!t.owner && t.checks.by === t.owner
// A second review counts when it covers a check that counts and comes from the other handler.
export const reviewed = t =>
  checked(t) && desk.includes(t.checks.second) && t.checks.second !== t.owner
const sampleOrder = { sales: 224000000, costs: 8000000, saleDay: 45 }
export const sample = [4800000, 5100000, 5000000, 5300000, 5200000, 5600000].map(n => [
  n + 500000,
  200000,
  100000,
  50000,
  150000,
  3000000,
  200000,
])
export function check(ok, msg = 'Action unavailable', status = 400) {
  if (!ok) throw Object.assign(new Error(msg), { status })
}
function requireRole(ok) {
  check(ok, 'Permission denied', 403)
}
// Everything here is invented, so an email address or a phone, bank or identity number has no place in it.
// Dates, times and amounts are fine, so they are blanked first and their digits never count as a number.
//
// Each pattern below applies only where the text just before it fits: a time is not the tail of a longer
// number, for example. A look-behind would say that in one pattern, but Safari before 16.4 cannot parse one
// and would then run none of this file. So blank() tries each [not straight after, pattern] pair place by place.
const blank = (text, word, ...rules) => {
  let out = ''
  let i = 0
  while (i < text.length) {
    let end = 0
    for (const [notAfter, pattern] of rules) {
      if (notAfter.test(text.slice(Math.max(0, i - 2), i))) continue
      pattern.lastIndex = i
      if (pattern.test(text)) {
        end = pattern.lastIndex
        break
      }
    }
    if (end > i) {
      out += word
      i = end
    } else out += text[i++]
  }
  return out
}
const time = [/[\d:]$/, /([01]?\d|2[0-3]):[0-5]\d(?![\d:])/y]
// Year first or day first, with one kind of mark between the parts.
const day = [
  /[\d./-]$/,
  /((19|20)\d\d([-./])(0?[1-9]|1[0-2])\3(0?[1-9]|[12]\d|3[01])|(0?[1-9]|[12]\d|3[01])([-./])(0?[1-9]|1[0-2])\7((19|20)?\d\d))(?![./-]?\d)/y,
]
const kobo = [/[\d.]$/, /[1-9]\d{0,8}\.\d\d(?!\.?\d)/uy]
const thousands = [/[+\d] ?$/, /[1-9]\d{0,2}( \d{3}){1,2}(?![ \p{Pd}]?\d)/uy]
const address = /\S@\S|@\s*[\p{L}\d.-]+\.\p{L}{2}|[([]at[)\]]/iu
const numbers = [
  // Ten digits in a row
  /\d{10}/u,
  // Eleven digits in groups
  /(\d[\s()_\p{Pd}]*){11}/u,
  // Sixteen digits in fours: a card
  /[3-6]\d{3}[./](\d{4}[./]){2}\d{4}/u,
  // A number that starts with + or with 234
  /(\+|(^|\D)234)([\s.()/_\p{Pd}]*\d){10}/u,
  // A mobile number with any marks between its digits
  /(^|\D)0[\s.:()/_\p{Pd}]*[789][\s.:()/_\p{Pd}]*[01](([\s.:()/_\p{Pd}]|,(?!\s))*\d){8}/u,
  // An account number that starts with 0
  /(^|[^\p{L}\p{Pd}\d.,])0(\s?\d){9}/u,
]
const plain = s => {
  const text = String(s)
    .normalize('NFKC')
    .replace(/\p{Cf}/gu, '')
  return blank(blank(blank(text, 'time', time), 'date', day), 'amount', kobo, thousands)
}
export const contact = s => {
  const t = plain(s)
  return address.test(t) || numbers.some(pattern => pattern.test(t))
}
function line(s, n = 120) {
  check(
    typeof s === 'string' && s.trim().length > 1 && s.length <= n && !/[<>\x00-\x1f]/.test(s),
    'Enter a short, plain-text description.',
  )
  check(!contact(s), 'Use invented details only. Leave out email addresses and long numbers.')
  return s.trim()
}
function positive(i, limit, label = 'amount') {
  check(Number.isSafeInteger(i) && i > 0 && i <= limit, 'Invalid ' + label + '.')
  return i
}
const floor = Math.floor
const median = v => {
  const a = [...v].sort((x, y) => x - y)
  return (a[2] + a[3]) / 2
}
// shock is the percentage fall in sales. Costs and existing debt stay fixed.
export function assess(rows, shock = 10) {
  check(
    Number.isInteger(shock) && shock >= 0 && shock <= 100,
    'Choose a sales fall between 0% and 100%.',
  )
  check(Array.isArray(rows) && rows.length === 6, 'Six months of data are required.')
  for (const row of rows)
    check(
      Array.isArray(row) &&
        row.length === 7 &&
        row.every(v => Number.isInteger(v) && v >= 0 && v <= 1e9),
      'Use whole naira amounts up to 1 billion.',
    )
  const sales = rows.map(([c, t, p, r, l]) => c - t - p - r - l)
  check(
    sales.every(v => v >= 0),
    'Excluded credits cannot exceed gross credits.',
  )
  const inflow = median(sales)
  const outflow = median(rows.map(r => r[5]))
  const debt = Math.max(...rows.map(r => r[6]))
  const stressed = floor(inflow * (100 - shock))
  const stress = stressed - outflow * 100 - debt * 100
  const cap = Math.max(0, floor((stress * 2) / 3))
  // The largest order whose three payments, at an illustrative 9%, all stay within the ceiling.
  const max = floor((cap * 3) / 109) * 100
  return {
    sales,
    inflow,
    outflow,
    debt,
    shock,
    stressed,
    stress,
    cap,
    max: Math.min(1000000000, max),
  }
}
// Reads a pasted statement and names the row, the problem and the fix. Nothing is guessed or repaired.
export function readStatement(text) {
  const errors = []
  const rows = []
  const lines = String(text)
    .replace(/^\uFEFF/, '')
    .trimEnd()
    .split(/\r?\n/)
  const names = [
    'Gross credits',
    'Transfers',
    'Duplicates',
    'Reversals',
    'Loan proceeds',
    'Expenses',
    'Debt',
  ]
  const say = (line, month, problem, fix) => {
    errors.push({ line, month, problem, fix })
  }
  const count = lines.length
  if (count > 40) {
    say(
      1,
      'Statement',
      'Found ' + count + ' rows.',
      'Keep six rows, one for each month from Jul to Dec.',
    )
    return { rows: null, errors }
  }
  const word = x =>
    (
      x
        .trim()
        .replace(/^["']/, '')
        .match(/^[a-z]+/i)?.[0] || ''
    )
      .slice(0, 3)
      .toLowerCase()
  const named = lines.map(x => months.findIndex(m => word(x) === m.toLowerCase()))
  const on = months.map((_, j) => named.flatMap((x, i) => (x === j ? [i] : [])))
  const gaps = months.filter((_, j) => !on[j].length) // The rows that name each month
  const bare = i => named[i] < 0 && !/\d/.test(lines[i]) // An empty line or a heading
  // A row can carry the wrong name. Until every row has a month of its own, no month is called missing and no row is condemned.
  const sure = named.every((x, i) => x >= 0 || bare(i)) && on.every(x => x.length < 2)
  // The longest run of months already in order stays. The other rows move.
  const seen = named.filter(x => x >= 0)
  let stay = []
  if (sure)
    for (let s = 1; s < 1 << seen.length; s++) {
      const run = seen.filter((_, i) => (s >> i) & 1)
      if (run.length > stay.length && run.every((x, i) => !i || x > run[i - 1])) stay = run
    }
  lines.forEach((full, i) => {
    const raw = full.trim()
    const n = i + 1
    const own = named[i]
    const month = months[own]
    const [mo, ...cells] = raw.split(',').map(x => x.trim())
    const found = '“' + mo.slice(0, 12) + '”'
    if (bare(i))
      return say(n, raw ? 'Heading' : 'Empty line', 'This line has no figures.', 'Delete it.')
    if (own < 0) {
      const none = /^\d{3,}$|^$/.test(mo.split(/[\s;]/)[0])
      const eg = 'the month it is for, such as ' + (gaps[0] || 'Jul')
      return say(
        n,
        'Name',
        none
          ? 'This row has no month name.'
          : 'Expected a month from Jul to Dec but found ' + found + '.',
        (!none
          ? 'Change that to ' + eg + '.'
          : mo
            ? 'Start it with ' + eg + ', and a comma.'
            : 'Write ' + eg + ', before the first comma.') +
          ' If it is for none of them, delete the row.',
      )
    }
    if (on[own][1] !== undefined) {
      const rest = on[own].slice(0, -1).map(x => x + 1)
      const many = rest.length > 1
      return i < on[own].at(-1)
        ? 0
        : say(
            n,
            month,
            'This month is also on row' +
              (many ? 's ' + rest.slice(0, -1).join(', ') + ' and ' : ' ') +
              rest.at(-1) +
              (gaps[0] && gaps.length < 3 ? ', and no row starts with ' + gaps.join(' or ') : '') +
              '.',
            'If one of them is for another month, change its name. If not, keep the right one and delete the other' +
              (many ? 's.' : '.'),
          )
    }
    if (sure && !stay.includes(own)) {
      const above = months[Math.max(-1, ...stay.filter(x => x < own))]
      const below = months[Math.min(6, ...stay.filter(x => x > own))]
      return say(
        n,
        month,
        'This row is out of order.',
        !above
          ? 'Move it to the top, above ' + below + '.'
          : !below
            ? 'Move it to the end, below ' + above + '.'
            : 'Move it between ' + above + ' and ' + below + '.',
      )
    }
    if (/[\t;"']/.test(raw))
      return say(
        n,
        month,
        'The amounts are not separated by commas alone.',
        'Put one comma between amounts and remove any tabs, semicolons or quote marks.',
      )
    if (mo !== month)
      return say(
        n,
        month,
        'Expected ' + month + ' but found ' + found + '.',
        'Write the month as ' + month + ', followed by a comma.',
      )
    if (cells.length < 7 && cells.some(x => /\d\s+\d/.test(x)))
      return say(
        n,
        month,
        'The amounts are not separated by commas alone.',
        'Put one comma between amounts and remove any spaces inside or between them.',
      )
    if (cells.length !== 7)
      return say(
        n,
        month,
        'Found ' + cells.length + ' amounts. Each month needs 7 amounts.',
        cells.length > 7
          ? 'Remove extra amounts, commas inside a figure and any comma at the end.'
          : 'Use 0 where there is nothing to record.',
      )
    const wrong = cells.findIndex(x => !/^\d+$/.test(x))
    if (wrong >= 0)
      return cells[wrong]
        ? say(
            n,
            month,
            names[wrong] + ' is not a whole naira amount.',
            /[a-z]/i.test(cells[wrong])
              ? 'Write the full amount in figures, such as 5700000.'
              : 'Remove signs, spaces and decimals.',
          )
        : say(n, month, names[wrong] + ' has no amount.', 'Enter 0 if there is nothing to record.')
    const row = cells.map(Number)
    const big = row.findIndex(v => v > 1e9)
    if (big >= 0)
      return say(n, month, names[big] + ' is above 1 billion.', 'Enter naira, not kobo.')
    if (row[1] + row[2] + row[3] + row[4] > row[0])
      return say(
        n,
        month,
        'Excluded receipts are larger than gross credits.',
        'Check that no receipt is excluded twice.',
      )
    rows.push(row)
  })
  let end = count
  if (sure)
    months.forEach((month, j) => {
      if (on[j].length) return
      const k = named.findIndex(x => x > j && stay.includes(x))
      say(
        k < 0 ? ++end : k + 1,
        month,
        'This month is missing.',
        'Add ' + month + ' followed by 7 amounts' + (k < 0 ? '.' : ', above row ' + (k + 1) + '.'),
      )
    })
  return { rows: errors.length ? null : rows, errors: errors.sort((x, y) => x.line - y.line) }
}
export function terms(amount, bps) {
  positive(amount, 1000000000)
  check(amount % 100 === 0, 'Loan principal must use whole naira.')
  check(
    Number.isInteger(bps) && bps >= 100 && bps <= maxBps,
    'Choose a 90-day rate between 1% and ' + maxBps / 100 + '%.',
  )
  const fee = floor((amount * 150 + 5000) / 10000)
  const charge = floor((amount * bps + 5000) / 10000)
  const total = amount + charge
  const first = Math.round(total / 3)
  const interest = Math.round(charge / 3)
  const instalments = [0, 1, 2].map(i => ({
    day: (i + 1) * 30,
    amount: i === 2 ? total - 2 * first : first,
    interest: i === 2 ? charge - 2 * interest : interest,
  }))
  let low = 0
  let high = 1
  for (let i = 0; i < 48; i++) {
    const r = (low + high) / 2
    const pv = instalments.reduce((s, a) => s + a.amount / (1 + r) ** (a.day / 30), 0)
    if (pv > amount) low = r
    else high = r
  }
  return { amount, bps, charge, fee, total, instalments, annual: (1 + low) ** (365 / 30) - 1 }
}
// Order profit before tax. The order value is the amount borrowed.
export function economics({ amount, bps, sales, costs }) {
  check(
    Number.isSafeInteger(sales) && sales >= 0 && sales <= 1e11,
    'Enter expected sales in naira.',
  )
  check(
    Number.isSafeInteger(costs) && costs >= 0 && costs <= 1e11,
    'Enter other costs in naira, or 0.',
  )
  const t = terms(amount, bps)
  const breakEven = amount + costs + t.charge
  return {
    ...t,
    sales,
    costs,
    margin: sales - amount,
    profit: sales - breakEven,
    breakEven,
    markup: breakEven / amount - 1,
  }
}
// Would sales from this order alone cover each payment on its date?
export function timing(t, { sales, costs, saleDay }) {
  let cash = saleDay > 0 ? 0 : sales - costs
  let sold = saleDay <= 0
  return t.instalments.map(i => {
    if (!sold && saleDay <= i.day) {
      cash += sales - costs
      sold = true
    }
    const covered = cash >= i.amount
    const short = covered ? 0 : i.amount - Math.max(0, cash)
    cash -= i.amount
    return { day: i.day, amount: i.amount, covered, short }
  })
}
// Compares each payment with the stressed monthly ceiling. A negative gap is a shortfall.
export function strain(rows, t, shock = 10) {
  const { cap } = assess(rows, shock)
  return t.instalments.map(i => ({ day: i.day, amount: i.amount, cap, gap: cap - i.amount }))
}
// Splits a payment before it is posted. Oldest unpaid instalment first, interest before principal.
export function allocate(plan, amount) {
  const rows = []
  let left = amount
  for (const p of plan) {
    if (!p.open || !left) continue
    const interest = Math.min(left, p.openInterest)
    left -= interest
    const principal = Math.min(left, p.openPrincipal)
    left -= principal
    rows.push({ no: p.no, day: p.day, interest, principal, open: p.open - interest - principal })
  }
  const sum = k => rows.reduce((n, r) => n + r[k], 0)
  const interest = sum('interest')
  const principal = sum('principal')
  return {
    rows,
    interest,
    principal,
    left: plan.reduce((n, p) => n + p.open, 0) - interest - principal,
  }
}
// Describes the borrower's quotes without recommending one. A saving needs two live, different totals.
export function choices(view) {
  const a = view.case
  if (!a)
    return { state: 'none', live: [], held: [], waiting: [], declined: [], lowest: null, saving: 0 }
  const off = view.unavailable || []
  const asked = view.selected || []
  const live = Object.entries(a.offers)
    .filter(([k]) => !off.includes(k))
    .sort((x, y) => x[1].total - y[1].total)
  const held = Object.keys(a.offers).filter(k => off.includes(k))
  const declined = Object.keys(a.declines)
  const waiting = asked.filter(k => !off.includes(k) && !a.offers[k] && !a.declines[k])
  const stopped = asked.filter(k => off.includes(k) && !a.declines[k]) // paused before or after quoting
  const [x, y] = live
  const state = a.chosen
    ? 'chosen'
    : a.status === 'Verification'
      ? 'verification'
      : live.length > 1
        ? x[1].total === y[1].total
          ? 'tie'
          : 'two'
        : live.length
          ? 'one'
          : waiting.length
            ? 'waiting'
            : stopped.length
              ? 'paused'
              : 'declined'
  return {
    state,
    live,
    held,
    stopped,
    waiting,
    declined,
    lowest: state === 'two' ? x[0] : null,
    saving: state === 'two' ? y[1].total - x[1].total : 0,
  }
}
// Who must move the case next, as a role word only. Accounts that cannot see the file still learn who they wait for.
function turn(s, actor) {
  const who = mover(s, actor)
  return who === 'sme' && s.paused.includes('sme') ? 'ops' : who // Only Operations can restore a paused owner.
}
function mover(s, actor) {
  const a = s.case
  const off = k => s.paused.includes(k)
  if (!a || (banks.includes(actor) && !s.selected.includes(actor))) return 'sme'
  if (a.status === 'Verification') return 'ops'
  if (banks.includes(actor)) return 'none'
  if (a.chosen) return a.funded ? 'sme' : off(a.chosen) ? 'ops' : 'lender'
  if (Object.keys(a.requests).some(k => !off(k))) return 'sme'
  const { state } = choices({ ...s, unavailable: s.paused })
  return state === 'waiting' ? 'lender' : state === 'paused' ? 'ops' : 'sme'
}
// One receipt reference, however it was typed. Case, spaces, invisible characters and dash styles do not make a new one.
const refKey = ref =>
  ref
    .normalize('NFKC')
    .replace(/[\s\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, '')
    .replace(/[\p{Pd}\u2212]/gu, '-')
    .toUpperCase()
export const receiptFor = (receipts, ref) =>
  (receipts || []).find(r => refKey(r.ref) === refKey(ref))
// Compares a reported receipt with the case journal. Reference and amount must both agree.
export const matchReceipt = (receipts, x) => {
  const r = receiptFor(receipts, x.ref)
  return !r ? 'No matching entry' : r.amount === x.amount ? 'Entry found' : 'Amount differs'
}
// A lender counts only the order's own changes and the answers sent to it, never a rival's questions.
const inputsFor = (a, bank) => a.inputs - a.notes.filter(n => n.bank !== bank).length
export function base() {
  return {
    version: 0,
    paused: [],
    day: 0,
    org: null,
    rows: sample,
    selected: banks,
    case: null,
    tickets: [],
    audit: [],
    journal: [],
    commitment: 1000000000,
  }
}
export function summary(s) {
  const a = s.case
  const t = a?.funded ? a.offers[a.chosen] : null
  const paid = a?.paid || 0
  let used = 0
  let earned = 0
  let due = 0
  let lateDays = 0
  const plan = (t?.instalments || []).map((i, n) => {
    const received = Math.max(0, Math.min(i.amount, paid - used))
    used += i.amount
    earned += Math.min(i.interest, received)
    const open = i.amount - received
    if (i.day <= s.day) due += open
    if (i.day < s.day && open) lateDays = Math.max(lateDays, s.day - i.day)
    const openInterest = Math.max(0, i.interest - received)
    return { ...i, no: n + 1, received, open, openInterest, openPrincipal: open - openInterest }
  })
  const items = plan
    .filter(i => i.open && i.day < s.day)
    .map(i => ({
      no: i.no,
      day: i.day,
      late: s.day - i.day,
      open: i.open,
      interest: i.openInterest,
      principal: i.openPrincipal,
    }))
  const add = k => items.reduce((n, i) => n + i[k], 0)
  const overdue = {
    count: items.length,
    total: add('open'),
    interest: add('interest'),
    principal: add('principal'),
    items,
  }
  const outstanding = t ? t.total - paid : 0
  const deployed = t ? t.amount - (paid - earned) : 0
  let status = a?.status || 'Draft'
  if (t)
    status = !outstanding ? 'Repaid' : a.defaulted ? 'Default' : lateDays ? 'Overdue' : 'Current'
  const booked = a?.chosen ? a.offers[a.chosen] : null
  return {
    status,
    paid,
    earned,
    deployed,
    due,
    lateDays,
    plan,
    outstanding,
    commitment: s.commitment,
    available: s.commitment - deployed - (booked && !t ? booked.amount : 0),
    reserved: booked && !t ? booked.amount : 0,
    projected: t?.charge || 0,
    fee: t?.fee || 0,
    overdue,
    // Overdue, declared default, book value and the legal claim are four different numbers.
    defaulted: a?.defaulted && !a.written ? deployed : 0,
    book: t && !a.written ? deployed : 0,
    claim: outstanding,
    claimPrincipal: a?.written ? deployed : 0,
    disputes: s.tickets.filter(x => x.kind === 'payment' && x.status !== 'Resolved').length,
    loss: a?.written || 0,
    recovered: a?.recovered || 0,
    principal: t?.amount || 0,
  }
}
// Journal perspective is the simulated funding lender. The fee is a separate expense.
// Recognise interest on receipt in this cash-basis illustration. No accrual or ECL reporting.
function post(s, kind, dr, cr, amount) {
  if (!amount) return
  positive(amount, 2e9)
  s.journal.push({ no: s.journal.length + 1, day: s.day, kind, dr, cr, amount })
}
// at is the host's clock, recorded beside the simulated day. The rules never read it.
// seat says which Operations handler acts: 0 or 1. The host takes it from the account, never from the request.
// There is no default, so a host that leaves it out names nobody and Operations can only move the sample date.
// A demo control that moves the date for another persona passes null.
export function change(previous, actor, d, at = null, seat = null) {
  const s = structuredClone(previous)
  const a = s.case
  const role = Object.hasOwn(users, actor)
  requireRole(role && !s.paused.includes(actor))
  const sme = actor === 'sme'
  const op = actor === 'ops'
  const me = op && Number.isInteger(seat) ? desk[seat] : undefined
  // Every Operations decision belongs to one handler. Only moving the sample date does not.
  requireRole(!op || me || d.action === 'advance')
  const signed = me ? { by: me } : {}
  const bank = banks.includes(actor)
  const review = bank && s.selected.includes(actor) && a?.status === 'Review'
  let event = ''
  const calc = assess(s.rows)
  const m = summary(s)
  const record = (action, reason, extra = {}) =>
    a.reviews.push({
      no: a.reviews.length + 1,
      bank: actor,
      reviewer: reviewers[actor],
      action,
      inputs: inputsFor(a, actor),
      day: s.day,
      at,
      reason,
      ...extra,
    })
  const ticket = (who, states) => {
    requireRole(who && Number.isInteger(d.id) && s.tickets[d.id])
    const t = s.tickets[d.id]
    check(states.includes(t.status), 'This case has already moved on.', 409)
    return t
  }
  const note = (t, event) => t.log.push({ day: s.day, at, actor, ...signed, event })
  // Once a ticket has a handler, only that handler works it. The other one reviews it or takes it over.
  const held = t =>
    check(!t.owner || t.owner === me, t.owner + ' holds this ticket. Take it over first.')
  // Anyone at the desk may acknowledge a new ticket. Every later step belongs to its handler.
  const mine = t => {
    check(t.owner, 'Assign a handler first.')
    held(t)
  }
  const open = (kind, q, receipt = null) => {
    const t = {
      no: s.tickets.length + 7,
      kind,
      q,
      receipt,
      status: 'Open',
      owner: null,
      day: s.day,
      due: s.day + 2,
      checks: {},
      answer: '',
      outcome: '',
      log: [],
    }
    s.tickets.push(t)
    note(t, 'Opened')
    return t
  }
  switch (d.action) {
    case 'access':
      requireRole(
        op && typeof d.user === 'string' && Object.hasOwn(users, d.user) && d.user !== 'ops',
      )
      check(
        typeof d.pause === 'boolean' && d.pause !== s.paused.includes(d.user),
        'Access is already set.',
      )
      if (d.pause) s.paused.push(d.user)
      else s.paused = s.paused.filter(u => u !== d.user)
      event = users[d.user].label + (d.pause ? ' access paused' : ' access restored')
      break
    case 'profile':
      requireRole(sme && !a)
      s.org = { name: line(d.name, 55), market: line(d.market, 45), reg: line(d.reg, 32) }
      check(/^DEMO-[0-9]{4}$/.test(s.org.reg), 'Use a fictional code such as DEMO-2048.')
      event = 'Business profile saved'
      break
    case 'statement':
      requireRole(sme && !a)
      assess(d.rows)
      s.rows = d.rows
      event = 'Cash-flow records updated'
      break
    case 'apply':
      requireRole(sme && !a)
      check(s.org, 'Register the business first.')
      check(d.consent === true, 'Confirm consent to share this application.')
      check(
        Array.isArray(d.selected) && d.selected.length && d.selected.every(x => banks.includes(x)),
        'Choose a lender.',
      )
      s.selected = [...new Set(d.selected)]
      positive(d.amount, 1000000000)
      check(
        d.amount >= 10000000 && d.amount % 100 === 0,
        'Choose a whole-naira amount of at least ₦100,000.',
      )
      check(
        d.amount <= calc.max,
        'Above the indicative limit. Correct the statement, lower the request or ask for review.',
      )
      s.case = {
        amount: d.amount,
        purpose: line(d.purpose),
        status: 'Verification',
        order: d.sales === undefined ? null : order(d),
        inputs: 1,
        offers: {},
        declines: {},
        requests: {},
        notes: [],
        reviews: [],
        paid: 0,
      }
      event = 'Application submitted'
      break
    case 'estimate':
      // Changes the owner's own profit estimate. Quotes and limits stay as they are.
      requireRole(sme && a && !a.funded)
      {
        const o = order(d)
        check(
          Object.keys(o).some(k => o[k] !== a.order?.[k]),
          'These figures are already saved.',
        )
        a.order = o
      }
      a.inputs++
      event = 'Order estimate updated'
      break
    case 'withdraw':
      requireRole(sme && a && !a.chosen)
      s.selected = []
      s.case = null
      event = 'Application withdrawn and sharing stopped'
      break
    case 'verify':
      requireRole(op && a?.status === 'Verification')
      check(d.verified === true, 'Review the simulated business file first.')
      a.status = 'Review'
      event = 'Business verified for demo'
      break
    case 'return':
      requireRole(op && a?.status === 'Verification')
      {
        const t = open('return', 'Verification review')
        t.owner = me
        t.answer = line(d.reason)
        t.status = 'Resolved'
        t.outcome = 'returned'
        t.file = {
          amount: a.amount,
          purpose: a.purpose,
          ...a.order,
          selected: s.selected,
          reg: s.org.reg,
          shop: s.org.name,
        }
        note(t, 'Returned with a reason')
      }
      s.case = null
      event = 'Application returned for correction'
      break
    case 'request':
      requireRole(review && !a.declines[actor] && !a.offers[actor])
      a.requests[actor] = line(d.reason)
      record('request', a.requests[actor])
      event = 'Information requested'
      break
    case 'reply':
      requireRole(sme && a?.status === 'Review' && banks.includes(d.bank) && a.requests[d.bank])
      a.notes.push({ bank: d.bank, text: line(d.text) })
      delete a.requests[d.bank]
      a.inputs++
      event = 'Information supplied'
      break
    case 'offer': {
      requireRole(review && !a.declines[actor] && !a.requests[actor])
      const t = terms(a.amount, d.bps)
      check(
        t.instalments.every(i => i.amount <= calc.cap),
        'This price exceeds the instalment limit.',
      )
      const old = a.offers[actor]
      a.offers[actor] = {
        ...t,
        revision: s.version + 1,
        reason: line(d.reason),
        day: s.day,
        edition: (old?.edition || 0) + 1,
        was: old?.total || null,
        wasBps: old?.bps || null,
      }
      record(old ? 'revise' : 'offer', a.offers[actor].reason, { bps: d.bps, total: t.total })
      event = old ? 'Terms revised' : 'Terms offered'
      break
    }
    case 'decline':
      requireRole(review && !a.declines[actor])
      a.declines[actor] = line(d.reason)
      record('decline', a.declines[actor])
      delete a.offers[actor]
      delete a.requests[actor]
      event = 'Application declined'
      break
    case 'accept':
      requireRole(sme && a?.status === 'Review' && !a.chosen)
      check(
        banks.includes(d.bank) && a.offers[d.bank]?.revision === d.revision && d.revision,
        'Terms changed. Reopen the offer.',
        409,
      )
      check(d.confirm === true, 'Confirm the terms before accepting.')
      check(!s.paused.includes(d.bank), 'This lender has been paused. Contact operations.')
      check(a.amount <= s.commitment, 'Insufficient available capital.')
      a.chosen = d.bank
      a.status = 'Accepted'
      event = 'Offer accepted'
      break
    case 'cancel':
      // Nothing is paid before release. Either party may back out and the case reopens for review.
      requireRole(a?.status === 'Accepted' && (sme || actor === a.chosen))
      if (bank) {
        a.declines[actor] = line(d.reason)
        record('decline', a.declines[actor])
        delete a.offers[actor]
      }
      delete a.chosen
      a.status = 'Review'
      event = bank
        ? 'Funding declined before disbursement'
        : 'Acceptance cancelled before disbursement'
      break
    case 'release':
      requireRole(bank && a?.chosen === actor && a.status === 'Accepted')
      a.funded = true
      a.status = 'Funded'
      record('release', d.reason ? line(d.reason) : 'Accepted terms and sample evidence checked')
      post(s, 'Disbursement', 'Principal', 'Cash', a.amount)
      post(s, 'Platform fee', 'Origination expense', 'Cash', a.offers[actor].fee)
      event = 'Inventory loan disbursed'
      break
    case 'payment': {
      requireRole((sme || op) && a?.funded)
      const ref = line(d.ref, 45)
      check(!receiptFor(a.receipts, ref), 'This receipt has already been applied.', 409)
      const p = positive(d.amount, m.outstanding, 'payment. Check the outstanding balance')
      a.paid += p
      const interest = summary(s).earned - m.earned
      const principal = p - interest
      ;(a.receipts ??= []).push({ ref, day: s.day, amount: p, principal, interest })
      post(
        s,
        a.defaulted ? 'Recovery' : 'Repayment',
        'Cash',
        a.written ? 'Recovery income' : 'Principal',
        principal,
      )
      if (a.written) a.recovered = (a.recovered || 0) + principal
      post(s, 'Interest', 'Cash', 'Interest income', interest)
      event = a.defaulted ? 'Recovery recorded' : 'Payment recorded'
      break
    }
    case 'advance':
      requireRole(op && a?.funded && m.outstanding > 0)
      s.day += positive(d.days, 180, 'number of days')
      check(s.day <= 730, 'The scenario is limited to two years.')
      event = 'Scenario advanced by ' + d.days + ' days'
      break
    case 'default':
      requireRole(bank && a?.chosen === actor && a.funded && !a.defaulted)
      check(m.lateDays >= 90, 'A payment must be at least 90 days late in this demo.')
      check(
        !m.disputes || d.reviewed === true,
        'A payment query is open. Confirm you have checked it first.',
      )
      a.defaulted = true
      a.cause = line(d.reason)
      record('default', a.cause)
      event = 'Default recorded'
      break
    case 'writeoff':
      requireRole(op && a?.defaulted && !a.written && m.deployed > 0)
      a.written = m.deployed
      post(s, 'Write-off', 'Credit loss', 'Principal', m.deployed)
      event = 'Principal written off'
      break
    case 'ticket': {
      requireRole(sme)
      const kind = d.kind || 'other'
      const q = line(d.text, 240)
      check(['payment', 'decision', 'other'].includes(kind), 'Choose what the query is about.')
      let receipt = null
      if (kind === 'payment') {
        check(d.ref && d.amount, 'Attach the sample receipt reference and amount.')
        receipt = {
          ref: line(d.ref, 45),
          amount: positive(d.amount, 1000000000, 'receipt amount'),
          day: s.day,
        }
      }
      open(kind, q, receipt)
      event = 'Support case opened'
      break
    }
    case 'acknowledge': {
      const t = ticket(op, ['Open', 'Reopened'])
      held(t)
      t.status = 'Acknowledged'
      note(t, 'Acknowledged')
      event = 'Support case acknowledged'
      break
    }
    case 'assign': {
      const t = ticket(op, ['Open', 'Reopened', 'Acknowledged', 'Assigned', 'Answered'])
      check(desk.includes(d.owner) && d.owner !== t.owner, 'Choose a different case handler.')
      const kept = reviewed(t)
      check(!kept || d.owner !== t.checks.second, 'The second reviewer cannot take over this case.')
      const moved = !!t.owner
      t.owner = d.owner
      // A reply that was sent stays sent, whoever takes the ticket.
      if (t.status !== 'Answered') t.status = 'Assigned'
      // The journal check belongs to the handler who made it. A new handler checks again,
      // so the earlier one can only ever review somebody else's finding.
      if (!kept) for (const k of ['journal', 'by', 'second']) delete t.checks[k]
      // A handler who moves a held ticket to themselves has taken it over, not been handed it.
      const took = moved && d.owner === me
      note(t, took ? 'Taken over by ' + me : (moved ? 'Handed over to ' : 'Assigned to ') + d.owner)
      event = took
        ? 'Support case taken over'
        : moved
          ? 'Support case handed over'
          : 'Support case assigned'
      break
    }
    case 'investigate': {
      const t = ticket(op, ['Reopened', 'Acknowledged', 'Assigned', 'Answered'])
      check(t.kind === 'payment', 'Only payment queries need a receipt check.')
      if (d.step === 'second') {
        // The reviewer is the account that acts. No request can name someone else.
        check(me !== t.owner, 'A different handler must do the second review.')
        // The review covers the handler's own finding, with the independent receipt asked for.
        check(checked(t), 'The handler must check the case journal first.')
        check(t.checks.receipt, 'The handler must request an independent receipt first.')
        t.checks.second = me
      } else {
        check(t.owner, 'Assign a handler before the checks.')
        held(t)
        if (d.step === 'journal') {
          const found = matchReceipt(a?.receipts, t.receipt)
          // A review covers the finding it saw. A different finding, or one by somebody else, needs a new review.
          if (found !== t.checks.journal || !checked(t)) delete t.checks.second
          t.checks.journal = found
          t.checks.by = me
        } else if (d.step === 'receipt') t.checks.receipt = 'Requested'
        else check(false, 'Choose a check to record.')
      }
      note(
        t,
        {
          journal: 'Case journal checked',
          receipt: 'Independent receipt requested',
          second: 'Second review by ' + me,
        }[d.step],
      )
      event = 'Payment query checked'
      break
    }
    case 'respond': {
      const t = ticket(op, ['Acknowledged', 'Assigned', 'Answered'])
      mine(t)
      t.answer = line(d.answer, 240)
      t.status = 'Answered'
      note(t, 'Reply sent')
      event = 'Support case answered'
      break
    }
    case 'resolve': {
      const t = ticket(op, ['Open', 'Reopened', 'Acknowledged', 'Assigned', 'Answered'])
      mine(t)
      if (t.kind === 'payment') {
        check(checked(t), 'Check the case journal before closing a payment query.')
        check(
          t.checks.journal === matchReceipt(a?.receipts, t.receipt),
          'The journal changed after your check. Check it again.',
          409,
        )
        check(t.checks.receipt, 'Request an independent receipt before closing a payment query.')
        // The handler's finding stands only once the other handler has reviewed it.
        check(reviewed(t), 'The other handler must review this query before it closes.')
        check(
          ['matched', 'unmatched'].includes(d.outcome),
          'Record whether the payment was matched.',
        )
        check(
          (d.outcome === 'matched') === (t.checks.journal === 'Entry found'),
          'The outcome must agree with the journal check.',
        )
      }
      // Closing a query never posts money. A payment needs its own receipt entry.
      t.answer = line(d.answer, 240)
      t.outcome = t.kind === 'payment' ? d.outcome : 'answered'
      t.status = 'Resolved'
      note(t, 'Resolved')
      event = 'Support case resolved'
      break
    }
    case 'reopen': {
      const t = ticket(sme, ['Resolved'])
      t.status = 'Reopened'
      t.due = s.day + 2
      t.checks = {}
      t.outcome = ''
      t.again = line(d.text, 240)
      note(t, 'Reopened by the owner')
      event = 'Support case reopened'
      break
    }
    default:
      check(false, 'Unknown action.')
  }
  s.version++
  s.audit.push({ id: s.version, actor, ...signed, event, day: s.day, at })
  return s
}
const order = d => {
  check(
    Number.isSafeInteger(d.sales) && d.sales >= 0 && d.sales <= 1e11,
    'Enter expected sales in naira.',
  )
  check(
    Number.isSafeInteger(d.costs) && d.costs >= 0 && d.costs <= 1e11,
    'Enter other costs in naira, or 0.',
  )
  const saleDay = d.saleDay ?? 45
  check(
    Number.isInteger(saleDay) && saleDay >= 1 && saleDay <= 180,
    'Choose a sale day between 1 and 180.',
  )
  return { sales: d.sales, costs: d.costs, saleDay }
}
export function seed(stage = 'offers', shop = businesses[0]) {
  check(stages.includes(stage), 'Unknown sample.')
  let s = base()
  // Moving the date builds the sample. It is nobody's decision, so it names no handler.
  function add(user, action, details = {}) {
    s = change(s, user, { action, ...details }, null, action === 'advance' ? null : 0)
  }
  const pay = (ref, amount) => add('sme', 'payment', { ref, amount })
  if (stage === 'new') return s
  add('sme', 'profile', { name: shop.name, reg: shop.reg, market: shop.market })
  if (stage === 'draft') return s
  add('sme', 'apply', {
    purpose: shop.purpose,
    amount: 200000000,
    selected: banks,
    consent: true,
    ...sampleOrder,
  })
  add('ops', 'verify', { verified: true })
  if (stage === 'review') return s
  add('cedar', 'offer', { bps: 900, reason: 'Stock cycle and stressed cash flow reviewed.' })
  add('grove', 'offer', {
    bps: 1050,
    reason: 'Inventory plan reviewed with additional risk margin.',
  })
  if (stage === 'offers') return s
  add('sme', 'accept', { bank: 'cedar', revision: 4, confirm: true })
  if (stage === 'accepted') return s
  add('cedar', 'release')
  add('ops', 'advance', { days: 30 })
  pay('REC-001', 72666667)
  if (stage === 'settled') {
    add('ops', 'advance', { days: 30 })
    pay('REC-002', 72666667)
    add('ops', 'advance', { days: 30 })
    pay('REC-003', 72666666)
  }
  if (stage === 'late' || stage === 'dispute') add('ops', 'advance', { days: 121 })
  if (stage === 'dispute')
    add('sme', 'ticket', {
      kind: 'payment',
      ref: 'REF-2407',
      amount: 10000000,
      text: 'I made a sample payment of ₦100,000. It is missing from my history.',
    })
  return s
}
// Pure role projections. Nothing private is sent to the capital view.
export function project(s, actor) {
  requireRole(Object.hasOwn(users, actor))
  if (s.paused.includes(actor)) return { actor, version: s.version, day: s.day, denied: true }
  const v = { actor, version: s.version, day: s.day, stats: summary(s) }
  if (actor === 'fund') {
    if (!s.case?.chosen) v.stats.status = 'Undeployed'
    return { ...v, turn: turn(s, actor) }
  }
  // Only the owner gets back the figures of a returned order.
  if (actor === 'ops')
    return {
      ...structuredClone(s),
      ...v,
      tickets: s.tickets.map(({ file, ...t }) => structuredClone(t)),
    }
  // The treasury envelope stays with treasury and operations.
  for (const k of ['commitment', 'available', 'reserved']) delete v.stats[k]
  if (actor === 'sme') {
    const copy = structuredClone(s)
    copy.unavailable = s.paused.filter(k => banks.includes(k))
    delete copy.journal
    delete copy.commitment
    delete copy.paused
    delete copy.case?.reviews
    copy.audit = copy.audit.filter(x => !x.event.includes(' access '))
    return { ...copy, ...v }
  }
  const a = s.case
  if (
    !a ||
    !s.selected.includes(actor) ||
    a.status === 'Verification' ||
    (a.chosen && a.chosen !== actor)
  )
    return { actor, version: s.version, day: s.day, turn: turn(s, actor) }
  return structuredClone({
    ...v,
    held: s.paused.includes('sme'),
    org: s.org,
    rows: s.rows,
    case: {
      ...a,
      inputs: inputsFor(a, actor),
      offers: a.offers[actor] ? { [actor]: a.offers[actor] } : {},
      requests: a.requests[actor] ? { [actor]: a.requests[actor] } : {},
      declines: a.declines[actor] ? { [actor]: a.declines[actor] } : {},
      notes: a.notes.filter(n => n.bank === actor),
      reviews: a.reviews.filter(r => r.bank === actor).map((r, i) => ({ ...r, no: i + 1 })),
    },
  })
}
