# Loan servicing and repayment management

**Fictional pilot only.** Lenders manually compare receipts with a simulated statement. Valo has no bank feed, payment collection, real accounting entries or automated borrower contact. Matching a sample line cannot establish that funds have cleared.

## Set up the reviewers

Apply migration `007_servicing.sql` with `npm run backend:migrate` in the [operator environment](Pilot-backend.md). Each [disbursed loan](Pilot-funding.md) starts with its signed instalments and original disbursement date. This includes loans disbursed before the migration. A new servicing history starts empty.

Use two distinct MFA reviewer accounts assigned to the business. Either may record a receipt. A different reviewer with reconciliation authority must verify it. Supplier release and receipt reconciliation have separate permissions. Set `CHECKER_SUBJECT` to the designated reviewer's provider ID and `SME_ID` to the business UUID.

```sh
npm run backend:admin -- grant-reconcile "$CHECKER_SUBJECT" "$SME_ID"
```

The grant covers all loans for that SME. Use `revoke-reconcile` with the same arguments to remove it. Removing the underlying SME assignment also drops the grant. Reassignment alone cannot restore it.

## Work a repayment

1. As an assigned lender, open **Loan portfolio** from the applications page. Search by business, purpose or the displayed loan ID. The totals cover all assigned disbursed loans. The filter changes the list below them.
2. Open the loan and compare its schedule to the signed agreement. Enter the fictional reference, amount in naira and date received. Choose **Record repayment**. Pending entries hold space against the balance so a second receipt cannot overpay it.
3. As the other reviewer, refresh and select **Awaiting review**. Enter the reference, amount and date independently from the simulated statement. **Reconcile payment** applies a matching line once. A mismatch leaves it pending. If the original receipt is wrong, **Reject payment** with a reason and record the corrected details separately.
4. Check **Payment history** for the split between the flat charge and principal on each instalment. The SME sees its schedule, outstanding amounts, confirmed receipts and completed reversals. Pending reviews, rejected entries, review reasons and arrears notes stay with assigned lenders.
5. To correct an applied receipt, choose **Request reversal** and give the reason. A different reviewer with reconciliation authority can approve or decline the request. Approval removes that credit, applies later receipts again in their original reconciliation order and can reopen a repaid loan. The original entries stay in the history.

Use a different reference for each simulated statement line. One pending or applied reference can belong to only one loan across this pilot. References are trimmed and compared in uppercase. Rejection or confirmed reversal releases the reference for correction. An uncertain network response calls for a retry with the same request key.

## Balances and arrears

The original instalments fall 30, 60 and 90 calendar days after disbursement in Lagos. Valo applies confirmed receipts in the order they were reconciled. The date received is evidence and does not reorder postings. Each receipt covers the oldest unpaid instalment first, paying its share of the flat charge before principal. The first two charge shares round to the nearest kobo and the last takes the remainder. Partial payments, payments covering several instalments and early payoff use the same rule. The pilot adds no penalty or early repayment discount.

For example, a ₦250,000.50 loan at 9% has a total of ₦272,500.55. Seven days after the first payment date, a matched ₦40,000.25 receipt has the following effect.

| Measure | Before matching | After matching |
| --- | ---: | ---: |
| Outstanding principal | ₦250,000.50 | ₦217,500.27 |
| Outstanding charge | ₦22,500.05 | ₦15,000.03 |
| Total outstanding | ₦272,500.55 | ₦232,500.30 |
| Arrears | ₦90,833.52 | ₦50,833.27 |

**Due now** adds unpaid amounts due today to the arrears once. The API calls this `dueKobo`. **In arrears** counts only amounts due before today. Days past due run from the oldest unpaid due date. The server calculates these values on read, so refresh after a date change.

