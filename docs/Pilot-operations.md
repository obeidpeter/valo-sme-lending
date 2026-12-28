# Lender operations and pilot controls

Use the [PostgreSQL browser workspace](Pilot-backend.md) with fictional businesses and sample transactions only. All dates use Africa/Lagos (WAT). Lenders need an enabled reviewer account, MFA and a current assignment to each business. A profile’s institution name confers no access. A report for a past period covers the businesses assigned **now**. Two reviewers with different assignments can see different totals.

## Run a pilot session

1. Apply migration 008 with `npm run backend:migrate` before starting the updated API. It reads existing decisions, agreements and payment history in place. Each business starts open without a principal cap. Existing [underwriting](Pilot-underwriting.md) and [release checks](Pilot-funding.md) still apply.
2. Sign in as a reviewer. Open **Operations** and use **Refresh** for a new snapshot. Search by business, purpose, full business ID or full loan ID and filter by stage. Use **Clear filters** to restore the whole queue. Open each row to review the application, funding record or payments. Rows awaiting the SME or an independent checker are visible even if the signed-in reviewer cannot complete that step.
3. Open **Exposure and limits**. Check concentration and outstanding commitments. A reviewer with the additional grant below can select **Pilot administration** on the business row.
4. Use **Collections due** for cases requiring follow-up, or open **Collections** for all overdue cases. Filter by follow-up due, unassigned, personal cases, escalations or promise status. Claim an overdue case before recording contact. Review receipts through **Loan servicing**.
5. Open **Financial reports**. Choose all assigned businesses or one business. Use an inclusive period or select **Month to date**, **Previous month** or **Last 30 days**. Compare the closing balance with the next period’s opening balance. **Download CSV** exports each loan’s movements and balances. **Download entries** exports posted transactions with their references. Both use the displayed report snapshot, show naira to two decimal places and tag rows as simulated. Run the report again after changing dates or business. Each download rechecks access and the underlying figures. If anything changed, refresh and review the new report first. **Print summary** gives opening and closing balances, net movements and counts without the business name, individual loans, payment references or notes. A scoped copy identifies the business by ID. Keep all copies private, even for testing.

### Read the dashboard

| Measure | Calculation |
| --- | --- |
| Work queue | Submitted and in-review files, active approvals through preparation, and disbursed loans awaiting receipt or reversal checks. Oldest stage or open check first. Closed offers leave the queue. |
| Applications and approvals | All assigned applications and all original approvals. Cancellation, expiry, rejection and payoff preserve the approval count. |
| Outstanding | Signed principal and contractual flat charge less posted receipts net of completed reversals. Pending lines await independent checks and have no effect. |
| Arrears | Remaining instalments due before the reporting day, including their unpaid charge. Days past due start the day after the oldest unpaid due date. |
| Ageing | Each active loan enters one band by its oldest unpaid instalment. Current includes amounts due today. Repaid loans leave the active counts. |
| PAR30 | Entire principal outstanding on loans **more than 30 days** past due divided by all outstanding principal. Rounded to the nearest basis point. A dash means no outstanding principal. |
| Business share | That business’s outstanding principal divided by the portfolio’s outstanding principal. |
| Performance over time | Five preceding month ends and the current month through today. Disbursements and net receipts are monthly flows. Principal, arrears and PAR30 use each cutoff’s schedule and posted payments, including loans subsequently repaid. |

Select a month in the balance chart to open its dated report. Both bars use the same naira scale, starting at zero. The table gives the exact closing principal, arrears, net receipts and PAR30. In **Exposure by business**, **Monthly report** opens that SME’s figures for the current month.

The dashboard and unfiltered report query all assigned businesses together, independently of the 50-row application and servicing pages. They are intended for a small pilot. Measure database time, export size and browser memory against the planned portfolio before widening access.

## Administer one business

