# Working on the code

How to change Valo without breaking either edition. `README.md` says what the project is and how to run it.
For the separate PostgreSQL service see [Pilot backend](Pilot-backend.md). Its integration and browser tests need a disposable database. The hosted browser bundle uses the shared widgets, access screens and table styles. Its accounts, permissions, loan data and decisions come from the pilot API.

## Set up

Node.js 24, and Python 3.10 or later. Python runs the browser checks, Ruff as the last step of `npm run lint`, and the two analytics scripts that `node --test` runs again.

    npm ci
    python3 -m pip install -r requirements-dev.txt
    python3 -m playwright install chromium

## What to run after a change

| You changed | Run | Why |
| --- | --- | --- |
| Anything | `npm run lint` and `node --test` | Layout, lint rules, types and the rules of the case. The tests also fail when the built demo no longer matches its sources |
| `backend/` | `npm run test:backend` | Real PostgreSQL policies, transactions, account administration and authenticated loan workflows |
| `ui/`, `engine.mjs`, `portfolio.mjs`, `assets/`, or saved results in `analytics/` and `ethereum/evidence.json` | `node bundle.mjs` | Rebuilds `Valo-Demo.html` and `Valo-Evidence.js` |
| `engine.mjs` | In `ethereum/`: `npm ci`, `node build.mjs`, `node run.mjs` | The lab carries its own copy of the engine inside `Valo-Ethereum-Lab.html` and `run.mjs` |
| The lab in `ethereum/src/`, on purpose | In `ethereum/`, after the build: `node run.mjs --json > evidence.json` | `evidence.json` is the lab's saved output. A test compares a new run with it, value for value, so it changes only when the lab's results are meant to |
| `tour/src/` | `npm ci --prefix tour`, then `node tour/build.mjs` | Rebuilds `Valo-Tour.js` |
| A screen or a rule | `python3 browser/run.py` | Every browser suite, about six minutes on four cores. `python3 browser/run.py owner local` runs two of them |

Commit the built files together with the sources. GitHub rebuilds all of them on every pull request and fails when one differs. The local edition has no build step: `server.mjs` joins its script each time it starts.

A test that needs a tool you have not installed is skipped and says so: esbuild, ESLint or Python. On GitHub nothing is skipped. There the same test runs and fails.

`.github/workflows/checks.yml` holds what GitHub runs. The lock files pin every npm package and `requirements-dev.txt` pins the Python tools. The GitHub actions themselves are named by version tag, not by commit.

`npm run format` rewrites every file in the project's layout. TypeScript checks the JavaScript as it is, with a comment where a type needs stating. Nothing is compiled.

## Two editions, one set of screens

Both editions share `engine.mjs` and the screens in `ui/`. A screen registers its pages, actions and forms with `app.use()`. It never touches storage or the network. Where the case is kept and how a decision is sent sit behind `app.host`:

- `ui/demo.mjs` keeps the case in the browser, through `ui/store.mjs`, and lets a visitor switch between six personas.
- `ui/local.mjs` sends each decision to `server.mjs`, which signs people in and runs the same engine.

A shared screen that needs something from its edition asks the host. The Operations screen, for example, calls `app.host.other?.()` for the link to the other handler, which only the demo provides. Where only the words or the layout differ, a screen reads `app.edition`, which is `'demo'` or `'local'`. The owner's statement page does this most: the demo offers supplied sample statements, and the local edition lets the owner type the figures.

Demo-only things stay in the demo's own modules: `demo`, `access`, `store`, `landing`, `info`, `tour` and `evidence`. The local edition must never carry the sample code or the persona switch. A test in `bundle.test.mjs` lists the modules the local edition joins and fails when that list changes, so a new shared module is added to the list on purpose.

Money is a whole number of kobo, never a fraction of a naira.

## Operations seats

Operations has two handlers, `Operations · 01` and `Operations · 02`. The seat, 0 or 1, says which of them is acting. It always comes from the host: the signed-in account on the server, the chosen persona in the demo. It is never read from a request or a form. The engine takes it as the last argument of `change(state, actor, data, at, seat)`. There is no default: an Operations decision without a seat is refused, except moving the date.

The rules there decide what a ticket's holder and the other handler may each do. For a payment query they are:

- Only the holder replies and resolves, and a ticket that nobody holds can be neither answered nor closed.
- The holder checks the journal and asks for an independent receipt. The other handler then records the second review. The query closes only with all three.
- Each step is stored with the name of the handler who took it. `checked()` and `reviewed()` in `engine.mjs` count a step only when it names the right handler, so a ticket saved before the handlers had names starts its checks again.
- A ticket can change hands until its second review is recorded. The journal check does not move with it. The new holder checks again, so nobody reviews their own finding.

Every new request to the server names the account that sends it, and the server refuses one that names another account. A tab that still shows one handler can therefore not act for the other after a new sign-in. A request that an account repeats is never posted twice: the server finds its receipt and answers with the case as it is now.

## What the bundler relies on

`bundle.mjs` joins the modules into one script and needs nothing installed, so the server can use it as it is. It removes comments, then finds imports and exports line by line. That sets a few rules. ESLint checks each of them, and a test compares the exports the bundler found with the ones a parser finds.

