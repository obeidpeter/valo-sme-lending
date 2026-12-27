// Replays the standard Cedar offer from the offline application engine.
// Synthetic development chain. The signers and salts are public test fixtures.
// Never fund these accounts, reuse these values or include personal data.
import { buildBlock, createVM } from '@ethereumjs/vm'
import { createCustomCommon, Hardfork, Mainnet } from '@ethereumjs/common'
import { createBlock } from '@ethereumjs/block'
import { createLegacyTx } from '@ethereumjs/tx'
import { Account, bytesToHex, hexToBytes, createAddressFromPrivateKey } from '@ethereumjs/util'
import { Interface, AbiCoder } from 'ethers/abi'
import { id } from 'ethers/hash'
import { keccak256 } from 'ethers/crypto'
import artifact from './artifact.json' with { type: 'json' }
import { seed, change, summary } from '../../engine.mjs'

const abi = new Interface(artifact.abi)
const chainId = 31337
const genesisTime = 1798761600n // 1 Jan 2027, 00:00 UTC
const testDomain = 'VALO/LOCAL-ONLY/DEMO/v1/'
const roleNames = ['lender', 'reconciler', 'observer']
const actors = Object.fromEntries(
  roleNames.map(role => {
    const key = hexToBytes(id(testDomain + 'key/' + role))
    return [role, { key, address: createAddressFromPrivateKey(key) }]
  }),
)
const nullDigest = '0x' + '00'.repeat(32)
const assert = (ok, note) => {
  if (!ok) throw Error(note)
}

function ledger() {
  let app = seed('offers')
  function apply(actor, action, payload = {}) {
    app = change(app, actor, { action, ...payload }, null, 0)
  }
  apply('sme', 'accept', { bank: 'cedar', revision: app.case.offers.cedar.revision, confirm: true })
  apply('cedar', 'release')
  for (const [index, instalment] of app.case.offers.cedar.instalments.entries()) {
    apply('ops', 'advance', { days: 30 })
    apply('sme', 'payment', { amount: instalment.amount, ref: 'LOCAL-' + (index + 1) })
  }
  const rows = [0, 30, 60, 90].map(day => {
    const date = new Date(Number(genesisTime + 86400n * BigInt(day)) * 1000)
      .toISOString()
      .slice(0, 10)
    const amount = kind =>
      app.journal.filter(j => j.day === day && j.kind === kind).reduce((n, j) => n + j.amount, 0)
    return {
      type: day === 0 ? 'issue' : 'repayment',
      date,
      principalKobo: amount(day === 0 ? 'Disbursement' : 'Repayment'),
      interestKobo: amount('Interest'),
      feeKobo: amount('Platform fee'),
    }
  })
  return { rows, book: app.journal, totals: summary(app) }
}
export function seal(contract, index, row) {
  const privateSalt = id(testDomain + 'test-salt/' + index)
  return keccak256(
    AbiCoder.defaultAbiCoder().encode(
      [
        'bytes32',
        'uint256',
        'address',
        'bytes32',
        'bytes32',
        'bytes32',
        'uint256',
        'uint256',
        'uint256',
      ],
      [
        id(testDomain),
        chainId,
        contract,
        privateSalt,
        id(row.type),
        id(row.date),
        row.principalKobo,
        row.interestKobo,
        row.feeKobo,
      ],
    ),
  )
}

