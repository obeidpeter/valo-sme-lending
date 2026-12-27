// Order tour. Every fact and control is ordinary HTML beside a still picture.
// The 3D scene is a separate file, requested only when the visitor asks for it. It draws the same state.
import { users, seed, economics } from '../engine.mjs'
import { app } from './app.mjs'
import { ng, date, logo, eyebrow, picture, btn, act, facts, table, tag } from './kit.mjs'
const FILE = 'Valo-Tour.js'
const SIZE = '1 MB' // Size on disk. Servers that compress send less.
const names = ['Read the invoice', 'Choose funding', 'Check delivery', 'Reconcile repayments']
const cartons = 20 // An invented count for the sample delivery note
const fresh = () => ({
  stop: 0,
  wide: true,
  bank: 'cedar',
  accepted: false,
  missing: false,
  day: 30,
  late: false,
  zoom: 1,
  mode: 'still',
  note: '',
})
let t = fresh()
let moved = 0
let scene = null
let run = 0
let file = null
let from = null
let back = null
let wired = false
let able = null
let order = null
/** @type {(selector: string) => any} */
const $ = s => document.querySelector(s)
const short = k => users[k].name.split(' ')[0]
const quote = k => {
  order ??= seed('offers').case
  return economics({ amount: order.amount, bps: order.offers[k].bps, ...order.order })
}
// Received and missed by a day. In the late example only the first payment arrives.
const upTo = (q, day, late) => {
  const due = q.instalments.filter(i => i.day <= day)
  const sum = l => l.reduce((n, i) => n + i.amount, 0)
  const paid = sum(late ? due.slice(0, 1) : due)
  return { last: due.at(-1), paid, missed: sum(due) - paid }
}
const result = k => {
  const q = quote(k)
  return `${short(k)} totals ${ng(q.total)}. After ${ng(q.costs)} of other costs, this order makes a ${ng(Math.abs(q.profit))} ${
    q.profit < 0 ? 'loss' : 'profit'
  }.`
}
const matched =
  '<p>These are sample records. A matching record does not prove that money moved.</p>'
const records = '<p><b>A payment record cannot establish that every item arrived.</b></p>'
const fee = q =>
  `<p>The lender pays an illustrative fee of ${ng(q.fee)}. It is separate from the owner’s charge.</p>`
const future = '<b>Future option. Not a current feature.</b>'
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const key = (name, label, attrs = '', kind = 'small') => btn('tour:' + name, label, { kind, attrs })
const pick = (label, name, ...items) =>
  `<div class="tour-pick" role="group" aria-label="${label}">${items
    .map(([v, l]) => key(`set:${name}:${v}`, l, `aria-pressed="${String(t[name] || '') === v}"`))
    .join('')}</div>`
