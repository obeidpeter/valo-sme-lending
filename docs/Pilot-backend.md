# PostgreSQL pilot API

This service accepts fictional loan applications and records human review decisions. It runs separately from the browser demo and the SQLite server. The existing screens still use those editions. There is no import of demo accounts, shared cases, credentials, journal entries or simulated payments.

**Use synthetic data only.** An approved file is an unfunded decision. The API cannot price a loan, issue an agreement, transfer money or service a balance. The [pilot decisions](Decision-register.md) still apply.

## Try the integration suite first

Use Node.js 24.2 or newer in the 24 series and a **disposable PostgreSQL 17 cluster**. Run `npm ci` in the repository root. The suite needs no external identity provider. It issues short-lived test tokens with an ephemeral signing key and exercises HTTP, PostgreSQL and the operator CLI.

```sh
# Set TEST_DATABASE_URL to the disposable cluster's administrative connection.
npm run test:backend
```

The test administrator needs database ownership and the ability to create and grant roles. The suite creates a `valo_api` group if missing, applies migrations twice, runs the API under a separate temporary login and leaves fictional records for inspection. Discard the cluster after testing. Never point this command at a shared environment. GitHub Actions starts its own PostgreSQL service for this job.

`npm run lint` and `node --test` include the new service's static checks, token validation and HTTP boundary tests. Run the integration suite separately so a missing test database cannot silently skip it.

## Set up an isolated development database

Create a fresh database owned by a dedicated migration account. On that cluster a database administrator creates a non-login group for the service and a separate login. For example, run the following once as an administrator, and configure the login credential through your database provider.

```sql
CREATE ROLE valo_api NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE ROLE valo_service LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
GRANT valo_api TO valo_service;
```

Allow the migration and service accounts to connect to the new database. The service must be able to switch to `valo_api`. Give neither runtime role ownership of any pilot table or membership of the migration role. Keep the database private. A trusted API process sets the transaction identity. PostgreSQL credentials must never reach the browser.

Use a secret store or separate shell environments. The two URLs refer to the **same** database with different logins. For remote connections use `postgresql://USER:PASSWORD@HOST:5432/DATABASE?sslmode=verify-full` with URL-encoded credentials and a trusted CA. Use `NODE_EXTRA_CA_CERTS` when a private CA is needed. Loopback and Unix sockets also work locally. The only supported connection URL options are `sslmode=verify-full` and an absolute Unix socket directory in `host`.

| Environment variable | Where it belongs | Purpose |
| --- | --- | --- |
| `MIGRATION_DATABASE_URL` | Operator shell only | Schema owner for migrations and account administration |
| `DATABASE_URL` | API process only | Restricted service login |
| `OIDC_ISSUER` | Operator and API | Exact trusted HTTPS issuer, including any trailing slash |
| `OIDC_AUDIENCE` | API | Dedicated resource audience distinct from the issuer |
| `OIDC_JWKS_URL` | API | Trusted HTTPS signing key endpoint published by that issuer |
| `PILOT_PORT` | API | Optional loopback port, default 8766 |

From the operator shell run `npm run backend:migrate`. The runner serialises migrations in a PostgreSQL transaction. It records a digest per file in `pilot.migrations`. Add new numbered SQL files to `backend/migrations/` in order. Changing, reordering or removing an applied migration fails the run. Back up before changes and use a reviewed forward migration for corrections. The API never migrates on startup.

## Authenticate and provision accounts

Use a managed OpenID Connect provider with an OAuth access token for this API. The client obtains tokens from that provider. Valo stores no passwords and exposes no public registration, login shortcut or token issuance endpoint. Before browser integration, configure an appropriate authorisation code flow with PKCE at the provider.

- The issuer must sign RS256 JWT access tokens with `typ=at+jwt`, a single API audience, `sub`, `iat` and `exp`. Maximum token lifetime is 15 minutes. ID tokens are rejected.
- Use stable opaque subject IDs. Each issuer and subject pair maps to one local account. The API ignores role and organisation claims. A reviewer must also have `mfa` in the signed `amr` array. Verify this claim mapping with the provider.
- In the operator shell provision the exact subject IDs of two invented test identities. The provision command does not change the role of an existing identity.

