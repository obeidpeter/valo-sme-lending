import { run } from './lab.mjs'

const report = await run()
if (process.argv.includes('--json')) console.log(JSON.stringify(report, null, 2))
else {
  console.log('Valo  |  Local Ethereum chain ' + report.chainId + '  |  ' + report.contract)
  for (const check of report.checks) console.log('PASS  ' + check)
  console.log(
    'Checks ' +
      report.summary.passed +
      '/' +
      report.summary.tests +
      '  ·  ' +
      report.receipts.length +
      ' confirmed commitments  ·  ' +
      report.blocks.length +
      ' signed transactions',
  )
  console.table(
    report.receipts.map(({ type, date, principalKobo, interestKobo, feeKobo }) => ({
      type,
      date,
      principalNGN: principalKobo / 100,
      interestNGN: interestKobo / 100,
      lenderFeeNGN: feeKobo / 100,
    })),
  )
  console.log(
    'Offline simulation  |  run with --json to inspect transaction hashes, events and checks.',
  )
}
