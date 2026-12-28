# A20 | Off-site recovery and on-call exercise

Use a private staging service, fictional records and an exercise window agreed with the on-call team. The backup timer runs hourly. It keeps working locally when no destination is configured. A local snapshot, a copy on a second directory or device, and a successful HTTP call to Alertmanager cannot establish independent recovery or human receipt.

This procedure covers the encrypted snapshot fallback. The proposed live objectives of 15 minutes of data loss and two hours to resume service also need managed point-in-time recovery (PITR), a timed cutover and lender approval. The hourly snapshot alone cannot meet the 15-minute objective. Review [recovery](Pilot-recovery.md), [readiness](Pilot-readiness.md) and [open decisions](Decision-register.md).

## 1. Provision the recovery account

Use a separate AWS account in an approved recovery region, with independent administrators and a separate incident channel. The application account must have no administrative control over that account. Confirm the licensed operator's retention and residence requirements first. A COMPLIANCE lock prevents even the administrator from removing a protected version early. AWS storage, request metrics and alarm charges apply.

The optional [CloudFormation template](../ops/recovery/locked-bucket.yml) creates a private, encrypted, versioned S3 bucket, a policy for two existing roles and an out-of-host CloudWatch alarm. Review its change set with the recovery administrator. The bucket and its policy are retained on deletion and replacement. The stack has no credential material, no expiry policy and no default for the number of days. Record the region, owner, prefix and output bucket in the restricted recovery inventory. Keep an independent inventory of version IDs, hashes, key generations and matching releases. Test access from a separate account before depending on it.

| Parameter | Required input |
| --- | --- |
| WriterRole | Exact IAM role ARN for the backup service. No key administration, deletion, retention or policy permissions. |
| ReaderRole | Separate recovery role ARN with version-specific access. Keep its credentials away from the writer. |
| Prefix | Dedicated prefix for this environment, such as `pilot/staging`. Use a separate bucket and roles for production. |
| LockDays | Approved whole days of mandatory retention. Never select a value for a lender without approval. |
| IncidentTopic | Existing private SNS topic ARN in the recovery region. Authorise CloudWatch delivery restricted to this account and alarm. Confirm subscriptions. |

