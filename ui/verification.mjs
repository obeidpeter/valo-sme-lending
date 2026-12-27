import {
  act,
  area,
  card,
  details,
  esc,
  eyebrow,
  field,
  form,
  ico,
  link,
  notice,
  pair,
  pairs,
  select,
  tag,
  tick,
} from './widgets.mjs'

const capacities = [
  ['owner', 'Owner'],
  ['director', 'Director'],
  ['authorised', 'Authorised representative'],
]
const identities = [
  ['passport', 'Passport'],
  ['national_id', 'National ID'],
  ['driving_licence', 'Driving licence'],
]
const kinds = {
  registration: [
    'Business registration',
    'Check the legal name and registration number against the registration certificate.',
  ],
  identity: [
    'Representative ID',
    'Match the ID type and full name to the person representing the business.',
  ],
  address: ['Proof of address', 'Compare the business address with a recent bill or statement.'],
  invoice: [
    'Supplier invoice',
    'Match the business, stock order and requested amount to this application.',
  ],
  statement: [
    'Financial statement',
    'Match the business and six consecutive months of credits, excluded receipts, expenses and debt payments.',
  ],
}
const guidance = {
  registration: 'A certificate showing the registered name and number.',
  identity: 'A sample ID for the named representative. Never use a real ID.',
  address: 'A recent sample bill or statement showing the business address.',
  invoice: 'A supplier invoice for this stock order, including items and total.',
  statement:
    'A fictional six-month cash-flow summary ending last month or the month before. Include credits, exclusions, expenses and debt.',
}
const labels = {
  missing: ['Missing', 'quiet'],
  incomplete: ['Incomplete', 'quiet'],
  pending: ['Pending review', 'wait'],
  rejected: ['Needs changes', 'bad'],
  verified: ['Verified', ''],
}
const badge = status => tag(labels[status][0], labels[status][1])
const heading = (left, right) => `<div class="pilot-group">${left}${right}</div>`
const when = value =>
  new Date(value).toLocaleDateString('en-GB', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'Africa/Lagos',
  })

function profileForm(profile) {
  const input = (name, label, max) =>
    field(label, name, profile?.[name] ?? '', { attrs: `autocomplete="off" maxlength="${max}"` })
  const choose = (name, label, options) =>
    select(label, name, [['', 'Choose one'], ...options], profile?.[name] ?? '', {
      attrs: 'required',
    })
  return form(
    'kyc',
    (profile
      ? notice(
          'Saving changed details resets all three business documents. Upload fresh copies for review.',
          'bad',
        )
      : '') +
      '<div class="kyc-fields">' +
      input('legalName', 'Registered business name', 120) +
      input('registrationNumber', 'Registration number', 40) +
      '</div>' +
      input('address', 'Business address', 240) +
      input('representative', 'Representative name', 120) +
      '<div class="kyc-fields">' +
      choose('capacity', 'Role in the business', capacities) +
      choose('identityType', 'ID type', identities) +
      '</div>' +
      tick(
        'I’m authorised to share these fictional details and documents with assigned lenders for manual review.',
        'consent',
      ),
    'Save verification details',
    { icon: 'arrow' },
  )
}

function businessInfo(profile, editable) {
  if (!profile)
    return editable
      ? card(
          '<h2>Business and representative</h2><p>Use fictional details only. Save these details to upload your documents.</p>' +
            profileForm(null),
        )
      : notice('Waiting for the SME to provide its business and representative details.')
  return card(
    '<h2>Business and representative</h2>' +
      pairs(
        pair('Registered name', esc(profile.legalName)),
        pair('Registration number', esc(profile.registrationNumber)),
        pair('Business address', esc(profile.address)),
        pair('Representative', esc(profile.representative)),
        pair('Role', capacities.find(([v]) => v === profile.capacity)[1]),
        pair('ID type', identities.find(([v]) => v === profile.identityType)[1]),
      ) +
      `<p class="small">Consent recorded on ${when(profile.consentedAt)}.</p>` +
      (editable ? details('Edit verification details', profileForm(profile)) : ''),
  )
}

function upload(doc) {
  const name = 'scan-' + doc.kind
  const content = `<label for="${name}" class="sr">Choose a file for ${kinds[doc.kind][0]}</label>
    <input type="file" id="${name}" name="scan" accept="image/jpeg,image/png,application/pdf" required>`
  const upload = form('upload', content, doc.id ? 'Replace document' : 'Upload document', {
    kind: 'light small',
  })
  return doc.id && doc.status !== 'rejected'
    ? details(
        'Replace this file',
        '<p class="small">Replacing this document restarts its review.</p>' + upload,
      )
    : upload
}