const proofs = [
  q =>
    `<p>The supplier asks for ${ng(q.amount)}. The owner expects to sell the stock for more.</p>${facts(
      ['Stock cost on the invoice', ng(q.amount)],
      ['Sales the owner expects', ng(q.sales)],
      ['Margin before expenses', ng(q.margin)],
    )}`,
  q =>
    `${pick('Lender', 'bank', ['cedar', 'Cedar Finance'], ['grove', 'Grove Credit'])}${facts(
      [short(t.bank) + '’s charge', ng(q.charge)],
      ['Total to repay', ng(q.total)],
    )}${fee(q)}${pick(
      'Offer',
      'accepted',
      ['', 'Not accepted yet'],
      ['true', 'Offer accepted'],
    )}<p>${
      t.accepted
        ? `One proposed naira payment of ${ng(q.amount)} would go from ${users[t.bank].name} to the supplier. ${future}`
        : 'No payment to the supplier is proposed before the owner accepts.'
    }</p>`,
  () =>
    `${pick('Delivery', 'missing', ['', 'All cartons arrived'], ['true', 'One is missing'])}${facts(
      ['Cartons on the invoice', cartons],
      ['Cartons on the sample delivery note', cartons - Number(t.missing), t.missing ? 'bad' : ''],
    )}<p>${
      t.missing
        ? tag('Reconciliation paused', 'bad') + 'Ask the supplier about the missing carton first.'
        : tag('Counts agree') + 'The two records can be compared.'
    }</p>${records}`,
  q => {
    const s = upTo(q, t.day, t.late)
    return `${pick('Day', 'day', ['30', 'Day 30'], ['60', 'Day 60'], ['90', 'Day 90'])}${pick(
      'Payments',
      'late',
      ['', 'Paid on time'],
      ['true', 'Two missed'],
    )}${t.accepted ? '' : '<p>This example assumes that the owner accepts the offer.</p>'}${
      t.missing ? '<p>One carton is still missing, so the delivery check stays open.</p>' : ''
    }${facts(
      [
        `Due ${date(s.last.day)}`,
        ng(s.last.amount) + ' ' + (t.late && t.day > 30 ? tag('Missed', 'bad') : tag('Received')),
      ],
      ['Received so far', ng(s.paid)],
      ['Missed so far', ng(s.missed), s.missed ? 'bad' : ''],
    )}<p><b>${result(t.bank)}</b></p>${matched}`
  },
]
const line = () => {
  const q = quote(t.bank)
  const s = upTo(q, t.day, t.late)
  return [
    `The invoice is ${ng(q.amount)}. Expected sales are ${ng(q.sales)}.`,
    `${users[t.bank].name}. The charge is ${ng(q.charge)}.${
      t.accepted
        ? ' One proposed payment would go to the supplier. Future option, not a current feature.'
        : ''
    }`,
    t.missing
      ? 'One carton is missing. Reconciliation is paused.'
      : `Both records show ${cartons} cartons.`,
    `Day ${t.day}. ${ng(s.paid)} received, ${ng(s.missed)} missed.`,
  ][t.stop]
}
const describe = () =>
  `A small shop on a glass plinth, joined by a ring of light to the supplier’s boxes, a lender${
    t.mode === 'live' ? ', a calendar' : ''
  } and a receipt. ${names[t.stop]}. ${line()}`
const steps = () =>
  `<ol class="tour-stops">${names
    .map(
      (n, i) =>
        `<li${i === t.stop ? ' class="on"' : ''}><button type="button" data-act="tour:stop:${i}" ${
          i === t.stop ? 'aria-current="step"' : ''
        }><span>0${i + 1}</span>${n}</button>${
          i === t.stop ? `<div class="tour-proof">${proofs[i](quote(t.bank))}</div>` : ''
        }</li>`,
    )
    .join('')}</ol><div class="tour-nav">${t.stop ? key('back', 'Back') : ''}${
    t.stop < 3
      ? btn('tour:next', 'Next: ' + names[t.stop + 1].toLowerCase(), {
          icon: 'arrow',
          kind: t.mode === 'live' ? 'small leaf' : 'small',
        })
      : ''
  }${act('tour:swap:/text', 'Read as text')}</div>`