```sh
npm run backend:admin -- provision "$OWNER_SUBJECT" owner
npm run backend:admin -- provision "$REVIEWER_SUBJECT" reviewer
```

In a separate API shell run `npm run backend:start`. The server listens only on `127.0.0.1`. It checks the database role and schema before accepting traffic. Do not expose it directly. A hosted service would also need an HTTPS gateway with rate limits, request timeouts, safe logging and monitored health checks.

## Exercise a loan review

Use the two test identities' **access tokens** in a trusted local client. The examples below assume Bash and `OWNER_TOKEN` and `REVIEWER_TOKEN` supplied by the provider. No customer information belongs in shell history or project files.

```sh
api=http://127.0.0.1:8766/v1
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

In the operator shell, grant access only to that shop. A reviewer assignment includes the shop's current and future loan files. Only assign a reviewer authorised to see the entire SME history.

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

An operator can run `npm run backend:admin -- revoke "$REVIEWER_SUBJECT" "$SME_ID"` to remove access to that shop. To disable the entire account use `npm run backend:admin -- disable "$REVIEWER_SUBJECT"`. Local changes take effect on the next request, including retries. A provider logout alone can leave a signed token usable until expiry. Disable the local account when immediate revocation is needed. There is no public grant or reactivation endpoint.

## API contract

All routes require a bearer token. Send UTF-8 JSON objects of at most 8 KiB with `Content-Type: application/json` and a UUID `Idempotency-Key` on every POST. Send integer values in plain decimal notation. Reject unknown fields and missing consent. Use only fictional names and reasons.

| Route | Result |
| --- | --- |
| `GET /v1/me` | Internal account ID and database role |
| `GET /v1/smes` | Accessible businesses in `smes` |
| `POST /v1/smes` | Owner creates a business and membership. Send `name` up to 120 characters. Returns 201 |
| `GET /v1/smes/{smeId}/loans` | All loan files for that business in `loans` |
| `POST /v1/smes/{smeId}/loans` | Owner submits a new loan file. Returns 201 with status `submitted` and version 1 |
| `GET /v1/smes/{smeId}/loans/{id}` | Loan with ordered status events, timestamps and any decline reason |
| `POST /v1/smes/{smeId}/loans/{id}/transitions` | Supply current `version` and requested `status`. Returns 200 and the next version |

Lists return up to 50 records ordered by UUID. Pass the returned `next` value as `?after=UUID` until it is null. Refresh the list after concurrent inserts.

A submission requires positive `principalKobo` up to JavaScript's largest safe integer, `purpose` up to 240 characters and `consent: true`. The timestamp records the assertion. It does not establish a legal basis or replace signed terms. The technical range is not a credit limit. The API stores multiple independent files, including concurrent applications. No funds can be reserved or released.

| Current status | Actor | Allowed next status |
| --- | --- | --- |
| submitted | Assigned reviewer | in_review |
| submitted or in_review | Owner | withdrawn |
| in_review | Assigned reviewer | approved or declined. Decline requires a borrower-visible `reason` up to 500 characters |

Approved, declined and withdrawn files are terminal. Submit another file for a subsequent order. The database appends an event with the acting account and version in the same transaction as the change and receipt. The API role cannot edit or delete past events. The decision history returned to customers omits internal actor IDs.

Retry the same action with the same key after an uncertain response. Keys are scoped to an account across all businesses. A replay returns the original version even if the file has moved on. Read the file again to get its current state. A changed body or target with the same key returns 409. Two writers acting on one version cannot both succeed.

| HTTP status | Client action |
| --- | --- |
| 400, 413 or 415 | Correct the input, size or media type |
| 401 | Obtain a valid access token |
| 403 | Check provisioning, account state, role and reviewer MFA |
| 404 | Check the route, membership and resource IDs. Hidden records also return 404 |
| 409 | Check the retry key or refresh the file before a new decision |
| 500 or 503 | Check service health and retry the same action with its original key |

## Before a real pilot

Keep this API isolated until the lender, permissions and data responsibilities are agreed. Connect a reviewed provider and customer interface, add versioned consents, verified evidence, co-approval, exposure caps and policy checks. Funding, repayments and reconciliation require separate lender-confirmed events. Test backups, incident response, account administration audits and retention. Complete independent review and record the [eight approvals](Decision-register.md) before using real records.