export function documentCard(doc, owner, editable) {
  const [name, hint] = kinds[doc.kind]
  const viewed = doc.id ? act('preview', '<span>View document</span>', 'note') : ''
  const date = doc.reviewedAt
    ? 'Reviewed ' + when(doc.reviewedAt)
    : doc.id
      ? 'Uploaded ' + when(doc.uploadedAt)
      : ''
  return `<article class="card kyc-document" data-kind="${doc.kind}" tabindex="-1" aria-label="${name}">
    ${heading(`<h3>${name}</h3>`, badge(doc.status))}
    <p class="small">${owner ? guidance[doc.kind] : hint}</p>
    ${doc.reason ? notice('<b>Reason for rejection</b><p>' + esc(doc.reason) + '</p>', 'bad') : ''}
    ${doc.id ? heading(viewed, `<span class="small">${date}</span>`) : ''}
    <div class="scan-view" hidden></div>
    ${editable ? upload(doc) : ''}</article>`
}

const count = check => check.documents.filter(doc => doc.status === 'verified').length
export function summary(check, href, loan = false) {
  if (check.legacy)
    return notice('This approval predates document checks. No verification record is linked.')
  return `<div class="kyc-summary">${heading(link(href, loan ? 'Application documents' : 'Business verification'), badge(check.status))}
    <p class="small">${count(check)} of ${check.documents.length} documents verified</p></div>`
}

function nextDocument(check, owner) {
  if (!check.profile) return ''
  const find = status => check.documents.find(doc => doc.status === status)
  const doc = owner ? find('rejected') || find('missing') : find('pending')
  if (!doc) return ''
  const task = !owner ? 'Review ' : doc.status === 'rejected' ? 'Replace ' : 'Upload '
  const label = kinds[doc.kind][0]
  return act('jump-' + doc.kind, task + label[0].toLowerCase() + label.slice(1), 'down')
}

export function checklist(account, sme, loan, check, amount) {
  const owner = account.role === 'owner'
  const closed = loan && !['submitted', 'in_review'].includes(loan.status)
  const editable = owner && !closed
  const base = '#/smes/' + sme.id
  const back = loan
    ? link(base + '/loans/' + loan.id, 'Back to application', 'back')
    : link(base, 'All applications', 'back')
  const title = loan ? 'Application documents' : 'Business verification'
  const header =
    heading(back, act('refresh', 'Refresh', 'refresh')) +
    `<div class="stack">${eyebrow(esc(sme.name), 'Verification')}<h1 tabindex="-1">${title}</h1>
    ${loan ? `<p class="sub"><b>${amount}</b> · ${esc(loan.purpose)}</p>` : ''}</div>`
  if (check.legacy) return header + notice('This approval predates document checks.')
  const total = check.documents.length
  const done = count(check)
  const intro =
    loan?.status === 'approved'
      ? 'These are the documents verified at approval.'
      : closed
        ? 'This application is closed. Business details reflect the current SME record.'
        : owner
          ? 'Use fictional files only. Upload JPEG, PNG or PDF files up to 5 MiB each and up to 5 pages.'
          : 'Open each file and compare it with the details provided. Only verify clear, matching documents.'
  const progress = card(
    heading('<h2>Verification progress</h2>', badge(check.status)) +
      `<p class="kyc-count">${ico('shield', 22)} ${done} of ${total} documents verified</p>
     <progress max="${total}" value="${done}" aria-label="Documents verified"></progress><p class="small">${intro}</p>` +
      (closed ? '' : nextDocument(check, owner)),
    'mint',
  )
  const info = businessInfo(check.profile, editable)
  const cards = check.documents
    .map(doc => documentCard(doc, owner, editable && !!check.profile))
    .join('')
  const missing = editable && !check.profile
  const list = missing
    ? card(
        '<h2>Files you’ll need</h2><ul class="kyc-needed">' +
          check.documents.map(doc => `<li>${kinds[doc.kind][0]}</li>`).join('') +
          '</ul>',
      )
    : ''
  return (
    header +
    `<div class="pilot-columns kyc">
    <div class="stack">${missing ? info : cards}</div><div class="stack kyc-side">${progress}${missing ? list : info}</div></div>`
  )
}

function reviewForm() {
  return form(
    'review',
    select(
      'Document decision',
      'verdict',
      [
        ['', 'Choose a decision'],
        ['verified', 'Verify document'],
        ['rejected', 'Request a replacement'],
      ],
      '',
      { attrs: 'required' },
    ) +
      '<div id="reason" hidden>' +
      area('Reason for rejection', 'reason', '', {
        required: false,
        hint: 'Explain what the owner should correct. Leave out personal ID numbers.',
        attrs: 'maxlength="500"',
      }) +
      '</div>' +
      tick('I checked this document against the details provided.'),
    'Save review',
  )
}

