import { run, seal } from './lab.mjs'
const el = id => document.getElementById(id)
const money = n =>
  '₦' + (n / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const short = x => x.slice(0, 7) + '…' + x.slice(-5)
const more = '<span class="swap" aria-hidden="true"></span>'
const nl = x => x.toLocaleString('en-GB')
const list = rows =>
  '<dl>' +
  rows.map(([key, value]) => '<dt>' + key + '</dt><dd>' + value + '</dd>').join('') +
  '</dl>'
const code = x => '<code>' + x + '</code>'
let data
let view = 'receipts'
function render() {
  if (!data) return
  const box = el('view')
  for (const button of document.querySelectorAll('[data-view]'))
    button.setAttribute('aria-pressed', String(view === button.dataset.view))
  el('viewTitle').textContent = {
    receipts: 'Cedar example receipts',
    blocks: 'Signed transactions',
    checks: 'Control checks',
  }[view]
  if (view === 'receipts') {
    box.innerHTML =
      '<div class="labels cols"><span>Event</span><span>Date</span><span>SME amount</span>' +
      '<span>Confirmation</span><span>Status</span><span></span></div>' +
      data.receipts
        .map(
          (r, i) =>
            '<details><summary class="cols"><b>' +
            'Cedar example · ' +
            (i ? 'Payment ' + i : 'Release') +
            '</b><span class="date">' +
            new Date(r.date + 'T00:00:00Z').toLocaleDateString('en-GB', {
              dateStyle: 'medium',
              timeZone: 'UTC',
            }) +
            '</span><b>' +
            money(r.principalKobo + r.interestKobo) +
            '</b><code class="tx">' +
            short(r.tx) +
            '</code><span class="tag">Confirmed</span>' +
            more +
            '</summary><div class="more">' +
            list([
              ['Principal', money(r.principalKobo)],
              [i ? 'Interest' : 'Lender-paid fee', money(i ? r.interestKobo : r.feeKobo)],
              ['Fingerprint', code(r.commitment)],
              ['Lender submission', code(r.submitTx)],
              ['Confirmation', code(r.tx)],
              [
                'Execution',
                nl(r.submitGas + r.confirmGas) + ' gas · confirmed in block ' + r.block,
              ],
            ]) +
            ('<div class="sandbox">' +
              '<p>Compare this record with a copy containing one extra kobo of principal. ' +
              'This recalculates the fingerprint locally.</p><div class="row"><button data-change="') +
            i +
            '">Add one kobo</button><span role="status" class="verify" id="match' +
            i +
            '">Original matches</span></div></div></div></details>',
        )
        .join('')
    for (const b of box.querySelectorAll('[data-change]'))
      b.onclick = () => {
        const index = Number(b.dataset.change)
        const r = data.receipts[index]
        const delta = b.dataset.on === '1' ? 0 : 1
        const item = seal(data.contract, index, { ...r, principalKobo: r.principalKobo + delta })
        const matches = item === r.commitment
        el('match' + index).textContent = matches
          ? 'Original matches'
          : 'Mismatch · ' + money(r.principalKobo + r.interestKobo + delta) + ' · ' + short(item)
        el('match' + index).classList.toggle('warning', !matches)
        b.dataset.on = String(delta)
        b.textContent = delta ? 'Restore original' : 'Add one kobo'
      }
  } else if (view === 'checks') {
    box.innerHTML =
      '<div class="checks">' +
      data.checks
        .map(c => '<div><span class="ok" aria-label="Passed">✓</span>' + c + '</div>')
        .join('') +
      '</div>'
  } else {
    box.innerHTML =
      '<div class="row filters"><label for="filter">Show transactions</label><select id="filter">' +
      '<option value="all">All outcomes</option><option value="ok">Succeeded</option>' +
      '<option value="fail">Expected reverts</option></select></div><div class="labels blocks">' +
      '<span>Block</span><span>Method</span><span>Sender</span><span>Gas</span><span>Hash</span>' +
      '<span>Outcome</span><span></span></div><div id="items"></div>'
    const draw = () => {
      el('items').innerHTML = data.blocks
        .filter(
          b =>
            el('filter').value === 'all' || (el('filter').value === 'ok') === (b.result === 'ok'),
        )
        .map(
          b =>
            '<details><summary class="blocks"><b>#' +
            b.height +
            '</b><span>' +
            b.method +
            '</span><span class="role">' +
            b.role +
            '</span><span class="gas">' +
            nl(b.gas) +
            '</span><code class="tx">' +
            short(b.tx) +
            '</code><span class="tag ' +
            (b.result === 'ok' ? '' : 'negative') +
            '">' +
            (b.result === 'ok' ? 'Succeeded' : b.result) +
            '</span>' +
            more +
            '</summary><div class="more">' +
            list([
              ['Sender role', b.role],
              ['Outcome', b.result === 'ok' ? 'Succeeded' : 'Expected revert · ' + b.result],
              ['Block hash', code(b.hash)],
              ['Parent', code(b.parent)],
              ['Transaction', code(b.tx)],
              ['Event', b.logs[0]?.event || 'None'],
            ]) +
            '</div></details>',
        )
        .join('')
    }
    el('filter').onchange = draw
    draw()
  }
}
for (const b of document.querySelectorAll('[data-view]'))
  b.onclick = () => {
    view = b.dataset.view
    render()
  }
async function simulate() {
  const held = document.activeElement === el('rerun')
  el('rerun').disabled = el('save').disabled = true
  el('result').textContent = 'Running checks…'
  el('trail').classList.remove('done')
  await new Promise(r => setTimeout(r, 40))
  try {
    data = await run()
    el('result').textContent = data.summary.passed + ' of ' + data.summary.tests + ' checks passed'
    el('trail').classList.add('done')
    el('technical').innerHTML =
      list([
        ['Contract', code(data.contract)],
        ['Compiler', code(data.compiler)],
        ['Deployment', nl(data.deploymentGas) + ' gas'],
        ['Four records', nl(data.receiptGas) + ' gas across eight successful calls'],
        ['Local chain', data.blocks.length + ' linked blocks · Shanghai EVM'],
      ]) +
      ('<p>Each run replays the synthetic 9% flat Cedar Finance offer from the bundled Valo application ' +
        'engine. The independent checks include expected rejections. ' +
        'Contract calls use local test ETH for gas. ' +
        'Gas figures exclude any real network prices, settlement or foreign exchange costs.</p>') +
      ('<p>The lab does not connect to your active loan dashboard. ' +
        'A deterministic test salt makes each example reproducible and offers no privacy protection for ' +
        'real data. Exported JSON includes the synthetic amounts for checking.</p>')
    render()
    el('save').disabled = false
  } catch (error) {
    el('result').textContent = 'Run failed'
    el('view').textContent = String(error)
    console.error(error)
  } finally {
    el('rerun').disabled = false
    if (held) el('rerun').focus()
  }
}
el('rerun').onclick = simulate
el('save').onclick = () => {
  const blob = new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'Valo-Evidence.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1200)
}
simulate()
