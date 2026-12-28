# Credit assessment and underwriting

**Use fictional data only.** An assigned lender makes the decision. Valo checks affordability using figures the reviewer enters from a verified sample statement. It cannot independently confirm the figures or predict default. A live service needs independent checks on the source data, credit policy and customer outcomes.

## Assess an application

1. Apply migration `005_underwriting.sql` through the [pilot setup](Pilot-backend.md). The owner supplies [five documents](Pilot-verification.md#walk-through-a-review), including a financial statement for this application.
2. As the assigned lender, start review and verify the documents. Open **Credit assessment** and use **View document** to check every statement page. Even if another reviewer verified it, you must open the statement yourself.
3. Enter six consecutive complete months, oldest first. End with the last complete UTC month or the month before it. Enter the proposed 90-day flat charge (1% to 12%) and select **Calculate affordability**.
4. Compare the repayment schedule with the stress tests and check the risk flags. Explain your judgement in **Underwriting rationale**, confirm the figures and select **Save assessment**. Use **Revise assessment** to correct an input and recalculate.
5. Select **Back to application** and **Record decision**. Only the reviewer who saved a current eligible assessment can use it to approve. A high-risk assessment can be saved for the record. Declining still requires a reason visible to the owner.

Each monthly row uses **whole naira**, from zero to ₦1 billion per column.

| Column, in order | What to enter |
| --- | --- |
| Gross credits | All credits received |
| Excluded credits | Transfers, duplicates, reversals and loan proceeds. Count each credit once. The total cannot exceed gross credits |
| Operating expenses | Trading costs excluding debt payments |
| Existing loan payments | Debt service shown on the statement. Valo adds earlier pilot commitments separately |

## How to read the result

Policy `cash-flow-v1` uses median monthly sales after exclusions. It tests sales falls of 0%, 10% and 20%, subtracting median operating expenses and the highest existing loan payment in every scenario. The ceiling is two-thirds of the remaining cash, rounded down to a kobo with a floor of zero.

The gap is the ceiling less the largest proposed instalment and the sum of peak instalments on other committed applications for this SME. Under the [funding workflow](Pilot-funding.md), rejection, cancellation and expiry release the reservation. After disbursement, [loan servicing](Pilot-servicing.md) reserves only the largest remaining unpaid instalment. Confirmed payments reduce the scheduled balance, full repayment frees the reservation and approved reversals restore the relevant amount. Refresh an open assessment after a change. Earlier approvals without pricing use a conservative 12% charge estimate.

| Risk | Interpretation |
| --- | --- |
| High | A negative gap at 10% blocks approval |
| Watch | The 10% test passes. Either the 20% test fails or a historical month had insufficient cash after expenses and debt to cover combined payments |
| Lower | Both tests pass and all six months cover combined payments |

### Worked example

For six identical rows of `[5250000, 100000, 3000000, 200000]`, adjusted monthly sales are ₦5,150,000. A ₦2,000,000 application at 9% costs ₦2,180,000 in total, payable on days 30, 60 and 90. The peak payment is ₦726,666.67.

With no earlier approvals, the 10% ceiling is ₦956,666.66, leaving ₦229,999.99. At 20% the payment exceeds the ceiling by ₦113,333.34. This is **Watch risk**. The lender should explain how the business could manage that shortfall.

## API

Use [pilot authentication](Pilot-backend.md#api-contract) and paths relative to `/v1/smes/{smeId}/loans/{loanId}`. Only the assigned reviewer who wrote an assessment can read its inputs, results and rationale through the pilot. The uploaded statement follows the business document access rules.

| Request | Contract |
| --- | --- |
| `GET /underwriting` | Returns the reviewer's `current` assessment, up to ten recent revisions in `history`, allowed `periods`, `committedKobo`, `ready`, `stale` and `legacy` |
| `PUT /underwriting/preview` | For an application in review, send `version`, the verified checklist's `approvalRef`, `lastMonth` from `periods` in YYYY-MM format, six `rows` as above and `rateBps` from 100 to 1200. A 9% charge is 900. Returns `result`, `policy`, `committedKobo` and `previewRef` |
| `PUT /underwriting` | Repeat the preview inputs with `previewRef`, `previous` set to the current assessment ID or null initially, a nonblank `rationale` of up to 1,000 characters and `confirmed: true`. Returns the saved assessment |
| `POST /transitions` | For approval send `status` set to `approved`, current `version`, `approvalRef` and saved `assessmentId`. Include a UUID `Idempotency-Key` |

The server derives the principal and commitments and recalculates the result. PostgreSQL independently checks the 10% test and links the approval to the assessment and document revisions. A change in version, evidence, period eligibility, policy or commitments can invalidate the assessment. After a 409, reload, recheck the evidence and recalculate. Approvals recorded before migration 005 retain their original history.
