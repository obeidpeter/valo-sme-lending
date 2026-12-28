# PostgreSQL backup and disaster recovery

Run the drills with fictional records. Obtain lender, security and data-protection approval for recovery targets, hosting jurisdiction, data retention and key custody before any real pilot. The [decision register](Decision-register.md) remains open.

## Establish two recovery paths

| Path | Proposed objective | Evidence needed before use |
| --- | --- | --- |
| Managed point-in-time recovery (PITR) | Lose at most 15 minutes of writes and return to service within 2 hours | Continuous PostgreSQL log archival, an independent recovery location, tested restore to a chosen timestamp, and measured time through reconciliation and cutover |
| Encrypted logical snapshot | Hourly fallback for a small pilot. Investigate after two hours without a usable copy | Signed bundle retrieved from independent immutable storage, recovered in an isolated cluster with matching data, fresh sessions and working permissions |

The supplied timer covers the second path, with optional replication to a [locked S3 bucket](Pilot-A20.md) or mounted destination. Provision PITR with the database provider, protect it from deletion by application and backup accounts, and alarm on archival lag. A snapshot cannot recover transactions committed after its snapshot time. If the gap exceeds the approved loss tolerance, stay offline and reconcile manually. Monitor both paths independently.

## Configure snapshots

Use a dedicated Linux host or service account with Node 24, PostgreSQL 17 client tools, age and the exact reviewed release under `/opt/valo/current`. Only the `pilot` schema is included. It contains the business records, document bytes, agreements, monetary events, idempotency receipts and access history. The dump preserves the session table definition and excludes its rows, including pending authorisations. Preserve release artefacts, configuration, database role definitions, identity-provider settings, recovery keys, trusted certificates and independent settlement records separately.

1. On an isolated PostgreSQL 17 cluster, have a DBA create a dedicated backup login limited to this database by network and database access policies. Set its password through a secret manager. The login needs to read across row policies. PostgreSQL's `BYPASSRLS` attribute spans databases, so never grant it to the API login or a shared operator. If the provider prohibits this role, use a supported privileged export channel and test it independently. Do not accept a filtered snapshot.
2. Recheck the grants after each migration. Table-level `MAINTAIN` on the session table lets PostgreSQL 17 take its dump lock without granting any session reads. The service has no membership in application roles.

```sql
CREATE ROLE valo_backup LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION BYPASSRLS;
BEGIN;
GRANT USAGE ON SCHEMA pilot TO valo_backup;
GRANT SELECT ON ALL TABLES IN SCHEMA pilot TO valo_backup;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA pilot TO valo_backup;
REVOKE ALL ON pilot.browser_sessions FROM valo_backup;
GRANT MAINTAIN ON pilot.browser_sessions TO valo_backup;
COMMIT;
```

3. In a new private directory on a trusted recovery workstation, generate the age decryption identity and the independent Ed25519 signing pair. Keep the identity offline under dual control. Pin the public verification key independently of the backup host and archive. Keep the identity and verification key for each generation until every associated backup has expired. Test a fresh backup and restore on rotation.

```sh
umask 077
age-keygen -o identity
age-keygen -y identity > recipient
openssl genpkey -algorithm ED25519 -out signing-key
openssl pkey -in signing-key -pubout -out verify-key
```

