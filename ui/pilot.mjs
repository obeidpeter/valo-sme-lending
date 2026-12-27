import * as view from './pilot-views.mjs'

const root = document.getElementById('root')
const messages = new BroadcastChannel('valo-pilot')
const attempts = new WeakMap()
let page = 0
let expires
let current
let busy = false

function render(html) {
  root.innerHTML = html
  root.removeAttribute('aria-busy')
  const heading = root.querySelector('h1')
  heading?.focus({ preventScroll: true })
  window.scrollTo(0, 0)
}

function clear(reason) {
  ++page
  clearTimeout(expires)
  current = null
  history.replaceState(null, '', '/')
  render(view.signedOut(reason))
}

async function api(path, account = null, body = undefined, key = undefined) {
  const headers = {}
  if (account) headers['X-Valo-Account'] = account.id
  if (body) headers['Content-Type'] = 'application/json'
  if (key) headers['Idempotency-Key'] = key
  let response
  let result
  try {
    response = await fetch('/v1/' + path, {
      method: key ? 'POST' : body ? 'PUT' : 'GET',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
      credentials: 'same-origin',
      redirect: 'error',
    })
    result = await response.json()
  } catch {
    throw Error('Couldn’t reach Valo. Check your connection and try again.')
  }
  if (!response.ok) {
    const message =
      response.status >= 500 ? 'Valo is temporarily unavailable. Try again shortly.' : result.error
    throw Object.assign(Error(message), { status: response.status, code: result.code })
  }
  if (path === 'me')
    result.remaining =
      Number(response.headers.get('X-Valo-Expires')) * 1000 -
      Date.parse(response.headers.get('Date'))
  return result
}

// Only follow cursors returned by the server. An account change cancels an in-flight view.
async function all(path, account, field, version) {
  const rows = []
  let next = null
  do {
    const result = await api(path + (next ? '?after=' + next : ''), account)
    if (page !== version) throw Error('Page changed.')
    rows.push(...result[field])
    next = result.next
  } while (next)
  return rows
}

function signedOut(error) {
  if (error.status === 401) clear('expired')
  else if (error.status === 403) clear('invite')
  else if (error.code === 'account_changed') clear('changed')
  else return false
  return true
}

function route(hash) {
  history.replaceState(null, '', hash)
}

async function load() {
  const version = ++page
  const prior = current?.account
  current = null
  root.setAttribute('aria-busy', 'true')
  root.innerHTML = '<p role="status" class="plain">Opening Valo…</p>'
  const reason = new URLSearchParams(location.search).get('error')
  try {
    const account = await api('me')
    if (page !== version) return
    if (prior && prior.id !== account.id) return clear('changed')
    clearTimeout(expires)
    expires = setTimeout(() => clear('expired'), Math.max(0, account.remaining))
    if (!prior) messages.postMessage({ account: account.id })
    const show = (html, sme = null, loan = null) => {
      if (page !== version) return
      current = { account, sme, loan }
      render(html)
    }
    if (!account.profile) return show(view.profile(account))
    const owner = account.role === 'owner'
    const smes = await all('smes', account, 'smes', version)
    if (owner && (!smes.length || location.hash === '#/add'))
      return show(view.business(account, !smes.length))
    const workspace = (content, sme = null, loan = null) =>
      show(view.workspace(account, content), sme, loan)
    if (!smes.length) return workspace(view.unassigned())
    const [, kind, id, action, loanId] = location.hash.split('/')
    const sme = (kind === 'smes' && smes.find(item => item.id === id)) || smes[0]
    const base = '#/smes/' + sme.id
    const path = 'smes/' + sme.id + '/loans'
    if (id === sme.id && action === 'new' && owner) return workspace(view.applicationForm(sme), sme)
    if (id === sme.id && action === 'loans' && /^[0-9a-f-]{36}$/.test(loanId)) {
      const loan = await api(path + '/' + loanId, account)
      return workspace(view.detail(account, sme, loan), sme, loan)
    }
    const loans = await all(path, account, 'loans', version)
    if (page !== version) return
    route(base)
    workspace(
      view.applications(
        account,
        smes,
        sme,
        loans.sort((a, b) => b.consentedAt.localeCompare(a.consentedAt)),
      ),
      sme,
    )
  } catch (error) {
    if (page !== version) return
    if (error.status === 401) return clear(reason || (prior ? 'expired' : ''))
    if (!signedOut(error)) render(view.problem(error.message))
  }
}

