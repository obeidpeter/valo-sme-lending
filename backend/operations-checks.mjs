import assert from 'node:assert/strict'
import { transaction } from './db.mjs'
import { servicingFixtures } from './servicing-checks.mjs'

const dashboard = '/v1/operations'
const reports = '/v1/reports'
const period = (from, to = from) => reports + '?from=' + from + '&to=' + to
const administration = a => '/v1/smes/' + a.shop.id + '/administration'
const controls = (version, paused, limitKobo = null) => ({
  version,
  paused,
  limitKobo,
  reason: 'Review concentration risk',
})
const collections = a => a.resource + '/collections'
const log = (page, action, changes = {}) => ({
  version: page.version,
  servicingVersion: page.servicingVersion,
  action,
  note: 'Private collections entry',
  ...changes,
})

// The signed fixture has three instalments, with one kobo less in the final charge.
const principal = 25000050
const charge = 2250005
const total = principal + charge
const first = 9083352

export async function checkOperations(t, context) {
  const { expect, request, pool, account, token, admin, url, prepareApproval, order, review } =
    context
  const { funded, ageLoan, start, prepare, action, shift, step, line, match, correction } =
    servicingFixtures(context)
  const scoped = (actor, statement, params = [], role = 'reviewer') =>
    transaction(pool, async db => {
      await db.query('SET LOCAL ROLE valo_api')
      await db.query("SELECT set_config('pilot.actor',$1,true), set_config('pilot.role',$2,true)", [
        actor.id,
        role,
      ])
      return db.query(statement, params)
    })

  await t.test(
    'operations follow current assignments across intake, reconciliation and ageing',
    async () => {
      const a = await funded(61)
      const b = await funded(30)
      const other = await account('reviewer')
      const weak = await token(a.reviewer.subject)
      for (const route of [dashboard, reports]) {
        await expect(null, route, 401)
        await expect(a.borrower, route, 403)
        await expect(weak, route, 403)
        await expect(a.lender, route, 405, {})
        await expect(a.lender, route + '?smeId=' + b.shop.id, 400)
      }
      const empty = await expect(other.auth, dashboard, 200)
      assert.equal(empty.totals.smeCount, 0)
      assert.equal(empty.totals.par30Bps, null)
      assert.deepEqual(empty.businesses, [])
      assert.deepEqual(empty.work, [])
      assert.deepEqual(empty.cases, [])
      const pending = line(a.asOf, first)
      const { id } = await a.post(step(0, 'record', pending))
      const loans = '/v1/smes/' + b.shop.id + '/loans'
      const submitted = await expect(b.borrower, loans, 201, order)
      const reviewing = await expect(b.borrower, loans, 201, order)
      await expect(b.lender, loans + '/' + reviewing.id + '/transitions', 200, review)
      const read = () => expect(a.lender, dashboard, 200)
      const mine = await read()
      assert.equal(mine.businesses.length, 1)
      assert.equal(mine.businesses[0].smeId, a.shop.id)
      assert.equal(mine.businesses[0].canAdmin, false)
      assert.equal(mine.totals.par30Bps, 10000)
      const idle = await expect(a.borrower, '/v1/smes', 201, { name: 'Another shop' })
      await admin('grant', a.reviewer.subject, b.shop.id)
      await admin('grant', a.reviewer.subject, idle.id)
      const page = await read()
      assert.deepEqual(page.totals, {
        smeCount: 3,
        applicationCount: 4,
        approvedCount: 2,
        disbursedCount: 2,
        activeCount: 2,
        repaidCount: 0,
        overdueCount: 1,
        disbursedKobo: principal * 2,
        outstandingKobo: total * 2,
        principalOutstandingKobo: principal * 2,
        chargeOutstandingKobo: charge * 2,
        paidKobo: 0,
        overdueKobo: first * 2,
        pendingKobo: first,
        reviewCount: 1,
        par30Kobo: principal,
        par30Bps: 5000,
      })
      assert.equal(page.trend.length, 6)
      assert.equal(page.trend[0].disbursedKobo, 0)
      assert.equal(page.trend[0].par30Bps, null)
      assert.equal(page.trend.at(-1).principalOutstandingKobo, page.totals.principalOutstandingKobo)
      assert.equal(page.trend.at(-1).par30Bps, page.totals.par30Bps)
      assert.deepEqual(
        page.ageing.map(row => [row.band, row.count, row.overdueKobo]),
        [
          ['current', 1, 0],
          ['1-30', 0, 0],
          ['31-60', 1, first * 2],
          ['61-90', 0, 0],
          ['91+', 0, 0],
        ],
      )
      assert.equal(page.businesses.find(item => item.smeId === idle.id).committedKobo, 0)
      assert.deepEqual(
        page.work.map(row => [row.loanId, row.stage, row.reviewCount]),
        [
          [a.loan.id, 'reconciliation', 1],
          [submitted.id, 'submitted', 0],
          [reviewing.id, 'in_review', 0],
        ],
      )
      assert.deepEqual(
        page.cases.map(row => row.loanId),
        [a.loan.id],
      )
      await a.grant()
      await a.check(match(1, id, pending))
      await b.grant()
      await b.apply(0, total)
      const updated = await read()
      assert.equal(updated.totals.par30Bps, 0)
      assert.equal(updated.totals.paidKobo, first + total)
      assert.equal(updated.totals.repaidCount, 1)
      assert.equal(updated.totals.activeCount, 1)
      assert.equal(
        updated.businesses.find(item => item.smeId === a.shop.id).committedKobo,
        16666700,
      )
      assert.equal(updated.work.length, 2)
      assert.equal(updated.cases[0].daysPastDue, 1)
      const report = await expect(a.lender, period(shift(a.asOf, -62), a.asOf), 200)
      assert.equal(report.loans.length, 2)
      assert.equal(report.totals.netKobo, updated.totals.paidKobo)
      assert.equal(report.totals.closingPrincipalKobo, updated.totals.principalOutstandingKobo)
      assert.equal(report.totals.closingChargeKobo, updated.totals.chargeOutstandingKobo)
      const byBusiness = period(shift(a.asOf, -62), a.asOf) + '&smeId=' + b.shop.id
      const scopedReport = await expect(a.lender, byBusiness, 200)
      assert.equal(scopedReport.smeId, b.shop.id)
      assert.equal(scopedReport.totals.netKobo, total)
      assert.equal(scopedReport.totals.closingPrincipalKobo, 0)
      assert.equal(scopedReport.loans.length, 1)
      assert.ok(scopedReport.entries.length > 0)
      assert.ok(scopedReport.entries.every(row => row.smeId === b.shop.id))
      assert.ok(!JSON.stringify(scopedReport).includes(a.loan.id))
      await expect(a.lender, byBusiness + '&smeId=' + b.shop.id, 400)
      await admin('revoke', a.reviewer.subject, b.shop.id)
      await expect(a.lender, byBusiness, 404)
      assert.deepEqual((await read()).work, [])
      assert.deepEqual(
        (await expect(a.lender, reports, 200)).loans.map(row => row.loanId),
        [a.loan.id],
      )
    },
  )

  await t.test(
    'financial periods use Lagos posting days and preserve balances across a later reversal',
    async () => {
      const a = await funded(7)
      await a.grant()
      const today = a.asOf
      const startOn = shift(today, -7)
      const yesterday = shift(today, -1)
      const report = (from, to = from) => expect(a.lender, period(from, to), 200)
      for (const path of [
        reports + '?from=' + today,
        reports + '?to=' + today,
        period(yesterday) + '&to=' + today,
        period(today) + '&smeId=',
        period(today) + '&smeId=invalid',
        period(today) + '&other=invalid',
        period('2026-02-30'),
        period(today, yesterday),
        period(shift(today, 1)),
        period('yesterday', today),
      ])
        await expect(a.lender, path, 400)
      const month = await expect(a.lender, reports, 200)
      assert.equal(month.from, today.slice(0, 8) + '01')
      assert.equal(month.to, today)
      const id = await a.apply(0, first, shift(today, -6))
      await a.apply(2, total - first, shift(today, -5))
      // At 00:05 in Lagos the UTC date is still the previous day.
      await pool.query(
        `UPDATE pilot.servicing_events
       SET recorded_at=($2::date + time '00:05' + version * interval '1 second') AT TIME ZONE 'Africa/Lagos'
       WHERE loan_id=$1`,
        [a.loan.id, yesterday],
      )
      await a.post(correction(4, id))
      const before = await report(yesterday)
      assert.equal(before.totals.openingPrincipalKobo, principal)
      assert.equal(before.totals.openingChargeKobo, charge)
      assert.equal(before.totals.receiptsKobo, total)
      assert.equal(before.totals.closingPrincipalKobo, 0)
      assert.equal(before.totals.closingChargeKobo, 0)
      assert.equal(before.entries.length, 2)
      assert.equal(before.entries[0].postedOn, yesterday)
      assert.equal((await report(today)).entries.length, 0)
      await a.check(step(5, 'reverse', { paymentId: id }))
      await a.post(step(6, 'record', line(today, 1)))
      assert.deepEqual(await report(yesterday), before)
      const day = await report(today)
      assert.deepEqual(day.totals, {
        openingPrincipalKobo: 0,
        openingChargeKobo: 0,
        disbursedKobo: 0,
        newChargeKobo: 0,
        receiptsKobo: 0,
        reversalsKobo: first,
        netKobo: -first,
        principalPaidKobo: -8333351,
        chargePaidKobo: -750001,
        closingPrincipalKobo: 8333351,
        closingChargeKobo: 750001,
      })
      assert.deepEqual((await report(shift(startOn, -1))).loans, [])
      const all = await report(startOn, today)
      assert.deepEqual(all.totals, {
        openingPrincipalKobo: 0,
        openingChargeKobo: 0,
        disbursedKobo: principal,
        newChargeKobo: charge,
        receiptsKobo: total,
        reversalsKobo: first,
        netKobo: total - first,
        principalPaidKobo: 16666699,
        chargePaidKobo: 1500004,
        closingPrincipalKobo: 8333351,
        closingChargeKobo: 750001,
      })
      assert.equal(all.loans[0].loanId, a.loan.id)
      assert.equal(all.loans[0].netKobo, all.totals.netKobo)
      assert.deepEqual(
        all.entries.map(row => [row.action, row.amountKobo]),
        [
          ['disbursed', principal],
          ['reconcile', first],
          ['reconcile', total - first],
          ['reverse', first],
        ],
      )
      assert.equal(all.entries.at(-1).reference, all.entries[1].reference)
      assert.match(all.entries[0].reference, /^SIM-/)
      await admin('grant-admin', a.reviewer.subject, a.shop.id)
      const limits = await expect(a.lender, administration(a), 200)
      assert.equal(limits.committedKobo, all.totals.closingPrincipalKobo)
      assert.doesNotMatch(
        JSON.stringify(all),
        /wrong application|rationale|registrationNumber|representative/,
      )
    },
  )

  await t.test(
    'pilot controls need an explicit grant and changes are versioned, private and immutable',
    async () => {
      const a = await start()
      const other = await account('reviewer')
      const path = administration(a)
      const pause = controls(0, true)
      await expect(a.borrower, path, 403)
      await expect(a.lender, path, 403, pause)
      await expect(other.auth, path, 404)
      await assert.rejects(admin('grant-admin', other.subject, a.shop.id))
      await assert.rejects(admin('grant-admin', a.owner.subject, a.shop.id))
      await admin('grant-admin', a.reviewer.subject, a.shop.id)
      await expect(await token(a.reviewer.subject), path, 403, pause)
      const read = () => expect(a.lender, path, 200)
      assert.equal((await read()).version, 0)
      for (const changes of [
        { version: null },
        { paused: 1 },
        { limitKobo: 0 },
        { limitKobo: '100' },
        { reason: ' ' },
        { reason: 'x'.repeat(501) },
        { accountId: other.id },
      ])
        await expect(a.lender, path, 400, { ...pause, ...changes })
      await expect(a.lender, path, 409, controls(0, false))
      const results = await Promise.all([
        request(a.lender, path, pause),
        request(a.lender, path, controls(0, false, principal)),
      ])
      assert.deepEqual(results.map(item => item.status).sort(), [200, 409])
      const updated = await read()
      assert.equal(updated.version, 1)
      assert.equal(updated.history.length, 1)
      assert.equal(updated.history[0].reason, pause.reason)
      assert.equal(updated.history[0].actorId, a.reviewer.id)
      assert.equal(updated.paused, results[0].status === 200)
      await expect(a.lender, path, 200, controls(1, false))
      assert.deepEqual(
        (await read()).history.map(row => row.version),
        [2, 1],
      )
      await admin('grant', other.subject, a.shop.id)
      await expect(other.auth, path, 403)
      assert.doesNotMatch(
        JSON.stringify(await expect(other.auth, dashboard, 200)),
        /concentration risk/,
      )
      const history = 'SELECT version FROM pilot.pilot_controls WHERE sme_id=$1'
      assert.equal((await scoped(a.reviewer, history, [a.shop.id])).rowCount, 2)
      assert.equal((await scoped(a.owner, history, [a.shop.id], 'owner')).rowCount, 0)
      assert.equal((await scoped(other, history, [a.shop.id])).rowCount, 0)
      await assert.rejects(
        scoped(
          other,
          `INSERT INTO pilot.pilot_controls (sme_id,version,actor_id,paused,reason)
         VALUES ($1,1,pilot.actor(),true,'Review required')`,
          [a.shop.id],
        ),
        { code: '42501' },
      )
      for (const statement of [
        'UPDATE pilot.pilot_controls SET paused=false WHERE false',
        'DELETE FROM pilot.pilot_controls WHERE false',
        'DELETE FROM pilot.administration_grants WHERE false',
      ])
        await assert.rejects(scoped(a.reviewer, statement), { code: '42501' })
      await admin('revoke-admin', a.reviewer.subject, a.shop.id)
      await expect(a.lender, path, 403)
      await admin('grant-admin', a.reviewer.subject, a.shop.id)
      await admin('revoke', a.reviewer.subject, a.shop.id)
      await admin('grant', a.reviewer.subject, a.shop.id)
      await expect(a.lender, path, 403)
    },
  )

  await t.test(
    'controls gate approvals and subsequent offers against total committed principal',
    async () => {
      const a = await start()
      await a.onboard()
      const path = administration(a)
      await admin('grant-admin', a.reviewer.subject, a.shop.id)
      const set = (version, paused, cap = null) =>
        expect(a.lender, path, 200, controls(version, paused, cap))
      const committed = async () => (await expect(a.lender, path, 200)).committedKobo
      const application = async file => {
        const transitions = file.resource + '/transitions'
        await expect(a.lender, transitions, 200, review)
        const evidence = await prepareApproval(url, expect, a.owner, a.reviewer, file.loan)
        return status =>
          expect(a.lender, transitions, status, { status: 'approved', version: 2, ...evidence })
      }
      const approve = await application(a)
      await set(0, true)
      await approve(409)
      await set(1, false, principal - 1)
      await approve(409)
      assert.equal(await committed(), 0)
      await set(2, false, principal)
      await approve(200)
      assert.equal(await committed(), principal)
      const issue = {
        version: 0,
        action: 'issue',
        confirmed: true,
        supplier: 'Example',
        invoiceRef: 'INV-301',
      }
      await set(3, true)
      await expect(a.lender, a.funding, 409, issue)
      await set(4, false, principal)
      await expect(a.lender, a.funding, 200, issue)
      const offered = await a.read()
      const item = (await expect(a.lender, dashboard, 200)).work[0]
      assert.equal(item.stage, 'offered')
      assert.equal(item.expiresAt, offered.offer.expiresAt)
      const approveNext = await application(await start(a))
      await approveNext(409)
      await set(5, false, principal * 2)
      await approveNext(200)
      assert.equal(await committed(), principal * 2)
      await set(6, true)
      await expect(a.borrower, a.funding, 409, action(offered, 'accept'))
      await expect(
        a.borrower,
        a.funding,
        200,
        action(offered, 'reject', { reason: 'No longer needed' }),
      )
      assert.equal(await committed(), principal)
    },
  )

  await t.test(
    'the release checker cannot bypass a pause or a lowered cap, and servicing continues',
    async () => {
      const a = await start()
      const prepared = await prepare(a)
      await expect(a.lender, collections(a), 409)
      const checker = await account('reviewer')
      const path = administration(a)
      await admin('grant-admin', a.reviewer.subject, a.shop.id)
      await admin('grant', checker.subject, a.shop.id)
      await admin('grant-release', checker.subject, a.shop.id)
      await a.openInvoice(checker.auth)
      const pay = action(prepared, 'disburse')
      await expect(a.lender, path, 200, controls(0, true))
      await expect(checker.auth, a.funding, 409, pay)
      await assert.rejects(
        scoped(
          checker,
          `INSERT INTO pilot.funding_events (sme_id,loan_id,offer_id,version,status,actor_id,confirmed)
       VALUES ($1,$2,$3,5,'disbursed',pilot.actor(),true)`,
          [a.shop.id, a.loan.id, prepared.offer.id],
        ),
        { code: 'V0001' },
      )
      await expect(a.lender, path, 200, controls(1, false, principal - 1))
      await expect(checker.auth, a.funding, 409, pay)
      assert.equal((await a.read()).status, 'prepared')
      await expect(a.lender, path, 200, controls(2, false, principal))
      const disbursed = await funded(0, a, prepared)
      await expect(a.lender, path, 200, controls(3, true))
      await disbursed.grant()
      await disbursed.apply(0, total)
      assert.equal((await expect(a.lender, path, 200)).committedKobo, 0)
    },
  )

  await t.test(
    'collectors claim once, hand off with an audit trail and lose access on revocation',
    async () => {
      const a = await funded(30)
      const path = collections(a)
      const stranger = await account('reviewer')
      const read = (auth = a.lender) => expect(auth, path, 200)
      const current = await read()
      assert.deepEqual(current.actions, [])
      const claim = log(current, 'claim')
      await expect(a.borrower, path, 403)
      await expect(a.borrower, path, 403, claim)
      await expect(await token(a.reviewer.subject), path, 403, claim)
      await expect(stranger.auth, path, 404, claim)
      await expect(a.lender, path, 409, claim)
      await ageLoan(a.loan, 31)
      assert.deepEqual((await read()).actions, ['claim'])
      for (const changes of [
        { action: 'assign' },
        { note: '' },
        { note: 'x'.repeat(501) },
        { assigneeId: stranger.id },
        { amountKobo: 1 },
      ])
        await expect(a.lender, path, 400, { ...claim, ...changes })
      const participants = [a.reviewer, a.checker]
      const results = await Promise.all(participants.map(actor => request(actor.auth, path, claim)))
      assert.deepEqual(results.map(row => row.status).sort(), [200, 409])
      const winner = participants[results.findIndex(row => row.status === 200)]
      const colleague = participants.find(actor => actor !== winner)
      const assigned = await read(winner.auth)
      assert.equal(assigned.version, 1)
      assert.equal(assigned.servicingVersion, 0)
      assert.equal(assigned.assigneeId, winner.id)
      assert.equal(assigned.mine, true)
      assert.equal((await read(colleague.auth)).mine, false)
      const release = log(assigned, 'release')
      await expect(colleague.auth, path, 403, release)
      await expect(colleague.auth, path, 403, log(assigned, 'contacted', { followUpOn: a.asOf }))
      const statement = await a.read(colleague.auth)
      assert.ok(statement.actions.includes('record'))
      assert.ok(!statement.actions.includes('follow_up'))
      await expect(
        colleague.auth,
        a.path,
        403,
        step(statement.version, 'follow_up', {
          kind: 'contacted',
          note: 'Contact outside the case',
          followUpOn: a.asOf,
        }),
      )
      await assert.rejects(
        scoped(
          colleague,
          `INSERT INTO pilot.servicing_events
            (sme_id,loan_id,version,actor_id,action,confirmed,kind,reason,follow_up_on)
           VALUES ($1,$2,1,pilot.actor(),'follow_up',true,'contacted','Contact outside the case',$3)`,
          [a.shop.id, a.loan.id, a.asOf],
        ),
        { code: '42501' },
      )
      await admin('grant-admin', colleague.subject, a.shop.id)
      await expect(colleague.auth, path, 200, release)
      const available = await read()
      assert.equal(available.assigneeId, null)
      assert.deepEqual(
        available.history.map(event => event.action),
        ['release', 'claim'],
      )
      await expect(winner.auth, path, 200, log(available, 'claim'))
      await admin('revoke', winner.subject, a.shop.id)
      await expect(winner.auth, path, 404)
      assert.ok((await read(colleague.auth)).actions.includes('claim'))
      const history = 'SELECT version FROM pilot.collection_events WHERE loan_id=$1'
      assert.equal((await scoped(a.owner, history, [a.loan.id], 'owner')).rowCount, 0)
      assert.equal((await scoped(winner, history, [a.loan.id])).rowCount, 0)
      assert.equal((await scoped(colleague, history, [a.loan.id])).rowCount, 3)
      await admin('grant', winner.subject, a.shop.id)
      assert.equal((await read(winner.auth)).assigneeId, null)
      for (const sql of [
        'UPDATE pilot.collection_events SET version=1 WHERE false',
        'DELETE FROM pilot.collection_events WHERE false',
      ])
        await assert.rejects(scoped(colleague, sql), { code: '42501' })
    },
  )

  await t.test(
    'collection history includes legacy notes and promises count only subsequent confirmed receipts',
    async () => {
      const a = await funded(75)
      await a.grant()
      const path = collections(a)
      const read = () => expect(a.lender, path, 200)
      const queue = () => expect(a.lender, dashboard, 200)
      const due = shift(a.asOf, 1)
      await a.post(
        step(0, 'follow_up', { kind: 'contacted', note: 'Legacy note', followUpOn: due }),
      )
      const initial = await read()
      assert.equal(initial.history[0].note, 'Legacy note')
      await expect(a.lender, path, 200, log(initial, 'claim'))
      const assigned = await read()
      const promise = page => log(page, 'promise', { amountKobo: first, followUpOn: due })
      for (const changes of [
        { amountKobo: 0 },
        { followUpOn: shift(a.asOf, -1) },
        { followUpOn: '2026-02-30' },
      ])
        await expect(a.lender, path, 400, { ...promise(assigned), ...changes })
      await expect(a.lender, path, 409, { ...promise(assigned), amountKobo: total + 1 })
      await a.apply(1, 1)
      await expect(a.lender, path, 409, promise(assigned))
      await expect(a.lender, path, 200, promise(await read()))
      const promised = await read()
      assert.equal(promised.servicingVersion, 4)
      assert.equal(promised.needsFollowUp, false)
      assert.deepEqual(promised.promise, {
        status: 'open',
        amountKobo: first,
        dueOn: due,
        paidKobo: 0,
      })
      assert.deepEqual((await queue()).cases[0].promise, promised.promise)
      await expect(a.lender, path, 409, promise(promised))
      const details = line(a.asOf, first)
      const { id } = await a.post(step(4, 'record', details))
      assert.equal((await read()).promise.paidKobo, 0)
      await a.check(match(5, id, details))
      assert.equal((await read()).promise.status, 'kept')
      await a.post(correction(6, id))
      await a.check(step(7, 'reverse', { paymentId: id }))
      assert.deepEqual((await read()).promise, promised.promise)
      await expect(a.lender, path, 200, log(await read(), 'escalated', { followUpOn: a.asOf }))
      const escalated = await read()
      assert.equal(escalated.kind, 'escalated')
      assert.equal(escalated.needsFollowUp, true)
      assert.equal(escalated.history.length, 4)
      assert.equal((await a.read()).followUps.length, 3)
      for (const page of [
        await queue(),
        await a.read(a.borrower),
        await expect(a.lender, reports, 200),
      ])
        assert.doesNotMatch(JSON.stringify(page), /Legacy note|Private collections entry/)
      await a.apply(9, 2 * first - 1)
      assert.deepEqual((await queue()).cases, [])
      const cured = await read()
      assert.equal(cured.overdueKobo, 0)
      assert.deepEqual(cured.actions, ['release'])
      assert.equal(cured.history.length, 4)
      await expect(a.lender, path, 200, log(cured, 'release'))
    },
  )

  await t.test(
    'missed promises stay visible when later receipts are backdated or follow-ups move',
    async () => {
      const a = await funded(130)
      await a.grant()
      const path = collections(a)
      const read = () => expect(a.lender, path, 200)
      await expect(a.lender, path, 200, log(await read(), 'claim'))
      const terms = { amountKobo: first, followUpOn: a.asOf }
      await expect(a.lender, path, 200, log(await read(), 'promise', terms))
      // Move the promise into yesterday in the disposable fixture only.
      for (const table of ['collection_events', 'servicing_events']) {
        await pool.query(
          `UPDATE pilot.${table} SET follow_up_on=follow_up_on-1, recorded_at=recorded_at-interval '1 day'
         WHERE loan_id=$1 AND follow_up_on IS NOT NULL`,
          [a.loan.id],
        )
      }
      await a.apply(1, first, shift(a.asOf, -1))
      await expect(
        a.lender,
        path,
        200,
        log(await read(), 'contacted', { followUpOn: shift(a.asOf, 2) }),
      )
      const item = (await expect(a.lender, dashboard, 200)).cases[0]
      assert.equal(item.needsFollowUp, true)
      assert.equal(item.promise.status, 'broken')
      assert.equal(item.promise.paidKobo, 0)
      const portfolio = await expect(a.lender, '/v1/servicing', 200)
      const loan = portfolio.loans.find(row => row.loanId === a.loan.id)
      assert.equal(loan.followUpOn, shift(a.asOf, 2))
      assert.equal(loan.needsFollowUp, true)
      assert.equal(Object.hasOwn(loan, 'promise'), false)
      await expect(a.lender, path, 200, log(await read(), 'promise', terms))
      assert.equal((await read()).promise.status, 'open')
    },
  )
}