const full = () => $('.tour.full')
const sound = ' The still tour has every fact and control.'
const bar = () => {
  const why =
    able === false
      ? 'This browser cannot draw 3D scenes.' + sound
      : calm()
        ? 'Your device asks for less motion, so the tour uses a still picture. The 3D view changes without moving.'
        : /** @type {any} */ (navigator).connection?.saveData
          ? 'Data saving is on, so the tour uses a still picture.'
          : ''
  const rows = [
    `<div class="tour-load">${
      {
        still:
          (t.note || why ? `<p>${t.note || why}</p>` : '') +
          (able === false
            ? ''
            : key(
                'load',
                `Load ${why ? 'anyway' : 'the 3D scene'} (about ${SIZE})`,
                '',
                'small leaf',
              )),
        loading: `<p>Loading the 3D scene. The still tour works while you wait.</p>${key('still', 'Cancel')}`,
        live: `<p id="tour-keys">Drag to turn. Select an object or use the left and right arrow keys to change stop.</p>${key(
          'still',
          'Use the still picture',
        )}`,
      }[t.mode]
    }</div>`,
    `<div class="tour-tools" role="group" aria-label="View">${key(
      'out',
      '−',
      'aria-label="Zoom out"',
    )}<output>${t.zoom}×</output>${key(
      'in',
      '+',
      'aria-label="Zoom in"',
    )}${key('reset', 'Reset')}${key('full', full() ? 'Exit full screen' : 'Full screen')}</div>`,
  ]
  return (side.matches ? rows.reverse() : rows).join('')
}
const narrow = matchMedia('(max-width:999px)')
// The order in the page follows the order on screen: the picture leads on narrow screens.
const arrange = () => {
  const s = $('#tour-steps')
  const v = $('.tour-stage')
  const el = /** @type {HTMLElement} */ (document.activeElement)
  if (s && v) narrow.matches ? s.before(v) : v.before(s)
  if (el !== document.activeElement) el.focus({ preventScroll: true })
}
narrow.addEventListener('change', arrange)
// A phone on its side is too short for both rows under the picture, so the view buttons come first there.
const side = matchMedia('(max-width:999px) and (max-height:500px) and (min-width:600px)')
side.addEventListener('change', () => draw())
const shell = () =>
  `<div class="tour dark"><header class="tour-top"><a href="#/" aria-label="Valo home">${logo(true)}</a>${act(
    'tour:close',
    'Close tour',
    'x',
  )}</header><main id="workspace"><div class="tour-side">${eyebrow(
    'Simulation only',
    'No money moves',
  )}<h1 tabindex="-1">From invoice to repayment.</h1>` +
  `<p class="tour-sub">Trace one fictional ₦2 million order through a small shop, ` +
  `a supplier and a lender.</p></div><div id="tour-steps"></div><div class="tour-stage">` +
  `<div class="tour-view" role="group" aria-label="Order scene" aria-describedby="tour-alt ` +
  `tour-keys"><div class="tour-pic">${picture(
    'scene',
    'width="900" height="900" alt=""',
  )}</div><p class="sr" id="tour-alt"></p></div><div class="tour-bar"></div></div>` +
  `<p class="sr" id="tour-say" role="status" aria-live="polite"></p></main></div>`
