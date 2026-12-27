// The browser demo. Every role is a persona on one saved example in this browser. It is not a security boundary.
// The authenticated local edition uses local.mjs and never loads this file.
import { users, desk, seed, change, project, businesses } from '../engine.mjs'
import * as engine from '../engine.mjs'
import { createStore, KEY, CLEARED, conflictText, blockedText } from './store.mjs'
import { samples } from './guide.mjs'
import { app, start, menus } from './app.mjs'
import * as frame from './app.mjs'
import { btn, act, date, notice, link, ico, logo } from './kit.mjs'
import * as kit from './kit.mjs'
import './landing.mjs'
import './access.mjs'
import './info.mjs'
import './owner.mjs'
import './lender.mjs'
import './treasury.mjs'
import './operations.mjs'
import './tour.mjs'
const VISIT = 'valo-visit'
const area = name => {
  try {
    return globalThis[name]
  } catch {
    return {
      getItem() {
        throw Error()
      },
      setItem() {
        throw Error()
      },
      removeItem() {
        throw Error()
      },
    }
  }
}
const session = area('sessionStorage')
const local = area('localStorage')
// seat: which of the two Operations handlers this persona is. It means nothing for the other roles.
let visit = { role: null, slot: null, seat: 0 }
const now = () => new Date().toISOString()
const remember = () => {
  try {
    session.setItem(VISIT, JSON.stringify(visit))
  } catch {}
}
const store = createStore({
  session,
  local,
  tell: x => {
    if (x === 'conflict') app.stale = true
  },
})
app.store = store
Object.defineProperty(app, 'saving', { get: () => store.status })
const show = () =>
  visit.role && store.has(visit.slot)
    ? {
        ...project(store.read(visit.slot), visit.role),
        ...(visit.role === 'ops' && { seat: visit.seat }),
      }
    : { actor: null }
const host = {
  /** @param {object} data @param {{as?: string}} [options] */
  async act(data, { as } = {}) {
    // A demo control that acts for Operations from another persona is no handler's decision.
    const seat = !as || as === visit.role ? visit.seat : null
    const full = change(store.read(visit.slot), as || visit.role, data, now(), seat)
    store.commit(visit.slot, full, now())
    app.forget()
    // Two tabs can save within the same few milliseconds. The one that was replaced must not report success.
    if (store.remembered) {
      await new Promise(ok => setTimeout(ok, 50))
      if (store.changed(visit.slot)) throw Object.assign(Error(conflictText), { code: 'conflict' })
    }
    return show()
  },
  reload() {
    const made = () =>
      store.has(visit.slot)
        ? [store.profile(visit.slot)?.stage, store.read(visit.slot).version]
        : []
    const was = made()
    store.reload()
    const now = made()
    const s = show()
    if (now[0] !== was[0] || now[1] < was[1]) app.fresh() // Another tab loaded a sample again.
    if (!s.actor) app.leave()
    return s
  },
  data(name) {
    return name === 'facilities'
      ? shelf.facilities(visit.role || 'guest')
      : globalThis.VALO_DATA[name]
  },
  // Operations has two handlers. The demo can go on as the other one, at the page named.
  other: (to, label) => act(`persona:${visit.seat ? 'ops' : 'ops2'}:${to}`, label, ''),
  // Returns a promise while the second file is being read for a page that needs it.
  extra(r) {
    const wanted = r.view === 'library' || (r.view === 'app' && SHELF.includes(r.page))
    return wanted && shelf === undefined ? (reading ??= readShelf()) : null
  },
}
// The evidence and research pages are a second file, so the first view stays small. The browser reads it from
// the folder this page came from, the first time one of those pages is opened. Nothing typed goes with the request.
const SHELF = ['lab', 'triage', 'facilities', 'routes', 'decisions']
const FILE = 'Valo-Evidence.js'
/** @type {any} What the file gave, or false when it could not be used. */
let shelf
let reading
// Without the file its pages still open, and say what is missing.
const absent = why => {
  shelf = false
  const title = 'These pages are in a second file'
  const text =
    `<p>The evidence and research pages are kept in <b>${FILE}` +
    `</b>. ${why} Put the ${FILE} that came with this page into the same folder, then reload.</p>`
  const page = () => ({ title, sub: '', body: notice(text, 'bad') })
  app.use({
    pages: { common: Object.fromEntries(SHELF.map(k => [k, page])) },
    views: {
      library: () => ({
        title,
        html:
          `<main class="plain" id="workspace">${logo()}<h1 tabindex="-1">${title}</h1>${text}<p>` +
          `<a class="btn" href="#/">Return to the start</a></p></main>`,
      }),
    },
  })
}
const DATA = ['lab', 'triage', 'holdout'] // The saved results the file brings for its pages.
const readShelf = () =>
  new Promise(done => {
    const file = document.createElement('script')
    file.src = FILE
    const read = found => {
      const make = globalThis.ValoEvidence
      const saved = globalThis.VALO_DATA
      // The stamp is the last line of the file, so a copy that was cut short has none.
      const whole = make?.pair && DATA.every(k => saved?.[k] && Object.keys(saved[k]).length)
      // Each build stamps both files. A second file from another build is refused, not run.
      if (!found) absent('That file was not found beside this page.')
      else if (!whole) absent('The copy beside this page is empty or incomplete.')
      else if (make.pair !== globalThis.VALO_PAIR)
        absent('The copy beside this page belongs to another version of the demo.')
      else
        try {
          shelf = make({ engine, app: frame, kit })
        } catch (e) {
          console.error(e)
          absent('The copy beside this page could not start.')
        }
      done(null)
    }
    file.onload = () => read(true)
    file.onerror = () => read(false)
    document.head.append(file)
  })
