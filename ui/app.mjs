// Router, workspace frame, dispatch, focus and messages. Both editions use this file.
// Screens register pages, actions and forms with app.use(). They never touch storage or the network themselves.
import { users, desk } from '../engine.mjs'
import { next } from './guide.mjs'
import { esc, ico, logo, btn, goto, act, date, notice, eyebrow, simulation } from './kit.mjs'
export const menus = {
  sme: {
    label: 'Owner',
    home: 'order',
    items: [
      ['order', 'My order'],
      ['cash', 'Cash flow'],
      ['loan', 'My loan'],
      ['payments', 'Payments'],
      ['support', 'Get support'],
    ],
  },
  cedar: {
    label: 'Lender',
    home: 'queue',
    items: [
      ['queue', 'Review queue'],
      ['evidence', 'Evidence'],
      ['offers', 'My offers'],
      ['releases', 'Releases'],
      ['collections', 'Collections'],
    ],
  },
  fund: {
    label: 'Treasury',
    home: 'capital',
    items: [
      ['capital', 'Capital overview'],
      ['exposure', 'Exposure'],
      ['receipts', 'Receipts'],
      ['losses', 'Losses'],
      ['evidence', 'Evidence'],
    ],
  },
  ops: {
    label: 'Operations',
    home: 'queue',
    items: [
      ['queue', 'Exception queue'],
      ['verification', 'Verification'],
      ['complaints', 'Complaints'],
      ['reconciliation', 'Reconciliation'],
      ['access', 'Access and audit'],
    ],
  },
}
menus.grove = menus.cedar
const pages = { sme: {}, cedar: {}, grove: {}, fund: {}, ops: {}, common: {} }
const views = {}
const actions = {}
const forms = {}
const inputs = {}
const after = []
const leave = []
const helps = {}
// Page elements are found by selector, so the type checker cannot know their kind.
/** @type {(selector: string) => any} */
const $ = s => document.querySelector(s)
let busy = false
let timer
let opener = null
let shown = ''
let behind = false // The last workspace drawn was read-only.
let pending = null
let seen = null
let press = {}
let drawn = {}
let sent = []
export const app = {
  edition: 'demo',
  host: null,
  state: /** @type {any} */ ({ actor: null }),
  route: { view: 'home', page: '', arg: '' },
  cache: {},
  stale: /** @type {boolean | 'cleared'} */ (false),
  saving: '',
  told: '',
  // {pages:{sme:{order(){…}},common:{…}}, views:{login(){…}}, actions, forms, inputs, help:{'sme.order':'…'}, after(route){…}}
  use(m) {
    const add = (to, from, kind) => {
      for (const [k, v] of Object.entries(from || {})) {
        if (to[k]) throw Error('Duplicate ' + kind + ' ' + k)
        to[k] = v
      }
    }
    for (const [r, set] of Object.entries(m.pages || {}))
      for (const role of r === 'lender' ? ['cedar', 'grove'] : [r])
        add(pages[role], set, 'page ' + role)
    add(views, m.views, 'view')
    add(actions, m.actions, 'action')
    add(forms, m.forms, 'form')
    add(inputs, m.inputs, 'input')
    add(helps, m.help, 'help')
    if (m.after) after.push(m.after)
    if (m.leave) leave.push(m.leave) // runs when another role takes over the page. True means nothing typed may stay
  },
  get role() {
    return app.state.actor
  },
  get next() {
    return next(app.state)
  },
  home: () => '#/app/' + (menus[app.role]?.home || ''),
  go(path) {
    const to = '#/' + path.replace(/^#?\/?/, '')
    if (location.hash === to) {
      app.route = read()
      return app.render({ moved: true })
    }
    location.hash = to // hashchange renders
  },
  // Runs one engine decision, then refreshes the page or moves to another one.
  async act(data, { go = null, note = 'Saved', as = null } = {}) {
    if (app.stale)
      throw Object.assign(Error('This example changed. Reload to see the latest decision.'), {
        code: 'conflict',
      })
    // A retry after a lost reply must carry the same request ID, so the server can return the first result.
    const body = JSON.stringify([data, app.state.version, as])
    if (pending?.body !== body) pending = { body, id: newId() }
    app.state = await app.host.act(data, { as, id: pending.id, version: app.state.version })
    const unsent = app.unsent().filter(x => !sent.includes(x.form)) // Sending one form never wipes another.
    pending = null
    app.told = ''
    app.close(false)
    app.say(
      app.state.since ? 'Your request was already recorded. The case has changed since.' : note,
    )
    drawn = { at: performance.now(), x: press.x, y: press.y, all: true }
    if (go) app.go('app/' + go)
    else {
      await app.render()
      app.retype(unsent)
    }
  },
  // Data files used by the evidence screens: lab, triage, holdout, facilities.
  async need(names) {
    for (const n of names || [])
      if (!app.cache[n]) {
        const file = await app.host.data(n)
        app.cache[n] = file
      }
  },
  forget() {
    delete app.cache.facilities
  },
  fresh(all = true) {
    for (const f of leave) f(all)
  },
  unsent: () => typed($('#root')).filter(x => x.words),
  retype: list => retype($('#root'), list),
  say(text) {
    const box = $('#message')
    clearTimeout(timer)
    box.textContent = text
    box.classList.add('on')
    timer = setTimeout(() => {
      box.classList.remove('on')
      box.textContent = ''
    }, 5000)
  },
  // Shows an error beside the field it names, or at the top of the open form, dialog or page.
  fail(e, form = null) {
    if (e.code === 'ended') return // The sign-in page already says why.
    // Outside a workspace nothing is open yet, so show the latest copy. An older workspace behind it stays read-only.
    if (e.code === 'conflict' && app.route.view !== 'app') {
      app.store?.reload()
      app.close(false)
      app.render()
      return app.say(
        'This example changed in another tab. Nothing was replaced. Open it again to see the latest decision.',
      )
    }
    if (e.code === 'conflict') {
      app.stale = true
      // Text that was not sent stays readable, in a dialog as on a page.
      const box =
        form?.closest('dialog[open]') &&
        [...form.querySelectorAll('textarea')].some(x => x.value !== x.defaultValue) &&
        $('#modal .error')
      if (!box) {
        app.close(false)
        // The local edition loads the latest copy when nothing typed would be lost, and says which it did.
        if (app.host.check) app.host.check(true)
        else app.render().then(() => app.say(unsentText()))
        return
      }
      app.render()
      e = Error(
        'The case changed, so this was not sent. Copy your words, close this window and reload the page.',
      )
    }
    const scope =
      form?.isConnected && !form.closest('dialog:not([open])')
        ? form
        : $('#modal').open
          ? $('#modal')
          : $('#root')
    for (const x of scope.querySelectorAll('[aria-invalid=true]')) settle(x)
    const input = e.field && scope.querySelector(`[name="${e.field}"]`)
    if (input) {
      const p = document.createElement('p')
      p.className = 'wrong'
      p.id = 'e-' + e.field
      p.setAttribute('role', 'alert')
      p.textContent = e.message
      input.closest('.field,fieldset,.check')?.append(p)
      input.setAttribute('aria-invalid', 'true')
      input.setAttribute(
        'aria-describedby',
        [
          ...(input.getAttribute('aria-describedby') || '').split(' ').filter(x => x && x !== p.id),
          p.id,
        ].join(' '),
      )
      input.focus()
      return
    }
    const box = scope.querySelector('.error')
    if (!box) return app.say(e.message)
    box.hidden = false
    box.innerHTML = ico('warn') + '<span></span>'
    box.lastChild.textContent = e.message
    box.tabIndex = -1
    box.focus()
    box.scrollIntoView({ block: 'nearest' })
  },
  popup(title, html, { wide = false } = {}) {
    const d = $('#modal')
    if (!d.open) opener = mark(document.activeElement)
    drawn = { at: performance.now(), x: press.x, y: press.y }
    d.className = wide ? 'wide' : ''
    d.innerHTML =
      `<div class="between"><h2 id="dialog-title" tabindex="-1">${title}</h2>` +
      `<button type="button" class="icon" aria-label="Close" data-act="close">${ico('x', 20)}</button>` +
      `</div><div class="error" role="alert" hidden></div>${html}`
    if (!d.open) d.showModal()
    d.querySelector('h2').focus()
  },
  close(back = true) {
    const d = $('#modal')
    if (d.open) {
      d.close()
      if (back && !$('#root').contains(document.activeElement)) find(opener)?.focus()
    }
  },
  // moved: the visitor opened another page, so focus goes to its heading.
  // quiet: nobody asked for this redraw, so the page keeps its place, its open sections and its focus.
  async render({ moved = false, keep = false, quiet = false } = {}) {
    if (app.role !== seen) {
      seen = app.role
      app.fresh(!seen && !app.host.waiting?.()) // An ended session may still come back to its words.
      if (!$('#modal').open) $('#modal').innerHTML = '' // The last dialog held what the previous role could see.
    }
    const root = $('#root')
    const r = app.route
    // The demo keeps some pages in a second file. It must be in place before the page is chosen.
    const more = app.host.extra?.(r)
    if (more) {
      await more
      if (r !== app.route) return // The visitor opened another page while the file was being read.
    }
    let html
    let title
    if (r.view === 'app' && app.role) {
      const page = pick(r.page)
      if (!app.state.denied && !(await ready(page.fn.needs))) return
      ;({ html, title } = frame(page))
    } else {
      const fn = Object.hasOwn(views, r.view) ? views[r.view] : views.home
      if (!(await ready(fn.needs))) return
      const v = fn(r.arg)
      html = v.html
      title = v.title
    }
    if (r !== app.route) return // The visitor opened another page while the data was loading.
    const from = mark(document.activeElement)
    const here = r.view + '/' + r.page + '/' + r.arg
    moved = moved || (shown && shown !== here)
    shown = here
    const kept = (app.stale || keep) && !moved ? typed(root) : null
    const y = scrollY
    const unfolded =
      quiet && !moved ? [...root.querySelectorAll('details[open]')].map(summaryOf) : []
    root.innerHTML = html
    for (const d of root.querySelectorAll('details:not([open])'))
      if (unfolded.includes(summaryOf(d))) d.open = true
    document.title = (title ? title.replace(/<[^>]+>/g, '') + ' · ' : '') + 'Valo demo'
    document.documentElement.classList.remove('booting')
    if (kept) retype(root, kept)
    // A tab that holds an older copy can be read, but none of its forms can be used.
    if (app.stale && r.view === 'app')
      for (const x of root.querySelectorAll('main form :is(button,input,select,textarea)'))
        x.disabled = true
    for (const f of after) f(r)
    const turned = !behind && !!app.stale && r.view === 'app'
    behind = !!app.stale && r.view === 'app'
    if (r.anchor) return anchor(r)
    // A page that has just become read-only says why at its top, so the top comes into view and takes focus.
    const why = turned && !$('#modal').open && $('#behind')
    if (why) {
      window.scrollTo(0, 0)
      return why.focus({ preventScroll: true })
    }
    if (moved) {
      const h = heading()
      // A page may open at one of its parts: data-focus="show" marks the heading to bring into view.
      if (h?.dataset.focus === 'show') h.scrollIntoView()
      else window.scrollTo(0, 0)
      h?.focus({ preventScroll: true })
    } else if (!$('#modal').open && from) {
      const el = find(from)
      if (el) el.focus({ preventScroll: true })
      else if (quiet) near(from)?.focus({ preventScroll: true })
      else heading()?.focus()
    }
    if (quiet && !moved) window.scrollTo(0, y)
  },
}
// A folded section is known by the words of its summary.
const summaryOf = d => d.querySelector('summary')?.textContent
// Said when a decision reached a case that had already changed.
const unsentText = () =>
  app.edition === 'demo'
    ? 'This example changed in another tab, so this was not sent.'
    : 'The case changed, so this was not sent.'
// False when the session ended while the data was loading. The sign-in page is already open then.
const ready = async names => {
  try {
    await app.need(names)
    return true
  } catch (e) {
    if (e.code === 'ended') return false
    throw e
  }
}
// Unsent entries, by form and field name.
// words: the visitor changed it, and it is not a confirmation.
// A confirmation covers what the page showed, so it never outlives a newer copy.
const typed = root =>
  [...root.querySelectorAll('main form [name]:not([type=file],[name=remember])')].map(x => ({
    form: x.form.dataset.form,
    name: x.name,
    value: x.value,
    checked: x.checked,
    words: /checkbox|radio/.test(x.type)
      ? !x.required && x.checked !== x.defaultChecked
      : x.matches('select')
        ? x.selectedIndex !==
          Math.max(
            0,
            [...x.options].findIndex(o => o.defaultSelected),
          )
        : x.value !== x.defaultValue,
  }))
const retype = (root, list) => {
  const changed = []
  for (const k of list) {
    const x = [
      ...root.querySelectorAll(
        `main form[data-form="${CSS.escape(k.form || '')}"] [name="${CSS.escape(k.name)}"]`,
      ),
    ].find(x => x.type !== 'radio' || x.value === k.value)
    if (!x) continue
    const tick = /checkbox|radio/.test(x.type)
    const fold = k.words && x.closest('details')
    if (fold) fold.open = true
    if (tick ? x.checked !== k.checked : x.value !== k.value) {
      tick ? (x.checked = k.checked) : (x.value = k.value)
      changed.push(x)
    }
  }
  // Previews and dependent fields follow, once every entry is back.
  for (const x of changed) x.dispatchEvent(new Event('input', { bubbles: true }))
}
function settle(x) {
  x.setAttribute('aria-invalid', 'false')
  const p = x.closest('.field,fieldset,.check')?.querySelector('.wrong')
  if (!p) return
  x.setAttribute(
    'aria-describedby',
    (x.getAttribute('aria-describedby') || '')
      .split(' ')
      .filter(k => k !== p.id)
      .join(' '),
  )
  p.remove()
}
function anchor(r) {
  const el = r.anchor && document.getElementById(r.anchor)
  r.anchor = ''
  if (!el) {
    window.scrollTo(0, 0)
    heading()?.focus({ preventScroll: true })
    return
  }
  const h = el.querySelector('h2') || el
  h.tabIndex = -1
  el.scrollIntoView()
  h.focus({ preventScroll: true })
}
const heading = () => {
  const h = $('#root [data-focus]') || $('#root h1')
  if (h) h.tabIndex = -1
  return h
}
const newId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join(
    '',
  )
// Remembers a control by what it does, because the page is redrawn after each decision.
const mark = el =>
  el && el !== document.body
    ? {
        form: el.type === 'submit' && el.form?.dataset.form,
        act: el.dataset?.act,
        name: el.name,
        id: el.id,
        href: el.getAttribute?.('href'),
        part: el.closest?.('section[aria-label]')?.getAttribute('aria-label'),
        fold: el.matches?.('summary') && el.textContent,
      }
    : null
// The part of the page a control stood in. Parts are the sections that carry a name.
const partOf = m =>
  m.part &&
  [...document.querySelectorAll('#root section[aria-label]')].find(
    x => x.getAttribute('aria-label') === m.part,
  )
// Where a control stood, for a redraw that took it away: its part of the page, at the step that is open now.
const near = m => {
  const part = partOf(m)
  const el = part?.querySelector('[aria-current=step] h3') || part || heading()
  if (el) el.tabIndex = -1
  return el
}
// checkVisibility arrived in Safari 17.4. Before that, an element that has no box counts as hidden.
const hasBox = el => (el.checkVisibility ? el.checkVisibility() : el.getClientRects().length > 0)
const inView = q => [...document.querySelectorAll('#root ' + q)].find(hasBox)
const find = m =>
  m &&
  ((m.id && document.getElementById(m.id)) ||
    (m.form && $(`#root form[data-form="${CSS.escape(m.form)}"] [type=submit]`)) ||
    (m.act && inView(`[data-act="${CSS.escape(m.act)}"]`)) ||
    (m.name && $(`#root [name="${CSS.escape(m.name)}"]`)) ||
    (m.href && $(`#root a[href="${CSS.escape(m.href)}"]`)) ||
    // The heading of a folded section, in the part of the page it stood in.
    (m.fold &&
      [...(partOf(m) || $('#root')).querySelectorAll('summary')].find(
        x => x.textContent === m.fold,
      )))
function pick(name) {
  const own = pages[app.role] || {}
  const key =
    Object.hasOwn(own, name) || Object.hasOwn(pages.common, name) ? name : menus[app.role].home
  app.route.page = key
  return { key, fn: own[key] || pages.common[key] }
}
const who = () => {
  const r = app.role
  const shop = app.state.org?.name
  return r === 'sme'
    ? [
        'Owner',
        (app.state.account ? 'Account ' + esc(app.state.account) : 'Ada') +
          (shop ? ' · ' + esc(shop) : ''),
      ]
    : r === 'fund'
      ? ['Treasury', 'Sample facility 01']
      : r === 'ops'
        ? [desk[app.state.seat ?? 0], 'Case handler']
        : ['Lender', users[r].name]
}
function banners() {
  return (
    (app.told ? notice(`<b>${app.told}</b>`, 'bad', 'role="alert"') : '') +
    (app.stale
      ? notice(
          `<b>${
            app.stale === 'cleared'
              ? 'This example was cleared in another tab.'
              : app.edition === 'demo'
                ? 'This example changed in another tab.'
                : 'This case changed after you opened it.'
          }</b> This tab is read-only. ${
            app.stale === 'cleared'
              ? 'Reload to start again.'
              : 'Reload to see the latest decision.'
          } ${btn('reload', app.edition === 'demo' ? 'Reload example' : 'Reload the case', {
            kind: 'small',
          })}`,
          'bad',
          'role="alert" id="behind" tabindex="-1"',
        )
      : '') +
    (app.saving === 'blocked'
      ? notice(
          '<b>This browser blocked saving.</b> Your latest changes are in this tab only. ' +
            'Closing or refreshing it loses them, and an older saved copy may open next time.',
          'bad',
        )
      : '')
  )
}
function frame(page) {
  const r = app.role
  const m = menus[r]
  const [role, person] = who()
  const nav = m.items
    .map(
      ([k, label]) =>
        `<a href="#/app/${k}" ${k === page.key ? 'aria-current="page"' : ''}>${label}</a>`,
    )
    .join('')
  const tools =
    `<button type="button" data-act="controls">Demo controls</button>` +
    `<button type="button" data-act="help">Help with this view</button>` +
    `<button type="button" data-act="signout">Sign out</button>`
  let v
  if (app.state.denied)
    v = {
      title: 'Workspace paused',
      sub: 'Operations paused this workspace. Nothing in the case has changed.',
      body: notice('Operations can restore access under Access and audit.'),
    }
  else v = page.fn.render ? page.fn.render() : page.fn()
  // The parts first, then the frame that holds them.
  const home = `href="${app.home()}" aria-label="Valo workspace home"`
  const side =
    `<a class="home" ${home}>${logo(true)}</a><p class="eyebrow">${m.label}</p>` +
    `<nav aria-label="Workspace">${nav}</nav><div class="tools">${tools}</div>`
  const phone =
    `<a ${home}>${logo()}</a>` +
    `<button type="button" class="link" data-act="controls">Demo controls</button>` +
    `<button type="button" class="icon" data-act="menu" aria-label="Open menu">${ico('menu', 22)}</button>`
  const bar =
    `<p class="pill" id="simulation">${simulation}</p><p class="when">${date(app.state.day)}</p>` +
    `<p class="who">${role}<i aria-hidden="true">/</i>${person}</p>`
  const sub = v.sub ? `<p class="sub">${v.sub}</p>` : ''
  return {
    title: v.title,
    html: `<div class="work">
  <aside class="side">${side}</aside>
  <div class="page">
    <header class="phone">${phone}</header>
    <section class="bar" aria-label="Demo status">${bar}</section>
    <main id="workspace" ${app.stale ? 'data-stale' : ''}>
      <div class="notes">${banners()}</div><div class="error" role="alert" hidden></div>
      <div class="head"><h1 tabindex="-1">${v.title}</h1>${sub}</div>
      ${v.body}
    </main>
    <footer class="legal">Simulation only. No funds move. All people, shops and records are invented and unverified.</footer>
  </div></div>`,
  }
}
// The dark card at the top of each workspace home. It holds the one next action, or says who acts next.
export function lead({ label = [], big, text, action = '', state = '' }) {
  return (
    `<section class="lead" aria-label="Next step" data-state="${state}">` +
    `<div>${eyebrow(...label)}<p class="big">${big}</p><p>${text}</p></div>${
      action ? `<div class="do">${action}</div>` : ''
    }</section>`
  )
}
// Builds that card from the shared next-action guide. Pass big and label to lead with a figure.
export function nextCard({ label = [], big = null, text = null } = {}) {
  const n = app.next
  const action = n.wait
    ? `<p class="waiting">${ico('wait', 18)}<span><b>${
        n.who === 'No one' ? 'Nothing to do' : 'Waiting for ' + n.who.replace(/^The /, 'the ')
      }</b>${
        app.edition === 'demo' && n.who !== 'No one'
          ? act('controls', 'Change role in Demo controls', '')
          : ''
      }</span></p>`
    : goto('#/app/' + n.go, n.label, { kind: 'leaf' })
  return lead({
    label,
    big: big ?? esc(n.title),
    text: text ?? esc(n.text),
    action,
    state: n.state,
  })
}
const guard = async (f, form) => {
  if (busy) return
  busy = true
  // The form a decision came from, also when a dialog asked to confirm it.
  if (!$('#modal').open) sent = []
  sent.push(form?.dataset.form)
  try {
    await f()
  } catch (e) {
    if (!e.code && !e.status && !e.expected && e.name !== 'Error') console.error(e)
    app.fail(e, form)
  } finally {
    busy = false
  }
}
app.use({
  actions: {
    close: () => app.close(),
    skip: () => {
      const m = $('#root main')
      if (m) {
        m.tabIndex = -1
        m.focus()
        m.scrollIntoView()
      }
    },
    reload: async () => {
      const words = app.unsent()
      const was = app.role
      app.stale = false
      app.state = await app.host.reload()
      app.cache = {}
      const latest =
        app.edition === 'demo' ? 'Showing the latest saved example' : 'Showing the latest case'
      app.say(
        !app.role
          ? 'This example is no longer saved on this device'
          : words.length
            ? latest + '. Check what you typed before you send it.'
            : latest,
      )
      await app.render({ moved: true })
      if (app.role === was) app.retype(words)
    },
    menu: () => {
      const link = ([k, l]) =>
        `<a href="#/app/${k}" ${k === app.route.page ? 'aria-current="page"' : ''}>${l}</a>`
      return app.popup(
        'Menu',
        `<nav class="drawer" aria-label="Workspace">${menus[app.role].items.map(link).join('')}</nav>` +
          `<div class="drawer tools"><button type="button" data-act="controls">Demo controls</button>` +
          `<button type="button" data-act="help">Help with this view</button>` +
          `<button type="button" data-act="signout">Sign out</button></div>`,
      )
    },
    help: () => {
      const r = app.role === 'grove' ? 'cedar' : app.role
      const k = app.route.page
      app.popup(
        'Help with this view',
        `<div class="stack">${
          helps[r + '.' + k] || helps[k] || '<p>This page shows one part of the sample case.</p>'
        }<p class="small">Everything here is invented. No bank, payment service, credit bureau or wallet is connected.</p></div>`,
      )
    },
  },
})
function read() {
  let h = ''
  try {
    h = decodeURIComponent(location.hash)
  } catch {} // A broken address opens the start page.
  if (!h.startsWith('#/')) return { view: 'home', page: '', arg: '', anchor: h.slice(1) }
  const [view, page = '', arg = ''] = h.slice(2).split('/')
  return view === 'app' ? { view, page, arg } : { view: view || 'home', page: '', arg: page }
}
export async function start({ edition, host, prerendered = false }) {
  app.edition = edition
  app.host = host
  // The second press of a double press must not reach a button that a decision or a dialog has just drawn under the pointer.
  document.addEventListener(
    'click',
    ev => {
      if (
        ev.clientX &&
        performance.now() - drawn.at < 500 &&
        Math.hypot(ev.clientX - drawn.x, ev.clientY - drawn.y) < 12 &&
        (drawn.all || $('#modal').contains(ev.target))
      ) {
        ev.preventDefault()
        ev.stopImmediatePropagation()
        return
      }
      press = { x: ev.clientX, y: ev.clientY }
    },
    true,
  )
  document.addEventListener('click', ev => {
    const at = /** @type {any} */ (ev.target)
    if (at.closest('dialog a')) app.close(false)
    const b = at.closest('[data-act]')
    if (!b || b.disabled) return
    const [name, ...rest] = b.dataset.act.split(':')
    if (!actions[name]) return
    ev.preventDefault()
    guard(() => actions[name](rest.join(':'), b, ev), b.closest('form'))
  })
  document.addEventListener('submit', ev => {
    const f = /** @type {any} */ (ev.target)
    if (!f.dataset.form) return
    ev.preventDefault()
    const [name, ...rest] = f.dataset.form.split(':')
    guard(async () => {
      const box = f.querySelector('.error')
      if (box) box.hidden = true
      // The browser finds the first gap. The page shows the words, so they stay on screen and are announced.
      const bad = [...f.elements].find(x => x.willValidate && !x.checkValidity())
      if (bad)
        throw Object.assign(
          Error(
            bad.dataset.missing ||
              (bad.type === 'checkbox'
                ? 'Tick this box to continue.'
                : bad.validity.valueMissing
                  ? 'Fill in this field.'
                  : bad.validationMessage),
          ),
          { field: bad.name },
        )
      await forms[name](Object.fromEntries(new FormData(f)), rest.join(':'), f)
    }, f)
  })
  for (const type of ['input', 'change'])
    document.addEventListener(type, ev => {
      // A message beside a field goes away once the field holds a usable entry.
      const at = /** @type {any} */ (ev.target)
      const bad = at.matches('[aria-invalid=true]')
        ? at
        : at.matches('[type=radio],[type=checkbox]') &&
          at.closest('fieldset')?.querySelector('[aria-invalid=true]')
      if (bad && at.checkValidity()) settle(bad)
      const el = at.closest('[data-input]')
      if (el) inputs[el.dataset.input]?.(el, ev)
    })
  // A focused control must never sit under the sticky bar, whose height follows the text in it.
  const clear = () => {
    const b = $('.bar')
    document.documentElement.style.scrollPaddingTop =
      b && getComputedStyle(b).position === 'sticky' ? b.offsetHeight + 12 + 'px' : ''
  }
  after.push(clear)
  addEventListener('resize', clear)
  $('#modal').addEventListener('cancel', ev => {
    ev.preventDefault()
    app.close()
  })
  const route = async moved => {
    await app.host.latest?.()
    app.route = read()
    if (app.route.view === 'app' && !app.role)
      app.route = { view: edition === 'demo' ? 'login' : 'home', page: '', arg: '' }
    try {
      await app.render({ moved })
    } catch (e) {
      console.error(e)
      document.documentElement.classList.remove('booting')
      // A message written for a person is shown. A fault in the page itself is named in plain words.
      const why =
        e.constructor === Error
          ? esc(e.message)
          : 'A fault in this page stopped it. Nothing you saved has changed.'
      $('#root').innerHTML =
        `<main class="plain">${logo()}<h1 tabindex="-1">This page could not open</h1>` +
        `<p>${why}</p><p><a class="btn" href="#/">Return to the start</a></p></main>`
      shown = '' // The start page is drawn again from here, and not only scrolled.
      $('#root h1').focus()
    }
  }
  addEventListener('hashchange', () => {
    app.close(false)
    // Links inside the landing page scroll. They do not redraw it, so calculator entries stay.
    const to = read()
    if (to.view === 'home' && shown === 'home//') {
      app.route = to
      return anchor(to)
    }
    route(true)
  })
  app.route = read()
  // The landing page is already in the file, so the first view paints before this script runs.
  if (prerendered && app.route.view === 'home') {
    shown = 'home//'
    document.documentElement.classList.remove('booting')
    for (const f of after) f(app.route)
    if (app.route.anchor) anchor(app.route)
    return
  }
  await route(false)
}
