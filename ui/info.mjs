import { app } from './app.mjs'
import { simulation, link } from './kit.mjs'
import { shell, answers } from './landing.mjs'
const page = (title, sub, rows) => ({
  title,
  html: shell(
    `<div class="land-in land-info">${link(
      '#/',
      'Back to Valo',
      'back',
    )}<p class="pill">${simulation}</p><h1>${title}</h1><p class="land-lead">${sub}</p>${answers(rows)}</div>`,
  ),
})
const kept = {
  tab: 'It is in this tab only.',
  saved: 'It is saved in this browser, because you asked for that.',
  blocked: 'This browser blocked saving, so the open page holds the only copy.',
}
app.use({
  views: {
    limits: () =>
      page(
        'Demo limits',
        'Valo shows how a stock loan could work. It does not lend, collect or advise.',
        [
          [
            'What is simulated?',
            'Everything. The shops, lenders, receipts, dates and decisions are invented.',
          ],
          [
            'Does money move?',
            'No. No bank, payment service, credit bureau or wallet is connected.',
          ],
          [
            'Are the figures checked?',
            'No. Adjusted receipts leave out money that is not sales. Nobody has checked them against a bank record.',
          ],
          [
            'Is this a credit decision?',
            'No. The payment limit shows one rule at work. It does not predict whether a shop will repay.',
          ],
          [
            'Can AI approve an order?',
            'No. The memo example only sorts text. It cannot approve, price or decline an order.',
          ],
          [
            'Who would approve a real pilot?',
            'The project owner, a licensed lender, Nigerian legal counsel, ' +
              'a data protection lead and an independent security reviewer. None of them has approved one. ' +
              '<a href="#/library/decisions">See the open decisions</a>.',
          ],
        ],
      ),
    data: () =>
      page('Local data', 'Your example stays in this browser. You choose for how long.', [
        [
          'What is stored?',
          'The order, quotes, payments, queries and history of each example you open, ' +
            'the sample details you picked and the view you last used.',
        ],
        [
          'Where is it?',
          `By default, only this tab keeps it, until you close it. ` +
            `If you tick “Remember this demo on this device”, this browser keeps it until you clear it. ` +
            `Anyone who uses this browser profile can then open it. <b>Right now:</b> ${
              kept[app.store?.status] || kept.tab
            }`,
        ],
        [
          'What does clearing remove?',
          'Every example in this tab, every copy saved in this browser and any copy left by an earlier ' +
            'edition. <a href="#/clear">Clear demo</a>.',
        ],
        [
          'What stays?',
          'This file, your browser history and anything you downloaded. ' +
            'Other open tabs that show the remembered copy become read-only. ' +
            'A tab with its own copy keeps it until you clear or close that tab.',
        ],
        [
          'Does anything leave this browser?',
          'No. Nothing you type or choose is sent anywhere. ' +
            'The page reads three things from the folder it came from, and nothing from anywhere else: ' +
            'the evidence and research pages when you open one of them, the 3D scene when you press Load, ' +
            'and copies of its pictures if your browser cannot show the ones built into this file. ' +
            'It reads them from your disk if you opened the page as a file, ' +
            'and over the network if a web address served it. ' +
            'A link to another site opens only when you press it.',
        ],
        [
          'What about the local edition?',
          'It is a separate program with its own sign-in and database. ' +
            'Clearing this demo never touches it. ' +
            'Its own reset keeps past request receipts, so a repeated request cannot post twice.',
        ],
      ]),
    accessibility: () =>
      page('Accessibility', 'What was checked and what still needs testing.', [
        [
          'Keyboard',
          'Use Tab, Enter and Space. Arrow keys move between the four views on the home page. ' +
            'Escape closes a dialog. The first link on each page skips to the content.',
        ],
        [
          'Reading',
          'Charts repeat their figures as text. Losses are written in words, not shown by colour alone. Nothing plays by itself.',
        ],
        [
          'What was checked',
          'Automated tests in Chromium covered keyboard use, focus, contrast, reduced motion and widths from 320 to 1440 pixels.',
        ],
        [
          'Known limits',
          'Not yet tested with screen readers on real devices. Not yet tested with real phones. ' +
            'Not yet tested with browsers other than Chromium. ' +
            'Not yet tested with people who use assistive technology. ' +
            'We make no claim that the demo meets a standard.',
        ],
      ]),
  },
})