const say = x => {
  const p = $('#tour-say')
  if (p) p.textContent = x
}
const shown = () => ({ ...t, cost: ng(quote(t.bank).amount) })
// Keeps focus on the same control.
function draw() {
  const root = $('.tour')
  const view = $('.tour-view')
  const was = /** @type {HTMLElement} */ (document.activeElement).dataset.act
  if (!root) return
  root.dataset.mode = t.mode
  $('#tour-steps').innerHTML = steps()
  $('.tour-bar').innerHTML = bar()
  view.dataset.at = t.wide ? 'all' : t.stop
  view.toggleAttribute('data-missed', t.late && t.day > 30)
  view.style.setProperty('--z', t.zoom)
  $('#tour-alt').textContent = describe()
  view.tabIndex = t.mode === 'live' ? 0 : -1
  if (was && !root.contains(document.activeElement)) {
    // Next and Back give way to each other. After loading, focus moves to the scene.
    ;(
      root.querySelector(`[data-act="${was}"]`) ||
      (/next|back/.test(was) ? $('.tour-nav button') : view)
    ).focus({ preventScroll: true })
  }
  scene?.set(t.stop, shown())
}
const tell = (x = line()) => {
  draw()
  say(x)
}
// keep: the arrow keys leave the scene on screen. Pressing an object shows its stop instead.
function choose(i, keep) {
  if (!names[i]) return
  t.stop = i
  t.wide = false
  tell(`Stop ${i + 1} of 4. ${names[i]}. ${line()}`)
  // On phones the picture stays on top, so bring the opened stop out from under it.
  const on = $('.tour-stops .on')
  const view = $('.tour-view')
  const lid = getComputedStyle(view).position === 'sticky' ? view.getBoundingClientRect().bottom : 0
  const top = on.getBoundingClientRect().top
  if (top < lid || top > innerHeight - 120) on.scrollIntoView({ block: 'start' })
  // Next moves down the page as stops open. On a phone, focus then goes to the opened stop. On a wide screen, the page follows Next.
  // The scene keeps focus, so the arrow keys go on working.
  const el = document.activeElement
  const at = el.getBoundingClientRect()
  if (el === view) {
    if (keep && at.bottom <= 0) view.scrollIntoView({ block: 'nearest' })
  } else if (at.top < lid || at.bottom > innerHeight)
    narrow.matches
      ? on.querySelector('button').focus({ preventScroll: true })
      : el.scrollIntoView({ block: 'nearest' })
}
function zoom(d) {
  t.zoom = Math.min(2, Math.max(1, t.zoom + d))
  scene?.zoom(t.zoom)
  tell(`Zoom ${t.zoom}×${t.zoom === 2 ? '. Closest view.' : t.zoom === 1 ? '. Widest view.' : ''}`)
}
// Also cancels a scene that is still loading.
function still(note = '') {
  run++
  file?.remove()
  file = null
  scene?.dispose()
  scene = null
  t.mode = 'still'
  t.note = note
}
function load() {
  const mine = ++run
  const view = $('.tour-view')
  const fail = note => {
    if (mine === run) {
      still(note)
      tell(note || 'The still tour is shown.')
    }
  }
  const show = () =>
    mine === run &&
    globalThis.ValoTour.mount(view, {
      stop: t.stop,
      state: shown(),
      still: calm(),
      onPick: i => {
        moved = performance.now()
        choose(i)
      },
      onLost: () => fail('The 3D scene stopped.' + sound),
    }).then(
      s => {
        if (mine !== run || !view.isConnected) return s.dispose()
        scene = s
        t.mode = 'live'
        s.zoom(t.zoom)
        tell('3D scene ready. ' + describe())
      },
      () => {
        able = false
        fail()
      },
    )
  t.mode = 'loading'
  tell('Loading the 3D scene.')
  if (globalThis.ValoTour) return show()
  file = document.createElement('script')
  file.src = FILE
  file.onerror = () =>
    fail(
      `The 3D file could not be opened. Keep ${FILE} in the same folder as this page, then try again.` +
        sound,
    )
  file.onload = () => (globalThis.ValoTour ? show() : file?.onerror())
  document.head.append(file)
}
// Fills the window where the browser refuses full screen.
async function screen() {
  const root = $('.tour')
  const on = root.classList.toggle('full')
  try {
    await (on ? root.requestFullscreen() : document.exitFullscreen())
  } catch {}
  draw()
  inSight()
}
// The button that was pressed keeps focus through a change of layout, so it must still be on screen after it.
// Up or down only: a row of buttons keeps its place from side to side.
const inSight = () => {
  const el = document.activeElement
  const root = $('.tour')
  if (!root?.contains(el)) return
  const r = el.getBoundingClientRect()
  const by = r.bottom > innerHeight ? r.bottom - innerHeight : Math.min(0, r.top)
  if (by) (full() ? root : window).scrollBy(0, by)
}
// Closing replaces the tour in the browser history, so Back does not open it again.
function leave() {
  back = from || { hash: '' }
  location.replace(back.hash || '#/')
}
const acts = {
  stop: i => choose(+i),
  next: () => choose(t.stop + 1),
  back: () => choose(t.stop - 1),
  set(x) {
    const [k, v] = x.split(':')
    t[k] = k === 'bank' ? v : k === 'day' ? +v : !!v
    if (k === 'bank') t.accepted = false
    if (k === 'late' && v) t.day = 90
    t.wide = false
    tell()
  },
  load,
  still() {
    still()
    tell('Still picture shown.')
  },
  in: () => zoom(0.25),
  out: () => zoom(-0.25),
  reset() {
    t.wide = true
    t.zoom = 1
    scene?.reset()
    tell('Zoom 1×. Widest view.')
  },
  full: screen,
  close: leave,
  swap: to => location.replace('#/tour' + to), // One entry in the history for both versions
}
function keys(ev) {
  if (app.route.view !== 'tour' || $('#modal').open || ev.ctrlKey || ev.metaKey || ev.altKey) return
  if (ev.key === 'Escape') return full() ? screen() : leave()
  const side = { ArrowRight: 1, ArrowLeft: -1 }[ev.key]
  const near = { '+': 0.25, '=': 0.25, '-': -0.25 }[ev.key]
  if (!scene || ev.target !== $('.tour-view') || (!side && !near)) return
  ev.preventDefault()
  near ? zoom(near) : ev.shiftKey ? scene.turn(side * 10) : choose(t.stop + side, true)
}
function article() {
  const c = quote('cedar')
  const g = quote('grove')
  const row = (l, k) => [l, ng(c[k]), ng(g[k])]
  const parts = [
    proofs[0](c),
    table(
      'What each lender charges',
      ['Amount', 'Cedar', 'Grove'],
      [row('Charge', 'charge'), row('Total to repay', 'total')],
    ) +
      fee(c) +
      `<p>If the owner accepts, one proposed naira payment of ${ng(c.amount)} would go from the lender to the supplier. ${future}</p>`,
    `<p>The invoice lists ${cartons} cartons. ` +
      `If the sample delivery note shows ${cartons - 1}, ` +
      `pause and ask the supplier about the missing carton first.</p>${records}`,
    /** @type {[string, any][]} */ ([
      ['Cedar', c],
      ['Grove', g],
    ])
      .map(([k, q]) =>
        table(
          k + ' payments by day',
          ['Day', 'Due', 'Received if paid on time', 'Received if two are missed', 'Missed'],
          q.instalments.map(i => {
            const late = upTo(q, i.day, true)
            return [
              `Day ${i.day}, ${date(i.day)}`,
              ng(i.amount),
              ng(upTo(q, i.day).paid),
              ng(late.paid),
              ng(late.missed),
            ]
          }),
          { show: true },
        ),
      )
      .join('') + `<p><b>${result('cedar')}</b></p><p>${result('grove')}</p>${matched}`,
  ]
  return (
    `<div class="tour-text"><header class="tour-top"><a href="#/" aria-label="Valo home">${logo()}</a>${act(
      'tour:swap:',
      'Open the picture tour',
    )}</header><main id="workspace"><h1 tabindex="-1">From invoice to repayment.</h1>` +
    `<p>One fictional ₦2 million order, in four steps. No money moves.</p>${parts
      .map((p, i) => `<section><h2>${names[i]}</h2>${p}</section>`)
      .join('')}${act('tour:close', 'Close the tour', 'x')}</main></div>`
  )
}
app.use({
  views: {
    tour: arg =>
      arg === 'text'
        ? { title: 'Order tour as text', html: article() }
        : { title: 'Order tour', html: shell() },
  },
  actions: {
    tour(arg, _, ev) {
      const i = (arg + ':').indexOf(':')
      const k = arg.slice(0, i)
      moved = /^(in|out)$/.test(k) ? 0 : ev.timeStamp // Quick presses of the zoom buttons all count.
      return acts[k](arg.slice(i + 1))
    },
  },
  after(r) {
    if (!wired) {
      wired = true
      document.addEventListener('keydown', keys)
      document.addEventListener('fullscreenchange', () => {
        if (!document.fullscreenElement) $('.tour')?.classList.remove('full')
        draw()
        inSight()
      })
      document.addEventListener(
        'click',
        ev => {
          // The second press of a double click does nothing. The first may have brought another button, or another page, under the pointer.
          if (ev.detail > 1 && ev.timeStamp - moved < 350) {
            ev.preventDefault()
            return ev.stopImmediatePropagation()
          }
          /** @type {HTMLAnchorElement} A link or a button. Only a link has a hash. */
          const b = /** @type {HTMLElement} */ (ev.target).closest('a,button')
          if (b && app.route.view !== 'tour') {
            from = { hash: location.hash, is: b.outerHTML, y: scrollY }
            if (b.hash?.startsWith('#/tour')) moved = ev.timeStamp
          }
        },
        true,
      )
    }
    const live = t.mode === 'live'
    const b = back
    still()
    if (r.view !== 'tour') {
      t = fresh()
      back = null
      if (b)
        setTimeout(() => {
          /** @type {NodeListOf<HTMLElement>} */
          const all = document.querySelectorAll('#root a,#root button')
          const el = [...all].find(x => x.outerHTML === b.is)
          if (el) {
            scrollTo(0, b.y)
            el.focus({ preventScroll: true })
          }
        })
    } else if (!r.arg) {
      if (able === null)
        try {
          const c = document.createElement('canvas').getContext('webgl2')
          able = !!c
          c?.getExtension('WEBGL_lose_context')?.loseContext()
        } catch {
          able = false
        }
      arrange()
      draw()
      if (live) load()
    }
  },
})
