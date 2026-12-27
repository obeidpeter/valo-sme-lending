// Evidence and research pages. Open to visitors from the landing page and inside every workspace.
import { app } from './app.mjs'
import { logo, goto, simulation } from './kit.mjs'
import { replay } from './replay.mjs'
import { triage } from './triage.mjs'
import { facilities } from './facilities.mjs'
import { routes } from './routes.mjs'
import { decisions } from './decisions.mjs'
const shelf = { lab: replay, triage, facilities, routes, decisions }
const names = {
  lab: 'Receipt replay',
  triage: 'Memo triage',
  facilities: 'Three facilities',
  routes: 'Funding routes',
  decisions: 'Before a pilot',
}
const tabs = (now, base) =>
  `<nav class="chips shelf" aria-label="Evidence and research">${Object.entries(names)
    .map(
      ([k, l]) =>
        `<a class="chip" href="${base + k}" ${k === now ? 'aria-current="page"' : ''}>${l}</a>`,
    )
    .join('')}</nav>`
const page = k => {
  const f = () => {
    const v = shelf[k]()
    return { ...v, body: tabs(k, '#/app/') + v.body }
  }
  f.needs = shelf[k].needs
  return f
}
// The public copy has its own header, because a visitor may read it before opening a workspace.
export const reading = arg => {
  const k = Object.hasOwn(shelf, arg) ? arg : 'lab'
  const v = shelf[k]()
  return {
    title: v.title,
    html:
      `<div class="reading"><header class="reader"><a href="#/" aria-label="Valo home">${logo()}</a>` +
      `<p class="pill">${simulation}</p>${goto('#/', 'Back to Valo', {
        kind: 'light small',
        icon: 'back',
      })}</header><main id="workspace"><div class="error" role="alert" hidden></div><div class="head"><h1 tabindex="-1">${v.title}</h1>${
        v.sub ? `<p class="sub">${v.sub}</p>` : ''
      }</div>${tabs(k, '#/library/')}${v.body}</main></div>`,
  }
}
reading.needs = ['lab', 'triage', 'holdout', 'facilities']
app.use({ pages: { common: Object.fromEntries(Object.keys(shelf).map(k => [k, page(k)])) } })
