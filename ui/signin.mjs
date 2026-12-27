// Sign-in for the authenticated local edition. The server checks every password. Nothing here is filled in for the visitor.
import { app } from './app.mjs'
import { logo, picture, eyebrow, field, form, card, notice, simulation } from './kit.mjs'
const pass = (name, label, use, o = {}) =>
  field(label, name, '', {
    ...o,
    type: 'password',
    attrs: `autocomplete="${use}" ${o.attrs || ''}`,
  })
const plain = 'autocapitalize="none" spellcheck="false"'
const signin = kind =>
  form(
    'login',
    field('Account ID', 'account', '', { attrs: 'autocomplete="username" ' + plain }) +
      pass('pass', 'Password', 'current-password'),
    'Sign in',
    { kind: 'wide ' + kind, icon: 'arrow' },
  )
// Shown only while the database has no business owner account.
const enrol = () =>
  card(
    `<h2>Create the SME account</h2><p>This database has no business owner yet. An invitation creates one account.</p>${form(
      'enrol',
      field('New account ID', 'new-account', '', {
        hint: '4 to 23 lower-case letters, numbers or hyphens. Start with a letter.',
        attrs:
          `autocomplete="off" ${plain} pattern="[a-z][a-z0-9\\-]{3,22}" data-missing="Use 4 to 23 ` +
          `lower-case letters, numbers or hyphens. Start with a letter."`,
      }) +
        pass('new-pass', 'New password', 'new-password', {
          hint: 'At least 10 characters. Make one up. Never reuse a real one.',
          attrs: 'minlength="10" data-missing="Use at least 10 characters."',
        }) +
        field('Invitation code', 'invite', '', { attrs: 'autocomplete="off" ' + plain }),
      'Create the account',
      { kind: 'wide', icon: 'arrow' },
    )}`,
  )
const home = () => ({
  title: 'Sign in',
  html:
    `<div class="access"><aside class="access-art" aria-label="About this edition">${picture(
      'podium',
      'width="720" height="900" alt="" loading="lazy"',
    )}<div class="dark">${eyebrow(
      'Local edition',
      'Fictional data',
    )}<p class="access-line">One order, four perspectives.</p><p>No real application. No transfers. No wallet.</p></div></aside>
<div class="access-side"><header>${logo()}</header><main id="workspace"><p>` +
    `<span class="pill">Local edition · ${simulation}</span></p>` +
    `<h1 tabindex="-1">Sign in to Valo</h1>` +
    `<p class="sub">Demo credentials are in the project README. Use invented data only.</p>
${app.told ? notice(app.told, '', 'role="status"') : ''}${
      app.state.enrol
        ? enrol() + '<h3>Sign in to another account</h3>' + signin('light')
        : signin('')
    }</main></div></div>`,
})
// A signed-out workspace link lands here. Its address must change too, or opening that page would look like no move.
const after = () => {
  if (!app.role && /^#.app/.test(location.hash)) history.replaceState(null, '', '#/')
}
app.use({
  views: { home },
  after,
  forms: {
    login: ({ account, pass }) => app.login('login', { account: account.trim(), pass }),
    enrol: d =>
      app.login('register', {
        account: d['new-account'],
        pass: d['new-pass'],
        invite: d.invite.trim(),
      }),
  },
})