function principal(value) {
  const match = /^₦?\s*(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?$/.exec(value.trim())
  if (!match) throw Error('Enter a naira amount with up to two decimal places, such as 250,000.50.')
  const kobo = Number(match[1].replaceAll(',', '') + (match[2] || '').padEnd(2, '0'))
  if (!Number.isSafeInteger(kobo) || kobo < 1)
    throw Error('Enter an amount from ₦0.01 to ₦90,071,992,547,409.91.')
  return kobo
}

async function save(form, { account, sme, loan }) {
  const fields = new FormData(form)
  function text(name) {
    const value = String(fields.get(name) ?? '')
      .trim()
      .replace(/\r?\n/g, ' ')
    if (!value) throw Error('Enter text in each required field.')
    return value
  }
  function post(path, body) {
    const payload = JSON.stringify([path, body])
    const attempt = attempts.get(form)
    const key = attempt?.payload === payload ? attempt.key : crypto.randomUUID()
    attempts.set(form, { key, payload })
    return api(path, account, body, key)
  }
  const action = form.dataset.form
  if (action === 'profile') {
    const body = { displayName: text('displayName'), acknowledged: fields.has('acknowledged') }
    if (account.role === 'reviewer') body.institution = text('institution')
    await api('onboarding', account, body)
    return '#/'
  }
  if (action === 'business') {
    const result = await post('smes', { name: text('name') })
    return '#/smes/' + result.id
  }
  const path = 'smes/' + sme.id + '/loans'
  if (action === 'loan') {
    const result = await post(path, {
      principalKobo: principal(text('amount')),
      purpose: text('purpose'),
      consent: fields.has('consent'),
    })
    return '#/' + path + '/' + result.id
  }
  const status = action === 'decision' ? text('decision') : action
  const body = { version: loan.version, status }
  if (status === 'declined') body.reason = text('reason')
  await post(path + '/' + loan.id + '/transitions', body)
  return '#/' + path + '/' + loan.id
}

document.addEventListener('submit', async event => {
  const form = event.target
  if (!(form instanceof HTMLFormElement) || !form.dataset.form) return
  event.preventDefault()
  if (busy || !current || !form.reportValidity()) return
  busy = true
  const version = page
  const submit = form.querySelector('button[type="submit"]')
  const errorBox = form.querySelector('.error')
  if (!(submit instanceof HTMLButtonElement && errorBox instanceof HTMLElement)) {
    busy = false
    return
  }
  errorBox.hidden = true
  submit.disabled = true
  try {
    const next = await save(form, current)
    if (version === page) {
      route(next)
      await load()
    }
  } catch (error) {
    if (version === page && !signedOut(error)) {
      errorBox.textContent = error.message
      errorBox.hidden = false
      errorBox.tabIndex = -1
      errorBox.focus()
    }
  } finally {
    busy = false
    submit.disabled = false
  }
})

document.addEventListener('change', event => {
  const target = event.target
  if (!(target instanceof HTMLSelectElement)) return
  if (target.name === 'sme') location.hash = '#/smes/' + target.value
  if (target.name === 'decision') {
    const reason = document.getElementById('reason')
    reason.hidden = target.value !== 'declined'
    reason.querySelector('textarea').required = !reason.hidden
  }
})

document.addEventListener('click', async event => {
  if (!(event.target instanceof Element)) return
  const action = event.target.closest('[data-act]')?.getAttribute('data-act')
  if (!action) return
  event.preventDefault()
  if (action === 'skip') root.querySelector('h1')?.focus()
  if (action === 'refresh') await load()
  if (action !== 'logout') return
  const version = ++page
  current = null
  root.innerHTML = '<p class="plain" role="status">Signing out…</p>'
  try {
    const res = await fetch('/auth/logout', {
      method: 'POST',
      signal: AbortSignal.timeout(15000),
      redirect: 'error',
    })
    if (!res.ok) throw Error()
    messages.postMessage({ logout: true })
    clear('logout')
  } catch {
    if (page === version)
      render(
        view.problem('Sign-out didn’t finish. Check your connection and press Sign out again.'),
      )
  }
})

messages.onmessage = ({ data }) => {
  if (data.logout) clear('logout')
  else if (current && data.account !== current.account.id) clear('changed')
}
window.addEventListener('hashchange', load)
window.addEventListener('pageshow', event => {
  if (event.persisted) load()
})
load()