// Opens a saved or new example as one persona. Access screens call this after their own checks.
app.enter = async ({
  slot = 'tour',
  role = 'sme',
  stage = 'offers',
  shop = businesses[0],
  profile = null,
  fresh = false,
  go = null,
} = {}) => {
  if (!fresh) store.reload() // Another tab may have saved a newer copy. Starting fresh never replaces one unseen.
  if (fresh || !store.has(slot))
    store.create(slot, {
      full: seed(stage, shop),
      profile: { ...profile, stage, shop: shop.name },
      at: now(),
      replace: fresh,
    })
  // A return visit to Operations comes back as the handler who left.
  const was = store.profile(slot)
  const seat = role === 'ops' && was?.role === 'ops' && was.seat === 1 ? 1 : 0
  store.opened(slot, role, seat)
  if (fresh || slot !== visit.slot) app.fresh()
  visit = { role, slot, seat }
  remember()
  app.stale = false
  app.cache = {}
  app.state = show()
  app.go('app/' + (go || menus[role].home))
}
app.leave = () => {
  store.leave()
  visit = { role: null, slot: null, seat: 0 }
  try {
    session.removeItem(VISIT)
  } catch {}
  app.state = { actor: null }
  app.stale = false
  app.cache = {}
}
app.current = () => ({
  ...visit,
  profile: visit.slot && store.has(visit.slot) ? store.profile(visit.slot) : null,
})
const changed = () => {
  const p = store.profile(visit.slot)
  return store.read(visit.slot).version !== seed(p?.stage || 'offers').version
}
// Six personas in five roles: Operations has two handlers, so one can check the other's work.
const people = [
  ['sme', 'store'],
  ['cedar', 'cedar'],
  ['grove', 'grove'],
  ['fund', 'chart'],
  ['ops', 'shield'],
  ['ops2', 'shield'],
]
const seatOf = k => (k === 'ops2' ? 1 : 0)
const roleOf = k => (k === 'ops2' ? 'ops' : k)
const persona = () => (visit.role === 'ops' && visit.seat ? 'ops2' : visit.role)
const called = k =>
  k === 'sme' ? 'Ada, business owner' : roleOf(k) === 'ops' ? desk[seatOf(k)] : users[k].name
export const survives =
  '<p><b>Loading a sample or clearing the demo removes</b> the order, quotes, payments, ' +
  'queries and history of that example. It also lifts any access pause.</p><p>' +
  '<b>What stays</b> is the code in this file. ' +
  'So do your other saved examples when you load a sample.</p><p>' +
  '<b>Other open tabs</b> that show the remembered copy become read-only. ' +
  'A tab with its own copy keeps it until you clear or close that tab.</p>' +
  '<p>The authenticated local edition is separate and is never touched. ' +
  'Its own reset keeps past request receipts, so a repeated request cannot post twice.</p>'