export function contextPath(sme, loan) {
  return 'smes/' + sme.id + (loan ? '/loans/' + loan.id : '')
}

export async function saveVerification(api, formElement, { account, sme, loan, check }, text) {
  const fields = new FormData(formElement)
  const action = formElement.dataset.form
  const base = contextPath(sme, null)
  if (action === 'kyc') {
    await api(base + '/verification', account, {
      previous: check.profile?.id ?? null,
      legalName: text('legalName'),
      registrationNumber: text('registrationNumber'),
      address: text('address'),
      representative: text('representative'),
      capacity: text('capacity'),
      identityType: text('identityType'),
      consent: fields.has('consent'),
    })
    return
  }
  const kind = formElement.closest('article').dataset.kind
  const doc = check.documents.find(d => d.kind === kind)
  if (action === 'review') {
    const status = text('verdict')
    const body = status === 'verified' ? { status } : { status, reason: text('reason') }
    await api(base + '/documents/' + doc.id + '/review', account, body)
    return
  }
  const file = fields.get('scan')
  if (!(file instanceof File) || file.size < 1 || file.size > 5 * 1024 * 1024)
    throw Error('Choose a non-empty file up to 5 MiB.')
  const headers = { 'X-Valo-Previous': doc.id ?? 'none' }
  const applicationFile = kind === 'invoice' || kind === 'statement'
  if (!applicationFile) headers['X-Valo-Profile'] = check.profile.id
  await api(contextPath(sme, applicationFile ? loan : null) + '/documents/' + kind, account, file, {
    headers,
  })
}

// Keep page URLs in memory only. Discard them when closing the preview or leaving the screen.
const urls = new Set()
function scanPage(image, page, total) {
  const wrapper = document.createElement('div')
  wrapper.innerHTML = heading(
    '<span class="small">Page ' + page + ' of ' + total + '</span>',
    '<button class="link" type="button" aria-pressed="false">Enlarge page</button>',
  )
  const toggle = wrapper.querySelector('button')
  const viewport = document.createElement('div')
  viewport.className = 'scan-page'
  viewport.setAttribute('role', 'group')
  viewport.setAttribute('aria-label', image.alt)
  toggle.addEventListener('click', () => {
    const large = viewport.classList.toggle('enlarged')
    toggle.textContent = large ? 'Fit page' : 'Enlarge page'
    toggle.setAttribute('aria-pressed', String(large))
    viewport.tabIndex = large ? 0 : -1
  })
  viewport.append(image)
  wrapper.append(viewport)
  return wrapper
}

export function closeScan() {
  for (const url of urls) URL.revokeObjectURL(url)
  urls.clear()
  for (const holder of document.querySelectorAll('.scan-view:not([hidden])')) {
    if (!(holder instanceof HTMLElement)) continue
    holder.hidden = true
    holder.replaceChildren()
    const button = holder.closest('article').querySelector('[data-act="preview"]')
    button.querySelector('span').textContent = 'View document'
    button.setAttribute('aria-expanded', 'false')
  }
}

export async function preview(api, button, { sme, loan, account, check }) {
  const article = button.closest('article')
  const doc = check.documents.find(d => d.kind === article.dataset.kind)
  const holder = article.querySelector('.scan-view')
  const opened = !holder.hidden
  closeScan()
  if (opened) return
  button.querySelector('span').textContent = 'Close document'
  button.setAttribute('aria-expanded', 'true')
  holder.hidden = false
  const panel = document.createElement('div')
  panel.className = 'stack'
  panel.innerHTML = '<p role="status">Opening document…</p>'
  holder.append(panel)
  const path = contextPath(sme, null) + '/documents/' + doc.id + '/pages/'
  try {
    for (let i = 1; i <= doc.pageCount; i++) {
      const blob = await api(path + i, account, undefined, { image: true })
      if (!panel.isConnected) return
      const image = new Image()
      image.alt = `${kinds[doc.kind][0]}, page ${i} of ${doc.pageCount}`
      image.src = URL.createObjectURL(blob)
      urls.add(image.src)
      await image.decode()
      if (!panel.isConnected) return
      panel.append(scanPage(image, i, doc.pageCount))
    }
    panel.firstElementChild.remove()
    const active = !loan || ['submitted', 'in_review'].includes(loan.status)
    if (account.role === 'reviewer' && active && doc.status === 'pending')
      panel.insertAdjacentHTML('beforeend', reviewForm())
  } catch (error) {
    if (!panel.isConnected) return
    panel.innerHTML = notice(esc(error.message), 'bad', 'role="alert"')
    throw error
  }
}