On the applications page, expand **Due in the next 30 days** for the selected business. The lender portfolio shows the total across all assigned loans. The first week covers tomorrow through day 7. The second amount covers days 8 through 30. The date table groups unpaid instalments by Lagos date. Neither period includes arrears or amounts already due today. Pending receipts have no effect on these figures.

Use **Due today**, **Due in 1–7 days** or **Due in 1–30 days** to find the relevant loans. An overdue loan can also appear in these filters when it has another unpaid instalment in that period. The summary includes `asOf` and `upcoming`, either null or the next unpaid instalment within the future window with `dueDate`, `amountKobo` and `daysAhead`. The fixed 30-day spacing permits one such instalment per loan.

On an overdue loan, record a private contact, promise to pay or escalation and a follow-up date. The **Needs follow-up** filter includes loans in arrears with no follow-up scheduled, one due today or earlier, an open promise due today or a broken promise. A later contact cannot hide a broken promise. Clearing the arrears removes the loan from that queue and keeps the notes. The pilot sends no notices and makes no automatic default decision.

[Underwriting](Pilot-underwriting.md) reserves the largest remaining instalment. Paying off a loan releases that commitment. A reversal can restore it and invalidate an assessment in progress.

## Print or save a statement

Choose **Download statement** for a UTF-8 text file or **Print statement** for a printable copy. Both roles see the borrower copy with the schedule, original terms, current balance, confirmed payment references, allocation split and completed reversals. A proposed reversal has no effect until approved. Private follow-up details, operator names, dispute reasons and pending receipts stay out of the copy.

Valo rechecks the signed-in account, loan access and statement figures before preparing the file. If the figures changed, refresh, check the new balance and try again. Store any downloaded or printed copies securely. Signing out cannot withdraw copies already saved.

## API

Use the [pilot authentication and retry rules](Pilot-backend.md#api-contract). `GET /v1/servicing` returns up to 50 assigned, disbursed loans and a `next` cursor for reviewers. Continue with `?after={next}`. Ordinary loan list and detail responses also include a `servicing` summary, null before disbursement. Application and funding decisions remain intact after payoff.

The per-loan endpoint is `/v1/smes/{smeId}/loans/{loanId}/servicing`. GET returns the current schedule, balance breakdown, payment allocations and role-appropriate actions. The server supplies the Lagos `asOf` date and the servicing `version`. Status is `current`, `due_today`, `overdue` or `repaid`.

POST requires a UUID `Idempotency-Key`, current servicing `version`, `action` and `confirmed: true`. Use whole kobo and calendar dates in YYYY-MM-DD format. The server sets the actor, event time, allocations and balances.

| Action | Other fields | Who |
| --- | --- | --- |
| `record` | `reference`, `amountKobo`, `receivedOn` | Assigned reviewer |
| `reconcile` | `paymentId` and the three matching statement fields | Independent reconciler |
| `reject` | `paymentId`, `reason` | Independent reconciler |
| `request_reversal` | `paymentId`, `reason` | Assigned reviewer |
| `reverse` | `paymentId` | Reconciler other than the requester |
| `decline_reversal` | `paymentId`, `reason` | Reconciler other than the requester |
| `follow_up` | `kind` of `contacted`, `promise` or `escalated`, `note`, `followUpOn` | Assigned reviewer on an overdue loan. After a [collection case](Pilot-operations.md#manage-collection-work) is claimed, only its collector can add notes. Track a promise amount and deadline through Collections |

References have 1–60 ASCII characters, start with a letter or digit and may also contain dots, dashes, underscores and slashes. Receipt dates run from disbursement to today inclusive. Follow-up dates start today. Reasons and notes require 1–500 characters.

A successful POST returns `id`, `version` and `action`. The ID returned by `record` is the payment ID for later actions. A retry with the same target, body and key returns the original event. On 409 refresh and resolve the conflict before proceeding. Event history is append-only. Real lending still requires a verified source of settlement data, lender-approved allocation and collections policies, accounting controls and the [pilot decisions](Decision-register.md).