Use the operator shell with the existing [identity and database configuration](Pilot-backend.md#configure-sign-in). Grant the ordinary business assignment first. Use the exact subject from the identity provider and the SME UUID.

```sh
npm run backend:admin -- grant-admin "$REVIEWER_SUBJECT" "$SME_ID"
# Remove only this administrative grant when it is no longer needed.
npm run backend:admin -- revoke-admin "$REVIEWER_SUBJECT" "$SME_ID"
```

The grant allows that reviewer to change the pause and commitment limit, read the history of those settings and release another collector’s case for handover. It grants no release or reconciliation authority. Revoking membership also removes these grants. Restoring membership requires fresh grants. Changes to lending controls remain in force until an authorised administrator changes them, even if the original administrator leaves.

- **Pause lending** blocks approvals, offer issue, acceptance, signature, preparation and release for this SME. It leaves applications, review, decline, withdrawal, rejection, cancellation, servicing, corrections and collections available. Offer expiry continues during the pause.
- **Commitment limit** caps the sum of active unfunded approved principal and funded principal still outstanding. Expired, cancelled and rejected approvals release their reservation. Disbursement converts a reservation to a funded balance once. Flat charges do not count towards the cap. Affordability still uses the largest remaining instalment including charges.
- At the exact limit, reserved loans can proceed. A lower cap or payment reversal can put a business above the limit. Existing debts and payments stand, and further lending is held until commitments fall or an administrator changes the cap. Leaving the limit blank removes it.
- Enter a reason for every change. The application appends the actor, time, reason, pause and cap to the change history. Ordinary reviewers see the current settings. SMEs can see a funding hold, with no access to the limit or administrative log. The database serialises changes, approvals, funding and repayments for the same business.

## Manage collection work

A case appears when a disbursed loan is in arrears. Cases needing attention come first, followed by the oldest arrears and then the largest overdue amounts. Missing or due follow-ups, a promise due today and broken promises all require attention. The **Loan portfolio** and **Collections** queues use the same rule. Scheduling a later contact leaves a broken promise visible.

- Only one active reviewer can claim a case. The collector can record contact, a promise or escalation with a private note and next date. Each contact appears once in the case history and once in [servicing](Pilot-servicing.md). Earlier servicing notes remain visible. An ordinary promise note has no amount and is never counted as a tracked promise.
- Use the promised payment date as the follow-up date for a structured promise. Its amount must be positive and no greater than the unpaid balance. A new promise can replace the latest one once it is kept or broken. A later contact or escalation preserves the promise.
- Count only receipts reconciled after the promise and posted by its due date, excluding subsequently reversed receipts. A backdated receipt date cannot cure a missed deadline. The latest promise is **kept** once qualifying receipts cover it, **open** through the deadline if short and **broken** afterwards if short. A reversal can change the result.
- Release the case for another reviewer to claim. A scoped administrator can release a colleague’s case. Disabling the collector or removing their membership makes the case available again. Clearing arrears removes it from the queue. Its record remains accessible via **Loan servicing → Collections case**.
- These actions record internal work only. They send no communication, assess no penalty, change no agreement, write off no funds and initiate no recovery action.

## Reconcile the financial report

Start with the opening principal and charges immediately before the first day. Add new disbursed principal and new contractual charges. Subtract the period’s net principal and charge repayments to reach the closing balances through the final day. Net receipts equal reconciled receipts less approved reversals and must equal the two repayment components together.

The ledger uses the server’s posting time. A receipt recorded on Monday and reconciled on Wednesday affects Wednesday. A reversal approved on Friday is a positive reversal amount on Friday and reduces Friday’s net receipts. The report reapplies the [allocation rules](Pilot-servicing.md) at each cutoff so later payments can move between instalments. Net repayments may be negative. An earlier period keeps its original movements.

These are operational loan balances. Contractual charges are not a measure of earned income. There is no bank feed, verified cash settlement, general ledger, accrual accounting, provisioning or regulatory return. Check the [open pilot decisions](Decision-register.md), agree reporting and collections policies with the lender and complete a separate production review before using real data.

## API

Follow the [authentication and browser safety requirements](Pilot-backend.md#api-contract). All four resources require reviewer MFA. Use whole kobo, calendar dates in YYYY-MM-DD format and only the fields below. The server determines actor, assignment, posting time, amounts paid and permitted actions.

| Resource | Result |
| --- | --- |
| `GET /v1/operations` | `asOf`, `totals`, `ageing`, `trend`, `businesses`, `work` and overdue `cases` for the current assignment set |
| `GET /v1/reports` | Month to date, or supply both `?from=YYYY-MM-DD&to=YYYY-MM-DD`. Add `&smeId={uuid}` to a dated query for one currently assigned business. A scoped report includes its `smeId`. A missing assignment returns 404. The end date cannot exceed today. Returns period, `totals`, per-loan `loans` and ordered `entries` for disbursements, reconciliations and reversals |
| `GET /v1/smes/{smeId}/administration` | Granted administrators see `version`, `paused`, `limitKobo`, `committedKobo` and `history` |
| `PUT /v1/smes/{smeId}/administration` | Supply `version`, boolean `paused`, positive `limitKobo` or null and `reason` of 1–500 characters |
| `GET /v1/smes/{smeId}/loans/{loanId}/collections` | Case details, `version`, `servicingVersion`, `actions`, latest `promise` and combined `history` |
| `PUT /v1/smes/{smeId}/loans/{loanId}/collections` | Supply both versions, `note` of 1–500 characters and `action` of `claim`, `release`, `contacted`, `escalated` or `promise`. The last three require `followUpOn` today or later. Only `promise` also requires `amountKobo`. |

PUT starts from version 0 and returns the new version. The application checks both case and servicing versions before acting. A stale version or an unchanged control returns 409. After a conflict or uncertain response, reload and inspect history before submitting a new change. Portfolio totals beyond the API’s exact integer range return 422.
