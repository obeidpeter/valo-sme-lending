# Deploy the PostgreSQL pilot on Linux

This is a single-host reference deployment for a **private, fictional-data rehearsal**. It uses systemd, a dedicated nginx TLS entry point and a separate PostgreSQL 17 primary. A host outage interrupts service. Keep ingress restricted to the pilot network during testing. Record the [open decisions](Decision-register.md), obtain the required approvals, verify provider and infrastructure settings and rehearse recovery before considering a live rollout.

## Prepare the release

Use a clean, reviewed commit on a Linux builder matching the destination CPU, libc, Node.js 24 patch and npm version. The native image library depends on the target platform. Install npm dependencies for tests as described in [Pilot setup](Pilot-backend.md). The deployment check additionally needs nginx with TLS, systemd-analyze, Bash, GNU tar, gzip, curl and OpenSSL.

```sh
npm ci
npm run audit:runtime
npm run lint
npm test
bash deploy/check.sh
bash deploy/stage.sh "$PWD/valo-release.tar.gz"
```

Run the PostgreSQL and browser checks on disposable infrastructure too. The deployment check stages the hosted application, verifies unit syntax and runs an actual TLS reverse proxy with a temporary certificate. It checks login boundaries, origin and host validation, throttling, upload limits and callback log privacy. It uses a local readiness stub. Only the destination preflight checks the deployed credentials and database. Minimal development containers without a system manager perform a partial user-mode unit syntax check. Verify complete system units on the host.

The runtime dependency audit checks the production lockfile against npm advisories. Review findings with the security owner. High or critical findings and an unavailable registry fail the check. Review operating system, PDF tooling and development dependencies separately.

The builder uses the lockfile with production dependencies, disables install scripts, imports the staged server, loads the hosted assets and normalises archive order, owner and timestamps. It excludes operator commands, demo servers, environments and test fixtures. Keep the deployment scripts, service unit and gateway template from the same reviewed commit. Record that commit, exact tool versions, CI run, release SHA-256, database migration head and previous known-good release in a restricted change record. Transfer the archive over an authenticated channel. Obtain the expected digest independently from the trusted build record and verify the provenance of the scripts before any privileged command.

## Prepare the host

Use a patched, dedicated Linux host with systemd 255 or later, nginx 1.24 or later, Bash, GNU coreutils and tar, gzip, curl, util-linux, poppler-utils, installed fonts and Node.js 24 at `/usr/bin/node`. The API host needs no npm, compiler or development server. Check backup tool requirements separately in the [recovery guide](Pilot-recovery.md).

1. Restrict administrative access and log review. Encrypt disks and restrict outbound traffic to PostgreSQL, the identity provider, DNS, time and authorised infrastructure services. Allow inbound HTTPS only from approved pilot clients. Bind the app and probes to loopback. Keep ports 8766, 8767 and the database port private. Do not colocate untrusted services or give untrusted users local shell access.
2. Provision the database and identity provider using the [pilot backend guide](Pilot-backend.md). Use a dedicated NOINHERIT login with only the `valo_api` role. Configure an exact HTTPS origin such as `https://pilot.example.test` and a matching `/auth/callback` redirect. Require MFA for reviewers. Test account removal and session revocation with test identities.
3. Create root-only configuration directories. Run the following from the reviewed release tooling on first install. Keep existing environment settings during upgrades.

```sh
sudo install -d -m 0700 /etc/valo/api /etc/valo/tls
sudo install -m 0600 deploy/runtime.env.example /etc/valo/api/runtime.env
sudoedit /etc/valo/api/runtime.env
sudo install -m 0644 deploy/valo-pilot.service /etc/systemd/system/valo-pilot.service
sudo systemd-analyze verify /etc/systemd/system/valo-pilot.service
sudo systemctl daemon-reload
```

Use only the documented non-secret keys in `runtime.env`. Values in an environment file can override service environment defaults. Keep this file under the same change control as the unit. Use a secret manager to materialise the following files as root-owned regular files with mode 0600 and parent directories inaccessible to service accounts.

| File | Contents |
| --- | --- |
| `/etc/valo/api/database-url` | Single-line runtime connection URL with explicit login, host and database. Use `sslmode=verify-full` with a trusted CA for remote PostgreSQL. |
| `/etc/valo/api/oidc-client-secret` | Single-line secret for the confidential browser client |
| `/etc/valo/tls/fullchain.pem` | Trusted TLS certificate chain for the pilot hostname |
| `/etc/valo/tls/privkey.pem` | Corresponding private key for the nginx master |

