# Valo Ethereum evidence lab

This independent experiment asks whether a lender and a reconciler can agree on the same cash-flow records without putting the amounts in the contract. It uses the Cedar Finance example built into Valo. No public chain, wallet, RPC provider, customer data, deposits or production keys are involved.

## Open the demonstration

Open **Valo-Ethereum-Lab.html** directly in a recent browser with JavaScript enabled. It runs offline. Expand a receipt, select **Add one kobo**, then restore the original. Open **Checks** for the pass list and **Blocks** to filter expected reverts. **Run again** resets the private development chain. **Export JSON** saves the results, including the synthetic off-chain amounts.

The main app shows saved results from this lab and recalculates the four Cedar fingerprints in the browser. Changing the loan in the app does not feed the lab. This prevents an experimental contract from becoming an operational dependency.

## Run with Node.js

With Node 22.13+ or 24, change to the ethereum directory. The following two commands require no package downloads.

    node run.mjs
    node run.mjs --json > repeat.json

A failed assertion stops execution. Compare repeat.json to evidence.json as JSON values. The browser and Node versions run the same bundled implementation. SHA and Keccak values in the output identify this precise test fixture. Do not try to look up these transactions in a public block explorer.

To recompile from source, keep the parent directory's engine.mjs in place. This optional route requires npm access. Source changes only affect the prebuilt HTML and CLI once rebuilt.

    npm ci --ignore-scripts --no-fund --no-audit
    npm run source-test
    npm run build
    npm test

The build compiles src/EvidenceBook.sol using Solidity 0.8.30, exports ABI and bytecode in src/artifact.json, and uses esbuild to create the two portable bundles. The package lock pins the build inputs. THIRD-PARTY.txt gives licences and package source links. The bundles include the same notices.

To repeat the optional browser tests, install Playwright for Python, install its Chromium browser or set CHROME_BIN to a suitable Chromium executable, then run python3 test_browser.py. Screenshots are written to this directory. The script replays the desktop and mobile tests including a complete JSON comparison against evidence.json.

## Evidence trail

1. The bundled application engine generates the two-offer fixture and accepts the 9% flat charge from Cedar Finance. It disburses ₦2,000,000 on 1 January 2027. The lender pays ₦30,000 separately. The borrower pays ₦726,666.67, ₦726,666.67 and ₦726,666.66 at 30-day intervals. The lender's cash margin before cost of funds, expenses, losses and tax is ₦150,000.
2. The lab reads the simulated double-entry postings. It checks the cash totals and retrieves principal, interest and platform fees in integer kobo. It encodes the domain, chain, contract, salt, type, date and amounts using the Solidity ABI and commits a Keccak-256 digest.
3. An isolated EthereumJS virtual machine runs the Shanghai instruction set on chain 31337. Three deterministic signing accounts each start with one local test ETH for gas. EthereumJS builds a new local block for every signed transaction. Blocks are linked in memory for this run only. There are no peers, public consensus, external RPC calls, genuine currency or network fees.
4. The lender submits each digest. A second account confirms the matching digest. The contract stores only the role addresses, pending and accepted digest flags and a count. Events contain digests and, for a confirmation, a sequence number. The loan dates, references and amounts are off-chain inputs. The report intentionally includes synthetic dates and figures to support reconciliation.
5. The script verifies each event and state transition against the original ledger. An expected rejection counts as a pass only when the error matches. Tests exercise wrong roles, cancellation, duplicate submission, zero digest, a one-kobo mismatch, lost acknowledgement and recovery by reading state, and mutation attempts after confirmation. The lost response is modelled at the adapter. There is no actual internet outage.

## Measured fixture

| Item | Observed value |
|---|---:|
| Checks passed | 18 of 18 |
| Signed transactions and local blocks after genesis | 22 |
| Successful transactions | 11 |
| Deliberately rejected transactions | 11 |
| Final evidence records | 4 |
| Deployment | 311,003 gas |
| Eight successful receipt calls | 412,048 gas |
| Deployment plus those calls | 723,051 gas |

Gas excludes extra tests such as cancelling a pending record. Actual costs would depend on the selected network, execution fees and any L2 data charges. The results do not estimate live throughput, currency conversion costs or investment returns.

## Limits and launch conditions

Both signing roles share one machine and derive from known labels. The fixed salts are public to make the results reproducible. Neither the salts nor the keys protect confidential data. Never reuse these fixtures in a funded account. A match proves agreement on bytes. It cannot verify payment, title to assets, authenticity of the underlying documents or legal enforceability. An altered or newly salted copy of the same business event can receive a different digest. Off-chain uniqueness and reconciliation controls remain essential.

The contract does not custody funds, tokenize claims or process repayments. Confirmed issuer errors would require a documented correction workflow linked to the original. The example has no key rotation, account recovery, independent signer administration, formal oracle, reorganisation handling or production audit. Any change toward real use requires a separate privacy and legal assessment, independent controls, trusted source attestations, incident recovery design and a measured comparison with a conventional signed audit log.

## Technical references

- [Development networks](https://ethereum.org/developers/docs/development-networks/)
- [External data and the oracle problem](https://ethereum.org/developers/docs/oracles/)
- [Solidity 0.8.30 contracts](https://docs.soliditylang.org/en/v0.8.30/contracts.html)
- [EthereumJS VM 10.2.0 package and source](https://registry.npmjs.org/@ethereumjs/vm/-/vm-10.2.0.tgz)
