// Demo login, sample codes, profiles and clearing. The local edition never loads this file.
// The code is a prop. It protects nothing and is never saved.
import { businesses, summary } from '../engine.mjs'
import { samples } from './guide.mjs'
import { blockedText } from './store.mjs'
import { app, menus } from './app.mjs'
import {
  esc,
  ico,
  logo,
  picture,
  btn,
  goto,
  link,
  act,
  eyebrow,
  date,
  card,
  pair,
  pairs,
  notice,
  details,
  select,
  form,
} from './kit.mjs'
// Alias, workspace, list note, starting points (default first).
const people = {
  sme: ['Ada', 'buyer', 'Stock buyer / Abuja', Object.keys(samples)],
  cedar: [
    'Cedar reviewer',
    'lender',
    'Lender',
    ['review', 'offers', 'accepted', 'active', 'late', 'settled'],
  ],
  grove: ['Grove reviewer', 'lender', 'Lender', ['review', 'offers']],
  fund: ['Treasury analyst', 'treasury', 'Capital', ['late', 'accepted', 'active', 'settled']],
  ops: ['Case handler', 'operations', 'Operations', ['dispute', 'late', 'active', 'settled']],
}
let now
let issued
let count
let draft = null
const reset = () => {
  now = { who: '' }
  issued = {}
  count = 0
}
reset()
// A fixed sequence, so every walkthrough shows the same codes.
const digits = (who, n) =>
  n === 1
    ? '471928'
    : String(1e5 + ((who.charCodeAt(2) * 7919 + who.length * 101 + n * 31337) % 9e5))
const current = who => issued[who] || digits(who, 0)
const spaced = code => [...code].join(' ')
const fill = (code, at = Date.now()) => {
  now = { who: now.who, code, owner: now.who, at }
}
const roleOf = (id, p = app.store.has(id) ? app.store.profile(id) : null) => {
  const r = people[id] ? id : p?.role
  return people[r] ? r : 'sme'
}
const nameOf = x => people[roleOf(x.id, x.profile)][0] + ' · ' + esc(x.full.org?.name || 'New shop')
const progress = x => {
  const s = summary(x.full).status
  const n = Object.keys(x.full.case?.offers || {}).length
  return (
    date(x.full.day) +
    ' · ' +
    ({
      Verification: 'Being checked',
      Review: n > 1 ? samples.offers : n ? 'One offer ready' : samples.review,
    }[s] || s)
  )
}
const row = (x, more = '') =>
  `<div class="access-saved"><p><b>${nameOf(x)}</b><span>${progress(x)}</span></p>${more}</div>`
const made = () => app.store.list().filter(x => x.id !== 'tour')
const screen = (title, sub, body, back = '') => ({
  title,
  html: `<div class="access"><aside class="access-art" aria-label="About this demo">${picture(
    'podium',
    'width="720" height="900" alt=""',
  )}<a href="#/" aria-label="Valo home">${logo(true)}</a><div class="dark">${eyebrow(
    'Demonstration',
    'Fictional data',
  )}<p class="access-line">One order, four perspectives.</p><p>No real application. No transfers. No wallet.</p></div></aside>
<div class="access-side"><header><a class="link" href="#/${back}">${ico('back', 17)}<span>Back${
    back ? '' : '<span class="access-wide"> to Valo</span>'
  }</span></a><span class="access-wide">${act(
    'try',
    'Try the demo',
    'out',
  )}</span><a class="access-narrow" href="#/" aria-label="Valo home">${logo()}</a></header>
<main id="workspace">${eyebrow(
    'Simulation only',
    'No money moves',
  )}<h1 tabindex="-1">${title}</h1><p class="sub">${sub}</p>${body}</main></div></div>`,
})
const foot = (lead, to, label) =>
  `<div class="access-foot"><p>${lead}</p>${link(to, label)}<span class="access-narrow">${act('try', 'Try the demo')}</span></div>`
