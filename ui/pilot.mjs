import * as view from './pilot-views.mjs'
import { creditPage, calculatePreview, recordCredit, updateMonths } from './credit.mjs'
import { fundingPage, saveFunding } from './funding.mjs'
import { controlsPage, filterDesk, operationsPage, saveControls } from './lender-desk.mjs'
import { caseFields, casePage, collectionsPage, saveCase } from './collections.mjs'
import { reportPath, reportsPage } from './reports.mjs'
import { exampleCosts, principal, validate } from './pilot-forms.mjs'
import { prepareOutput } from './pilot-outputs.mjs'
import { filterPortfolio, portfolioPage, saveServicing, servicingPage } from './servicing.mjs'
import { checklist, closeScan, preview, saveVerification } from './verification.mjs'

const root = document.getElementById('root')
const messages = new BroadcastChannel('valo-pilot')
const attempts = new WeakMap()
let page = 0
let expires
let warning
let warningDue = false
let checking = false
let current
let busy = false

function render(html) {
  closeScan()
  root.innerHTML = html
  const caseForm = root.querySelector('[data-form="case"]')
  if (caseForm) caseFields(caseForm)
  if (root.querySelector('#desk-empty')) filterDesk(root)
  root.removeAttribute('aria-busy')
  const heading = root.querySelector('h1')
  // Keep names and amounts out of browser history and tab titles.
  const label = root.querySelector('.pilot-picker') ? 'Applications' : heading?.textContent
  const title = label?.startsWith('₦') ? 'Application details' : label
  document.title = title ? title + ' · Valo SME' : 'Valo SME'
  heading?.focus({ preventScroll: true })
  window.scrollTo(0, 0)
  if (current && warningDue) warnBeforeExpiry()
}

function warnBeforeExpiry() {
  warningDue = true
  const main = root.querySelector('main')
  if (!current || !main || document.getElementById('expiry-warning')) return
  const warning = document.createElement('p')
  warning.id = 'expiry-warning'
  warning.className = 'notice'
  warning.setAttribute('role', 'status')
  warning.textContent =
    'Your session ends in under two minutes. Unsaved changes will be lost when you sign out.'
  main.prepend(warning)
}

function startSessionTimer(remaining) {
  clearTimeout(expires)
  clearTimeout(warning)
  warningDue = false
  expires = setTimeout(() => clear('expired'), Math.max(0, remaining))
  warning = setTimeout(warnBeforeExpiry, Math.max(0, remaining - 120000))
}

function lostAccess() {
  ++page
  current = null
  render(view.problem('This record is no longer available. Return home to check your access.'))
}

function connectionNotice() {
  const main = root.querySelector('main')
  if (!current || !main || document.getElementById('connection-warning')) return
  const warning = document.createElement('p')
  warning.id = 'connection-warning'
  warning.className = 'notice'
  warning.setAttribute('role', 'status')
  warning.textContent =
    'Connection interrupted. Figures may be out of date. Keep this tab open while you reconnect.'
  main.prepend(warning)
}

// Returning to an open tab should check access without replacing an unfinished form.
async function checkSession() {
  if (document.hidden || !current || checking || busy) return
  const active = current
  checking = true
  try {
    const account = await api('me')
    if (active !== current) return
    if (account.id !== active.account.id) return clear('changed')
    if (active.controls) await api(active.resource, account)
    else if (active.sme && active.loan) {
      const path = 'smes/' + active.sme.id + '/loans/' + active.loan.id
      await api(path, account)
    } else {
      const ids = active.scope ?? [active.sme?.id ?? active.item?.smeId].filter(Boolean)
      if (ids.length) {
        const assigned = await all('smes', account, 'smes', page)
        const allowed = new Set(assigned.map(item => item.id))
        if (current === active && ids.some(id => !allowed.has(id))) return lostAccess()
      }
    }
    if (active === current) document.getElementById('connection-warning')?.remove()
  } catch (error) {
    if (active !== current || signedOut(error)) return
    if (error.status === 404) return lostAccess()
    connectionNotice()
  } finally {
    checking = false
  }
}