Keep operator, migration, backup and recovery credentials out of the API environment. systemd loads only the two API credentials into the service's private credential directory. On rotation, replace files atomically, restart the appropriate unit and verify the new credentials before withdrawing the old ones. Monitor certificate expiry and test nginx reload after renewal.

4. Replace every `pilot.example.test` in `deploy/nginx.conf` with the actual lowercase pilot DNS name. Install the rendered file in the dedicated nginx `http` context, typically `/etc/nginx/conf.d/valo.conf`. Disable unrelated virtual hosts and any public HTTP listeners. This template assumes clients connect directly, with no intermediary replacing their source address. Validate shared-office address traffic against the configured limits before enrolling users.

```sh
sudo nginx -t
sudo systemctl enable --now nginx
sudo systemctl reload nginx
```

The proxy uses TLS 1.2 or 1.3, HSTS for one year and a five MiB body ceiling. It streams uploads, disables proxy caching and avoids automatic retries. The application serves precompressed Brotli and gzip variants for large static text files. Static assets use private cache revalidation with a distinct ETag for each encoding. The HTML shell, login, API, document and query responses use `no-store`. Keep upstream compression off for private responses. Both nginx access and request error logs are suppressed for these virtual hosts because standard formats can capture OAuth callback codes. Use the application's structured telemetry, host metrics and an independent HTTPS monitor. Check upstream gateways for request logging, temporary files and body capture too. The app's separate readiness, liveness and metrics listener stays on the host.

## Controlled rollout

Keep external ingress closed. Stop writes and drain the old API before an incompatible schema change. Pause scheduled jobs while switching schema versions. Verify a recent encrypted backup and an independent recovery point, and confirm the [restore procedure](Pilot-recovery.md) before migration.

In a separate trusted migration environment check out the reviewed commit, install its dependencies and supply only the migration credential from the secret manager. Run `npm run backend:migrate` and verify the resulting head and digest. The operator uses the migration owner. The app does not run migrations or have schema ownership.

On the host, set `TRUSTED_SHA256` to the reviewed release digest. Use the root-owned deployment scripts and the actual hostname.

```sh
sudo bash deploy/activate.sh /srv/releases/valo-release.tar.gz "$TRUSTED_SHA256" pilot.example.test
sudo systemctl enable valo-pilot.service
sudo systemctl status valo-pilot.service
bash deploy/smoke.sh pilot.example.test
```

Activation serialises installs, checks a private copy of the archive, validates nginx configuration, unpacks a fresh release under `/opt/valo/releases` and switches `/opt/valo/current` atomically. The service runs `node backend/server.mjs --check` before starting. This checks the hardened configuration, runtime DB role, migration history and PostgreSQL safety properties. The activation script waits for readiness, checks TLS with normal certificate validation on the local edge, loads assets and verifies the sign-in boundary and private probe routes. A failed start or smoke check stops the unit. Investigate through restricted journal access. Only enable startup after a successful first install.

Before admitting pilot clients, verify external DNS and TLS from the intended network, exercise a fictional SME sign-in and MFA lender review, check alerts reach the on-call team and confirm a fresh backup and isolated restore. Test graceful shutdown, monitor resource use and tune the sample memory and process limits under realistic upload and reporting concurrency. Keep approval and rollback evidence with the release record.

## Rollback

Close ingress and stop the API. Record failure time, deployed digest and request IDs. Preserve database evidence and any post-release writes. Compare migration histories with the previous release.

- For an unchanged schema, restore any compatible configuration and unit changes, reload systemd and nginx, then rerun `activate.sh` with the trusted prior artifact and its original digest.
- For a changed schema, prefer a reviewed forward fix. If recovery is required, restore to an isolated database, validate loan and payment histories and reconcile any intervening events with the lender. Fence the former primary and obtain cutover approval before switching credentials to the recovered database. Deploy the matching release. Never edit migration digests to bypass preflight.

Repeat the smoke, sign-in, access, backup and monitoring checks before reopening ingress. Record the outage duration, recovery point, affected transactions and follow-up actions.