The role owners must also grant their side of cross-account access. Mirror only the allowed actions on the bucket and exact prefix in the template. Configure short sessions and least privilege. The default method uses an EC2 instance role with IMDSv2 or a private credentials file for the default profile of a dedicated short-lived identity. Install AWS CLI v2 with support for conditional PutObject and checksum mode, Python 3.10+ and the [snapshot dependencies](Pilot-recovery.md#configure-snapshots). Keep the executable and its parents outside the writer's control. Do not grant the application service these roles. For non-EC2 deployments use a credential file issued by an approved short-lived credential broker.

The separate CloudWatch signal counts S3 PUT requests for the prefix. It goes into alarm after eight consecutive 15-minute periods with no requests, including missing metrics. A request may fail or be unrelated. Only the application-side pinned read-back tests the stored bytes. Confirm the staffed SNS route by pausing the writer on a disposable rehearsal environment, observing the alarm externally, then restoring writes and observing OK. Add an independent active HTTPS check and certificate-expiry check from the lender's monitoring system. Do not make private probes public.

## 2. Enable automatic locked backups

Keep configuration outside Git. Place a JSON document at `/etc/valo/backup/s3.json`, readable only by its owner. The following values are illustrative. Match every field to the approved account. Set `credentials` to `instance-role` or an absolute private file path available to this service.

```json
{
  "owner": "123456789012",
  "bucket": "example-valo-recovery",
  "region": "eu-west-1",
  "prefix": "pilot/staging",
  "minimumDays": 30,
  "credentials": "instance-role"
}
```

On the reference systemd host, install this drop-in for `valo-backup.service`. For a credentials file, mount a separate credential and point the JSON at its absolute path in the service. Keep `BACKUP_REPLICA_DIRECTORY` unset. Never use two providers for one job. On other platforms set `VALO_S3_CONFIG` to the private absolute JSON path only in the backup process.

```ini
[Service]
LoadCredential=s3.json:/etc/valo/backup/s3.json
Environment=VALO_S3_CONFIG=%d/s3.json
Environment=PATH=/usr/lib/postgresql/17/bin:/usr/local/bin:/usr/bin:/bin
```

Run the [first backup](Pilot-recovery.md#configure-snapshots) manually before enabling the hourly timer. The job completes and syncs its local signed, encrypted bundle first. It checks the bucket owner, region, versioning, four public access blocks and default COMPLIANCE duration before any upload. It writes one create-only object and downloads the exact version. It checks the retained-until time, checksum and length against the original bytes. A lost response can be recovered only if the existing version passes the same verification. A remote failure exits nonzero and preserves the previous replica metrics and the local bundle. Investigate the failure immediately, even before the two-hour alert threshold.

Each object is an uncompressed ZIP of exactly three encrypted or signed files. The pilot limit is a 4 GiB encrypted database dump, plus a manifest of at most 1 MiB and its 64-byte signature. Size temporary space for both the packaged version and full read-back, plus the local backup and a safe operating margin. Nothing automatically deletes old copies. The writer stores a private receipt under `BACKUP_DIRECTORY/receipts`. Save it in the separate restricted inventory. A receipt contains the bundle ID, version, SHA-256 and retention deadline. Keep decryption identities offline in independent dual custody. Drill lost-key recovery. Never store decryption material with these objects.

The exporter reads `valo-replica.prom` only after successful read-back. It contains the original snapshot time for both `valo_replica_last_success_timestamp_seconds` and `valo_immutable_replica_last_success_timestamp_seconds`. Backfilling an older copy must never advance either clock. A different storage provider needs independently verified equivalent evidence. A manual export or mounted directory alone does not provide the immutable-version metric.

## 3. Retrieve and restore

On an isolated second host, disable outbound loan integrations. Recreate the cluster and restricted roles from the [restore instructions](Pilot-recovery.md#restore-or-rehearse). Use the exact reviewed release. Mount a reader-only configuration, the offline identity, trusted public verification key and a private maintenance connection. Copy the version ID and digest from the independent change record. All directory paths below are absolute. The retrieval directory must be owned by the recovery operator and mode 0700. Each restore needs a new database name.

```sh
cd /opt/valo/current
umask 077
export VALO_S3_CONFIG=/run/valo-recovery/reader.json
export RESTORE_DATABASE_URL_FILE=/run/valo-recovery/maintenance-url
export RESTORE_IDENTITY_FILE=/run/valo-recovery/identity
export RESTORE_VERIFY_KEY_FILE=/run/valo-recovery/verify-key
export DR_METRICS_DIRECTORY=/var/lib/valo-dr-status
python3 -IB ops/recovery/offsite.py get "$BUNDLE" "$VERSION_ID" "$SHA256" "$RETRIEVAL"
node ops/recovery/recovery.mjs restore "$RETRIEVAL/$BUNDLE" "$NEW_DATABASE"
```

The transport refuses unversioned or expired objects, unsafe paths, extra entries, unsupported encodings, changed bytes and existing directories. A retrieved archive still needs the database restore command. That command verifies the manifest signature, encrypted dump digest, exact migration history, inventory, role permissions and absence of browser sessions. New signed manifests also bind the bundle name. Existing signed archives remain recoverable.

Reconcile outstanding principal, charges, postings and arrears by loan against independent evidence. Open all authorised test roles through a fresh, disconnected runtime. Exercise sign-out and report export. Confirm external settlement is disabled. Record elapsed time from declaring the exercise through validation and the cutover decision. Do not repoint the original service or enable two writers. For actual incident handling use the [cutover checklist](Pilot-recovery.md#incident-and-cutover-checklist).

For a separately approved manual transfer, the transport can also package and import the same three files without AWS. Save the digest separately and preserve the exact ZIP filename. Keep the parent directories private. These commands do not advance replica evidence.

```sh
python3 -IB ops/recovery/offsite.py pack "$ARCHIVES/$BUNDLE" "$OUTBOX/$BUNDLE.zip"
python3 -IB ops/recovery/offsite.py unpack "$INBOX/$BUNDLE.zip" "$SHA256" "$RETRIEVAL"
```

## 4. Exercise the on-call route

Install the [dedicated Alertmanager configuration](../ops/monitoring/alertmanager.yml) on a private Alertmanager 0.28.1 host after approving its integration. Use an independent PagerDuty service with a primary, escalation and backup responder. Provide a private Events API v2 routing key file at the path in the configuration. Keep any existing unrelated monitoring on its own instance. Restrict access to the Alertmanager API. Use the supplied routes and preserve both firing and resolved notifications. Only the fixed service, severity, rule name and counts should leave the host. Free-form annotations and other labels are excluded. Loading a new external route may page for already active incidents.

Validate the active service and roster before running the following approved exercise. Use a fresh record path in a private folder. The start command submits one uniquely named synthetic alert. A successful submission only means Alertmanager accepted the request. Confirm delivery in PagerDuty and obtain an actual human acknowledgement before resolving it. The synthetic event expires automatically after 15 minutes. An automatic expiry is insufficient if the responder did not acknowledge the page.

```sh
amtool check-config ops/monitoring/alertmanager.yml
node ops/monitoring/exercise.mjs start --send-oncall "$RECORD"
# Complete the human acknowledgement before the second command.
node ops/monitoring/exercise.mjs resolve --send-oncall "$RECORD"
```

Record the alert name, incident reference, responder reference and UTC timestamps for receipt, acknowledgement, resolution and confirmation of the recovery notification. If the response is lost, check the saved ID and active incident before starting another exercise. A missed page requires escalation through a separate channel. A loopback-only rehearsal uses `--local` twice with the private staging receiver. It never qualifies as on-call evidence.

## 5. Verify the two independent records

A trusted recovery reviewer and a separate on-call reviewer retain the original evidence in a protected change system. Each signs one UTF-8 JSON record with its own offline Ed25519 key after checking the provider evidence. Use key pairs distinct from the backup signing key. Only pin their public keys at the monitoring host. A signature records an accountable review. It cannot replace independent inspection of the event, object version or failure domains.

Use the following fields. Absolute timestamps use UTC with milliseconds, for example `2026-01-02T03:04:05.000Z`. Keep names, contact details, screenshots, case data and URLs out of the records. Use short internal reference codes for sites, the responder and the ticket.

| Applies to | Required fields |
| --- | --- |
| Both records | `schema` = 1, `environment`, `kind`, `reference`, `startedAt`, `completedAt`. Completion must be within 35 days and never in the future. |
| `kind` = `recovery` | Different `sourceSite` and `recoverySite`, `snapshotAt`, `retrievedAt`, `retainedUntil`, `objectVersion`, `archiveSha256`. Set `signatureVerified`, `separateFailureDomain`, `ledgerMatched`, `runtimeChecked` and `sessionsExcluded` to true only after direct verification. Record the entire drill within the proposed two-hour objective. |
| `kind` = `oncall` | `channel` = `pagerduty`, `exercise` = original ValoPilotExercise name, `responderRef`, `deliveredAt`, `acknowledgedAt`, `resolvedAt`, `receivedResolution` = true. The reviewer must confirm receipt of the recovery notification by completion. |

Sign the exact record bytes offline. Transfer only the record and detached signature to the restricted importer. For each type run the corresponding verification with the independently pinned public key. Provide `DR_METRICS_DIRECTORY` as a private, operator-owned textfile directory the exporter can read. The importer refuses ambiguous inputs, invalid signatures, inappropriate environments and older or replayed records. It emits one numeric timestamp per verified record. It has no access to private signing keys.

```sh
# Offline reviewer only
openssl pkeyutl -sign -rawin -inkey "$REVIEW_KEY" -in "$RECORD" -out "$SIGNATURE"
# Monitoring host only
export VALO_ENVIRONMENT=staging
export DR_REVIEW_KEY_FILE=/etc/valo/review/recovery.pub
export ONCALL_REVIEW_KEY_FILE=/etc/valo/review/oncall.pub
node ops/monitoring/evidence.mjs recovery "$RESTORE_RECORD" "$RESTORE_SIGNATURE"
node ops/monitoring/evidence.mjs oncall "$PAGE_RECORD" "$PAGE_SIGNATURE"
node ops/readiness.mjs
```

Allow at least two successful scrapes and rule evaluations before recording the final result. A20 stays blocked if a critical fact is missing, stale or contradictory. Never create timestamps by hand or repurpose a synthetic test receipt. Confirm the single-host backup and recovery metrics separately from the independent records. Keep the printed decision and underlying evidence private. Readiness always leaves live lending unauthorised.
