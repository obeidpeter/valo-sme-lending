# Private staging acceptance test

Use a restricted staging copy with fictional data. Keep its URL, credentials, documents and results in private storage. A pass covers the simulated workflow only. See the [readiness gates](Pilot-readiness.md) before considering real participants or funds.

## Prepare the run

- Record the deployed commit, release checksum, test date in Lagos, browser and data snapshot. Confirm the database is dedicated to staging. Take a recoverable baseline before making changes.
- Confirm that opening the URL in a signed-out browser requires permission and that the public route does not expose probes or metrics. Check sign-in and sign-out. Record which identity and authentication checks are simulated.
- Prepare two SME owners, an assigned lender with pilot administration permission and a different reviewer with release and reconciliation authority. Use separate browser profiles or sign out completely between roles. Refresh after another role acts. Tabs in one profile share a session.
- Use one business without existing commitments and another with an overdue instalment. Keep an unused applicant for onboarding. A new business needs an explicit [reviewer assignment](Pilot-access.md).
- Keep any automated tests that modify the schema on a separate, disposable database. Never point the test suite at the rehearsal database.

## Run the cases in order

| ID | Action | Pass condition |
| --- | --- | --- |
| A1 | Onboard the new applicant. Switch between the two established owners, then return to the first account. | Each sees only its own businesses, loans and documents. The saved profile survives sign-out. |
| A2 | Submit a new loan, then try approval before [verification](Pilot-verification.md). Request a correction and replace a document. | Approval is blocked. The latest upload needs a fresh review. The owner sees the requested correction. |
| A3 | Review all five documents. Preview a failing [credit assessment](Pilot-underwriting.md), then use values supported by the fictional statement. | A failing assessment blocks approval. A current passing assessment from the deciding reviewer permits approval. |
| A4 | Check the invoice, issue an [offer](Pilot-funding.md), switch to the applicant, accept and sign. Download the agreement. | Supplier, principal, charge, repayments and representative agree with the reviewed evidence and the signed copy. |
| A5 | Prepare the payment as the issuing lender. Attempt release as that lender. Switch to the checker and release once. | The issuer cannot release. All three accounts see the same simulated reference. Refreshing leaves one payment and one schedule. |
| A6 | Record a partial [repayment](Pilot-servicing.md). Try a mismatched statement line, then match as the checker. | Pending and mismatched amounts leave the balance unchanged. Only the independent match reduces it. Verify the charge and principal split. |
| A7 | Request a reversal and have the other authorised reviewer approve it. | The balance returns to its previous value and both movements remain in history. |
| A8 | Claim the overdue case, log a follow-up and review the [operations dashboard](Pilot-operations.md). Export balances and posted entries for the same dates. | The case appears with the correct owner and due date. Totals reconcile to schedules and confirmed movements. Private notes stay hidden from SME owners. |
| A9 | Pause lending for one assigned business, check the restriction, then restore its original settings. | New lending is stopped there. Existing servicing and unrelated businesses continue. A reviewer without administration authority cannot change the setting. |

For a ₦250,000.50 loan at a 9% flat charge, expect ₦272,500.55 total due. Matching ₦40,000.25 once leaves ₦232,500.30. Reversing that receipt restores ₦272,500.55 if there are no other movements.

## Record the decision

Record each case as pass, fail or blocked. Include its ID, expected and observed result, role, time, reference, evidence location and defect owner. Stop on unexpected access, a duplicated payment, a missing audit event or any unexplained balance. Preserve evidence before retrying. Use a fresh case or a separately restored baseline for another run. Keep the original run intact until the owner agrees to retire it.