const errors = {
  none: 'Use the sample code to continue.',
  other: 'The code belongs to a different profile. Choose a new code to continue.',
  old: 'Code expired. Your saved example is unchanged.',
}
const keepNote = () =>
  app.store.status === 'blocked'
    ? notice(blockedText, 'bad')
    : `<p class="small">${
        app.store.remembered
          ? 'Saved in this browser. Anyone who uses this browser profile can open it.'
          : 'This demo will close when you leave this tab.'
      }</p>`
// Login below the profile list. Redrawing only this part keeps focus on the list.
function rest() {
  const { who, code, shown, wrong } = now
  const stuck = wrong && wrong !== 'none'
  const why = wrong ? 'aria-describedby="access-wrong"' : ''
  const need = at =>
    `<span class="access-${at}">${act('access-new', 'Need a new code?', '')}</span>`
  return (
    `<div class="field"><div class="access-top"><b id="access-code">Demo code</b>${
      stuck
        ? ''
        : `<button type="button" class="link" data-act="access-fill" ${why}>Use sample code</button>`
    }</div>
  <div class="access-code${wrong ? ' off' : ''}"><output aria-labelledby="access-code">${
    !code
      ? 'No code yet'
      : shown
        ? `<b>${spaced(code)}</b>`
        : '<b aria-hidden="true">••••••</b><span class="sr">Six digits, hidden</span>'
  }</output>${
    code ? act('access-show', (shown ? 'Hide' : 'Show') + '<span class="sr"> code</span>', '') : ''
  }</div>
  ${wrong ? `<p class="wrong" id="access-wrong" role="alert">${errors[wrong]}</p>` : ''}</div>
  <div><div class="access-top"><label class="check"><input type="checkbox" name="remember" data-input="access-keep" ${
    app.store.remembered ? 'checked' : ''
  }><span>Remember this demo on this device</span></label>${stuck ? '' : need('wide')}</div>` +
    `<div id="access-note" role="status">${keepNote()}</div></div>
  ${
    stuck
      ? goto('#/code', 'Get a new demo code', { wide: true, attrs: why }) +
        link('#/', 'Return home', '')
      : `<button type="submit" class="btn wide${back().length ? ' light' : ''}"><span>Open ${
          who ? people[roleOf(who)][1] + ' ' : ''
        }workspace</span>${ico('arrow', 17)}</button>` + need('narrow')
  }`
  )
}
const byId = id => document.getElementById('access-' + id)
function redraw(focus) {
  const el = byId('live')
  if (el) {
    el.innerHTML = rest()
    if (focus) el.querySelector(focus)?.focus()
  }
}
const back = () =>
  app.store.remembered ? app.store.list().sort((a, b) => (a.saved < b.saved ? 1 : -1)) : []
