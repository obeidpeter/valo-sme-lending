# Valo · Nigerian SME inventory finance

Valo is an interactive single-case lending sandbox. A distributor in Abuja compares two fictional lenders, accepts one offer, receives a simulated inventory loan and repays it. Five accounts share the same case. The borrower, two lenders, treasury and operations each see a different view.

**Use only invented information.** All names, loan decisions and payments are simulated. No counterparties, institutional funds, real identity checks, wallets, banks, credit bureaus or payment rails are connected.

![Valo borrower dashboard with two fictional loan offers](qa/screenshots/overview.png)

## Download and explore

[Download the project ZIP](https://github.com/obeidpeter/valo-sme-lending/archive/refs/heads/main.zip) and extract it. Open [Valo-Demo.html](Valo-Demo.html) locally for the full borrower journey or [Valo-Ethereum-Lab.html](ethereum/Valo-Ethereum-Lab.html) in the ethereum folder for the independent receipt experiment. Both run offline. The sample logins and test signers are deliberately public. Never reuse them or send them funds.

## Open the application

For the quickest demonstration, open **Valo-Demo.html** in a recent desktop browser. It runs entirely offline. Select **Compare offers** to inspect the 9% and 10.5% terms. Select **Demo controls → Switch workspace** to play another role. The initials at top right are a shortcut. **Demo controls → New case** starts from registration. **Two offers** restores the opening demonstration.

The offline edition simulates role changes in the browser. It attempts to save one case in local storage, which some file viewers block. Keep one tab open. It has no access boundary and is intended only for demonstrations. The fully authenticated edition below uses the same lending engine and interface.

### Authenticated local edition

Install Node.js 24. From this extracted folder run the following command.

    node server.mjs

Open http://127.0.0.1:8765 in a browser. Windows users can also start the bundled Start-Valo.cmd launcher. No npm install, cloud account, database server or internet access is needed. Stop the local service with Ctrl+C. SQLite stores the case in valo.sqlite in the project directory.

| Account | Demo password | Purpose |
| --- | --- | --- |
| sme | merchant-27 | Register a business, upload sample records, apply, accept, repay and raise cases |
| cedar | cedar-27 | Cedar Finance, the lower-priced lender |
| grove | grove-27 | Grove Credit, the alternative lender |
| fund | treasury-27 | Aggregate NGN treasury and performance |
| ops | desk-27 | Verify, reconcile, answer support requests, pause users and reset the scenario |

Use the initials menu to switch accounts. Account changes in the server edition require the selected password. Tabs in the same browser profile share a session. Use separate browser profiles for simultaneous users. Use **Refresh** before acting after a second user has changed the record. Only Operations can load a different scenario in the authenticated edition. A reset replaces demo history for all accounts. Avoid resetting during a shared walkthrough.

The server uses one borrower seat. To test invitation-only account creation with a fresh database, first stop any process already using the selected port, then run either of the following commands.

On macOS or Linux

    VALO_DB=./fresh.sqlite node server.mjs --register

In PowerShell

    $env:VALO_DB="./fresh.sqlite"
    node server.mjs --register

Select **Register an SME account**, use invitation **GUDU-2027**, choose a lower-case demo ID of at least four characters and supply a throwaway password of at least ten characters. The invitation only works when onboarding the sole SME account in a new database. Return to the default database by clearing the environment variable or opening a new terminal. The optional .env.example gives alternative storage and port settings. No keys are required.

## Complete the loan journey

1. For a blank case sign in as Operations and select **Demo controls → New case**. As the SME choose **My loan → Register business**. Save the fictional merchant.
2. Under **Cash flow → Edit statement** use the sample, or import sample.csv. Six rows represent July to December 2026. Each row gives the month and whole naira for gross credits, transfers, duplicated settlements, reversals, loan proceeds, expenses and existing debt service. The file has no headers. Only synthetic, preclassified figures are supported.
3. Under **My loan** request ₦2,000,000, select both lenders, consent and submit. Operations reviews the fictional registry information and verifies the case. Only selected lenders can review the application. The owner can withdraw before acceptance or use **Support** for correction or appeal.
4. Sign in as Cedar, review the cash flow and issue a 9% flat 90-day offer. Repeat as Grove with 10.5%. Each lender can ask for clarification, revise or decline independently. Competing offers stay private to the opposing lender. Offers are limited to 12% flat for 90 days, about 100% effective annual cost. That ceiling is a sandbox placeholder set as maxBps in engine.mjs.
5. As the owner accept the Cedar terms. Cedar must confirm simulated disbursement. Grove loses access after acceptance. Until disbursement the owner can cancel the acceptance and Cedar can decline to fund with a reason. Either step reopens the case to the selected lenders. The full principal goes to the owner. Cedar separately pays the platform fee.
6. As Operations advance 30 days. As the SME select **Simulate payment**, check the amount and record it. Repeat this cycle twice. Advance exactly 30 days each time for the reference case. Payment references must be unique.
7. Open **Operations → Ledger** to reconcile principal, interest, expense and repayments. Switch to Naira Treasury to check deployed capital, liquidity, defaults and realised interest after fees.
8. Explore alternative scenarios. **One payment** loads a current balance. **91 days late** loads a missed second payment. Cedar can mark a default after 90 days past due. Operations may then write off principal. A partial or full payment subsequently illustrates recovery. An accounting write-off leaves the legal claim in this simulation. Treasury then lists that claim as written off and shows no principal at default risk.

### Expected reference figures

| Date | Payment | Interest | Principal | Principal left |
| --- | ---: | ---: | ---: | ---: |
| 1 Jan 2027 | — | — | — | ₦2,000,000.00 |
| 31 Jan 2027 | ₦726,666.67 | ₦60,000 | ₦666,666.67 | ₦1,333,333.33 |
| 2 Mar 2027 | ₦726,666.67 | ₦60,000 | ₦666,666.67 | ₦666,666.66 |
| 1 Apr 2027 | ₦726,666.66 | ₦60,000 | ₦666,666.66 | ₦0.00 |

The borrower pays ₦2,180,000 in total, including ₦180,000 interest. The 30-day cash-flow yield compounded over 365/30 periods gives an illustrative 69.57% effective annual cost. The separate ₦30,000 lender-paid fee gives ₦150,000 before funding costs, losses, tax and overheads. No borrower fees, collateral, late charges or early payment rebates apply to this demonstration. The comparison offer totals ₦2,210,000. These are scenario choices, with no claim that they are appropriate market terms.

The statement removes ₦500,000 of non-trading credits each month. A 10% reduction in the median ₦5,150,000 sales, less ₦3,000,000 median expenses and ₦200,000 peak debt service, leaves ₦1,435,000. Two-thirds, floored to kobo, caps each payment at ₦956,666.66. The indicative 9% loan limit is ₦2,633,027. The synthetic sandbox supports ₦100,000–₦10,000,000 principal, subject to that affordability screen. This rule provides no probability of default. Review remains human.

## Project map and verification

| Path | Contents |
| --- | --- |
| engine.mjs | Deterministic calculations, lifecycle transitions, user permissions, data visibility and scenarios |
| server.mjs and schema.sql | Loopback HTTP service, SQLite schema, snapshots, sessions, idempotency records and journal pairs |
| index.html, ui.mjs and style.css | Accessible responsive views, forms, CSV import, dashboard charts and role switching |
| bundle.mjs | Rebuilds the offline edition from the same source and recorded Ethereum evidence |
| ethereum/ | Independent local EVM and Solidity experiment, prebuilt browser lab and CLI, source and build lockfile |
| analytics/ | Separate Python memo-triage experiment using fictional statements and manually reviewed labels |
| qa/ | Captured browser screenshots and results for the delivered build |
| test.mjs | Loan, API, authentication, restart, concurrency and reconciliation checks |
| browser_test.py and accessibility_test.py | Repeatable browser journeys and automated accessibility and bandwidth probes |

Run from the project directory with Node.js 24.

    node --test --test-reporter=spec test.mjs
    node bundle.mjs
    node ethereum/run.mjs

Open **ethereum/Valo-Ethereum-Lab.html** to run the local EVM directly and alter a test receipt. Its 18 checks run independently. The main app displays saved reference receipts and transaction identifiers under **Ethereum lab**. Your interactive case never writes to that network. See ethereum/README.md for source rebuilds. To inspect the separate AI experiment, run **python3 analytics/triage.py** and consult analytics/README.md. Its suggestions have no decision authority.

Optional browser QA requires Python 3.10+, Playwright for Python and Chromium. The second test also requires axe-core 4.10.3. Its dependency is for local QA only. The following setup commands require network access unless the packages are already installed.

    python3 -m pip install playwright
    python3 -m playwright install chromium
    npm install --no-save --package-lock=false --ignore-scripts axe-core@4.10.3
    python3 browser_test.py
    python3 accessibility_test.py

CHROME_BIN and AXE_JS optionally override the browser executable and axe.min.js locations. VALO_SHOTS selects an output directory. Tests create temporary isolated databases and by default use ports 18765, 18768 and 18769. The recorded results under qa used Node 24.24.0, Python 3.13.18 and headless Chromium 159. The screenshots date from the original Chromium 158 run. Timings depend on hardware. Automated accessibility checks leave manual reviews outstanding.

## Boundaries of the sandbox

The server is deliberately local and single-tenant. The five published passwords, synthetic invitation and role-switch workflow are unsuitable for live access. Keep the service on loopback. Failed sign-ins are limited to 20 a minute for each account ID. Data and demo receipts remain unencrypted on local disk. There is no live identity validation, external settlement matching, production audit retention, managed encryption key, automatic backup, real collection, underwriting model or protected investment vehicle.

Each journal row pairs an equal debit and credit. Interest posts on receipt and partial payments apply to the oldest instalment, interest first. The demo uses a cash-basis lender perspective and a fixed ₦10 million treasury envelope. Production accounting policies, provisioning, external statement reconciliation and legal agreements require separate validation.

The simulation uses the same fixed 1 January 2027 issue date in every reference journey. The date advances under operations control only after disbursement. The journal reconciles internal records and never checks an external bank. A successful test demonstrates one synthetic workflow. Live use requires independent reviews of compliance, consumer outcomes, data governance, credit policy, security, resilience and accounting.