function clear(reason) {
  ++page
  clearTimeout(expires)
  clearTimeout(warning)
  warningDue = false
  current = null
  history.replaceState(null, '', '/')
  render(view.signedOut(reason))
}

async function api(
  path,
  account = null,
  body = undefined,
  { key = undefined, headers = {}, image = false } = {},
) {
  if (account) headers['X-Valo-Account'] = account.id
  const file = body instanceof File
  if (body) headers['Content-Type'] = file ? body.type : 'application/json'
  if (key) headers['Idempotency-Key'] = key
  let response
  let result
  try {
    response = await fetch('/v1/' + path, {
      method: key ? 'POST' : body ? 'PUT' : 'GET',
      headers,
      body: file ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(file ? 30000 : 15000),
      credentials: 'same-origin',
      redirect: 'error',
    })
    if (image && response.ok && response.headers.get('Content-Type') === 'image/jpeg')
      return await response.blob()
    result = await response.json()
    if (!result || typeof result !== 'object') throw Error()
  } catch {
    // A gateway can return HTML. Preserve access-denied and expired statuses
    // even when its response isn't JSON. Never display the gateway body.
    const status = response?.ok ? undefined : response?.status
    const message = body
      ? 'Couldn’t reach Valo. A save may have completed. Check the record before making changes.'
      : 'Couldn’t reach Valo. Check your connection and try again.'
    throw Object.assign(Error(message), { status })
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
  else if (error.status === 403 && error.code === 'mfa_required') clear('mfa')
  else if (error.status === 403 && error.code === 'invitation_required') clear('invite')
  else if (error.status === 403 && location.hash.endsWith('/administration')) {
    current = null
    render(
      view.problem(
        'You need pilot administration access for this business. Contact your pilot coordinator.',
      ),
    )
  } else if (error.status === 403) {
    current = null
    render(view.problem('Access denied. Return home to check your current assignments.'))
  } else if (error.code === 'account_changed') clear('changed')
  else return false
  return true
}

function route(hash) {
  history.replaceState(null, '', hash)
}

async function load(focusKind = '', savedAction = '') {
  const version = ++page
  const prior = current?.account
  current = null
  closeScan()
  root.setAttribute('aria-busy', 'true')
  root.innerHTML = '<p role="status" class="plain">Opening Valo…</p>'
  const reason = new URLSearchParams(location.search).get('error')
  try {
    const account = await api('me')
    if (page !== version) return
    if (prior && prior.id !== account.id) return clear('changed')
    startSessionTimer(account.remaining)
    if (!prior) messages.postMessage({ account: account.id })
    const show = (html, state = {}) => {
      if (page !== version) return
      current = { account, ...state }
      render(html)
      if (focusKind) {
        const article = root.querySelector('article[data-kind="' + focusKind + '"]')
        if (article instanceof HTMLElement) article.focus()
      }
    }
    if (!account.profile) return show(view.profile(account))
    const owner = account.role === 'owner'
    const desk = location.hash
    if (!owner && ['#/operations', '#/collections', '#/collections?due'].includes(desk)) {
      const snapshot = await api('operations', account)
      const display =
        desk === '#/operations'
          ? operationsPage(snapshot)
          : collectionsPage(snapshot, desk.endsWith('?due'))
      const scope = snapshot.businesses.map(item => item.smeId)
      return show(view.workspace(account, display), { scope })
    }
    if (!owner && location.hash.split('?')[0] === '#/reports') {
      const [financial, businesses] = await Promise.all([
        api(location.hash.slice(2), account),
        all('smes', account, 'smes', version),
      ])
      const scope = businesses.map(item => item.id)
      return show(view.workspace(account, reportsPage(financial, businesses)), { financial, scope })
    }
    if (!owner && location.hash === '#/servicing') {
      const loans = await all('servicing', account, 'loans', version)
      const scope = loans.map(item => item.smeId)
      return show(view.workspace(account, portfolioPage(loans)), { scope })
    }
    const smes = await all('smes', account, 'smes', version)
    if (owner && (!smes.length || location.hash === '#/add'))
      return show(view.business(account, !smes.length))
    const workspace = (content, sme = null, loan = null, check = null) =>
      show(view.workspace(account, content), { sme, loan, check, scope: smes.map(item => item.id) })
    if (!smes.length) return workspace(view.unassigned())
    const [, kind, id, action, loanId, section] = location.hash.split('/')
    const selected = kind === 'smes' && smes.find(item => item.id === id)
    const unavailable = Boolean(kind === 'smes' && id && !selected)
    const sme = selected || smes[0]
    const base = '#/smes/' + sme.id
    const path = 'smes/' + sme.id + '/loans'
    if (!owner && id === sme.id && action === 'administration') {
      const resource = 'smes/' + sme.id + '/administration'
      const controls = await api(resource, account)
      return show(view.workspace(account, controlsPage(controls, savedAction === 'controls')), {
        resource,
        controls,
      })
    }
    if (id === sme.id && action === 'new' && owner) return workspace(view.applicationForm(sme), sme)
    if (id === sme.id && action === 'loans' && /^[0-9a-f-]{36}$/.test(loanId)) {
      const resource = path + '/' + loanId
      if (!owner && section === 'collections') {
        const item = await api(resource + '/collections', account)
        return show(view.workspace(account, casePage(item, savedAction === 'case')), {
          resource: resource + '/collections',
          item,
        })
      }
      if (section === 'servicing') {
        const [loan, servicing] = await Promise.all([
          api(resource, account),
          api(resource + '/servicing', account),
        ])
        const state = { account, sme, loan, servicing }
        return show(view.workspace(account, servicingPage(state, savedAction)), state)
      }
      const [loan, check, report] = await Promise.all([
        api(resource, account),
        api(resource + '/verification', account),
        owner || section === 'verification' || section === 'funding'
          ? null
          : api(resource + '/underwriting', account),
      ])
      if (section === 'funding' && loan.status === 'approved') {
        const funding = await api(resource + '/funding', account)
        const content = fundingPage({ account, sme, loan, check, funding })
        return show(view.workspace(account, content), { sme, loan, check, funding })
      }
      if (section === 'underwriting' && !owner)
        return show(
          creditPage({ account, sme, loan, check, report, proposal: null, editing: false }),
          { sme, loan, check, report },
        )
      const html =
        section === 'verification'
          ? checklist(account, sme, loan, check, view.amount(loan.principalKobo))
          : view.detail(account, sme, loan, check, report)
      return show(view.workspace(account, html), { sme, loan, check, report })
    }
    const check = await api('smes/' + sme.id + '/verification', account)
    if (id === sme.id && action === 'verification')
      return workspace(checklist(account, sme, null, check, ''), sme, null, check)
    const loans = await all(path, account, 'loans', version)
    if (page !== version) return
    route(base)
    workspace(
      view.applications(
        account,
        smes,
        sme,
        loans.sort((a, b) => b.consentedAt.localeCompare(a.consentedAt)),
        check,
        unavailable,
      ),
      sme,
    )
  } catch (error) {
    if (page !== version) return
    if (error.status === 401) return clear(reason || (prior ? 'expired' : ''))
    if (!signedOut(error)) render(view.problem(error.message))
  }
}

async function save(form, state) {
  const { account, sme, loan, check, report } = state
  const fields = new FormData(form)
  function text(name) {
    const value = String(fields.get(name) ?? '')
      .trim()
      .replace(/\r?\n/g, ' ')
    if (!value) throw Error('Enter text in each required field.')
    return value
  }
  async function post(path, body) {
    const payload = JSON.stringify([path, body])
    const prior = attempts.get(form)
    if (prior?.uncertain && prior.payload !== payload)
      throw Error(
        'The previous submission may already be saved. Retry with the same details or check the record first.',
      )
    const key = prior?.payload === payload ? prior.key : crypto.randomUUID()
    const attempt = { key, payload, uncertain: false }
    attempts.set(form, attempt)
    try {
      return await api(path, account, body, { key })
    } catch (error) {
      attempt.uncertain = !error.status || error.status >= 500 || Boolean(prior?.uncertain)
      throw error
    }
  }
  const action = form.dataset.form
  if (action === 'period') return reportPath(text, String(fields.get('reportBusiness') || ''))
  if (action === 'controls' || action === 'case') {
    if (!fields.has('confirmed')) throw Error('Confirm this update before saving.')
    if (action === 'controls') await saveControls(api, state, fields, text, principal)
    else await saveCase(api, state, text, principal)
    return location.hash
  }
  if (action.startsWith('servicing-')) {
    await saveServicing(post, state, form, text, principal)
    return location.hash
  }
  if (action.startsWith('funding-')) {
    await saveFunding(post, state, action.slice('funding-'.length), text, fields.has('confirmed'))
    return location.hash
  }
  if (action === 'calculate') return { proposal: await calculatePreview(api, state, text) }
  if (action === 'record-credit') {
    await recordCredit(api, state, text, fields.has('confirmed'))
    return location.hash
  }
  if (['kyc', 'review', 'upload'].includes(action)) {
    await saveVerification(api, form, { account, sme, loan, check }, text)
    return location.hash
  }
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
  if (status === 'approved') {
    body.approvalRef = check.approvalRef
    body.assessmentId = report.current.id
  }
  await post(path + '/' + loan.id + '/transitions', body)
  return '#/' + path + '/' + loan.id
}

document.addEventListener('submit', async event => {
  const form = event.target
  if (!(form instanceof HTMLFormElement) || !form.dataset.form) return
  event.preventDefault()
  if (busy || !current || !validate(form)) return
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
  const original = submit.innerHTML
  const pending = {
    upload: 'Checking file…',
    calculate: 'Calculating…',
    period: 'Updating…',
  }
  submit.textContent = pending[form.dataset.form] || 'Saving…'
  form.setAttribute('aria-busy', 'true')
  try {
    const next = await save(form, current)
    if (version === page) {
      if (typeof next !== 'string') {
        current.proposal = next.proposal
        current.editing = false
        render(creditPage(current))
        return
      }
      route(next)
      await load(form.closest('article')?.dataset.kind, form.dataset.form)
    }
  } catch (error) {
    if (version === page && !signedOut(error)) {
      if (error.status === 404) return lostAccess()
      errorBox.textContent = error.message
      errorBox.hidden = false
      errorBox.tabIndex = -1
      errorBox.focus()
    }
  } finally {
    busy = false
    form.removeAttribute('aria-busy')
    submit.disabled = false
    submit.innerHTML = original
  }
})

function showExample(form) {
  const output = form.querySelector('#example-costs')
  const { amount, sampleRate } = form.elements
  output.innerHTML = exampleCosts(amount.value, sampleRate.value)
}

document.addEventListener('input', event => {
  const input = event.target
  if (input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement) {
    if (input.form?.dataset.form) validate(input.form, false)
  }
  if (!(input instanceof HTMLInputElement)) return
  if (input.name === 'amount' && input.form?.dataset.form === 'loan') showExample(input.form)
  if (input.name === 'findApplication') view.filterApplications(root)
  if (input.name === 'deskQuery') filterDesk(root)
  if (input.name === 'findLoan') filterPortfolio(root)
})

document.addEventListener('change', event => {
  const target = event.target
  if (!(target instanceof HTMLSelectElement)) return
  if (target.name === 'sampleRate') showExample(target.form)
  if (target.name === 'caseAction') caseFields(target.form)
  if (target.name === 'category') {
    if (location.hash.startsWith('#/collections'))
      route(target.value === 'due' ? '#/collections?due' : '#/collections')
    filterDesk(root)
  }
  if (target.name === 'applicationStage') view.filterApplications(root)
  if (target.name === 'sme') location.hash = '#/smes/' + target.value
  if (target.name === 'portfolio') filterPortfolio(root)
  if (target.name === 'lastMonth') updateMonths(target.value)
  if (target.name === 'decision' || target.name === 'verdict') {
    const reason = document.getElementById('reason')
    reason.hidden = !['declined', 'rejected'].includes(target.value)
    reason.querySelector('textarea').required = !reason.hidden
  }
  if (target.form?.dataset.form) validate(target.form, false)
})

async function exportFile(button, action) {
  if (!current || busy || button.disabled) return
  const version = page
  button.disabled = true
  document.getElementById('file-error')?.remove()
  try {
    const panel = root.querySelector('form[data-form="period"]')
    if (current.financial && panel instanceof HTMLFormElement) {
      const { from, to, smeId } = current.financial
      const fields = new FormData(panel)
      const changed = fields.get('from') !== from || fields.get('to') !== to
      if (changed || fields.get('reportBusiness') !== (smeId || ''))
        throw Error('Run report to apply the selected business and dates before exporting.')
    }
    const deliver = await prepareOutput(api, current, action)
    if (page !== version) return
    if (!deliver) throw Error('The record has changed. Refresh and check it before continuing.')
    deliver(root)
  } catch (error) {
    if (page !== version || signedOut(error)) return
    if (error.status === 404) return lostAccess()
    const alert = document.createElement('p')
    alert.id = 'file-error'
    alert.className = 'error'
    alert.setAttribute('role', 'alert')
    alert.textContent = error.message
    alert.tabIndex = -1
    button.parentElement.after(alert)
    alert.focus()
  } finally {
    button.disabled = false
  }
}

function resetFilters(name, filter) {
  const input = root.querySelector('input[name="' + name + '"]')
  const stage = root.querySelector('select[name="' + filter + '"]')
  if (input instanceof HTMLInputElement && stage instanceof HTMLSelectElement) {
    input.value = ''
    stage.value = 'all'
    stage.dispatchEvent(new Event('change', { bubbles: true }))
    input.focus()
  }
}

document.addEventListener('click', async event => {
  if (!(event.target instanceof Element)) return
  const control = event.target.closest('[data-act]')
  const action = control?.getAttribute('data-act')
  if (!action) return
  event.preventDefault()
  if (action === 'clear-applications') resetFilters('findApplication', 'applicationStage')
  if (action === 'clear-portfolio') resetFilters('findLoan', 'portfolio')
  if (action === 'clear-desk') resetFilters('deskQuery', 'category')
  if (action.startsWith('jump-')) {
    const target = root.querySelector('article[data-kind="' + action.slice(5) + '"]')
    if (target instanceof HTMLElement) {
      target.focus()
      target.scrollIntoView({ block: 'start' })
    }
  }
  if (action === 'skip') root.querySelector('h1')?.focus()
  if (action === 'exposure') document.getElementById('exposure')?.focus()
  if (action === 'refresh') await load()
  if (/^(csv|print|download)-/.test(action)) await exportFile(control, action)
  if (action === 'revise-credit' && current?.report) {
    current.editing = true
    render(creditPage(current))
  }
  if (action === 'preview' && current) {
    try {
      await preview(api, event.target.closest('[data-act]'), current)
    } catch (error) {
      if (error.status === 404) return lostAccess()
      signedOut(error)
    }
  }
  if (action !== 'logout') return
  const version = ++page
  current = null
  closeScan()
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
window.addEventListener('hashchange', () => load())
document.addEventListener('visibilitychange', checkSession)
window.addEventListener('online', checkSession)
window.addEventListener('offline', connectionNotice)
setInterval(checkSession, 60000)
window.addEventListener('pagehide', closeScan)
window.addEventListener('pageshow', event => {
  if (event.persisted) load()
})
load()
