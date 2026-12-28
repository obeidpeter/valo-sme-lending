# PostgreSQL pilot workspace and API

Invited owners can submit applications for multiple businesses. Lenders can review assigned businesses and record decisions. The browser workspace and API share PostgreSQL. The offline demo and SQLite server remain independent, with separate accounts and data.

**Use test identities, fictional details and sample documents only.** [Business verification and document review](Pilot-verification.md) records manual checks. [Offers, agreements and supplier payments](Pilot-funding.md) simulate the steps after approval. The pilot has no external identity or registry checks and creates no real contract, transfer or debt. The [eight pilot decisions](Decision-register.md) still apply.

## Try the tests first

Use a current Node.js 24 release and a **disposable PostgreSQL 17 cluster**. In a test shell, leave `DATABASE_URL` unset and export `TEST_DATABASE_URL` with the test administrator’s connection. The tests use temporary signing keys and test identities. No external provider is required.

The Linux pilot server and PDF tests need `/usr/bin/pdfinfo`, `/usr/bin/pdftoppm` and `/usr/bin/prlimit`. On Ubuntu install the packages below, then run the checks from the repository root.

```sh
sudo apt-get update
sudo apt-get install -y poppler-utils util-linux
npm ci
npm run test:backend

# Browser checks also need Python 3.10+ and Chromium.
python3 -m pip install -r requirements-dev.txt
python3 -m playwright install chromium
npm run test:pilot
```

The default browser is Chromium. To run the same journey in all three engines on Linux, use the following commands. Each run provisions new fictional accounts. The checks include keyboard focus, document review, statement downloads, access changes, WCAG rule scans and reflow at six viewport widths.

```sh
python3 -m playwright install --with-deps chromium firefox webkit
PILOT_ENGINES=chromium,firefox,webkit npm run test:pilot
```

The test administrator needs database ownership and permission to create and grant roles. The tests apply migrations, create temporary logins and leave fictional records. Never use a shared database. Discard the cluster after testing.

Run these checks sequentially. The access tests revoke all browser sessions in the disposable database. For a complete restore drill, use a local disposable administrator with database creation rights, PostgreSQL 17 client tools and age. After the backend tests populate the database, run `npm run test:recovery`. See [backup and disaster recovery](Pilot-recovery.md) for details.

`npm run lint` and `node --test` run separately without a database. They include static checks, token verification and provider protocol tests.

## Set up an isolated development database

Create a fresh database owned by a dedicated migration account. On that cluster a database administrator creates a non-login group for the service and a separate login. For example, run the following once as an administrator, and configure the login credential through your database provider.

```sql
CREATE ROLE valo_api NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE ROLE valo_service LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
GRANT valo_api TO valo_service;
```

Allow the migration and service accounts to connect to the new database. The service must be able to switch to `valo_api`. Give neither runtime role ownership of any pilot table or membership of the migration role. Keep the database private. A trusted API process sets the transaction identity. PostgreSQL credentials must never reach the browser.

Export only the settings each process needs. The npm scripts do not load `.env` automatically. Keep credentials in a secret store. The two URLs refer to the **same** database with different logins. For remote connections use `postgresql://USER:PASSWORD@HOST:5432/DATABASE?sslmode=verify-full` with URL-encoded credentials and a trusted CA. Use `NODE_EXTRA_CA_CERTS` for a private CA. Loopback and Unix sockets also work locally. The only supported URL options are `sslmode=verify-full` and an absolute socket directory in `host`.

| Environment variable | Where it belongs | Purpose |
| --- | --- | --- |
| `MIGRATION_DATABASE_URL` | Operator shell only | Schema owner for migrations and account administration |
| `DATABASE_URL` | API process only | Restricted service login |
| `OIDC_ISSUER` | Operator and API | Exact trusted HTTPS issuer, including any trailing slash |
| `OIDC_AUDIENCE` | API | Dedicated resource audience distinct from both issuer and client ID |
| `OIDC_JWKS_URL` | API | Trusted HTTPS signing key endpoint published by that issuer |
| `PILOT_PORT` | API | Optional loopback port, default 8766 |

From the operator shell run `npm run backend:migrate`, including when upgrading an existing pilot. The API never migrates on startup. The runner serialises migrations in a transaction and checks each file against its digest in `pilot.migrations`. Back up before changes. Add numbered SQL files in order instead of editing applied migrations.