const again = x => {
  const b = (name, label, o) =>
    btn('access-' + name + ':' + x.id, label, {
      ...o,
      attrs: `aria-label="${label}: ${nameOf(x)}"`,
    })
  return row(
    x,
    `<div class="row">${b('resume', 'Resume', { icon: 'arrow' })}${b('fresh', 'Start fresh', { kind: 'light' })}</div>`,
  )
}
function login() {
  if (!app.role && !app.store.list().length) app.store.reload() // Another tab may have saved an example since this one opened.
  const [first, ...more] = back()
  return screen(
    'Log in to the demo',
    'Choose a fictional profile. Use the sample code provided here. Never enter your own password or bank details.',
    (first
      ? card(
          `<h2>Open your saved example</h2>${again(first)}${
            more.length
              ? details('Other saved examples (' + more.length + ')', more.map(again).join(''))
              : ''
          }${link('#/clear', 'Clear saved examples', '')}`,
          'mint',
        ) + '<h3>Or choose a demo profile</h3>'
      : '') +
      `<form data-form="access-login" class="stack" novalidate><div class="error" role="alert" hidden></div>${select(
        'Demo profile',
        'profile',
        [
          ['', 'Choose a demo profile'],
          ...Object.entries(people).map(([k, p]) => [k, p[0] + ' · ' + p[2]]),
          ...made().map((x, i) => [x.id, `Profile ${i + 1}: ${nameOf(x)}`]),
        ],
        now.who,
        {
          attrs:
            'required data-missing="Choose a demo profile to continue." data-input="access-who"',
        },
      )}<div id="access-live" class="stack">${rest()}</div></form>
    ${details(
      'How this login works',
      `<p>The code is a walkthrough prop. It protects nothing. It lasts 10 minutes, or until you use a new one.</p>${act(
        'access-old',
        'See an expired code',
        '',
      )}`,
    )}
    ${foot('First visit?', '#/register', 'Create a demo profile')}`,
  )
}
function code() {
  const p = people[now.who && roleOf(now.who)]
  if (!p)
    return screen(
      'A fresh code',
      'Each sample code belongs to one profile.',
      goto('#/login', 'Choose a demo profile', { wide: true }),
      'login',
    )
  return screen(
    'A fresh code',
    'This code works only for the sample. There is no email or SMS to check.',
    card(
      `${eyebrow(p[0], p[1])}<p class="access-digits">${spaced(digits(now.who, count + 1))}</p><p>For this walkthrough only</p>`,
      'pine',
    ) +
      `<p>Use the new code to return to login. The old sample code will stop working.</p>${btn(
        'access-use',
        'Use sample code',
        { wide: true, icon: 'arrow' },
      )}${link('#/login', 'Cancel', '')}`,
    'login',
  )
}
// The draft stays in memory, so Edit and Back keep every choice.
const actor = () => (draft.role === 'lender' ? draft.bank : draft.role)
const starts = () => people[actor()][3]
const start = () => (starts().includes(draft.stage) ? draft.stage : starts()[0])
const place = () => businesses[draft.shop].market + ' · ' + businesses[draft.shop].trade
const radios = (name, ...list) =>
  `<div class="access-picks">${list
    .map(
      ([v, title, text]) =>
        `<label class="access-pick"><input type="radio" name="${name}" value="${v}" data-input="access-draft" ${
          draft[name] === v ? 'checked' : ''
        }><b>${title}</b><span>${text}</span></label>`,
    )
    .join('')}</div>`
