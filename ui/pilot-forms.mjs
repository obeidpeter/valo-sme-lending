// Form values never leave the page until submission. The API independently
// validates every operation, including amounts and document content.
import { repaymentTerms } from '../pilot-terms.mjs'
import { chargeBps, whole } from './credit.mjs'
import { amount } from './pilot-views.mjs'
import { pair, pairs } from './widgets.mjs'

export function principal(value) {
  const match = /^₦?\s*(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?$/.exec(value.trim())
  if (!match) throw Error('Enter a naira amount with up to two decimal places, such as 250,000.50.')
  const kobo = Number(match[1].replaceAll(',', '') + (match[2] || '').padEnd(2, '0'))
  if (!Number.isSafeInteger(kobo) || kobo < 1)
    throw Error('Enter an amount from ₦0.01 to ₦90,071,992,547,409.91.')
  return kobo
}

// Sample rates never form part of a submission, an assessment or an offer.
export function exampleCosts(value, rate) {
  if (!rate) return ''
  if (!value.trim()) return 'Enter an amount above to see an example.'
  try {
    const requested = principal(value)
    const bps = chargeBps(rate)
    const terms = repaymentTerms(requested, bps)
    if (!terms) return 'This example is too large to calculate. Try a smaller amount.'
    return pairs(
      pair('Amount requested', amount(requested)),
      pair('Flat charge at ' + bps / 100 + '%', amount(terms.chargeKobo)),
      pair('Total to repay', '<strong>' + amount(terms.totalKobo) + '</strong>'),
      terms.instalmentsKobo.map((kobo, i) => pair('Day ' + (i + 1) * 30, amount(kobo))),
    )
  } catch {
    return 'Check the amount and example rate to see the repayments.'
  }
}

function problem(field) {
  const value = field.value.trim()
  const { name, type, validity } = field
  if (!field.willValidate || field.closest('[hidden]')) return ''
  if (validity.badInput) return field.validationMessage
  if (type === 'checkbox') return validity.valueMissing ? 'Tick this box to confirm.' : ''
  if (type === 'file') {
    const file = field.files[0]
    if (!file || !file.size || file.size > 5 * 1024 * 1024)
      return 'Choose a non-empty file up to 5 MiB.'
    if (!['image/png', 'image/jpeg', 'application/pdf'].includes(file.type))
      return 'Choose a JPEG, PNG or PDF file.'
    return ''
  }
  if (field.required && !value)
    return type === 'select-one' ? 'Choose an option.' : 'Complete this field.'
  if (!validity.valid) return field.validationMessage
  if (!value) return ''
  try {
    if (field.closest('.naira')) principal(value)
    if (name === 'rate') chargeBps(value)
    if (/^m\d-\d$/.test(name)) whole(value)
  } catch (error) {
    return error.message
  }
  return ''
}

function checkDates(form, issues) {
  const { from, to } = form.elements
  if (from.value && to.value && from.value > to.value && !issues.has(to))
    issues.set(to, 'Choose an end date on or after the start date.')
}

function checkCredits(form, issues) {
  for (let i = 0; i < 6; i++) {
    const gross = form.elements['m' + i + '-0']
    const excluded = form.elements['m' + i + '-1']
    if (issues.has(gross) || issues.has(excluded)) continue
    if (whole(excluded.value.trim()) > whole(gross.value.trim()))
      issues.set(excluded, 'Excluded credits cannot exceed gross credits for this month.')
  }
}

let sequence = 0
const labels = new WeakMap()

function mark(field, message) {
  const previous = labels.get(field)
  if (previous && previous.label.textContent === message) return
  if (previous) {
    previous.label.remove()
    if (previous.hint) field.setAttribute('aria-describedby', previous.hint)
    else field.removeAttribute('aria-describedby')
    labels.delete(field)
    field.setAttribute('aria-invalid', 'false')
  }
  if (!message) return
  const hint = field.getAttribute('aria-describedby')
  const label = document.createElement('small')
  label.className = 'wrong'
  label.id = 'field-error-' + ++sequence
  label.textContent = message
  // Keep the existing hint, label and control together, including in the monthly grid.
  const wrapper = field.closest('.field, .check, .cash-row label')
  if (wrapper) wrapper.append(label)
  else field.after(label)
  field.setAttribute('aria-invalid', 'true')
  field.setAttribute('aria-describedby', (hint ? hint + ' ' : '') + label.id)
  labels.set(field, { hint, label })
}

export function validate(form, submit = true) {
  if (!submit && !form.hasAttribute('data-validation')) return
  const fields = form.querySelectorAll('input, textarea, select')
  const issues = new Map()
  for (const field of fields) {
    const error = problem(field)
    if (error) issues.set(field, error)
  }
  if (form.dataset.form === 'period') checkDates(form, issues)
  if (form.dataset.form === 'calculate') checkCredits(form, issues)
  const box = form.querySelector('.error')
  const first = Array.from(fields).find(field => issues.has(field))
  for (const field of fields) mark(field, issues.get(field))
  form.toggleAttribute('data-validation', !!first)
  box.hidden = !first
  if (!first) return true
  const message = issues.size === 1 ? 'the highlighted field' : issues.size + ' highlighted fields'
  const summary = 'Check ' + message + ' before continuing.'
  if (box.textContent !== summary) box.textContent = summary
  if (submit && first instanceof HTMLElement) first.focus()
  return false
}
