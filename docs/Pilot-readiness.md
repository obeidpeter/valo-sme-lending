# Pilot readiness and monitoring

**Current scope is a private rehearsal with fictional data.** Real applications, contracts and payments remain out of scope. The [decision register](Decision-register.md) records unresolved legal, lender, privacy, pricing, funding, loss and operating decisions. A successful deploy, a healthy database and passing tests cannot resolve them.

## Release and acceptance

Keep ingress restricted while testing. Use the same reviewed commit for migrations, operator tools, build and recovery verification. Keep evidence in the lender's restricted change system. Never put credentials, account data or recovery keys in GitHub.

| Step | Owner and evidence to retain | Stop condition |
| --- | --- | --- |
| 1. Review scope | Pilot lead records the named participants, permitted actions, trial dates, lender limits, escalation contacts and decisions. Use test identities and synthetic records. | Unapproved activity, unclear authority or a real customer record |
| 2. Build and verify | Engineering records the reviewed commit, clean CI checks, dependency audit, matched release checksum, backup location and rollback version. Follow [deployment](Pilot-deployment.md). | Unreviewed change, open security finding without disposition or missing recovery point |
| 3. Restrict access | Security verifies HTTPS, certificate renewal, firewall, database TLS, encrypted storage, separate operator credentials, MFA, account isolation and [emergency revocation](Pilot-access.md). Check staff assignments, including independent release and reconciliation. | Exposed metrics, logs containing sensitive material, shared privileged logins or excess access |
| 4. Prove recovery | Database lead runs a [restore drill](Pilot-recovery.md) from an independent copy. Record snapshot age, row and balance checks, actual elapsed time, acceptable data loss and the cutover decision. Test point-in-time recovery separately. | Failed verification, no recoverable off-site copy, unknown key custody or unacceptable loss or downtime |
| 5. Prove alert delivery | On-call engineer exercises a private failure, receives the page, follows this runbook and confirms the recovery notification. Check external availability and certificate expiry from a second failure domain. | Missing telemetry, no staffed receiver or failure to detect a stopped host |
| 6. Exercise lending | Operations runs two separate businesses from sign-in through verification, offer, payment simulation, reversal and [report reconciliation](Pilot-operations.md). Test a refused approval and a lender access change during a session. | Incorrect exposure, posting mismatch, incomplete audit history or cross-business visibility |
| 7. Decide | Record who approved the rehearsal, scope, rollback criteria and time of next review. A live launch requires fresh lender, security, legal and data-protection approval, independent testing and completed decisions. | Any unresolved launch gate |

The release does not include real settlement, lender-grade accounting or external identity and registry verification. Before using real records, agree lawful data handling, retention, complaints, document scanning and isolation, supplier checks, fraud responses, lender-wide concentration limits and reconciliation with the authoritative payment source. Measure load, downtime and failover at the planned concurrency. Validate the owner of each risk and the response time with the lender.

## Runtime checks

Hardened mode requires Linux, a confidential browser client, HTTPS, independent credential files and a dedicated database login. The systemd unit runs `node backend/server.mjs --check` before binding. It validates local configuration, browser assets, PDF tool availability, PostgreSQL connectivity, role isolation, row security, a writable primary and the exact migration names and digests. It performs no schema writes. It cannot test a provider sign-in, an external network route or a bank integration. Test these independently in the approved environment.

The application binds to 127.0.0.1 on port 8766. The following unauthenticated endpoints use a **separate loopback listener** on port 8767 in hardened mode. A development process only enables it when `PILOT_PROBE_PORT` is set. Keep all three endpoints private. Do not publish the port or forward these paths.

| GET path | Meaning |
| --- | --- |
| `/livez` | A responsive process returns 200 even during a database outage. Check readiness before sending work. |
| `/readyz` | 200 after a successful runtime check. Returns 503 while draining, on check failure or after 30 seconds without a fresh success. |
| `/metrics` | Prometheus text format for availability, mode, PostgreSQL connections and waits, in-flight requests, status counters, latency and access denials |

