# Valo · Nigerian SME inventory finance

Valo helps a small shop answer one question before it borrows: will the next stock order pay off? The demo follows a fictional ₦2,000,000 stock order. An owner in Abuja compares two sample loans, accepts one, repays it and can query a payment. Five roles share the case: the owner, two lenders, treasury and operations. Operations has two handlers, so one checks the other's work.

**This is a simulation. No real loans. No money moves.** Use invented information only. No counterparties, banks, credit bureaus, wallets, payment rails or live identity checks are connected. All sample evidence is unverified.

![The Valo landing page: Will the next stock order pay off?](qa/screenshots/landing-desktop.webp)

## Private pilot with PostgreSQL

The [pilot setup guide](docs/Pilot-backend.md) covers the API and its optional browser workspace. Invited SME owners sign in through an identity provider, set up a profile, add businesses, explore example repayment costs and submit applications. Assigned lenders use multi-factor authentication to review applications and record decisions.

The [business verification guide](docs/Pilot-verification.md) covers registration, representative ID, proof of address and each application's supplier invoice and financial statement. Assigned lenders use [credit assessment and underwriting](docs/Pilot-underwriting.md) to review six months of cash flow, earlier commitments and repayment risk. Approval requires all five verified documents and the deciding lender's current assessment passing the 10% sales stress test.

After approval, follow [Offers, agreements and simulated supplier payments](docs/Pilot-funding.md). The lender offers the approved terms, the SME accepts and signs, and two separate lender accounts prepare and authorise the simulated payment. The resulting receipt gives the reference and repayment dates.

The [loan servicing guide](docs/Pilot-servicing.md) covers the lender portfolio, repayment entry, independent statement matching, correction and arrears follow-up. SME owners can check what is due now and over the next 30 days. They can print or download a statement with the remaining principal, flat charge, due dates, confirmed payments and reversals.

[Lender operations](docs/Pilot-operations.md) brings together the work queue, six months of portfolio performance, arrears and business exposure. Lenders can assign collection work, track payment promises, compare arrears over time, print a summary and export dated reports for one or all assigned businesses. Separately authorised administrators can pause lending or set principal limits for individual businesses.

Use the [A20 recovery and paging procedure](docs/Pilot-A20.md) for locked off-site backups, independent restore checks and on-call exercises.

Start with the [pilot readiness checklist and monitoring runbook](docs/Pilot-readiness.md) before staging the service. Follow the [Linux deployment](docs/Pilot-deployment.md), [operator access](docs/Pilot-access.md) and [encrypted backup and recovery](docs/Pilot-recovery.md) guides for a private rehearsal. A technical pass does not authorise live lending.

Read the [site assessment](docs/Pilot-site-review.md) for the revised workflows, testing limits and outstanding decisions. Run the [20 private staging cases](docs/Pilot-acceptance.md) on each candidate release using separate fictional accounts.

**Use fictional details and sample documents only.** PostgreSQL saves the scans, agreements and review history. No money moves. The offline demo and local SQLite edition below remain separate. Their sample passwords and invitation do not grant pilot access.

## Try the offline demo

