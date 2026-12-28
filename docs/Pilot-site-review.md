# Valo SME site assessment

27 December 2026 · Review of the candidate for a private rehearsal

**Recommendation. Keep real applications and payments disabled.** The candidate is suitable for testing with fictional records once the release checks pass. Apply the [20 acceptance cases](Pilot-acceptance.md) to the actual deployed version before accepting it for a rehearsal. An earlier deployment and its results cannot certify this revision.

## Scope and method

The review started from `10f03ea`. It covered the public demo, local SQLite edition and separate PostgreSQL workspace, with priority given to decisions affecting access, borrower balances and lender actions. The code review and automated checks use fictional SMEs and isolated test infrastructure. The current private staging host, actual staff devices, independent backup location and on-call receiver require separate checks.

The public demo explains the cost of a stock order and permits switching personas. The local edition demonstrates authenticated roles with a single sample case. Keep both separate from the invited pilot. Only the PostgreSQL workspace should be used to rehearse handling several businesses and loans.

## Findings and changes

| Priority | What could go wrong | Change and way to check it |
| --- | --- | --- |
| High | An upload or JSON submission could finish after the user signed out while the body was still arriving. | The server checks the session and expiry again after reading the body. The integration tests interrupt a write and check the stored result. Rehearse A11 in two tabs. |
| High | A long-open tab could retain data after an assignment change. A stale export could disagree with the current loan or report. | The workspace rechecks access on return, reconnection and a timer. Agreements, statements and reports require fresh access and matching data at export time. Run A18–A19. Previously saved copies remain outside Valo’s control. |
| High | A later contact could hide a broken promise from one queue. An instalment due today could be missed when another was overdue. | Operations and servicing use the same follow-up rule. Due now combines arrears with today’s unpaid amount. Upcoming periods start tomorrow. Check A15–A16 against the dated schedule. |
| High | A lost response could lead to a second submission with different details. A monitoring check could accept stale or incomplete results. | The open form retains the retry key and warns before changed details can be resubmitted. Readiness checks require fresh, complete monitoring evidence. Use A12 and A20 on an isolated copy. |
| High | The public calculator and sample payment screens stripped misplaced commas. For example, `250,00,0` became ₦250,000. | The demo and local edition now validate grouping before converting to kobo. A malformed amount clears the example and cannot be recorded as a payment. Browser checks also cover plain digits, grouped amounts and the naira sign. |
| Medium | Owners had to wait until an offer to see how charges would affect their repayments. | Before applying, choose an illustrative charge and compare the total with the three repayments. The shared calculation uses whole kobo. The sample rate stays in the browser and carries no approval. See A2. |
| Medium | Applicants with several loans had to open records to work out which one needed attention. Dense forms made corrections hard to find. | Search applications by purpose or ID, filter by stage, inspect progress and due dates and jump to the next document. Field errors are linked to their controls and focus moves to the first error. See A2, A13 and A14. |
| Medium | Lenders had to piece together arrears, assigned cases and the report behind a total. Borrowers lacked a portable payment history. | Review six months of balances, open due cases, select one assigned SME or the entire portfolio and reconcile the print summary with both exports. Borrower statements omit internal notes and pending receipts. See A6–A8 and A17–A18. |
| Medium | Poor connectivity and large text made repeated visits and financial tables more difficult. | Static scripts and styles support compressed transfer and conditional requests. Customer and API responses retain `no-store`. The local edition offers a retry after an interrupted start. Narrow tables switch to labelled rows as available space decreases. |

## Reconcile one example

For ₦250,000.50 of principal and a 9% flat charge, the charge rounds to ₦22,500.05. The opening obligation is ₦272,500.55. A receipt of ₦40,000.25 leaves the obligation unchanged until an independent reviewer matches it. For the first instalment in the three-payment fixture, ₦7,500.02 pays the charge and ₦32,500.23 pays principal. That leaves ₦217,500.27 of principal and ₦15,000.03 of charge, or **₦232,500.30** in total. A completed reversal restores ₦272,500.55. The ledger must retain both entries.

The regression test in `backend/repayments.test.mjs` also checks every rate from 1% through 12% in one-basis-point steps. It covers 24,222 representable combinations at different principal amounts, three payment positions per combination and 1,101 out-of-range totals.

Use the same business, inclusive Lagos posting dates and recorded time for comparisons. The summary describes contractual balances. Recognition of earned income requires an approved accounting policy.

## Evidence to check on the candidate commit

| Area | Reproducible check | Limits |
| --- | --- | --- |
| Rules and builds | `npm run lint`, `node --test` and `npm run audit:runtime`. Compare the generated demo, tour and lab with source. | The advisory check covers runtime npm dependencies. A passing result cannot establish application security. |
| Pilot | Follow the [disposable database setup](Pilot-backend.md#try-the-tests-first). Run `npm run test:backend` and `PILOT_ENGINES=chromium,firefox,webkit npm run test:pilot`. | Tests exercise identity-provider fixtures, PDF handling, roles, financial controls, access withdrawal and exports. There is no bank or registry connection. |
| Layout and accessibility | Each pilot journey includes automated accessibility rules and checks for page overflow at 320, 390, 640, 768, 1024 and 1440 pixels. Visible tables are measured again with doubled text. The [browser suites](Development.md#browser-checks) cover demo and local flows, loading, enlarged table text, tabs, research and the tour. | Engine emulation and automated checks cannot establish usability, WCAG conformance or physical device support. |
| Release and recovery | Run `npm run test:deployment`, `npm run test:monitoring` and the [recovery drill](Pilot-recovery.md) on disposable infrastructure. | A successful CI restore demonstrates the procedure with a test snapshot. Prove off-site recovery, alert delivery and rollback independently. |

## Remaining work in order

1. **Release owner and operations** — back up the private baseline, stage the exact reviewed commit behind the access gate, record its checksum, run A1–A20 and preserve results privately. Stop on any cross-business disclosure, duplicate transfer, unexplained balance or missing audit event.
2. **Pilot lead and support** — observe the [first-user study](First-user-study.md). Include an SME owner and a lender using low-cost phones, interrupted connections, enlarged text, a keyboard and a screen reader. Check that each can explain the total cost, next due date, correction and routes for help.
3. **Operations and security** — verify real provider configuration, staff permissions and revocation, access logs, a staffed alert destination, independent restore times and acceptable data loss against the [readiness gates](Pilot-readiness.md). Arrange independent security and data-protection review.
4. **Lender, legal and finance** — close all eight [open decisions](Decision-register.md), including permissions, complaints, pricing and loss allocation. Approve real identity and document checks, the agreement, payment controls, bank reconciliation and accounting before handling real data or funds.