export async function run(onProgress = () => {}) {
  const checks = []
  const blocks = []
  const receipts = []
  function check(ok, note) {
    assert(ok, note)
    checks.push(note)
    onProgress(note, checks.length)
  }
  const { rows, book, totals } = ledger()
  const control = [200000000, 72666667, 72666667, 72666666]
  check(
    rows.every((r, i) => r.principalKobo + r.interestKobo === control[i]) &&
      rows[0].feeKobo === 3000000 &&
      totals.outstanding === 0 &&
      totals.paid === 218000000 &&
      totals.earned === 18000000 &&
      totals.deployed === 0,
    'Application ledger matches all four naira amounts',
  )
  const net = book.reduce(
    (n, r) => n + (r.dr === 'Cash' ? r.amount : 0) - (r.cr === 'Cash' ? r.amount : 0),
    0,
  )
  check(net === 15000000, 'Lender cash margin is ₦150,000 before funding costs and losses')

  const common = createCustomCommon({ name: 'valo-lab', chainId }, Mainnet, {
    hardfork: Hardfork.Shanghai,
  })
  const vm = await createVM({ common })
  for (const actor of Object.values(actors))
    await vm.stateManager.putAccount(actor.address, new Account(0n, 10n ** 18n))
  let head = createBlock(
    {
      header: {
        number: 0n,
        gasLimit: 30000000n,
        baseFeePerGas: 1000000000n,
        timestamp: genesisTime,
        stateRoot: await vm.stateManager.getStateRoot(),
      },
    },
    { common },
  )
  const genesis = bytesToHex(head.hash())
  let contract
  let clock = genesisTime
  async function send(role, method, arg, expected = null) {
    const actor = actors[role]
    const data =
      method === 'deploy'
        ? artifact.bytecode + abi.encodeDeploy([arg]).slice(2)
        : abi.encodeFunctionData(method, [arg])
    const tx = createLegacyTx(
      {
        nonce: (await vm.stateManager.getAccount(actor.address)).nonce,
        gasLimit: 1500000n,
        gasPrice: 2000000000n,
        data: hexToBytes(data),
        to: method === 'deploy' ? undefined : contract,
      },
      { common },
    ).sign(actor.key)
    clock += 12n
    const builder = await buildBlock(vm, {
      parentBlock: head,
      headerData: { timestamp: clock },
      blockOpts: { putBlockIntoBlockchain: false },
    })
    const res = await builder.addTransaction(tx)
    const built = await builder.build()
    assert(
      bytesToHex(built.block.header.parentHash) === bytesToHex(head.hash()),
      'Broken parent hash',
    )
    head = built.block
    const result =
      res.receipt.status === 1 ? 'ok' : abi.parseError(bytesToHex(res.execResult.returnValue))?.name
    assert(
      result === (expected || 'ok'),
      method + ' got ' + result + ' expected ' + (expected || 'ok'),
    )
    const logs = res.receipt.logs.map(([address, topics, data]) => {
      assert(bytesToHex(address) === contract.toString(), 'Unknown emitter')
      const parsed = abi.parseLog({
        topics: topics.map(x => bytesToHex(x)),
        data: bytesToHex(data),
      })
      return {
        event: parsed.name,
        digest: parsed.args[0],
        sequence: parsed.args.length === 2 ? Number(parsed.args[1]) : null,
      }
    })
    if (expected) assert(logs.length === 0, 'Reverted transaction emitted logs')
    if (method === 'deploy' && !expected) contract = res.createdAddress
    const block = {
      height: Number(head.header.number),
      hash: bytesToHex(head.hash()),
      parent: bytesToHex(head.header.parentHash),
      tx: bytesToHex(tx.hash()),
      role,
      method,
      result,
      gas: Number(res.totalGasSpent),
      logs,
    }
    blocks.push(block)
    return block
  }
  async function read(method, args = []) {
    // Explicitly restore the VM after each read-only inspection.
    await vm.stateManager.checkpoint()
    try {
      const res = await vm.evm.runCall({
        to: contract,
        data: hexToBytes(abi.encodeFunctionData(method, args)),
        gasLimit: 1000000n,
        isStatic: true,
        block: head,
      })
      assert(!res.execResult.exceptionError, 'Read failed')
      return abi.decodeFunctionResult(method, bytesToHex(res.execResult.returnValue))[0]
    } finally {
      await vm.stateManager.revert()
    }
  }
  await send('lender', 'deploy', actors.reconciler.address.toString())
  const address = contract.toString()
  check(
    (await read('lender')).toLowerCase() === actors.lender.address.toString() &&
      (await read('reconciler')).toLowerCase() === actors.reconciler.address.toString(),
    'Deployed with separate lender and reconciler roles',
  )
  await send('lender', 'deploy', actors.lender.address.toString(), 'InvalidRole')
  check(true, 'Same-party deployment refused')
  const initial = seal(address, 0, rows[0])
  await send('observer', 'submit', initial, 'Forbidden')
  check(!(await read('pending', [initial])), 'Observer cannot submit')
  await send('lender', 'submit', nullDigest, 'InvalidDigest')
  check(!(await read('pending', [nullDigest])), 'Empty commitment refused')
  const correction = id(testDomain + 'cancel')
  await send('lender', 'submit', correction)
  await send('observer', 'cancel', correction, 'Forbidden')
  check(await read('pending', [correction]), 'Observer cannot cancel')
  await send('lender', 'cancel', correction)
  await send('reconciler', 'confirm', correction, 'Unknown')
  check(
    !(await read('pending', [correction])) && !(await read('accepted', [correction])),
    'Cancelled record cannot be confirmed',
  )
  for (const [i, row] of rows.entries()) {
    if (i > 0) clock = genesisTime + BigInt(i) * 30n * 86400n
    const digest = seal(address, i, row)
    const submitted = await send('lender', 'submit', digest)
    assert(
      submitted.logs[0]?.digest === digest && submitted.logs[0]?.event === 'Submitted',
      'Bad submission log',
    )
    if (i === 0) {
      await send('lender', 'confirm', digest, 'Forbidden')
      check(!(await read('accepted', [digest])), 'Lender cannot self-confirm')
      await send('lender', 'submit', digest, 'Duplicate')
      check(await read('pending', [digest]), 'Second submission refused while pending')
      const mismatch = seal(address, i, { ...row, principalKobo: row.principalKobo + 1 })
      await send('reconciler', 'confirm', mismatch, 'Unknown')
      check(
        !(await read('accepted', [mismatch])) && (await read('pending', [digest])),
        'One-kobo mismatch cannot confirm an existing record',
      )
    }
    if (i === 1) {
      // The adapter drops a response after inclusion. Recovery reads state before retry.
      const before = blocks.length
      const retry = async () => {
        if (!(await read('pending', [digest])) && !(await read('accepted', [digest])))
          await send('lender', 'submit', digest)
      }
      await retry()
      check(
        before === blocks.length && (await read('pending', [digest])),
        'Lost submission response recovered without resending',
      )
    }
    const confirmed = await send('reconciler', 'confirm', digest)
    const event = confirmed.logs[0]
    check(
      event.event === 'Recorded' &&
        event.sequence === i + 1 &&
        event.digest === digest &&
        (await read('accepted', [digest])) &&
        !(await read('pending', [digest])),
      'Commitment ' + (i + 1) + ' confirmed and reconciled to ' + row.date,
    )
    receipts.push({
      ...row,
      commitment: digest,
      submitTx: submitted.tx,
      tx: confirmed.tx,
      block: confirmed.height,
      submitGas: submitted.gas,
      confirmGas: confirmed.gas,
    })
  }
  await send('lender', 'submit', initial, 'Duplicate')
  await send('reconciler', 'confirm', initial, 'Unknown')
  await send('lender', 'cancel', initial, 'Unknown')
  check(
    (await read('accepted', [initial])) && Number(await read('count')) === 4,
    'Final record resists resubmission, double confirmation and cancellation',
  )
  check(
    blocks.every((b, i) => b.parent === (i ? blocks[i - 1].hash : genesis)) &&
      blocks.flatMap(b => b.logs).filter(l => l.event === 'Recorded').length === 4,
    'Every block links to its parent with four final events',
  )
  const gas = receipts.reduce((n, r) => n + r.submitGas + r.confirmGas, 0)
  return {
    chainId,
    contract: address,
    summary: { tests: checks.length, passed: checks.length },
    description:
      'Synthetic loan from the Valo application engine. Local EVM only. Public test salts.',
    amounts: {
      principalKobo: rows[0].principalKobo,
      paidKobo: totals.paid,
      interestKobo: totals.earned,
      lenderFeeKobo: rows[0].feeKobo,
      preFundingMarginKobo: net,
    },
    compiler: artifact.compiler,
    soliditySHA256: artifact.sourceSHA256,
    genesis,
    deploymentGas: blocks[0].gas,
    receiptGas: gas,
    receipts,
    checks,
    blocks,
  }
}
