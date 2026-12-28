# Offers, agreements and simulated supplier payments

**Use fictional information only.** A disbursement in this pilot records a simulated payment to the supplier on a verified invoice. No money moves. The sample agreement and typed signature create no legal obligation. Valo does not collect bank details.

## Set up the second reviewer

Apply `006_funding.sql` with `npm run backend:migrate` in the [operator environment](Pilot-backend.md#set-up-an-isolated-development-database) before starting the updated API. Earlier application decisions and receipts stay intact. An older approval with no credit assessment cannot generate an offer.

Start with an [approved application](Pilot-underwriting.md#assess-an-application). The reviewer who approved it needs a lender profile, including an institution, even for bearer access. Use a separate reviewer for release. Both must sign in with MFA.

Set `CHECKER_SUBJECT` to the second reviewer's opaque provider ID and `SME_ID` to this business's UUID. In the operator shell, provision and assign the reviewer if needed, then grant release authority.

```sh
npm run backend:admin -- provision "$CHECKER_SUBJECT" reviewer
npm run backend:admin -- grant "$CHECKER_SUBJECT" "$SME_ID"
npm run backend:admin -- grant-release "$CHECKER_SUBJECT" "$SME_ID"
```

Check that this is a different person with authority from the lender. Valo enforces distinct accounts. The institution name on a profile is self-reported. Assignment grants access to all applications and documents for this SME. The additional release permission covers its prepared payments, except those the reviewer issued. Underwriting inputs and notes stay private to the reviewer who wrote them.

Use `npm run backend:admin -- revoke-release "$CHECKER_SUBJECT" "$SME_ID"` to remove release authority while retaining review access. Removing the business assignment also removes the grant. Reassignment alone does not restore it.

## Walk through a payment

Open **Offer and disbursement** on the approved loan. Use separate browser profiles for the three accounts. Select **Refresh** after another person acts.

1. **Approving lender** — Open each page of the supplier invoice. Check the buyer, amount and purpose against the order. Copy the supplier name and invoice reference. Review the approved price and instalments, confirm the match and select **Issue offer**.
2. **SME applicant** — Check the supplier, charge, total, payment schedule, deadline and agreement. Select **Accept offer** or **Reject offer**. Only the owner account that submitted this application may respond.
3. **SME applicant** — Read the full agreement and type the representative's name exactly as verified. Confirm authority and select **Sign agreement**. Use **Download agreement** for the text copy or **Print agreement** for the print view. The signed copy includes the name, time and a SHA-256 fingerprint of the original agreement text.
4. **Issuing lender** — Review the signature and supplier details. Select **Prepare disbursement**. The loan now shows **Awaiting release**.
5. **Release reviewer** — Independently open every invoice page. Confirm the supplier, amount and signed agreement. Select **Simulate disbursement**. If something is wrong, cancel with a reason instead.
6. **All parties** — Refresh to see the same `SIM-` reference, timestamp, amount and due dates. Dates fall 30, 60 and 90 calendar days after the simulated disbursement date in Lagos. Open [Loan servicing](Pilot-servicing.md) to track payments and arrears.

For example, a ₦250,000.50 order with a 9% flat charge costs ₦272,500.55 in total. The supplier payment is ₦250,000.50. The three repayments are ₦90,833.52, ₦90,833.52 and ₦90,833.51.

## When funding stops

- The seven-day window starts at issue and includes release. An unfinished offer automatically expires after 168 hours. A statement can become too old before then under the [underwriting rules](Pilot-underwriting.md). Changed evidence, inactive parties or a revoked assignment also block progress.
- The SME can reject before acceptance and cancel after acceptance until release. The issuer can cancel an open offer or close a stale approval before issue. A separate authorised reviewer can cancel at the release step. Reasons are visible to the SME and assigned reviewers.
- A rejected, expired or cancelled offer frees the repayment reservation. A disbursed loan reserves the largest remaining instalment until repaid. One application supports one offer and one disbursement. New terms or corrected supplier details require a new application.
- A second payment for the same SME is blocked if the invoice file is byte-identical or the supplier and invoice reference both match after trimming and case folding. Reviewers must still detect altered files, discrepancies and duplicate orders by inspection.

## API

Use [pilot authentication and retry rules](Pilot-backend.md#api-contract). The resource is `/v1/smes/{smeId}/loans/{loanId}/funding`. Approval remains the application decision. List and detail responses expose the current funding step separately in `fundingStatus`.

**GET** returns `status`, `version` (starting at 0), available `actions`, a possible `blocked` message, `terms`, `offer`, `agreement`, `disbursement` and ordered `events`. Only the approving lender sees pricing before issue. Amounts are in kobo. The final release reference and due dates are in `disbursement`.

**POST** sends a new UUID `Idempotency-Key` header and a JSON body with the current funding `version`, `action` and `confirmed: true`. Include `offerId` whenever an offer exists. Use the offer and agreement from the latest GET.

| Action | Additional fields | Result |
| --- | --- | --- |
| `issue` | `supplier` up to 120 characters and `invoiceRef` up to 60 | `offered` |
| `accept` | None | `accepted` |
| `reject` | `reason` up to 500 characters | `rejected` |
| `sign` | `signer` matching `terms.representative` and `digest` matching `agreement.digest` | `signed` |
| `prepare` | None | `prepared` |
| `disburse` | None | `disbursed` |
| `cancel` | `reason` up to 500 characters | `cancelled` |

For invoice review use the [document page endpoint](Pilot-verification.md#api) as the acting reviewer. Clients cannot set pricing, payment amount, destination account, dates, actor IDs or receipt references. A successful POST returns the funding version and status. Retry an uncertain POST with exactly the same body, path and key. A replay returns the original result. Read the resource again to see the latest state.

## Live lending prerequisites

Obtain lender and legal approval for the agreement, disclosures and signing authority. Verify supplier identity, ownership of the beneficiary account and lender permissions independently. A real payment integration needs lender-confirmed settlement, reconciliation, exception handling and a servicing ledger. Complete the [pilot decisions](Decision-register.md) before using real records.