function controls() {
  const s = app.state
  const m = s.stats || {}
  const moves = m.outstanding > 0 && !app.stale
  const intro =
    `One fictional case, five roles. ` +
    `Operations has two handlers, so one can check the other’s work. ` +
    `Switching a persona changes the view in this browser. ` +
    `It never grants access to the authenticated local edition.`
  const roleButton = ([k, i]) =>
    `<button type="button" class="role" data-act="persona:${k}" aria-pressed="${k === persona()}">` +
    `${ico(i, 20)}<span><b>${called(k)}</b>` +
    `<small>${k === persona() ? 'Open now' : menus[roleOf(k)].label}</small></span></button>`
  const sampleChip = ([k, l]) =>
    `<button type="button" class="chip" data-act="sample:${k}" ${app.stale ? 'disabled' : ''}>` +
    `${l}</button>`
  const dayChip = n =>
    `<button type="button" class="chip" data-act="advance:${n}" ${moves ? '' : 'disabled'}>` +
    `+ ${n} day${n > 1 ? 's' : ''}</button>`
  const today =
    `Today is ${date(s.day)} in this example.` +
    (moves ? '' : ' You can move it once a loan has been released and is still owed.')
  const kept =
    `<details><summary>What survives a reset?${ico('plus', 16)}</summary>` +
    `<div class="inner">${survives}</div></details>`
  const pages = [
    ['lab', 'Cedar receipt replay'],
    ['triage', 'Memo triage example'],
    ['facilities', 'Three sample facilities'],
    ['routes', 'Funding routes compared'],
    ['decisions', 'Before any live pilot'],
  ]
  const links = pages.map(([k, l]) => link('#/app/' + k, l)).join('')
  // The parts above, in the order the window shows them.
  app.popup(
    'Demo controls',
    `<div class="stack controls">
  <p class="small">${intro}</p>
  <section><h3>Change role</h3><div class="roles">${people.map(roleButton).join('')}</div></section>
  <section><h3>Load a sample</h3><p class="small">This replaces the example that is open now.</p>
    <div class="chips">${Object.entries(samples).map(sampleChip).join('')}</div></section>
  <section><h3>Move the date</h3><p class="small">${today}</p>
    <div class="chips">${[1, 30, 91].map(dayChip).join('')}</div></section>
  <section><h3>Saving</h3>${saving()}${kept}</section>
  <section><h3>Evidence and research</h3><div class="links">${links}</div></section></div>`,
    { wide: true },
  )
}
const saving = () =>
  app.stale === 'cleared'
    ? notice(
        'Another tab cleared this example. Close this window, then reload the example to start again.',
        'bad',
      )
    : store.status === 'blocked'
      ? notice(blockedText, 'bad')
      : `<label class="check"><input type="checkbox" data-input="keep" ${
          store.remembered ? 'checked' : ''
        }><span>Remember this demo on this device</span></label><p class="small" role="status">${
          store.remembered
            ? 'Saved in this browser. Anyone who uses this browser profile can open it.'
            : 'This demo will close when you leave this tab.'
        }</p>`
