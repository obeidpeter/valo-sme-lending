// Open decisions (V16). docs/Decision-register.md mirrors this list, and a test compares them.
import { maxBps } from '../engine.mjs'
import { app } from './app.mjs'
import { notice, tag, eyebrow, card } from './kit.mjs'
const status = 'Open. No decision recorded.'
export const register = [
  {
    topic: 'Lender of record',
    decision: 'Which licensed lender makes the loan and owns the debt?',
    owner: 'Founder',
    evidence: [
      'The lender’s licence, checked with its issuer',
      'Draft terms and counsel’s view of Valo’s role',
    ],
    status,
    stops: 'No real application can be taken.',
  },
  {
    topic: 'Permissions',
    decision: 'Which licences or approvals does each party need first?',
    owner: 'Nigerian counsel',
    evidence: [
      'Counsel’s answers to the public rule questions below',
      'Proof that each permission is in force',
    ],
    status,
    stops: 'No live service, marketing or lender agreement can begin.',
  },
  {
    topic: 'Complaints',
    decision: 'Who answers a complaint, how quickly, and where can it go next?',
    owner: 'Operations lead',
    evidence: [
      'A process and response times agreed with the lender',
      'A tested route for missing payments and disputed decisions',
    ],
    status,
    stops: 'No borrower can be accepted.',
  },
  {
    topic: 'Data roles',
    decision: 'Who decides how personal data is used, and who handles it?',
    owner: 'Data protection lead',
    evidence: [
      'A signed statement of who is controller and who is processor',
      'A lawful reason and a deletion date for each item',
    ],
    status,
    stops: 'No real name, statement or phone number can be collected.',
  },
  {
    topic: 'Pricing',
    decision: 'What is the full price to the owner, and how is it shown?',
    owner: 'Lending lead',
    evidence: [
      `Price limits approved by the lender. The ${maxBps / 100}% limit here is a placeholder`,
      'A yearly rate by the method counsel confirms',
      'First-user results that show people can explain the total',
    ],
    status,
    stops: 'No real quote can be shown.',
  },
  {
    topic: 'Funding costs',
    decision: 'Who funds the lender, at what cost and in which currency?',
    owner: 'Treasury lead',
    evidence: [
      'Written terms for rate, fees, reserves and end date',
      'A measured cost per order that the fee can cover',
      'Counsel’s view on custody and investors before any pool',
    ],
    status,
    stops: 'No capital can be called available.',
  },
  {
    topic: 'Losses',
    decision: 'Who loses money first when an order is not repaid?',
    owner: 'Risk lead',
    evidence: [
      'Signed terms for default, losses and recoveries',
      'One full loss worked through. ₦2,000,000 is over 13 lender margins of ₦150,000',
    ],
    status,
    stops: 'Every funding route is rejected.',
  },
  {
    topic: 'Live controls',
    decision: 'Is the service safe enough to hold one real record?',
    owner: 'Platform lead',
    evidence: [
      'An independent review of design and access',
      'Tested backups, reconciliation and audit history',
      'A rehearsed plan for a data leak or an outage',
    ],
    status,
    stops: 'No real record can enter the system.',
  },
]
// The document has the links, because the app opens no outside page.
export const checked = '26 December 2026'
export const rules = [
  {
    name: 'Consumer Protection Regulations 2019, section 4.4.3',
    site: 'Central Bank of Nigeria, cbn.gov.ng',
    says: 'Credit contracts from institutions it regulates must state charges, an annual percentage rate and how to complain.',
    ask: 'Does this cover the lender and this loan, and is the 2019 text current? Its formula differs from this demo’s annual cost.',
  },
  {
    name: 'Data Protection Act 2023, section 37',
    site: 'Nigeria Data Protection Commission, ndpc.gov.ng',
    says:
      'A person has the right not to be subject to a decision based solely on automated processing ' +
      'with legal or similar effects. Exceptions apply.',
    ask: 'Would any step here count, and what human review is needed?',
  },
  {
    name: 'Digital, Electronic, Online or Non-traditional Consumer Lending Regulations 2025',
    site: 'Federal Competition and Consumer Protection Commission, fccpc.gov.ng',
    says: 'Lenders and partners offering unsecured consumer loans by digital means need the Commission’s approval.',
    ask: 'Does a stock loan to a business count as consumer lending, and does Valo’s role need approval?',
  },
  {
    name: 'Investments and Securities Act 2025, and a notice of 10 December 2026',
    site: 'Securities and Exchange Commission, sec.gov.ng',
    says:
      'The Act lists virtual and digital assets as securities. ' +
      'The notice says running a digital asset exchange without registration is unlawful.',
    ask: 'Would a pool, its tokens or its custody need registration, and who could take part?',
  },
]
const undecided = r => r.status.startsWith('Open')
const open = () => register.filter(undecided).length
export const decisions = () => ({
  title: 'Before any live pilot',
  sub: `${open()} of ${register.length} decisions are open.`,
  body:
    `<div class="stack">
  ${notice(
    '<b>A live pilot needs fresh approval, ' +
      'and professional legal and regulatory review.</b> Nothing here is legal advice or ' +
      'permission to start.',
  )}
  <ol class="stack decisions-list" role="list">${register
    .map(
      (r, i) =>
        `<li class="card even"><div class="stack">${eyebrow(
          '0' + (i + 1),
          r.topic,
        )}<h2>${r.decision}</h2><p>Proposed owner: <b>${r.owner}</b></p><p>${tag(
          r.status,
          undecided(r) ? 'wait' : '',
        )}</p></div><div class="stack"><h3>Evidence required</h3><ul>${r.evidence
          .map(e => `<li>${e}.</li>`)
          .join('')}</ul><p><b>Without it:</b> ${r.stops}</p></div></li>`,
    )
    .join('')}</ol>
  <h2>Public rules to ask counsel about</h2>` +
    `<p>Read on each publisher’s site on ${checked}. Counsel must say if any applies. ` +
    `Links are in docs/Decision-register.md.</p>
  <div class="even">${rules
    .map(r =>
      card(
        `<h3>${r.name}</h3><p class="small">${r.site}</p><p>${r.says}</p><p><b>Question for counsel:</b> ${r.ask}</p>`,
      ),
    )
    .join('')}</div></div>`,
})
app.use({
  help: {
    decisions: '<p>Each decision needs an owner and evidence before anyone uses real money.</p>',
  },
})
