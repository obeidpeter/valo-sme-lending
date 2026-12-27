// The authenticated local edition. Roles come from the server session. No persona switch or sample code exists here.
import { users, desk } from '../engine.mjs'
import { samples } from './guide.mjs'
import { app, start, menus } from './app.mjs'
import { esc, btn, date, notice, form, link, ico } from './kit.mjs'
import './signin.mjs'
import './owner.mjs'
import './lender.mjs'
import './treasury.mjs'
import './operations.mjs'
import './library.mjs'
async function call(path, body) {
  let r
  let result
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15000)
  try {
    const options = body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Valo': 'local' },
          body: JSON.stringify(body),
        }
      : {}
    r = await fetch('/api/' + path, {
      ...options,
      cache: 'no-store',
      signal: controller.signal,
      redirect: 'error',
    })
    result = await r.json()
    if (!result || typeof result !== 'object') throw Error()
  } catch {
    result = null
  } finally {
    clearTimeout(timer)
  }
  // A wrong password is not an ended session, even when the sign-in page opens over a live one.
  if (r?.status === 401 && app.role && !/^(login|register)$/.test(path)) await ended()
  if (!result)
    throw Error(
      'No connection to the local server. Reconnect, then try again. A repeated request is recorded once.',
    )
  if (!r.ok)
    throw Object.assign(Error(result.error), {
      status: r.status,
      code: r.status === 409 && /^Information changed/.test(result.error) ? 'conflict' : undefined,
    })
  return result
}
// An ended session returns to the sign-in page instead of leaving the case on screen.
// The page and any unsent words wait in this tab's memory for the same account. Another account never sees them.
let left = null
const endedText = words =>
  'Your session has ended, or you signed out in another tab.' +
  (left.hash.startsWith('#/app/')
    ? ' Sign in to the same account to return to your page' +
      (words ? ' with the words you typed.' : '.')
    : '')
async function ended() {
  const words = app.route.view === 'app' ? app.unsent() : []
  left = { account: app.state.account, reset: app.state.reset, hash: location.hash, words }
  set({ enrol: false })
  app.told = endedText(words.length)
  app.close(false)
  history.replaceState(null, '', '#/')
  await app.go('')
  throw Object.assign(Error('Your session has ended.'), { code: 'ended' }) // Whatever was under way stops here.
}
const taken =
  'Another account signed in to this browser. Anything you had not sent was not recorded.'
const replaced = 'Operations loaded a new sample. The earlier case is gone for every account.'
// Operations has two accounts in one role, so the account is compared and not only the role.
const another = s => s.actor && (s.actor !== app.role || s.account !== app.state.account)
// What a newer copy means for the person at this page. Both messages stay until another page opens.
const news = s => (another(s) ? taken : s.actor && s.reset !== app.state.reset ? replaced : '')
const same = (a, b) =>
  JSON.stringify({ ...a, version: 0, since: 0 }) === JSON.stringify({ ...b, version: 0, since: 0 })
const set = s => {
  // A new case, or another account in this browser: nothing this page remembers belongs to it.
  if (s.actor && app.role && (s.reset !== app.state.reset || s.account !== app.state.account))
    app.fresh()
  app.state = s.actor ? s : { actor: null, enrol: s.enrol }
  app.cache = {}
  app.stale = false
  return app.state
}
// Another account can change the case at any time. Pages load the latest copy when they open, on focus and every 15 seconds.
const changed = s =>
  s.actor !== app.state.actor ||
  s.account !== app.state.account ||
  s.version !== app.state.version ||
  !!s.denied !== !!app.state.denied ||
  s.owner !== app.state.owner
/** @type {() => NodeListOf<HTMLInputElement>} */
const fields = () => document.querySelectorAll(':is(#root,#modal[open]) form :is(input,textarea)')
const typed = () =>
  [...fields()].some(x =>
    x.type === 'checkbox' || x.type === 'radio'
      ? x.checked !== x.defaultChecked
      : x.value !== x.defaultValue,
  )
