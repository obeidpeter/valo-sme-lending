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
| A2 | Check a 9% example, switch to 12% and submit a new loan. Try approval before [verification](Pilot-verification.md). Request a correction and replace a document. | Changing the illustration has no effect on the request. Approval is blocked. The latest upload needs a fresh review. The owner sees the requested correction. |
| A3 | Review all five documents. Preview a failing [credit assessment](Pilot-underwriting.md), then use values supported by the fictional statement. | A failing assessment blocks approval. A current passing assessment from the deciding reviewer permits approval. |
| A4 | Check the invoice, issue an [offer](Pilot-funding.md), switch to the applicant, accept and sign. Download the agreement. | Supplier, principal, charge, repayments and representative agree with the reviewed evidence and the signed copy. |
| A5 | Prepare the payment as the issuing lender. Attempt release as that lender. Switch to the checker and release once. | The issuer cannot release. All three accounts see the same simulated reference. Refreshing leaves one payment and one schedule. |
| A6 | Record a partial [repayment](Pilot-servicing.md). Try a mismatched statement line, then match as the checker. | Pending and mismatched amounts leave the balance unchanged. Only the independent match reduces it. Verify the charge and principal split. |
| A7 | Request a reversal and have the other authorised reviewer approve it. | The balance returns to its previous value and both movements remain in history. |
| A8 | Claim the overdue case, log a follow-up and review the [operations dashboard](Pilot-operations.md). Export balances and posted entries for the same dates. | The case appears with the correct owner and due date. Totals reconcile to schedules and confirmed movements. Private notes stay hidden from SME owners. |
| A9 | Pause lending for one assigned business, check the restriction, then restore its original settings. | New lending is stopped there. Existing servicing and unrelated businesses continue. A reviewer without administration authority cannot change the setting. |

For a ₦250,000.50 loan at a 9% flat charge, expect ₦272,500.55 total due. Matching ₦40,000.25 once leaves ₦232,500.30. Reversing that receipt restores ₦272,500.55 if there are no other movements.

## Recheck access, failure handling and reconciliation

Keep the original A1–A9 results with the release they tested. The additional cases below cover the revised interface and operational checks. Run them on the candidate release with fresh fictional records. Use an isolated copy for any deliberate interruption.

| ID | Action | Pass condition |
| --- | --- | --- |
| A10 | Sign in with an uninvited identity, cancel a separate attempt and try a lender without MFA. | Each attempt stops before the workspace. A subsequent invited sign-in succeeds. |
| A11 | Use two tabs. Sign out of one during an open review, then let a separate session expire with a form open. | The other tab clears. The expiry warning appears before the deadline. The expired page cannot upload, approve or export. |
| A12 | On a disposable copy, interrupt a submission after the server records it. Try a changed amount, then retry the original details from the same form. | A changed submission is blocked pending a check. The identical retry yields the original loan and one submission event. |
| A13 | On a narrow screen, leave required fields blank, supply an unsupported document and enter excluded credits above gross sales. Correct each problem. | Focus reaches the first invalid field. Each message is associated with its field. Other edits remain and corrections permit the next step. |
| A14 | Search applications by purpose and a full loan ID. Search the operations, portfolio and collection queues by business and loan IDs. Clear a filter with no results. | Only the matching assigned files appear. Clearing restores all rows and returns focus to search. |
| A15 | Use a loan with both arrears and an instalment due today. Compare the owner view, servicing page, **Due today** filter and statement. | Amount due equals arrears plus today’s unpaid amount, counted once. A future instalment appears separately in the correct 7-day or 8–30-day window. |
| A16 | Leave a structured promise unpaid past its due date. Record a later contact with a future follow-up. Open **Collections due**. | Both portfolio and collections still flag the broken promise. The due link applies the matching filter. |
| A17 | Compare a selected SME’s dated report, printed summary and two CSVs with an all-business report. Follow the chart link for the same month. | Business and dates match across outputs. Posted entries reconcile to the kobo. The summary excludes names, payment references and private notes. |
| A18 | Leave a statement open while a different reviewer posts a receipt. Try printing or downloading the stale statement. Refresh and compare the owner and lender copies. | The stale export stops. Both refreshed copies agree and omit pending receipts, private reasons and collection notes. |
| A19 | Withdraw an assignment while a reviewer has the report open. Return to that tab and try the saved scoped link. | On recheck the old figures clear. The revoked business cannot be exported. Other assignments remain accessible. |
| A20 | Follow the [A20 procedure](Pilot-A20.md). Review fresh readiness, confirm an acknowledged and resolved on-call alert, then verify an isolated restore from an independently retained copy. | Record the precise time and evidence for each check. Missing, stale or ambiguous evidence blocks sign-off. Even a technical pass leaves live lending unauthorised. |

## Record the decision

Record each case as pass, fail or blocked. Include its ID, expected and observed result, role, time, reference, evidence location and defect owner. Stop on unexpected access, a duplicated payment, a missing audit event or any unexplained balance. Preserve evidence before retrying. Use a fresh case or a separately restored baseline for another run. Keep the original run intact until the owner agrees to retire it.