function register(arg) {
  draft ??= { role: 'sme', bank: 'cedar', shop: '0', reached: 1 }
  const n = Math.min(Number(arg) || 1, draft.reached)
  const next = { kind: 'wide', icon: 'arrow' }
  const live = { attrs: 'data-input="access-draft"' }
  const of = `<span class="access-narrow">${n} of 3 <i>/</i> </span>`
  const steps = `<ol class="access-steps">${['Workspace', 'Sample profile', 'Review']
    .map((x, i) => `<li ${i + 1 === n ? 'aria-current="step"' : ''}><b>${i + 1}</b>${x}</li>`)
    .join('')}</ol>`
  if (n === 1)
    return screen(
      'Create a demo profile',
      'Choose a role for this walkthrough. You can change your role later in Demo controls. All profiles are invented.',
      steps +
        form(
          'access-role',
          `<fieldset><legend class="sr">Workspace</legend>${radios(
            'role',
            ['sme', 'Business owner', 'Compare offers for stock'],
            ['lender', 'Lender', 'Review an application'],
            ['fund', 'Treasury', 'Inspect capital at risk'],
            ['ops', 'Operations', 'Resolve a payment issue'],
          )}</fieldset>
    <fieldset id="access-bank" ${
      draft.role === 'lender' ? '' : 'hidden'
    }><legend>Which lender?</legend>${radios(
      'bank',
      ['cedar', 'Cedar Finance', 'Sees only its own quotes'],
      ['grove', 'Grove Credit', 'Sees only its own quotes'],
    )}</fieldset>`,
          'Choose a sample profile',
          next,
        ) +
        foot('Already have a demo profile?', '#/login', 'Demo login'),
    )
  if (n === 2)
    return screen(
      of + (draft.role === 'sme' ? 'Your shop' : 'The sample shop'),
      'Pick a fictional business. Sample data fills every field.',
      steps +
        form(
          'access-shop',
          select(
            'Business',
            'shop',
            businesses.map((x, i) => [String(i), x.name]),
            draft.shop,
            live,
          ) +
            `<div class="field"><b>Location and trade</b><p class="notice" id="access-place" role="status">${place()}</p></div>` +
            select(
              'Starting point',
              'stage',
              Object.entries(samples).filter(([k]) => starts().includes(k)),
              start(),
              live,
            ),
          'Review profile',
          next,
        ) +
        link('#/register', 'Change workspace', ''),
      'register',
    )
  return screen(
    of + 'Review',
    'You will start a fresh example. Your saved tour will stay separate.',
    steps +
      card(
        pairs(
          pair('Profile', people[actor()][0]),
          pair('Role', menus[actor()].label),
          pair('Shop', businesses[draft.shop].name),
          pair('Location and trade', place()),
          pair('Start', samples[start()]),
        ),
      ) +
      form(
        'access-create',
        `<div><label class="check">` +
          `<input type="checkbox" name="confirm" required data-missing="Confirm this is a demo to ` +
          `continue."><span>I understand this is a simulation.</span></label>${keepNote()}</div>`,
        'Create demo profile',
        next,
      ) +
      link('#/register/2', 'Edit sample details', ''),
    'register/2',
  )
}
const clear = () =>
  screen(
    'Clear this demo?',
    'This removes the saved sample profiles, orders and progress from this browser.',
    notice(
      '<b>This cannot be undone.</b><p>It leaves the authenticated local edition and its records untouched.</p>',
      'bad',
    ) +
      card(
        '<h2>What will be removed</h2>' +
          (app.store
            .all()
            .map(x =>
              row(x, x.device ? '<p class="small">Saved on this device by another tab.</p>' : ''),
            )
            .join('') ||
            '<p>Nothing is saved. You can still clear anything left by an earlier edition.</p>'),
      ) +
      `<div class="error" role="alert" hidden></div>${btn('access-stay', 'Keep my demo', {
        wide: true,
      })}${btn('access-clear', 'Clear saved examples', { kind: 'danger', wide: true })}`,
  )
