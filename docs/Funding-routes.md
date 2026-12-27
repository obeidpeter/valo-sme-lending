# Funding routes on paper

Backlog item V20. This is a desk comparison of three ways a lender might be funded. It uses stated assumptions. It is not a quote, a forecast, an offer or an invitation to invest.

**Nothing here is built.** No lender, institution or pool has been approached. The project has no wallet, deposit, transfer or counterparty. The funding facility in the demo is invented.

The same comparison appears in the app under Evidence and research, Funding routes. The figures come from `ui/routes.mjs` and are checked by `node --test`.

## Two separate things

1. **A proposed commercial route.** Capital sources would fund a licensed lender. The lender would pay the supplier. The business owner would receive stock and repay the lender in naira. This is an idea for later.
2. **The local Ethereum lab.** A lender account submits a fingerprint of the Cedar sample. A separate account confirms it. A visitor changes one kobo and sees the match fail. This runs today on one computer and moves no money.

A matching fingerprint cannot prove payment, delivery, identity or legal ownership.

## The comparison

| Question | Licensed lender | Institutional credit line | Ethereum pool scenario |
| --- | --- | --- | --- |
| Cost | The owner sees one naira price. **Unknown:** the lender’s cost of money. Ask the lender. | Assumed below at 22% a year. **Unknown:** the real rate, fees and reserves. Ask the institution. | Assumed below at 12% a year in dollars. **Unknown:** the real rate, custody and network fees. Ask the pool operator. |
| Currency | The owner borrows and repays naira. **Unknown:** whether the lender borrows in another currency. Ask the lender. | A domestic line would be in naira. **Unknown:** whether a naira line is on offer. Ask the institution. | The pool holds dollar tokens. **Unknown:** who carries exchange losses. Ask the lender. |
| Liquidity | No money is committed. **Unknown:** how much it could lend each month. Ask the lender. | No money is committed. **Unknown:** size, end date and what happens in arrears. Ask the institution. | No money is committed. **Unknown:** how long withdrawals wait. Ask the pool operator. |
| Controls | The lender checks evidence and releases money. **Unknown:** who checks the receipts independently. Ask the lender. | The institution sets which loans count. **Unknown:** its rules and reports. Ask the institution. | Code cannot check stock or a bank payment. **Unknown:** who holds the keys and who can pause. Ask the pool operator. |
| Permissions | The lender must hold a licence. **Unknown:** which licence covers this loan and Valo’s part in it. Ask Nigerian counsel. | A signed contract comes first. **Unknown:** whether the line needs approval. Ask Nigerian counsel. | Nigerian law lists digital assets as securities. **Unknown:** whether a pool may be offered, and to whom. Ask Nigerian counsel. |
| Losses | The lender bears an agreed risk. **Unknown:** the share it would accept in writing. Ask the lender. | The lender owes the institution. **Unknown:** how much the lender must put in first. Ask the institution. | Pool holders could lose money. **Unknown:** who covers a shortfall, and in which order. Ask the pool operator. |

The source for the line about digital assets is in [Decision-register.md](Decision-register.md).

## Sums behind the page

### Cost of money

Assumptions: one ₦2,000,000 order, repaid in three equal parts, three 30-day periods, a 360-day year.

| Step | Naira line | Dollar pool |
| --- | --- | --- |
| Opening balances | ₦2,000,000 + ₦1,333,333.33 + ₦666,666.67 = ₦4,000,000 | The same |
| Yearly rate | 22% | 12% |
| Interest | ₦4,000,000 × 22% × 30 ÷ 360 = ₦73,333.33 | ₦4,000,000 × 12% × 30 ÷ 360 = ₦40,000 |
| Assumed fees | ₦0 | ₦20,000 |
| Total | ₦73,333.33 | ₦60,000 |

Dollars look ₦13,333.33 cheaper. The dollar debt is ₦2,000,000 plus ₦40,000 of interest, or ₦2,040,000. ₦13,333.33 ÷ ₦2,040,000 is 0.654%. If a dollar costs that much more naira before the first payment, the saving is gone.

### Network cost

Assumptions: the lab measured 412,048 units of gas for four submissions and four confirmations. One ETH is $3,000. One dollar is ₦1,500. One gwei is a billionth of an ETH.

| Gas price | Cost | Share of a ₦30,000 fee |
| --- | --- | --- |
| 1 gwei | ₦1,854.22 | 6.2% |
| 10 gwei | ₦18,542.16 | 61.8% |
| 30 gwei | ₦55,626.48 | 185.4% |

These leave out set-up, failed calls, monitoring, key management and independent review.

### What Valo would keep

| One order | If it costs ₦20,000 | If it costs ₦35,000 |
| --- | --- | --- |
| Fee paid by the lender | ₦30,000 | ₦30,000 |
| Processing and support | ₦20,000 | ₦35,000 |
| Left before fixed costs | ₦10,000 | ₦5,000 loss |

Neither cost has been measured. No lender has agreed the fee.

## Separate note on pool risks

- **Exchange rate.** Owners repay naira. The pool counts dollars. If naira falls, repayments buy fewer dollars and someone must cover the gap.
- **Redemption.** Pool holders may want their money before owners repay. They may have to wait, or loans may have to be sold for less than they are worth.
- **Custody.** Someone holds the keys to the tokens. A lost or stolen key can mean lost money, with no bank to reverse it.
- **Credit.** An owner can still fail to repay. A blockchain record does not change that.

## When to stop

Reject a route if any of these is unclear:

- who bears each loss, in writing
- which law or licence allows it
- who carries exchange losses
- how the funder gets its money back, and when.

Look at a licensed lender first and an institutional line second. Study a pool only after a separate commercial and legal review. The decisions that come first are in [Decision-register.md](Decision-register.md).