A single database check runs every ten seconds. The API rejects new requests with 503 and a retry interval when unready. Detection has a sampling delay. Keep the gateway closed during planned changes. SIGTERM stops admission, drains in-flight requests and closes the pool, with a 25 second deadline. After an interruption, verify [receipts and current versions](Pilot-backend.md#api-contract) before retrying. Reuse the same idempotency key for a POST and reload a versioned PUT before repeating it.

The proxy limits requests, sign-in attempts, connections and body sizes. The application also limits concurrent work and allows two simultaneous uploads or operations reads per authenticated identity per process. Inspect 429 responses before changing nginx thresholds, particularly for shared networks. External identity provider throttling is still required.

Opening the login page or signing out can trigger a browser session check. A browser-enabled server counts a 401 from `GET /v1/me` with neither a cookie nor an Authorization header in `valo_signed_out_checks_total`. It also counts that response in the HTTP 401 total. Failed sign-in redirects, all 403s and every other 401, including attempts with invalid credentials, contribute to `valo_access_denials_total` and its alert. Investigate unusual anonymous traffic through the HTTP totals and proxy controls.

## Wire and test monitoring

1. Install supported versions of Prometheus, node_exporter, Alertmanager and promtool on the private monitoring host. The example assumes a single application host and local scrapes. Run each as its own restricted account. Bind **all** web interfaces to 127.0.0.1 and disable Alertmanager clustering for this topology. Restrict host access. Protect stored data and configure approved retention.
2. Copy `ops/monitoring/prometheus.yml` and `alerts.yml` together into a dedicated Prometheus configuration directory. Review before merging with any existing setup. Use port 9090 for Prometheus, 9093 for Alertmanager and 9100 for node_exporter. The rules assume the supplied job names and 15-second interval.
3. Enable the node_exporter textfile collector on `/var/lib/valo-backup` with `--collector.textfile.directory=/var/lib/valo-backup`. Give it read access to the published `.prom` files and directory traversal only. Keep the `archives` directory private. Publish the [verified replica and recovery timestamps](Pilot-recovery.md) to this directory via the approved monitoring channel. Forward only authenticated numeric results from the isolated recovery environment. Never copy recovery keys or archives to a monitoring server.
4. Supply the real Alertmanager routing, paging credentials and escalation policy outside the repository. Route `service="valo-pilot"` by severity, enable resolved notifications and test receipt by an on-call person. The [A20 procedure](Pilot-A20.md) includes a dedicated PagerDuty configuration, an exercise tool and a signed acknowledgement check. The operator supplies the routing key and approves activation. Use an independently monitored heartbeat for lost hosts and notification outages. Local monitoring cannot page reliably if the machine or network fails.
5. Test configuration and the shipped alert fixtures, then check the running deployment. Run the following from the reviewed **operator checkout** on the host. No privileged database connection is needed.

```sh
npm run test:monitoring
curl --fail --silent --show-error http://127.0.0.1:8767/readyz
curl --fail --silent --show-error http://127.0.0.1:8767/metrics | promtool check metrics
npm run pilot:readiness
```

The final command queries the local probe, Prometheus and Alertmanager on their standard ports. It can also run as `node ops/readiness.mjs` in a packaged release. Allow two scrape and evaluation cycles after startup. A nonzero exit indicates missing or unhealthy technical evidence. The check reads the actual `up` scrape times for each of the four jobs. A scrape 90 seconds old, more than 60 seconds ahead, missing or inconsistent with the reporting instance blocks readiness. It requires one pilot rule group, one healthy inactive copy of each expected alert and recent evaluations. It checks hardened mode, discovered Alertmanager, the active PagerDuty route, matched replica and retention times, a recent independent restore and a signed record of human receipt and recovery confirmation. The last two checks use a 35-day exercise window. Keep the raw evidence for operator review. It always identifies this build as a fictional-data rehearsal and lists the open register topics. A zero exit does not certify the contents of remote storage, alert receipt, user journeys or permission to lend.

## Respond to alerts

These thresholds are initial rehearsal settings. The lender and on-call team should review them against measured load and signed recovery objectives. Update alert rules, readiness thresholds and their tests together.

| Signal | First response |
| --- | --- |
| Down or unready for one minute, or hardened mode missing | Restrict ingress. Check systemd, local probes, database health and permissions, migrations and the active build. Never bypass a failed check by switching to development mode. |
| Three or more 5xx responses in five minutes, p95 over two seconds for five minutes or database queue for two minutes | Check release timing, connection waits, storage, identity service and saturation. Stop rollout and drain if the risk persists. Recover only against a compatible schema. |
| Twenty or more access denials in five minutes | Check identity provider and operator audit records. Contain suspected compromise, revoke affected sessions and disable accounts when necessary. Existing bearer tokens need provider or account intervention. |
| Local snapshot or independent replica missing or over two hours old | Confirm the timer, disk, clock, permissions and remote location. Preserve the last verified copy. Escalate before accepting further risk. |
| Restore unverified for 35 days, or restore alone over two hours | Repeat an isolated restore and measure the full process through reconciliation and cutover. Review the separate point-in-time recovery objective. |
| Unverified retention or independent recovery | Check the same pinned version, its retention and the signed drill result. A same-host restore cannot satisfy this check. |
| Unverified on-call exercise | Check the active receiver, delivery to the named responder, acknowledgement, resolution and the independent review record. |
| Notification failure | Use the independent incident channel. Check Alertmanager, the configured receiver and the external heartbeat. |

The app emits structured JSON with time, a server-generated request ID, coarse area, status and duration. It omits request bodies, headers, identifiers in paths, query strings, identity claims and raw exception messages. Use `X-Request-Id` to locate an event. A 499 indicates a disconnected client and does not establish whether a write committed. Metrics reset on restart. Keep journal access restricted and forward operational and privileged change evidence to independent protected storage. Prevent upstream proxies, tracing tools and PostgreSQL diagnostics from capturing credentials, document content or financial statements.

For an incident affecting balances, access or data integrity, close ingress, preserve evidence, notify the named incident lead and lender and follow the [recovery checklist](Pilot-recovery.md#incident-and-cutover-checklist). Resume with a single verified writer only after reconciliation and sign-off.
