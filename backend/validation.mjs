export class Problem extends Error {
  constructor(status, message, code = undefined) {
    super(message)
    this.status = status
    this.code = code
  }
}

export function requireThat(valid, status = 400, message = 'Invalid request.', code = undefined) {
  if (!valid) throw new Problem(status, message, code)
}

export const found = row => {
  requireThat(row, 404, 'Not found.')
  return row
}
export const permitted = ok => requireThat(ok, 403, 'Access denied.')
export const fields = (body, allowed) =>
  requireThat(Object.keys(body).every(k => allowed.includes(k)))

export function date(value) {
  requireThat(
    typeof value === 'string' &&
      /^[1-9]\d{3}-\d{2}-\d{2}$/.test(value) &&
      Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString().slice(0, 10) === value,
    400,
    'Enter a valid calendar date.',
  )
  return value
}

export function label(value, limit) {
  requireThat(
    typeof value === 'string' &&
      value.trim() &&
      value.length <= limit &&
      !/[\x00-\x1f\x7f-\x9f\uD800-\uDFFF]/u.test(value),
  )
  return value.trim()
}