For development, run `npm run backend:check` in the API environment to verify the configured role, migration history and dependencies without opening a listener. Migration 009 adds an [operator audit trail and emergency session controls](Pilot-access.md). The runtime login must have NOINHERIT and only the `valo_api` membership. Use [the hardened deployment](Pilot-deployment.md) for a hosted rehearsal. Its systemd credentials replace the inline secrets in the development setup.

## Configure sign-in

Valo relies on a managed OpenID Connect provider. The API accepts RS256 JWT access tokens with `typ=at+jwt`, one API audience, `sub`, `iat` and `exp`. Maximum lifetime is 15 minutes. Verify that lenders receive `mfa` in the signed access token’s `amr` array. Database accounts and memberships determine roles and shop access.

**For the bearer API alone**, leave `PILOT_ORIGIN` unset. **For the browser workspace**, register a confidential web client with the provider. Enable authorisation code flow with PKCE S256, `client_secret_basic` and RS256 ID tokens. The provider must accept the API `audience` parameter and issue ID and access tokens with matching subjects. Register `PILOT_ORIGIN` followed by `/auth/callback` as the exact redirect URL, for example `http://127.0.0.1:8766/auth/callback`.

Set the following in the API shell only when enabling browser access.

| Variable | Value |
| --- | --- |
| `PILOT_ORIGIN` | Exact browser origin without a trailing slash, such as `http://127.0.0.1:8766`. Use HTTPS outside localhost or 127.0.0.1 |
| `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | Confidential client credentials. Keep the secret on the server |
| `OIDC_AUTHORIZATION_URL`, `OIDC_TOKEN_URL` | Provider’s HTTPS authorisation and token endpoints |
| `OIDC_SCOPE` | Optional space-separated scopes including `openid`. Defaults to `openid` |

## Invite an owner and a lender

In the operator shell set `OWNER_SUBJECT` and `REVIEWER_SUBJECT` to the provider’s stable opaque subject IDs for your test identities. The operator uses the same `OIDC_ISSUER` as the API. Provisioning creates the invitation record. It sends no email and cannot change an existing role.

```sh
npm run backend:admin -- provision "$OWNER_SUBJECT" owner
npm run backend:admin -- provision "$REVIEWER_SUBJECT" reviewer
```

In the API shell run `npm run backend:start`. The server listens on `127.0.0.1` and checks its database role and schema. For an HTTPS origin, use a gateway that preserves the configured Host and Origin, limits requests and keeps callback query strings, cookies and authorisation headers out of logs.

### First browser session

1. Open `PILOT_ORIGIN` and select **Sign in** as the owner. Choose a fictional display name and acknowledge the pilot limits. Check the name before saving. The profile is permanent in this interface.
2. Select **Add business** and expand **Business ID** to find the UUID for the coordinator. Select **New application** and enter an amount in naira. Open **Estimate repayments before applying** to explore a sample 90-day flat charge, the total and three instalments. The sample rate stays in the browser. The lender sets the charge after reviewing the file. Describe the inventory, confirm sharing and submit. Expand **Application ID** on the saved record to find the full reference.
3. In the operator shell set `SME_ID` to that UUID. Run `npm run backend:admin -- grant "$REVIEWER_SUBJECT" "$SME_ID"`. This grants the lender access to **the business documents and all current and future applications** for that business.
4. In another browser profile sign in as the lender using MFA. Save a fictional display name and institution. Select **Refresh** if the business was assigned after sign-in.
5. Follow the [document review walkthrough](Pilot-verification.md#walk-through-a-review) with the two profiles. Open the application, select **Start review** and complete the [credit assessment](Pilot-underwriting.md) before approving. The owner can refresh to see the outcome and any decline reason.
6. On an approved file, select **Offer and disbursement**. Follow the [funding walkthrough](Pilot-funding.md) to set up a separate release reviewer, issue the offer, sign and simulate a supplier payment.
7. Open **Loan servicing** to see the schedule. Use [the servicing walkthrough](Pilot-servicing.md) to grant separate reconciliation authority, match sample receipts and confirm the resulting balances.
8. Select **Operations** for the work queue, ageing, performance trends and business exposure. The [lender operations guide](Pilot-operations.md) covers collection cases, financial exports and scoped administrator grants.

Revoke a business assignment with `npm run backend:admin -- revoke "$REVIEWER_SUBJECT" "$SME_ID"`. Disable an account with `npm run backend:admin -- disable "$REVIEWER_SUBJECT"`. Changes apply on the next request, including retries. A visible workspace also rechecks the account and relevant business access when the tab becomes visible, when the browser reconnects and once a minute while idle. Financial exports, agreements and statements check again immediately before output.

### Session safety

The server exchanges the one-time code and keeps tokens out of the interface. A random HttpOnly, SameSite=Lax cookie identifies the session. HTTPS adds Secure and the `__Host-` prefix. PostgreSQL stores the cookie digest and pending login state or verified identity. Pending sign-ins expire after five minutes. Sessions end at access token expiry. Starting another sign-in removes expired records. For scheduled cleanup, the service role can run `SELECT pilot.purge_expired_browser_sessions()`.

The browser warns when fewer than two minutes remain. Unsent edits stay in the tab and disappear on sign-out, expiry or navigation. If a POST response is lost, retry the same details from that form to reuse its request key. Check the saved record before changing the details or opening a second form.

**Sign out** ends the current Valo session. On a shared device, sign out of the provider as well. Provider logout alone may leave Valo sessions and tokens valid until expiry. Disable the account locally for immediate revocation.

## Exercise a loan review with bearer tokens

Use the two test identities' **access tokens** in a trusted local client. The examples below assume Bash and `OWNER_TOKEN` and `REVIEWER_TOKEN` supplied by the provider. No customer information belongs in shell history or project files.

```sh
api=${PILOT_ORIGIN:-http://127.0.0.1:8766}/v1
post_valo() {
  curl --fail-with-body --silent --show-error "$api/$2" \
    -H "Authorization: Bearer $1" -H 'Content-Type: application/json' \
    -H "Idempotency-Key: $3" --data "$4"
}
# Generate a new UUID for each new action. Keep the original for retries.
new_valo_key() { node -p 'crypto.randomUUID()'; }

shop_key=$(new_valo_key)
post_valo "$OWNER_TOKEN" smes "$shop_key" '{"name":"Example stockroom"}'
# Set SME_ID to the returned id.
loan_key=$(new_valo_key)
post_valo "$OWNER_TOKEN" "smes/$SME_ID/loans" "$loan_key" \
  '{"principalKobo":200000000,"purpose":"Restock household goods","consent":true}'
# Set LOAN_ID to the returned id.
```

In the operator shell grant access to that shop.

```sh
npm run backend:admin -- grant "$REVIEWER_SUBJECT" "$SME_ID"
```

Back in the client shell, review the submitted file and retrieve its history.

```sh
loan_path="smes/$SME_ID/loans/$LOAN_ID"
review_key=$(new_valo_key)
post_valo "$REVIEWER_TOKEN" "$loan_path/transitions" "$review_key" \
  '{"status":"in_review","version":1}'
decision_key=$(new_valo_key)
post_valo "$REVIEWER_TOKEN" "$loan_path/transitions" "$decision_key" \
  '{"status":"declined","version":2,"reason":"Invoice missing"}'
curl --fail-with-body --silent --show-error "$api/$loan_path" -H "Authorization: Bearer $OWNER_TOKEN"
```

## API contract

Use a verified bearer access token or the same-origin browser session. For cookie requests, first read `GET /v1/me`. Send its `id` as `X-Valo-Account` on every other API request. Valo checks this expected account against the active session and returns 409 if another tab switched accounts. Browser writes also require the exact origin. Complete the browser profile before accessing businesses. Bearer clients can use the SME endpoints without this step.

Send UTF-8 JSON objects up to 8 KiB with `Content-Type: application/json` and a UUID `Idempotency-Key` on every API POST. Use plain decimal integers and only the specified fields. [Document uploads](Pilot-verification.md#api) use raw file bytes up to 5 MiB. Configure the gateway to accept that size and exclude request bodies from logs.

| Route | Result |
| --- | --- |
| `GET /v1/me` | Account `id`, database `role` and `profile`. Before first setup, `profile` is null |
| `PUT /v1/onboarding` | Save the profile and return the updated account. No idempotency key required |
| `GET /v1/smes` | Accessible businesses in `smes` |
| `POST /v1/smes` | Owner creates a business and membership. Send `name` up to 120 characters. Returns 201 |
| `GET /v1/smes/{smeId}/loans` | Loan files in `loans`, including document counts for open reviews, offer expiry when available and a servicing summary after disbursement |
| `POST /v1/smes/{smeId}/loans` | Owner submits a new loan file. Returns 201 with status `submitted` and version 1 |
| `GET /v1/smes/{smeId}/loans/{id}` | Loan with ordered status events, timestamps and any decline reason |
| `GET` or `PUT /v1/smes/{smeId}/loans/{id}/underwriting` | Assigned lender reads or saves their own assessment. [Preview the calculation](Pilot-underwriting.md#api) before saving |
| `POST /v1/smes/{smeId}/loans/{id}/transitions` | Supply current `version` and requested `status`. Returns 200 and the next version |
| `GET` or `POST /v1/smes/{smeId}/loans/{id}/funding` | Read or advance an approved file through [offer, signature and simulated disbursement](Pilot-funding.md#api). Uses a separate funding version |
| `GET /v1/servicing` | Reviewers see balances, arrears, review counts and follow-up dates across their assigned disbursed loans |
| `GET` or `POST /v1/smes/{smeId}/loans/{id}/servicing` | Read the schedule and payments or [record servicing events](Pilot-servicing.md#api). Uses a separate servicing version |
| `GET /v1/operations` and `GET /v1/reports` | Assigned reviewer dashboard and dated [financial report](Pilot-operations.md#reconcile-the-financial-report) |
| `GET` or `PUT /v1/smes/{smeId}/loans/{id}/collections` | [Collection history and actions](Pilot-operations.md#api) with case and servicing versions |
| `GET` or `PUT /v1/smes/{smeId}/administration` | [Lending controls](Pilot-operations.md#administer-one-business) and history for a granted administrator |

Onboarding requires `displayName` up to 80 characters and `acknowledged: true`. Reviewers also provide `institution` up to 120 characters. Owners omit this field. The saved profile includes `completedAt` and a null institution for owners. Repeating the same details returns the original profile. Changes return 409.

Lists return up to 50 records ordered by UUID. Pass the returned `next` value as `?after=UUID` until it is null. Refresh the list after concurrent inserts.

A submission requires positive `principalKobo` up to JavaScript's largest safe integer, `purpose` up to 240 characters and `consent: true`. The timestamp records the assertion. It does not establish a legal basis or replace signed terms. The technical range is not a credit limit. The API stores multiple independent files, including concurrent applications. No funds can be reserved or released.

| Current status | Actor | Allowed next status |
| --- | --- | --- |
| submitted | Assigned reviewer | in_review |
| submitted or in_review | Owner | withdrawn |
| in_review | Assigned reviewer | approved with the current [verified checklist](Pilot-verification.md#api) `approvalRef` and the reviewer's latest eligible [assessment](Pilot-underwriting.md#api) `assessmentId`, or declined with a borrower-visible `reason` up to 500 characters |

Approval, decline and withdrawal finish the application decision. The list and detail endpoints also expose `fundingStatus` on approved applications and a `servicing` summary after disbursement. The original `status` and decision history remain unchanged. Submit another file for a subsequent order. The database appends an event with the acting account and version in the same transaction as the change and receipt. The API role cannot edit or delete past events. The decision history returned to customers omits internal actor IDs.

Retry the same action with the same key after an uncertain response. Keys are scoped to an account across all businesses. A replay returns the original version even if the file has moved on. Read the file again to get its current state. A changed body or target with the same key returns 409. Two writers acting on one version cannot both succeed.

| HTTP status | Client action |
| --- | --- |
| 400, 413 or 415 | Correct the input, size or media type |
| 401 | Obtain a valid access token |
| 403 | Check provisioning, account state, role and reviewer MFA |
| 404 | Check the route, membership and resource IDs. Hidden records also return 404 |
| 409 | Refresh and check the account, profile, retry key, application version, evidence or assessment before continuing |
| 429 | Allow pending work to complete and respect the retry interval. Use the same key when retrying a POST |
| 500 or 503 | Check service health and retry the same action with its original key |

## Before a real pilot

Work through the [readiness checklist](Pilot-readiness.md) with the lender, including tested independent recovery, restricted deployment and confirmed on-call alert delivery.

Keep the pilot isolated until the lender, permissions and data responsibilities are agreed. Validate the provider configuration and user journey. Add versioned consents, independent identity checks, [document safeguards](Pilot-verification.md#storage-and-limits), co-approval and lender-wide limits. Review the simulated per-business limits, funding, repayment and reconciliation controls with the lender. Test backups, incident response, account administration audits and retention. Complete independent review and record the [eight approvals](Decision-register.md) before using real records.
