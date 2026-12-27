# Privileged access and emergency containment

The [PostgreSQL workspace](Pilot-backend.md) uses a restricted service login. Account administration stays in a private operator environment. Keep the operator’s `MIGRATION_DATABASE_URL` out of the API and browser. Run commands from the reviewed release matching the database. The CLI checks the migration history before executing any command. Apply migration 009 and restart the updated server together. Sign-ins started with earlier code may need to start again.

Use a dedicated database login per authorised operator, MFA for the operator environment and a separate approval record for privilege changes. When operators share a login, the event history identifies only the shared principal. Correlate with independent privileged access logs. Keep PostgreSQL statement parameters, job output, terminal transcripts and shell tracing away from identity data and credentials.

## Change access

Use the exact `OIDC_ISSUER` from the [pilot identity configuration](Pilot-backend.md#configure-sign-in). Verify the intended account, SME UUID, permitted actions, end date and independent approver against the ticket. Set the optional `PILOT_CHANGE_REF` to that ticket identifier. It accepts 2–10 uppercase ASCII letters, a dash and a positive integer up to 12 digits.

The operator CLI accepts `--subject-stdin` in place of a positional subject on every account command. Feed a single opaque subject ID from a trusted protected source, never a token, email address or customer name. Avoid passing subjects on the command line, where they can appear in process listings. These examples assume a private file named by `SUBJECT_FILE`. Use the individual commands applicable to the ticket.

```sh
export PILOT_CHANGE_REF=CHG-215
node backend/admin.mjs provision --subject-stdin reviewer < "$SUBJECT_FILE"
node backend/admin.mjs grant --subject-stdin "$SME_ID" < "$SUBJECT_FILE"
```

Ordinary reviewer assignment gives access to that business’s documents and loans, including future submissions. Add only separately approved responsibilities. Review the [supplier release](Pilot-funding.md), [reconciliation](Pilot-servicing.md) and [pilot administration](Pilot-operations.md) controls with the lender. Check that a second authorised person can handle independent actions.

| Responsibility | Grant | Remove |
| --- | --- | --- |
| Business reviewer | `grant` | `revoke` |
| Independent release | `grant-release` | `revoke-release` |
| Reconciliation | `grant-reconcile` | `revoke-reconcile` |
| Business limits and case handover | `grant-admin` | `revoke-admin` |

Each command in the table takes `--subject-stdin "$SME_ID" < "$SUBJECT_FILE"`. Removing a business assignment also revokes its three additional grants. Reviewers lose access on their next request. Review active accounts and assignments against the approved roster before each pilot session and remove grants when the approved period ends. The CLI does not schedule expiry.

## Inspect changes

```sh
node backend/admin.mjs audit
node backend/admin.mjs audit "$OLDEST_RETURNED_EVENT_ID"
```

The command prints up to 100 JSON entries, newest event ID first. Use the final ID from one page as the exclusive upper bound for the next. Protect the output as sensitive operating data. Events record the database login, timestamp, action, account and business UUIDs where applicable, and optional reference. Automatic owner membership includes the application actor ID. Session revocations include the number of removed browser records.

Database triggers capture committed account and assignment changes from migration 009 onward, including cascading removals. The history starts at upgrade time. It does not reconstruct old changes or capture failed attempts. The API cannot read or edit this table or invoke the emergency function. The database owner can alter the installation. Forward privileged access evidence and database audit logs to independently controlled, append-only storage and alert on unexpected changes. Reconcile a baseline roster separately, including when restoring an older backup.

## Respond to suspected compromise

1. Identify the affected accounts and systems, preserve timestamps and protected evidence, and notify the incident lead. If the scope is uncertain, restrict traffic at the gateway before changing access. Requests already authorised may finish.
2. For a compromised account, block it at the identity provider, terminate its provider sessions and **disable the local account**. This also revokes the account’s Valo browser sessions. Subsequent requests, including those carrying an otherwise valid bearer token, cannot use that account. There is no routine CLI command to re-enable it.

   ```sh
   export PILOT_CHANGE_REF=INC-42
   node backend/admin.mjs disable --subject-stdin < "$SUBJECT_FILE"
   ```

3. To end browser access without disabling the local account, choose one of the two actions below. The targeted command invalidates sessions for the configured issuer and subject. Pending attempts carry no verified account yet. A callback for the affected account that began before revocation is rejected, including during the provider exchange. The global command clears **every** session and pending attempt in the database across issuers.

   ```sh
   node backend/admin.mjs revoke-sessions --subject-stdin < "$SUBJECT_FILE"
   node backend/admin.mjs revoke-all-sessions --confirm
   ```

4. Browser revocation alone allows a fresh login. It leaves provider sessions and bearer tokens intact. For a provider or signing-key incident, maintain the gateway restriction until credentials have been rotated, issuer trust has been verified, cached keys have been refreshed and untrusted tokens can no longer be accepted. Check for changes to lender grants, limits, disbursements and reconciliation while the incident was open.
5. Verify the matching audit entries and that prior browser sessions fail. Check disabled accounts cannot use bearer access. Reconcile the current roster with the incident lead and obtain clearance before restoring traffic. After a database recovery, review changes since the backup and reapply any missing disables or revocations before opening access.