4. Create a non-login Linux account and group named `valo-backup`. Put only `recipient`, `signing-key` and a file named `database-url` under `/etc/valo/backup`, owned by root, directory mode 0700 and files 0600. The last file contains the backup login's PostgreSQL URL. Use an explicit user, host, port and database, percent-encode credentials and require `sslmode=verify-full` for remote connections. For a private CA supply a trusted PEM path via `NODE_EXTRA_CA_CERTS` to Node and its child libpq tools. Never store these files in the checkout or release.
5. Provision durable encrypted storage for `/var/lib/valo-backup` owned by `valo-backup` with mode 0750. Configure an independent replication job to copy every completed `archives/valo-*` directory to versioned, immutable off-site storage in an approved region, preserving all three files together. Use write-only upload credentials where possible, separate recovery access and a second alert for missing remote copies. See the [locked bucket, mounted replica and native replication options](#replicate-outside-the-host). The timer defaults to a local snapshot until the destination is configured. Reserve enough space for peak hourly volume plus a full in-progress dump. Enable automatic storage lifecycle rules only after agreeing retention and legal holds. For a rehearsal, a possible policy is 48 hourly copies plus 30 daily copies. Never expire the last verified copy. No script deletes old bundles.
6. As the host operator, run a first snapshot, confirm replication, rehearse a restore and enable the schedule. Install updated units after release changes. Take a pre-migration backup with the old release and a new one with the new release.

```sh
cd /opt/valo/current
install -m 0644 ops/recovery/valo-backup.service ops/recovery/valo-backup.timer /etc/systemd/system/
systemctl daemon-reload
systemctl start valo-backup.service
systemctl status valo-backup.service
# Enable scheduling after verifying the first recovered copy.
systemctl enable --now valo-backup.timer
systemctl list-timers valo-backup.timer
```

The job checks migration names and digests, exports a repeatable-read snapshot, hashes and counts each durable table, then pipes a custom-format dump directly into age. It checks both tools, signs the encrypted manifest containing the ciphertext checksum and publishes a complete bundle by directory rename. The job creates a short-lived private libpq passfile. Use a private memory-backed temporary filesystem where available. A failure returns nonzero. Investigate the reported phase and permissions without logging connection URLs, keys, query parameters or row data. Ignore hidden partial directories. Inspect them after abnormal termination.

Point the node exporter textfile collector at `/var/lib/valo-backup` with read access via the group. `valo-backup.prom` records `valo_backup_last_success_timestamp_seconds` using the source snapshot time. The separate `archives` subdirectory is owner-only. Alert if the metric disappears, the timer fails, space is low or replication falls behind. Full-table verification reads all documents. Measure CPU, storage and transaction impact before increasing volume. The unit has a 45-minute timeout.

## Replicate outside the host

Choose one replication method and verify it with an off-site restore before admitting pilot traffic. Keep storage administration, immutable retention policy and recovery access separate from the writer. An hourly local backup by itself cannot survive loss of the host.

**Locked S3 bucket.** The [A20 runbook](Pilot-A20.md) covers the cross-account bucket template, conditional upload, immutable retention, private receipt, version-pinned recovery and signed independent exercise evidence. This path records replica and retention timestamps together after verifying the full stored version.

**Mounted replica.** Have the host operator mount authenticated, encrypted remote POSIX storage from a separate failure domain at `/mnt/valodr`. Use a secret manager or root-only credential file for the mount, never inline credentials in a command, URL, unit or repository. Pin the remote identity and verify the mount source and region. Use `nodev,nosuid,noexec` and a dedicated export. Set the unmounted path to root-only and leave it empty. Once mounted, provision `/mnt/valodr/archives` owned by `valo-backup`, mode 0700. Keep its parent protected against renames by the writer. The destination must support private directories, exclusive creation, read-back, file and directory sync and atomic rename. Enforce immutable snapshots or retention lock at the storage layer after publication. Test that the writer cannot remove retained versions.

Add this drop-in at `/etc/systemd/system/valo-backup.service.d/replica.conf` and run `systemctl daemon-reload` before starting the backup. The mount unit name assumes the path above. The host manages the mount and the service needs only POSIX access.

```ini
[Unit]
Wants=mnt-valodr.mount
After=mnt-valodr.mount

[Service]
Environment=BACKUP_REPLICA_DIRECTORY=/mnt/valodr/archives
ReadWritePaths=-/mnt/valodr/archives
```

The optional writable path lets the local snapshot complete even if the mount is missing. The backup process then uses util-linux `mountpoint` to require the destination's parent to be mounted, verifies a different device from local archives, and rejects missing directories, relative paths, symlinks and unsuitable ownership or mode. A mount or device check cannot establish that storage is genuinely off-site. Sites that must refuse the entire job without the mount can also set `AssertPathIsMountPoint=/mnt/valodr` under `[Unit]`. That stricter policy prevents even the local snapshot when the assertion fails.

Every run copies just the encrypted archive, encrypted manifest and signature into a private staging directory. It syncs and re-reads the bytes against their expected hashes before renaming the complete bundle. A replication failure exits nonzero, preserves the completed local bundle and leaves the previous replica metric unchanged. Investigate and backfill missed copies independently. No automatic pruning or catch-up of old bundles occurs. Alert on any failed job and on a missing or stale `valo_replica_last_success_timestamp_seconds` in `/var/lib/valo-backup/valo-replica.prom`. The timestamp reflects the source snapshot. Confirm remote durability and retention separately.

**Native replication.** If the independent storage provider handles immutable replication, leave `BACKUP_REPLICA_DIRECTORY` unset. Replicate only published `valo-*` directories and verify every file at the destination. Export the same replica metric independently from verified destination state or configure an equivalent provider alarm. Never substitute local snapshot freshness. Exercise missing-mount, denied-write and failed-verification scenarios in a rehearsal.

## Restore or rehearse

Use an isolated host and a new PostgreSQL 17 cluster with traffic and outbound payment or messaging integrations blocked. Treat restored data as sensitive. Do not use a running service database as the destination.

1. Retrieve a trusted, complete bundle into a private local directory owned by the recovery operator, without symlinks. Record the expected snapshot time, object version, release and key generation in the incident log. Use the matching release before applying any later migrations. Avoid a known-compromised backup signing key or source. Even a signed database dump can contain executable database code.
2. Recreate referenced roles from the approved inventory. In a new cluster create `valo_api` as a restricted non-login group per [pilot setup](Pilot-backend.md), and `valo_backup` as a disabled non-login placeholder for restored grants. Create a separate non-superuser recovery owner with temporary `CREATEDB` and access to the `postgres` maintenance database. Keep the application login disconnected. Use an empty `template0` and matching encoding and collation.
3. Provide absolute paths to private credentials. The maintenance URL must end in `/postgres` before any TLS query. Choose an unused database name beginning with `valo_restore_` and 1–40 further lowercase letters, numbers or underscores. Here `BUNDLE` identifies the retrieved directory.

```sh
export RESTORE_DATABASE_URL_FILE=/run/valo-recovery/maintenance-url
export RESTORE_IDENTITY_FILE=/run/valo-recovery/identity
export RESTORE_VERIFY_KEY_FILE=/run/valo-recovery/verify-key
# Optional existing textfile directory on the recovery host.
export DR_METRICS_DIRECTORY=/var/lib/valo-dr-status
node ops/recovery/recovery.mjs restore "$BUNDLE" valo_restore_drill_01
```

The verifier checks the signature, decryption, archive digest and release history before creating a database. It disables connections while revoking public access, then restores into that new database in a single transaction. The recovery owner owns the restored objects. The command never drops, cleans or reuses a database. Verification compares row counts and full row hashes, checks row security flags, selected API privileges and empty browser sessions. A failure leaves any newly created database quarantined for review. Use another fresh name on retry. Only `restore_verified` with exit status 0 indicates a completed restore. Check the reported snapshot time against the expected version. The optional `valo-recovery.prom` reports `valo_recovery_last_success_timestamp_seconds` and `valo_recovery_duration_seconds`. Full service recovery also includes retrieval, configuration, validation and cutover.

## Incident and cutover checklist

1. The incident lead closes ingress, stops writes and workers, fences the old primary, preserves evidence and records the last trusted event. Notify the lender, security and privacy leads. Use provider PITR to a safe timestamp where possible, or follow the isolated restore above.
2. The database lead removes temporary role privileges, reapplies reviewed migrations, checks current assignments against independent account and [access records](Pilot-access.md) and removes stale grants. Revoke all sessions, including on physical restores that retain login data. Rotate affected credentials, invalidate provider sessions and account for still-valid bearer tokens.
3. The lender independently reconciles the [loan balances, issued references, receipts and reversals](Pilot-operations.md) through the outage, including events after the recovery point. Investigate missing or duplicated effects before permitting writes. Never automatically resend supplier or borrower payments from an older snapshot.
4. Restore the restricted API login, explicitly grant database `CONNECT`, verify readiness and test sign-in, role isolation, document access and reporting privately. Obtain incident and lender sign-off on loss, reconciliation and recovery time. Switch one writer only, then reopen traffic gradually. If validation fails, close ingress and preserve both copies. Reconcile any post-cutover writes before switching again.
5. Take and restore a new snapshot. Confirm monitoring, scheduled copies and PITR, record timings and follow-up actions, and securely retire drill data under the approved retention policy. Rehearse from off-site at least monthly and after schema, key or infrastructure changes. A CI test on disposable records cannot establish the live recovery objective.

For a local regression check use the [disposable integration database](Pilot-backend.md#try-the-tests-first) with role and database creation rights. After `npm run test:backend`, run `node ops/recovery/drill.mjs` with the same loopback `TEST_DATABASE_URL`. The test generates temporary keys, tests failed publication, verified replica copying, missing or unsafe destinations, tampering, truncated archives and existing targets, restores the populated replica, verifies session exclusion and reconnects under a fresh restricted runtime login. It leaves the restored synthetic database in the disposable cluster.