let busy = 0
const unsent = 'The case changed, so this was not sent.'
// pressed: a decision made on this page reached a case that had already changed. Nothing was recorded.
// The page then says what became of it. Without a press, another account changed the case in the meantime.
async function check(pressed = false) {
  if (!app.role || busy || (document.hidden && !pressed)) return
  const was = app.state
  // The page stays as it is, read-only when a press came too late.
  const still = async () => {
    if (!app.stale) return
    await app.render({ quiet: true })
    if (pressed) app.say(unsent)
  }
  let s
  try {
    s = await call('state')
  } catch {
    return still() // offline
  }
  if (busy || app.state !== was) return // This tab's own decision finished first.
  if (!changed(s)) return still()
  // Another account's decision that this one cannot see never interrupts it.
  if (same(s, app.state)) {
    const was = app.stale
    app.stale = false
    app.state = s
    if (was) {
      await app.render({ keep: true })
      app.say('This page is up to date again. Nothing was sent, so you can try again.')
    }
    return
  }
  if (!s.actor) return ended().catch(() => {})
  // A lender who loses the file loses it at once. Otherwise unfinished typing stays on screen, in a read-only page.
  const open = /** @type {HTMLDialogElement} */ (document.getElementById('modal')).open
  const other = another(s)
  const lost =
    other || s.denied || (menus[app.role].label === 'Lender' && app.state.case && !s.case)
  const tell = news(s)
  app.told = tell || app.told
  // Words that were not sent stay on a read-only page. With none, the page shows the latest copy at once.
  const kept = !lost && typed()
  if (kept) app.stale = true
  else {
    set(s)
    app.close(false)
  }
  await app.render({ quiet: true })
  if (tell) return // The notice at the top of the page says what happened.
  app.say(
    kept
      ? pressed
        ? unsent
        : 'The case changed while you were typing. This page is read-only until you reload it.'
      : pressed
        ? 'The case changed before your decision arrived, so it was not recorded. This page shows the latest.'
        : open
          ? 'The case changed, so that window closed. This page shows the latest.'
          : 'The case changed. This page shows the latest.',
  )
}
const host = {
  check,
  waiting: () => !!left,
  async latest() {
    app.told = ''
    if (!app.role) return
    try {
      const s = await call('state')
      if (!s.actor) {
        left = {
          account: app.state.account,
          reset: app.state.reset,
          hash: location.hash,
          words: [],
        }
        app.told = endedText(0)
      } else app.told = news(s)
      if (changed(s)) set(s)
    } catch {}
  },
  async act(data, { id, version }) {
    const send = v =>
      call('action', { data, id, version: v, role: app.role, account: app.state.account })
    busy++
    try {
      const s = await send(version).catch(async e => {
        if (e.code !== 'conflict') throw e
        // A change this account cannot see is no reason to stop it. Send the same decision once more.
        const now = await call('state')
        if (!same(now, app.state)) throw e
        app.state = now // If this reply is lost too, the next try is checked against this version.
        return send(now.version)
      })
      app.forget()
      return s
    } finally {
      busy--
    }
  },
  reload: async () => {
    const s = await call('state')
    return s.actor || !app.role ? set(s) : ended()
  },
  // Another tab may have signed in as someone else, or Operations may have paused this account. Show what is true now.
  data: name =>
    call('data/' + name + '?role=' + app.role).catch(async e => {
      if (e.status !== 403 && e.code !== 'conflict') throw e
      await host.reload()
      return app.role && !app.state.denied ? call('data/' + name + '?role=' + app.role) : null
    }),
}
app.login = async (path, data) => {
  set(await call(path, data))
  app.told = ''
  const back = left?.account === app.state.account && left.hash.startsWith('#/app/') && left
  const home = 'app/' + menus[app.role].home
  const gone = back && back.reset !== app.state.reset
  left = null
  if (!back || gone) app.fresh() // Nothing typed before now belongs to this account or this case.
  if (gone) {
    history.replaceState(null, '', '#/' + home)
    app.told = replaced
    return app.go(home)
  }
  if (!back) return app.go(home)
  history.replaceState(null, '', back.hash)
  await app.go(back.hash)
  app.retype(back.words)
}
export const survives =
  '<p><b>Loading a sample removes</b> the order, quotes, payments, queries, ' +
  'journal and audit trail for every account. It also lifts any access pause.</p><p>' +
  '<b>What stays</b> is the list of accounts, open sessions and the server’s request receipts. ' +
  'The receipts stop an old request from posting twice after a reset. They hold the request text. ' +
  'Delete valo.sqlite to remove everything.</p>'