// Reload first, because another tab may have changed or cleared the saved copy.
async function reopen(id, fresh = false) {
  if (!fresh) app.store.reload()
  if (!app.store.has(id)) {
    await app.render()
    throw Error('That example is no longer saved.')
  }
  const p = app.store.profile(id) || {}
  await app.enter({
    slot: id,
    role: roleOf(id),
    stage: p.stage,
    shop: businesses.find(b => b.name === p.shop),
    profile: p,
    fresh,
  })
}
const need = () => {
  if (!now.who)
    throw Object.assign(Error('Choose a demo profile to continue.'), { field: 'profile' })
}
app.use({
  views: { login, code, register, clear },
  actions: {
    'access-fill'() {
      need()
      fill(current(now.who))
      redraw('.link')
      app.say('Sample code filled in')
    },
    'access-show'() {
      now.shown = !now.shown
      redraw('.access-code .link')
    },
    'access-new'() {
      need()
      app.go('code')
    },
    'access-old'() {
      need()
      fill(current(now.who), 0)
      now.wrong = 'old'
      redraw('.btn')
    },
    'access-use'() {
      fill((issued[now.who] = digits(now.who, ++count)))
      app.go('login')
      app.say('New sample code filled in')
    },
    'access-resume': id => reopen(id),
    'access-fresh'(id) {
      const x = app.store.list().find(s => s.id === id)
      app.popup(
        'Start fresh?',
        `<div class="stack"><p>${nameOf(x)} goes back to its starting sample: <b>${samples[x.profile.stage]}</b>.</p>${notice(
          'Your changes will be removed. This cannot be undone.',
          'bad',
        )}<div class="row">${btn('close', 'Keep my example')}${btn(
          'access-restart:' + id,
          'Start fresh',
          { kind: 'danger' },
        )}</div></div>`,
      )
    },
    async 'access-restart'(id) {
      app.close(false)
      await reopen(id, true)
    },
    'access-stay'() {
      app.go(app.role ? app.home() : '')
      app.say('Nothing was removed')
    },
    'access-clear'() {
      const left = app.store.clear()
      app.leave()
      if (left.length)
        throw Error(
          'Some saved data could not be removed from ' +
            left.join(' and ') +
            '. Clear it in your browser settings.',
        )
      app.go('')
      app.say('Demo cleared in this tab and on this device.')
    },
  },
  inputs: {
    'access-who'(el, ev) {
      if (ev.type === 'input') return
      now.who = el.value
      now.wrong = ''
      for (const a of ['invalid', 'describedby']) el.removeAttribute('aria-' + a)
      el.closest('.field').querySelector('.wrong')?.remove()
      redraw()
    },
    'access-keep'(el, ev) {
      if (ev.type === 'input') return
      try {
        app.store.remember(el.checked)
      } catch (e) {
        if (e.code !== 'blocked') app.fail(e)
      } finally {
        el.checked = app.store.remembered
        byId('note').innerHTML = keepNote()
      }
    },
    'access-draft'(el) {
      draft[el.name] = el.value
      const bank = byId('bank')
      const at = byId('place')
      if (bank) bank.hidden = draft.role !== 'lender'
      if (at) at.textContent = place()
    },
  },
  forms: {
    async 'access-login'({ profile }) {
      now.who = profile
      now.wrong = !now.code
        ? 'none'
        : now.owner !== profile
          ? 'other'
          : now.code !== current(profile) || Date.now() - now.at > 6e5
            ? 'old'
            : ''
      if (now.wrong) return redraw(now.wrong === 'none' ? '.link' : '.btn')
      if (!people[profile]) return reopen(profile)
      await app.enter({ role: profile, profile: { role: profile } })
    },
    'access-role'() {
      draft.reached = Math.max(2, draft.reached)
      app.go('register/2')
    },
    'access-shop'() {
      draft.reached = 3
      app.go('register/3')
    },
    // A second press with the same choices opens the same profile.
    async 'access-create'() {
      const role = actor()
      const stage = start()
      const key = role + stage + draft.shop
      app.store.reload()
      if (draft.key !== key || !app.store.has(draft.id)) {
        draft.key = key
        draft.id = 'p-' + (1 + Math.max(0, ...made().map(x => +x.id.slice(2) || 0)))
      }
      await app.enter({
        slot: draft.id,
        role,
        stage,
        shop: businesses[draft.shop],
        profile: { alias: people[role][0], role },
      })
      app.say('Demo profile created. You are now in the ' + menus[role].label + ' workspace.')
    },
  },
  after({ view }) {
    now.shown = now.shown && view === 'login'
    // A signed-out workspace link shows login, so its address follows. Otherwise opening it again looks like no move.
    if (view === 'login' && /^#.app/.test(location.hash)) history.replaceState(null, '', '#/login')
    // Opening a workspace clears the code. Signing out also drops the draft.
    if (view === 'app') {
      reset()
      if (draft) draft.used = true
    } else if (!app.role && draft?.used && view !== 'register') draft = null
    // The safe choice takes focus, once the router has finished.
    if (view === 'clear')
      queueMicrotask(() =>
        /** @type {HTMLElement} */ (document.querySelector('[data-act="access-stay"]'))?.focus({
          preventScroll: true,
        }),
      )
  },
})
