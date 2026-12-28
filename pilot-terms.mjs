// Shared by the optional SME illustration and by the lender's server calculation.
// Callers validate principal and rate independently. Keep the amount in kobo
// and the 90-day flat charge in basis points until the final division.
export function repaymentTerms(principalKobo, rateBps) {
  const principal = BigInt(principalKobo)
  const charge = (principal * BigInt(rateBps) + 5000n) / 10000n
  const total = principal + charge
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) return null
  const first = (total + 1n) / 3n
  const instalmentsKobo = [Number(first), Number(first), Number(total - 2n * first)]
  return {
    chargeKobo: Number(charge),
    totalKobo: Number(total),
    instalmentsKobo,
    peakKobo: Math.max(...instalmentsKobo),
  }
}