function controls() {
  const s = app.state
  const m = s.stats || {}
  const ops = app.role === 'ops'
  const moves = ops && m.outstanding > 0
  const owner = app.role === 'sme' && s.account !== 'sme'
  const who = owner ? 'the owner' : ops ? desk[s.seat ?? 0] : users[app.role].name
  const signedIn =
    `You are signed in as ${who} with the account ID <b>${esc(s.account)}</b>. ` +
    `Sign out to use another account. Each account needs its own password.`
  const sampleChip = ([k, l]) =>
    `<button type="button" class="chip" data-act="sample:${k}">${l}</button>`
  const dayChip = n =>
    `<button type="button" class="chip" data-act="advance:${n}" ${moves ? '' : 'disabled'}>` +
    `+ ${n} day${n > 1 ? 's' : ''}</button>`
  const forOps =
    `<section><h3>Load a sample</h3><p class="small">This replaces the case for every account.</p>` +
    `<div class="chips">${Object.entries(samples).map(sampleChip).join('')}</div></section>` +
    `<section><h3>Move the date</h3><p class="small">Today is ${date(s.day)} in this case.</p>` +
    `<div class="chips">${[1, 30, 91].map(dayChip).join('')}</div></section>`
  const pages = [
    ['lab', 'Cedar receipt replay'],
    ['triage', 'Memo triage example'],
    ['facilities', 'Three sample facilities'],
    ['routes', 'Funding routes compared'],
    ['decisions', 'Before any live pilot'],
  ]
  const links = pages.map(([k, l]) => link('#/app/' + k, l)).join('')
  const buttons =
    btn('refresh', 'Reload the case', { kind: 'light', icon: 'refresh' }) +
    btn('signout', 'Sign out', { kind: 'light' })
  // The parts above, in the order the window shows them.
  app.popup(
    'Demo controls',
    `<div class="stack controls"><p class="small">${signedIn}</p>
  ${ops ? forOps : notice('Only Operations can load a sample or move the date.')}
  <section><details><summary>What survives a reset?${ico('plus', 16)}</summary><div class="inner">${survives}</div></details></section>
  <section><h3>Evidence and research</h3><div class="links">${links}</div></section>
  <div class="row">${buttons}</div></div>`,
    { wide: true },
  )
}
app.use({
  actions: {
    controls,
    async refresh() {
      await host.reload()
      app.close(false)
      await app.render()
      app.say('Showing the latest case')
    },
    sample: stage =>
      app.popup(
        'Replace this case?',
        form(
          'sample:' + stage,
          notice(
            'Loading <b>' +
              samples[stage] +
              ('</b> replaces the case for every account. ' +
                'This cannot be undone.<p>Accounts, open sessions and past request receipts stay. ' +
                'The receipts stop an old request from posting twice.</p>'),
            'bad',
          ),
          'Replace it',
          { kind: 'danger', extra: btn('controls', 'Keep this case', { kind: 'light' }) },
        ),
      ),
    advance: days =>
      app.act({ action: 'advance', days: Number(days) }, { note: 'Date moved forward' }),
    async signout() {
      left = null
      set(await call('logout', {}))
      app.close(false)
      app.go('')
      await app.render({ moved: true })
      app.say('Signed out')
    },
  },
  forms: {
    async sample(_, stage) {
      await app.act(
        { action: 'reset', stage, confirm: true },
        { note: 'Loaded: ' + samples[stage], go: menus[app.role].home },
      )
      app.fresh()
    },
  },
})
call('state')
  .then(s => {
    set(s)
    return start({ edition: 'local', host })
  })
  .then(() => {
    // Neither passes an argument: only a late press does.
    addEventListener('focus', () => check())
    addEventListener('online', () => check())
    addEventListener('pageshow', event => {
      if (event.persisted) check()
    })
    setInterval(() => check(), 15000)
    if (app.role && app.route.view !== 'app') app.go('app/' + menus[app.role].home)
  })
  .catch(() => {
    const root = document.getElementById('root')
    root.innerHTML =
      '<main id="workspace" class="plain"><h1 tabindex="-1">Cannot open the local workspace</h1>' +
      '<p role="alert">Check that the Valo server is still running on this computer, then try again.</p>' +
      '<button type="button" class="btn">Try again</button></main>'
    root.querySelector('button').addEventListener('click', () => location.reload())
    root.querySelector('h1').focus()
  })
