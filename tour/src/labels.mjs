// Words printed on the invoice, the lender's sign and the calendar. The page shows the same facts as text.
const pen = (c, bg) => {
  const x = c.getContext('2d')
  x.fillStyle = bg
  x.fillRect(0, 0, c.width, c.height)
  x.textBaseline = 'alphabetic'
  return x
}
const face = 'Inter,"Segoe UI",system-ui,sans-serif'
export function drawInvoice(c, { cost = '₦2,000,000' } = {}) {
  const x = pen(c, '#f3f0e6')
  x.fillStyle = '#0a4038'
  x.fillRect(0, 0, c.width, 96)
  x.fillStyle = '#f3f0e6'
  x.font = '600 50px ' + face
  x.fillText('Invoice', 40, 66)
  x.fillStyle = '#9db3a6'
  for (const [y, w] of [
    [170, 300],
    [214, 250],
    [258, 340],
    [302, 210],
  ]) {
    x.fillRect(40, y, w, 13)
    x.fillRect(400, y, 72, 13)
  }
  x.fillStyle = '#0a4038'
  x.fillRect(40, 372, 432, 3)
  x.font = '400 34px ' + face
  x.fillText('Stock cost', 40, 436)
  x.font = '600 72px ' + face
  x.fillText(cost, 38, 520)
  x.fillStyle = '#56705f'
  x.font = '400 30px ' + face
  x.fillText('Sample only', 40, 596)
}
export function drawSign(c, { bank = 'cedar' } = {}) {
  const x = pen(c, '#e9e5d8')
  x.fillStyle = '#174b38'
  x.textAlign = 'center'
  x.font = '600 88px ' + face
  try {
    x.letterSpacing = '10px'
  } catch {}
  x.fillText(bank === 'grove' ? 'GROVE CREDIT' : 'CEDAR FINANCE', c.width / 2, 92)
}
export function drawDay(c, { day = 30, late = false } = {}) {
  const x = pen(c, '#f3f0e6')
  x.textAlign = 'center'
  x.fillStyle = '#0e5a41'
  x.fillRect(0, 0, c.width, 118)
  x.fillStyle = '#fff'
  x.font = '600 62px ' + face
  x.fillText('Day', c.width / 2, 82)
  x.fillStyle = '#0a4038'
  x.font = '600 214px ' + face
  x.fillText(String(day), c.width / 2, 314)
  ;[30, 60, 90].forEach((d, i) => {
    const X = c.width / 2 + (i - 1) * 128
    const Y = 394
    const due = d <= day
    const miss = late && d > 30
    x.lineWidth = 11
    x.lineCap = 'round'
    x.lineJoin = 'round'
    x.beginPath()
    x.arc(X, Y, 38, 0, 7)
    if (!due) {
      x.strokeStyle = '#a9b8ab'
      x.lineWidth = 7
      x.stroke()
      return
    }
    x.fillStyle = miss ? '#b0452c' : '#2f9a4f'
    x.fill()
    x.strokeStyle = '#fff'
    x.beginPath()
    if (miss) {
      x.moveTo(X - 13, Y - 13)
      x.lineTo(X + 13, Y + 13)
      x.moveTo(X + 13, Y - 13)
      x.lineTo(X - 13, Y + 13)
    } else {
      x.moveTo(X - 17, Y + 1)
      x.lineTo(X - 5, Y + 13)
      x.lineTo(X + 17, Y - 12)
    }
    x.stroke()
  })
}
