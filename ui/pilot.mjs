import * as view from './pilot-views.mjs'
import { creditPage, calculatePreview, recordCredit, updateMonths } from './credit.mjs'
import { downloadAgreement, fundingPage, printAgreement, saveFunding } from './funding.mjs'
import { controlsPage, filterDesk, operationsPage, saveControls } from './lender-desk.mjs'
import { caseFields, casePage, collectionsPage, saveCase } from './collections.mjs'
import { downloadReport, reportPath, reportsPage } from './reports.mjs'
import { filterPortfolio, portfolioPage, saveServicing, servicingPage } from './servicing.mjs'
import { checklist, closeScan, preview, saveVerification } from './verification.mjs'

const root = document.getElementById('root')
const messages = new BroadcastChannel('valo-pilot')
const attempts = new WeakMap()
let page = 0
let expires
let current
let busy = false

function render(html) {
  closeScan()
  root.innerHTML = html
  const caseForm = root.querySelector('[data-form="case"]')
  if (caseForm) caseFields(caseForm)
  root.removeAttribute('aria-busy')
  const heading = root.querySelector('h1')
  // Keep names and amounts out of browser history and tab titles.
  const label = root.querySelector('.pilot-picker') ? 'Applications' : heading?.textContent
  const title = label?.startsWith('₦') ? 'Application details' : label
  document.title = title ? title + ' · Valo SME' : 'Valo SME'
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
  else if (error.status === 403 && location.hash.endsWith('/administration')) {
    current = null
    render(
      view.problem(
        'You need pilot administration access for this business. Contact your pilot coordinator.',
      ),
    )
  } else if (error.status === 403) clear('invite')
  else if (error.code === 'account_changed') clear('changed')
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
    clearTimeout(expires)
    expires = setTimeout(() => clear('expired'), Math.max(0, account.remaining))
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
    if (!owner && ['#/operations', '#/collections'].includes(location.hash)) {
      const snapshot = await api('operations', account)
      const display = location.hash === '#/operations' ? operationsPage : collectionsPage
      return show(view.workspace(account, display(snapshot)))
    }
    if (!owner && location.hash.split('?')[0] === '#/reports') {
      const financial = await api(location.hash.slice(2), account)
      return show(view.workspace(account, reportsPage(financial)), { financial })
    }
    if (!owner && location.hash === '#/servicing') {
      const loans = await all('servicing', account, 'loans', version)
      return show(view.workspace(account, portfolioPage(loans)))
    }
    const smes = await all('smes', account, 'smes', version)
    if (owner && (!smes.length || location.hash === '#/add'))
      return show(view.business(account, !smes.length))
    const workspace = (content, sme = null, loan = null, check = null) =>
      show(view.workspace(account, content), { sme, loan, check })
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

function principal(value) {
  const match = /^₦?\s*(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?$/.exec(value.trim())
  if (!match) throw Error('Enter a naira amount with up to two decimal places, such as 250,000.50.')
  const kobo = Number(match[1].replaceAll(',', '') + (match[2] || '').padEnd(2, '0'))
  if (!Number.isSafeInteger(kobo) || kobo < 1)
    throw Error('Enter an amount from ₦0.01 to ₦90,071,992,547,409.91.')
  return kobo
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
  function post(path, body) {
    const payload = JSON.stringify([path, body])
    const attempt = attempts.get(form)
    const key = attempt?.payload === payload ? attempt.key : crypto.randomUUID()
    attempts.set(form, { key, payload })
    return api(path, account, body, { key })
  }
  const action = form.dataset.form
  if (action === 'period') return reportPath(text)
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
  const original = submit.innerHTML
  if (form.dataset.form === 'upload') submit.textContent = 'Checking file…'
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
      errorBox.textContent = error.message
      errorBox.hidden = false
      errorBox.tabIndex = -1
      errorBox.focus()
    }
  } finally {
    busy = false
    submit.disabled = false
    submit.innerHTML = original
  }
})

document.addEventListener('input', event => {
  const input = event.target
  if (!(input instanceof HTMLInputElement)) return
  if (input.name === 'findApplication') view.filterApplications(root)
  if (input.name === 'deskQuery') filterDesk(root)
  if (input.name === 'findLoan') filterPortfolio(root)
})

document.addEventListener('change', event => {
  const target = event.target
  if (!(target instanceof HTMLSelectElement)) return
  if (target.name === 'caseAction') caseFields(target.form)
  if (target.name === 'category') filterDesk(root)
  if (target.name === 'applicationStage') view.filterApplications(root)
  if (target.name === 'sme') location.hash = '#/smes/' + target.value
  if (target.name === 'portfolio') filterPortfolio(root)
  if (target.name === 'lastMonth') updateMonths(target.value)
  if (target.name === 'decision' || target.name === 'verdict') {
    const reason = document.getElementById('reason')
    reason.hidden = !['declined', 'rejected'].includes(target.value)
    reason.querySelector('textarea').required = !reason.hidden
  }
})

document.addEventListener('click', async event => {
  if (!(event.target instanceof Element)) return
  const action = event.target.closest('[data-act]')?.getAttribute('data-act')
  if (!action) return
  event.preventDefault()
  if (action === 'clear-applications') {
    const input = root.querySelector('input[name="findApplication"]')
    const stage = root.querySelector('select[name="applicationStage"]')
    if (input instanceof HTMLInputElement && stage instanceof HTMLSelectElement) {
      input.value = ''
      stage.value = 'all'
      view.filterApplications(root)
      input.focus()
    }
  }
  if (action === 'skip') root.querySelector('h1')?.focus()
  if (action === 'exposure') document.getElementById('exposure')?.focus()
  if (action === 'refresh') await load()
  if (action === 'csv-loans' && current?.financial) downloadReport(current.financial, 'loans')
  if (action === 'csv-entries' && current?.financial) downloadReport(current.financial, 'entries')
  if (action === 'download-agreement' && current?.funding?.agreement)
    downloadAgreement(current.funding)
  if (action === 'print-agreement' && current?.funding?.agreement)
    printAgreement(root, current.funding.agreement)
  if (action === 'revise-credit' && current?.report) {
    current.editing = true
    render(creditPage(current))
  }
  if (action === 'preview' && current) {
    try {
      await preview(api, event.target.closest('[data-act]'), current)
    } catch (error) {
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
window.addEventListener('pagehide', closeScan)
window.addEventListener('pageshow', event => {
  if (event.persisted) load()
})
load()
