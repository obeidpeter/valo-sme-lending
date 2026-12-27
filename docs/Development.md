# Working on the code

How to change Valo without breaking either edition. `README.md` says what the project is and how to run it.

## Set up

Node.js 24, and Python 3.10 or later for the browser checks.

    npm ci
    python3 -m pip install -r requirements-dev.txt
    python3 -m playwright install chromium

## What to run after a change

| You changed | Run | Why |
| --- | --- | --- |
| Anything | `npm run lint` and `node --test` | Layout, lint rules, types and the rules of the case. The tests also fail when the built demo no longer matches its sources |
| `ui/`, `engine.mjs`, `portfolio.mjs`, `assets/`, or saved results in `analytics/` and `ethereum/evidence.json` | `node bundle.mjs` | Rebuilds `Valo-Demo.html` and `Valo-Evidence.js` |
| `engine.mjs` | In `ethereum/`: `npm ci`, `node build.mjs`, `node run.mjs` | The lab carries its own copy of the engine inside `Valo-Ethereum-Lab.html` and `run.mjs` |
| `tour/src/` | `npm ci --prefix tour`, then `node tour/build.mjs` | Rebuilds `Valo-Tour.js` |
| A screen or a rule | `python3 browser/run.py` | Every browser suite, about six minutes on four cores. `python3 browser/run.py owner local` runs two of them |

Commit the built files together with the sources. GitHub rebuilds all of them on every pull request and fails when one differs. The local edition has no build step: `server.mjs` joins its script each time it starts.

`npm run format` rewrites every file in the project's layout. TypeScript checks the JavaScript as it is, with a comment where a type needs stating. Nothing is compiled.

## Two editions, one set of screens

Both editions share `engine.mjs` and the screens in `ui/`. A screen registers its pages, actions and forms with `app.use()`. It never touches storage or the network. Whatever differs between the editions sits behind `app.host`:

- `ui/demo.mjs` keeps the case in the browser, through `ui/store.mjs`, and lets a visitor switch between six personas.
- `ui/local.mjs` sends each decision to `server.mjs`, which signs people in and runs the same engine.

Demo-only things stay in the demo's own modules: `demo`, `access`, `store`, `landing`, `info`, `tour` and `evidence`. The local edition must never carry the sample code or the persona switch, and a test fails if one of those modules is joined into it. A shared screen that needs something from its edition asks the host. The Operations screen, for example, calls `app.host.other?.()` for the link to the other handler, which only the demo provides.

Money is a whole number of kobo, never a fraction of a naira.

## Operations seats

Operations has two handlers, `Operations · 01` and `Operations · 02`. The seat, 0 or 1, says which of them is acting. It always comes from the host: the signed-in account on the server, the chosen persona in the demo. It is never read from a request or a form. The engine takes it as the last argument of `change(state, actor, data, at, seat)`, and the rules there decide what a ticket's holder and the other handler may each do.

## What the bundler relies on

`bundle.mjs` joins the modules into one script and needs nothing installed, so the server can use it as it is. It finds imports, exports and comments line by line, which sets a few rules. ESLint checks them, so code that passes `npm run lint` also builds.

- Import by name, or with `import * as name`, from a relative `.mjs` file. No default import and no `import()`.
- Export with `export const`, `let`, `function` or `async function`, one name each, where the name is declared.
- Inside a template string, no line may start with `import`, `export`, `//` or `/*`.
- The spaces at the start of every line are removed, inside a template string too. Page text must not depend on them.
- Importing a name that the other module does not export stops the build.

## The demo is two files

`Valo-Demo.html` is the page. `Valo-Evidence.js` holds the evidence and research pages with their saved results, and the page reads it when one of them is first opened. That keeps the first view within its budget of 200,000 compressed bytes, which the `loading` suite checks.

- A screen that every visitor needs is imported by `ui/demo.mjs`. An evidence or research page is imported by `ui/evidence.mjs`.
- The second file uses the engine, the page frame and the kit of the first. If the build reports that both files would hold their own copy of a module, add that module to `held` in `bundle.mjs`.
- One build stamps both files, and the page refuses a second file from another build. Always commit the two together.

## Browsers

The demo is written for Safari 15.4, Chrome and Edge 105, and Firefox 121. Those are the first versions with everything the script uses: `Object.hasOwn`, `findLast`, `structuredClone`, the `dialog` element and the `:has()` selector. In Safari all five arrived together in 15.4. In the other browsers `:has()` came last.

- The script tests for these five when it starts. A browser without one gets a plain message, not a page that fails at some later press.
- Syntax is a separate matter, because a browser that cannot read the script runs none of it. Safari before 16.4 cannot read a look-behind in a pattern or a static block in a class, so ESLint forbids both.
- Before using a newer feature, compare it with this floor. Either add a fallback, as the code does for `checkVisibility`, or raise the floor on purpose: in `needs` and `browsers` in `bundle.mjs`, in `README.md` and here.
- Pictures are AVIF, with a WebP copy in `assets/` for a browser that cannot show AVIF.
- The full checks run in Chromium. `VALO_ENGINE=firefox python3 browser/test_engines.py` runs the core journey in Firefox, and `webkit` runs it in the engine behind Safari.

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
