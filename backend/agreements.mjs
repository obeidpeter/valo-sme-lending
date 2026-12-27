import { createHash } from 'node:crypto'

const naira = kobo =>
  '₦' + (BigInt(kobo) / 100n).toLocaleString('en-NG') + '.' + String(kobo % 100).padStart(2, '0')

// The exact UTF-8 text is stored at issue and reused when signing or downloading.
// Nothing from the confidential underwriting report belongs in the agreement.
export function agreementFor(loanId, terms, offer) {
  const payments = terms.instalmentsKobo.map(
    (amount, i) => 'Day ' + (i + 1) * 30 + '  •  ' + naira(amount),
  )
  const text = [
    'Valo SME · Inventory loan agreement · Pilot v1',
    'Fictional exercise only. No legal obligation, real payment or debt is created.',
    '',
    'Application  ' + loanId,
    'Offer  ' + offer.id,
    'Issued  ' + offer.issuedAt.toISOString(),
    'Complete all steps by  ' + offer.expiresAt.toISOString(),
    '',
    'Lender  ' + terms.lender,
    'Borrower  ' + terms.borrower + ' (' + terms.registrationNumber + ')',
    'Authorised representative  ' + terms.representative,
    'Purpose  ' + terms.purpose,
    'Supplier  ' + offer.supplier,
    'Invoice  ' + offer.invoiceRef,
    '',
    'The borrower requests a single simulated payment of ' +
      naira(terms.principalKobo) +
      ' directly to the supplier for this invoice. No amount is paid to the borrower.',
    'The flat charge for 90 days is ' +
      terms.rateBps / 100 +
      '% (' +
      naira(terms.chargeKobo) +
      '). There are no other pilot fees.',
    '',
    'Total simulated repayment  ' + naira(terms.totalKobo),
    'The borrower would repay the lender in three instalments, counted in calendar days from the payment date in Lagos.',
    ...payments,
    '',
    'Acceptance and signature are separate. The representative confirms authority to sign for the borrower.',
    'The issuing lender must prepare the payment and a second authorised reviewer must approve release.',
    'Either party may cancel before release. If the deadline passes before release, the offer lapses.',
    'Cancellation or expiry ends the arrangement without repayment.',
  ].join('\n')
  return { text, digest: createHash('sha256').update(text).digest('hex') }
}
