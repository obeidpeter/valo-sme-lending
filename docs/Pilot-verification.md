# Business verification and document review

**Fictional data only.** Never upload real IDs, invoices or customer records. “Verified” means an assigned reviewer accepted that revision by inspection. This manual know-your-customer (KYC) exercise includes no external registry, identity, sanctions or fraud checks. Decisions stay in the pilot and release no funds.

Follow the [pilot setup guide](Pilot-backend.md) to install the Linux tools, apply migrations through `005_underwriting.sql`, invite both accounts and assign the lender to the business.

## Walk through a review

1. **Owner** — Open **Business verification** from the business picker. Enter the registered business and representative details, confirm consent and select **Save verification details**. Use **Upload document** for each business record.
2. **Owner** — Open the loan and select **Application documents**. Upload the invoice and a sample financial statement for this application. The statement must show six complete consecutive months ending last month or the month before, measured in UTC.
3. **Lender** — Open **Application documents** and select **View document**. Read every page and compare it with the declarations and the application. Choose a **Document decision**, confirm and select **Save review**. A rejection needs a reason the owner can act on.
4. **Owner** — For a rejected file, select **Replace document** and send a corrected scan. The lender reviews that revision again.
5. **Lender** — Select **Back to application**. Start review if needed. After verifying all five current documents, complete the [credit assessment](Pilot-underwriting.md) before approving. Decline and withdrawal remain available under the [loan rules](Pilot-backend.md#api-contract).

| Evidence | Compare against | Applies to |
| --- | --- | --- |
| Registration certificate | Registered name and registration number | Business |
| Representative ID | Representative name and ID type | Business |
| Recent bill or statement | Business name and address | Business |
| Supplier invoice | Buyer, purpose, goods and amount requested | One application |
| Financial statement | Business, reporting period, gross and excluded credits, expenses and debt payments | One application |

Changing the business details requires three new business uploads. Replacing one document resets its review and invalidates the previous assessment. Approvals made under migration 004 retain their original four-document snapshot. Earlier approvals have `legacy: true` on the checklist and no evidence snapshot.

## API

Use [normal pilot authentication](Pilot-backend.md#api-contract). Paths below are relative to `/v1/smes/{smeId}`. PUT requests return the saved `id` and need no idempotency key.

| Method and path | Action |
| --- | --- |
| `GET /verification` | Read the business profile and three document slots |
| `GET /loans/{loanId}/verification` | Include the invoice, financial statement and current `approvalRef` |
| `PUT /verification` | Owner saves the JSON declaration below |
| `PUT /documents/{kind}` | Owner uploads `registration`, `identity` or `address` |
| `PUT /loans/{loanId}/documents/invoice` | Owner uploads an invoice while the application is open |
| `PUT /loans/{loanId}/documents/statement` | Owner uploads a financial statement while the application is open |
| `GET /documents/{id}/pages/{page}` | Retrieve a private JPEG page, numbered from 1 to `pageCount` |
| `PUT /documents/{id}/review` | Assigned lender submits `{"status":"verified"}` or `{"status":"rejected","reason":"Address is unreadable"}`. Limit the reason to 500 characters |

```json
{
  "previous": null,
  "legalName": "Example Store",
  "registrationNumber": "RC123456",
  "address": "12 Fictional Road, Lagos",
  "representative": "Sample Owner",
  "capacity": "owner",
  "identityType": "passport",
  "consent": true
}
```

Use `previous: null` initially and the latest `profile.id` for edits. Limit the name and representative to 120 characters each, registration number to 40 and address to 240. Supported capacities are `owner`, `director` and `authorised`. ID types are `passport`, `national_id` and `driving_licence`.

Send raw bytes with `Content-Type` set to `image/jpeg`, `image/png` or `application/pdf`. Set `X-Valo-Previous` to `none` or the document ID being replaced. Send `X-Valo-Profile` with the latest profile ID for business documents only. Limit each file to 5 MiB. Use still images up to 24 megapixels and 10,000 pixels per side, or unencrypted PDFs of up to five pages.

Each revision has one final review. The reviewer verifying a scan must fetch all its pages. The deciding lender must personally open every page of the verified financial statement before calculating affordability. Follow the [underwriting API](Pilot-underwriting.md#api) to save a current assessment. Approval requires its `assessmentId` and the verified checklist's `approvalRef`. PostgreSQL saves the exact document revisions used in the decision.

## Storage and limits

PostgreSQL row policies restrict access by business membership. Valo stores JPEG previews, the original’s SHA-256 digest, revisions, each account’s first request for each page and review decisions. It discards original files and filenames. Page requests cannot prove someone read a document.

Decoder limits and image conversion provide no malware guarantee. Before live use, isolate and patch file processing, add malware screening, quotas, managed encryption and retention controls, and agree independent identity checks, review standards and [data responsibilities](Decision-register.md) with the lender.