- Import by name, or with `import * as name`, from a relative `.mjs` file, above the other code. No default import and no `import()`.
- Export with `export const`, `function` or `async function`, one name each, where the name is declared. No `export let`: the module that imports it would keep the first value.
- No line of a string may start with `import`, `export`, `//` or `/*`. That means every line inside a template string. An ordinary string may not run on to the next line after a backslash.
- A comment of more than one line stands on lines of its own, with no code before or after it.
- No `await` outside a function.
- The spaces at the start of every line are removed, and so is every empty line, inside a template string too. Page text must not depend on either.

Three things only the build can see. It stops and names the file: a name that the other module does not export, two modules that import each other, and two files whose names differ only in punctuation.

The lint rules above apply to `ui/`, `engine.mjs` and `portfolio.mjs`. A module elsewhere that a screen starts to import needs adding to that list in `eslint.config.mjs`, and a test fails until it is.

## The demo is two files

`Valo-Demo.html` is the page. `Valo-Evidence.js` holds the evidence and research pages with their saved results, and the page reads it when one of them is first opened. That keeps the first view within its budget of 200,000 compressed bytes, which the `loading` suite checks.

- A screen that every visitor needs is imported by `ui/demo.mjs`. An evidence or research page is imported by `ui/evidence.mjs`.
- The second file uses the engine, the page frame and the kit of the first. If the build reports that both files would hold their own copy of a module, the first file has to hand that module over too. Three places change together: add it to `held` in `bundle.mjs`, import it in `ui/demo.mjs` with `import * as`, and pass it under the same name in the `make({ engine, app: frame, kit })` call there. A test fails while `held` and that call disagree.
- One build stamps both files, and the page refuses a second file from another build. Always commit the two together.

## Browsers

The demo is written for Safari 15.4, Chrome and Edge 105, and Firefox 121. Those are the first versions with everything the script uses: `Object.hasOwn`, `findLast`, `structuredClone`, the `dialog` element and the `:has()` selector. In Safari all five arrived together in 15.4. In the other browsers `:has()` came last.

- The script tests for these five when it starts. A browser without one gets a plain message, not a page that fails at some later press.
- Syntax is a separate matter, because a browser that cannot read the script runs none of it. Safari before 16.4 cannot read a look-behind in a pattern or a static block in a class, so ESLint forbids both.
- The styles hold to the same floor. Chrome and Edge know the `dvh` unit only from version 108, so `ui/base.css` keeps it in one variable that is `1vh` in an older browser. Write `calc(100 * var(--dvh))`, never the unit itself. A test fails otherwise.
- Before using a newer feature, compare it with this floor. Either add a fallback, as the code does for `checkVisibility`, or raise the floor on purpose. Six places state it: `needs` and `browsers` in `bundle.mjs`, the message for an old browser in `ui/page.html`, the check of that message in `browser/test_landing.py`, `README.md` and this page.
- Pictures are AVIF, with a WebP copy in `assets/` for a browser that cannot show AVIF.
- The full demo and local checks run in Chromium. `VALO_ENGINE=firefox python3 browser/test_engines.py` runs the core journey in Firefox, and `webkit` runs it in the engine behind Safari.

The hosted pilot also runs the complete PostgreSQL browser journey in Chromium, Firefox and WebKit. Use `PILOT_ENGINES=chromium,firefox,webkit npm run test:pilot` after the [pilot test setup](Pilot-backend.md#try-the-tests-first). For one engine, set `PILOT_ENGINES` to just its name.

The labelled rows in `ui/stacked-table.css` are shared by the phone media query and the container query in `bundle.mjs`. The container uses the width available for the current text size. `python3 browser/run.py large_text` doubles the table text at six viewport widths. The pilot browser journey uses the same `browser/large-table-text.js` measurement in each engine. It checks that the text actually doubles and flags clipped cells. Keep both the phone fallback and the original unscaled reflow tests.

## Long lines

Prettier wraps code at 100 characters, but it never wraps a string. ESLint therefore refuses a line of more than 140 characters. There are two ways to shorten one:

- Break inside `${ }`. Put a line break straight after a `${` and run `npm run format`. Prettier then lays out the code inside. A break there adds nothing to the page.
- Join shorter strings with `+`, ending each piece after a tag, a sentence or a comma. The build folds the pieces back into one string, so the built demo stays the same.

Never break a line inside the text of a template string: that changes the page's markup.

To find where a page builds a sentence, search for a few of its words. A long sentence may be split across two strings.

`tour/src/shaders.mjs` is exempt, because its shader code is compact on purpose.

## Browser checks

Each `browser/test_*.py` is one suite, and `browser/common.py` holds what they share. `VALO_LOGS=folder` keeps each suite's output, and `CHROME_BIN` names a Chromium to use.

The page is drawn again a moment after a role switch, a sample or a move to another page. `role()`, `sample()` and `go()` in `common.py` wait for that, so use them and not a fixed pause. A check that reads the page straight after its own click needs the same care: wait for what the click should produce.