[Download the project ZIP](https://github.com/obeidpeter/valo-sme-lending/archive/refs/heads/main.zip), extract it and open **Valo-Demo.html**. It works offline. Leave it in the extracted folder: the evidence and research pages are in `Valo-Evidence.js`, the 3D scene is in `Valo-Tour.js` and the full receipt lab is in the `ethereum` folder. Without the first two the page still opens and says which file it could not find.

- **Try the demo** opens the owner's workspace with two offers. No form, no account.
- **Demo login** walks through a sign-in with a fictional profile and a sample code. The code is a prop. It protects nothing, and no page asks for a password, email, identity number, bank login, document or wallet key.
- **Demo controls** changes the persona, loads a sample stage and moves the date. Changing persona changes the view in your browser. It is not a permission.
- **Explore the order** opens the order tour. It starts as text with a still picture. The 3D scene loads only when you ask for it.

The demo needs Safari 15.4 or later (on an iPhone or iPad, iOS 15.4 or later), Chrome or Edge 105 or later, or Firefox 121 or later. An older browser shows a plain message instead of a page whose buttons do nothing. The pictures are AVIF. A browser that cannot show AVIF, such as Safari before 16, reads WebP copies from the `assets` folder, so keep that folder next to the file too.

By default the demo lives in the open tab and disappears with it. You can choose to keep it on the device. If two tabs hold the same saved example, the older tab becomes read-only instead of overwriting a newer decision.

## Authenticated local edition

This edition has real sign-in, six separate accounts and a database on your own computer. Install Node.js 24 and run this in the extracted folder.

    node server.mjs

Open http://127.0.0.1:8765. Windows users can start `Start-Valo.cmd`. No npm install, cloud account or internet access is needed. Stop it with Ctrl+C. SQLite stores the case in `valo.sqlite` in the project folder.

| Account | Demo password | Purpose |
| --- | --- | --- |
| sme | merchant-27 | Register a shop, enter sample records, apply, compare, accept, repay and raise queries |
| cedar | cedar-27 | Cedar Finance, the lower-priced lender |
| grove | grove-27 | Grove Credit, the other lender |
| fund | treasury-27 | Capital, arrears, defaults and losses in naira. Figures only. No names or query text |
| ops | desk-27 | Operations · 01. Verification, payment queries, the journal, access and scenario resets |
| ops2 | desk2-27 | Operations · 02. The same pages as `ops`, as the second handler |

One Operations account holds a payment query. It checks the journal and asks for an independent receipt. Only the other account can then record the second review, and the query cannot close without all three. Until that review is recorded, a handler can pass the ticket to the other one or take it over. The journal check does not move with the ticket: the new holder checks again, so nobody reviews their own finding. Every Operations decision is recorded under the handler who made it, and so is each load of a sample. To try this, sign in as `ops` in one browser profile and as `ops2` in another.

Tabs in one browser profile share a session. Use separate browser profiles for simultaneous users. Open pages fetch the latest case when you change page, return to the window, and every 15 seconds. If someone else changed the case first, your decision is not recorded and the page says so. It then shows the latest case. If you had typed something, it turns read-only until you reload, and your words come back. Only Operations can load a sample or move the date. If your session ends while a page is open, sign in to the same account to return to that page. Words typed into a form on the page come back with it. Words typed in a window that was open over the page, such as the statement import, do not.

To try invitation-only account creation, use a fresh database.

    VALO_DB=./fresh.sqlite node server.mjs --register

In PowerShell

    $env:VALO_DB="./fresh.sqlite"
    node server.mjs --register

Use invitation **GUDU-2027**, a lower-case ID of at least four characters and a throwaway password of at least ten. The invitation works once, on a database with no owner account. `.env.example` lists the storage and port settings.

A reset replaces the case, journal and audit trail for every account, and lifts any access pause. The new trail starts with a row that names the handler who loaded the sample. The other accounts are told when it happens. Accounts, open sessions and the server's request receipts stay. The receipts stop an old request from posting twice after a reset, and they hold the request text. Delete `valo.sqlite` to remove everything.

A `valo.sqlite` made before the second Operations account gains `ops2` the first time this version starts. The case, the other accounts, their passwords and open sessions stay as they were. A payment query that was partly checked before then starts its checks again, because the earlier checks name no handler.

## Reference figures

| Date | Payment | Interest | Principal | Principal left |
| --- | ---: | ---: | ---: | ---: |
| 1 Jan 2027 | — | — | — | ₦2,000,000.00 |
| 31 Jan 2027 | ₦726,666.67 | ₦60,000 | ₦666,666.67 | ₦1,333,333.33 |
| 2 Mar 2027 | ₦726,666.67 | ₦60,000 | ₦666,666.67 | ₦666,666.66 |
| 1 Apr 2027 | ₦726,666.66 | ₦60,000 | ₦666,666.66 | ₦0.00 |

- Cedar costs ₦2,180,000 in total: a 9% charge for 90 days, about 69.57% a year when compounded over 30-day periods. Grove costs ₦2,210,000. These are scenario choices, not market rates. The sandbox refuses a charge above 12%.
- The order's stock is expected to sell for ₦2,240,000. After ₦80,000 of other costs and Cedar's charge, the owner **loses ₦20,000**. Break-even sales are ₦2,260,000. The demo shows this before anyone accepts a loan.
- Median adjusted sales are ₦5,150,000 a month. With sales 10% lower, expenses of ₦3,000,000 and existing debt of ₦200,000 held fixed, two-thirds of what is left is ₦956,666.66. At 20% it is ₦613,333.33, which is ₦113,333.34 short of the first payment.
- After two missed payments ₦1,453,333.33 is overdue, of which ₦1,333,333.33 is principal. Nothing is in default until a lender records it. A write-off takes the book value to zero and leaves the claim open.
- The lender pays a separate ₦30,000 fee, which leaves ₦150,000 before funding costs, losses, tax and overheads.

The affordability rule is not a probability of default. A person makes every decision in the demo.

## Project map

| Path | Contents |
| --- | --- |
| `engine.mjs` | Simulation rules, money calculations, permissions and sample cases |
| `ui/` | Screens for the browser demo, local edition and separate pilot workspace in `pilot.mjs` |
| `server.mjs`, `schema.sql` | Loopback service, sessions, idempotent requests, journal pairs |
| `backend/` | PostgreSQL API, optional browser sign-in, session handling, migrations and account administration |
| `bundle.mjs` | Builds the browser demo and the pages the server sends. No dependencies when the server uses it |
| `Valo-Demo.html`, `Valo-Evidence.js` | The built browser demo: the page, and the evidence and research pages it reads when one is opened |
| `portfolio.mjs` | Three isolated sample facilities and their totals |
| `tour/`, `Valo-Tour.js` | Source and built file of the optional 3D scene |
| `ethereum/` | Local Ethereum receipt lab with its own 18 checks |
| `analytics/` | Memo-triage example, its holdouts and the comparison with simple rules |
| `docs/` | Decisions needed before a live pilot, funding routes, first-time-user study kit, and `Development.md` for anyone changing the code |
| `assets/` | Pictures and font subsets. Notices are in `assets/FONTS.txt` and `assets/PICTURES.txt` |
| `browser/`, `qa/` | Browser checks, their recorded results and screenshots |

## Check it

Opening the demo or starting the local edition needs no install. Building and checking the project requires Node.js 24 and Python 3.10+. The [pilot server and PDF tests](docs/Pilot-backend.md#try-the-tests-first) use Linux with `poppler-utils` and `util-linux`. Python runs the browser checks, the last step of `npm run lint` and two reruns inside `node --test`.

    npm ci
    python3 -m pip install -r requirements-dev.txt
    python3 -m playwright install chromium

Then:

    npm run lint
    node --test
    node bundle.mjs
    node ethereum/run.mjs
    python3 browser/run.py

`npm run lint` checks formatting, lint rules and types. `node --test` runs the rules and confirms that `Valo-Demo.html` and `Valo-Evidence.js` match the sources. `node bundle.mjs` rebuilds both. `browser/run.py loading` runs one suite. `CHROME_BIN` names a Chromium to use instead of the one Playwright installs. `VALO_ENGINE=firefox python3 browser/test_engines.py` runs the core journey in Firefox, and `webkit` in the engine behind Safari. Recorded results are in `qa/`.

For the pilot, [configure a disposable PostgreSQL cluster](docs/Pilot-backend.md#try-the-tests-first) and set `TEST_DATABASE_URL`. Run `npm run test:backend` for HTTP and database checks and `npm run test:pilot` for Chromium. CI runs the pilot with `PILOT_ENGINES=chromium,firefox,webkit`. All use test identities.

GitHub runs the checks on every pull request. See `.github/workflows/checks.yml`. `docs/Development.md` says what to rebuild after a change and which rules the code follows.

## What has not been shown

- No first-time user has been observed. The kit is ready in `docs/First-user-study.md`. No results are claimed.
- No manual screen reader session and no real phone has been used. Automated checks do not replace them.
- Loading and frame times come from a throttled desktop browser, not from devices on a Nigerian network.
- The full demo and local suites run in Chromium. The core demo journey and the PostgreSQL pilot journey run in Chromium, Firefox and WebKit on GitHub's Linux machines. No iPhone, iPad or Mac was used, so support for older iPhones rests on published browser support tables and on tests that switch features off in Chromium. On the Linux machine Firefox had no 3D support, so the 3D scene itself was not exercised there.
- The browser checks double text on selected financial and research tables at six widths. The pilot runs the same table check in all three engines. Check system text scaling and remaining screens on physical devices, including older browsers without container queries.
- Every decision in `docs/Decision-register.md` is open. A live pilot needs fresh approval and professional legal and regulatory review.

## Limits of the sandbox

The local edition is single-tenant and stays on loopback. Its published passwords, invitation and sample signers are unsuitable for live access. Failed sign-ins are limited to 20 a minute per account. Data on disk is not encrypted. There is no live identity validation, external payment matching, production audit retention, managed key, automatic backup, collection process, underwriting model or investment vehicle. Only a payment query needs a second handler. A shop check and a write-off each name the handler who decided, but need no review.

The case version number rises with every decision. A lender can therefore tell that something happened, but not what or by whom. In the three-facility example, treasury can work out one case from the reserved total, because only one case has a reserve.

Each journal row pairs an equal debit and credit. Interest posts on receipt. A payment clears the oldest unpaid instalment first, interest before principal. The journal reconciles internal records and never checks an external bank. Live use would need independent review of compliance, customer outcomes, data governance, credit policy, security, resilience and accounting.