app.use({
  inputs: {
    keep(el, ev) {
      if (ev.type === 'input') return
      try {
        store.remember(el.checked)
      } catch (e) {
        return app.fail(e)
      } finally {
        el.checked = store.remembered
      }
      // Coming from an older copy, only typed words stay. Untouched fields and confirmations follow the newest one.
      const words = app.stale && app.unsent()
      app.stale = false
      app.state = show()
      app.render({ keep: !words }).then(() => {
        if (words) app.retype(words)
      })
      app.say(store.remembered ? 'Saved on this device' : 'No longer saved on this device')
      el.closest('section').querySelector('.small').textContent = store.remembered
        ? 'Saved in this browser. Anyone who uses this browser profile can open it.'
        : 'This demo will close when you leave this tab.'
    },
  },
  actions: {
    controls,
    // The argument is a persona, and for a move from inside a workspace also the page to open.
    persona(arg) {
      const [k, to] = arg.split(':')
      const role = roleOf(k)
      if (app.stale && app.stale !== 'cleared') {
        host.reload()
        app.stale = false // The next role opens the latest copy.
        if (!store.has(visit.slot)) {
          app.leave()
          app.close(false)
          app.say('This example is no longer saved on this device')
          return app.go('login')
        }
      }
      visit.role = role
      visit.seat = seatOf(k)
      remember()
      if (store.has(visit.slot)) store.opened(visit.slot, role, visit.seat)
      app.cache = {}
      app.state = show()
      app.close(false)
      app.say('Now viewing as ' + called(k))
      app.go('app/' + (to || menus[role].home))
    },
    sample(stage) {
      if (!changed()) return load(stage)
      app.popup(
        'Replace this example?',
        `<div class="stack">${notice(
          'You have made changes to this example. Loading <b>' +
            samples[stage] +
            '</b> replaces them. This cannot be undone.',
          'bad',
        )}<div class="row">${btn('controls', 'Keep my example')}${btn(
          'replace:' + stage,
          'Replace it',
          { kind: 'danger' },
        )}</div></div>`,
      )
    },
    replace: load,
    async advance(days) {
      app.close(false)
      await app.act(
        { action: 'advance', days: Number(days) },
        { as: 'ops', note: 'Date moved forward' },
      )
    },
    signout() {
      const kept = store.remembered && app.stale !== 'cleared'
      if (app.stale === 'cleared') store.reload()
      app.leave()
      app.close(false)
      app.go('')
      app.say(
        kept
          ? 'Signed out. Your example is saved on this device.'
          : 'Signed out. The example in this tab is gone.',
      )
    },
  },
})
async function load(stage) {
  const p = store.profile(visit.slot) || {}
  const shop = businesses.find(b => b.name === p.shop) || businesses[0]
  store.create(visit.slot, {
    full: seed(stage, shop),
    profile: { ...p, stage },
    at: now(),
    replace: true,
  })
  app.fresh()
  app.cache = {}
  app.state = show()
  app.close(false)
  app.say('Loaded: ' + samples[stage])
  app.go('app/' + menus[visit.role].home)
}
const saved = /^(clear|login|register|data)$/ // Pages that say what is saved
addEventListener('storage', ev => {
  if (ev.key !== KEY && ev.key !== null) return
  const view = app.route?.view
  const cleared = ev.key === null || ev.newValue === CLEARED || ev.oldValue === CLEARED
  if (!visit.slot) {
    // With an older copy in hand, keep it. Start fresh then still refuses to replace a decision this page never showed.
    if (view === 'clear' || cleared || ev.newValue === null || !store.list().length) store.reload()
    // These pages say what is saved, so they follow at once. Choices already made on them stay.
    return saved.test(view) ? app.render({ keep: true }) : undefined
  }
  const was = store.status
  if (store.changed(visit.slot, cleared) && cleared) {
    app.stale = 'cleared'
    app.close(false)
  }
  // A lender whose access has ended loses the file at once, as on the local server.
  // Everyone else keeps a read-only page and any unsent words.
  const latest =
    app.stale &&
    !cleared &&
    menus[visit.role].label === 'Lender' &&
    app.state.case &&
    store.latest(visit.slot)
  if (latest && !project(latest, visit.role).case) {
    store.reload()
    app.stale = false
    app.cache = {}
    app.state = show()
    app.close(false)
    if (view !== 'app') return saved.test(view) ? app.render({ keep: true }) : undefined
    app.say('Another tab changed this example. This file is no longer open to you.')
    return app.render({ moved: true })
  }
  if (app.stale === 'cleared' && saved.test(view)) host.reload() // Nothing is left to return to, so these pages must not offer it.
  if (saved.test(view) || ((app.stale || store.status !== was) && view === 'app'))
    app.render({ keep: true, quiet: true })
})
// A page brought back by the Back button may hold an older copy.
addEventListener('pageshow', ev => {
  if (ev.persisted) location.reload()
})
globalThis.VALO_ART ??= {}
/** @type {NodeListOf<HTMLElement>} */
const pictures = document.querySelectorAll('#root picture[data-art]')
for (const p of pictures)
  globalThis.VALO_ART[p.dataset.art] = p.querySelector('source').getAttribute('srcset')
try {
  const v = JSON.parse(session.getItem(VISIT))
  if (v && Object.hasOwn(users, v.role) && store.has(v.slot))
    visit = { role: v.role, slot: v.slot, seat: v.role === 'ops' && v.seat === 1 ? 1 : 0 }
} catch {}
try {
  app.state = show()
} catch {
  visit = { role: null, slot: null, seat: 0 }
} // A damaged example never stops the demo from opening.
start({ edition: 'demo', host, prerendered: !!document.querySelector('#root main') })
