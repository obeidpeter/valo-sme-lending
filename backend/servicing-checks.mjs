import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { transaction } from './db.mjs'
import { fundingFixtures } from './funding-checks.mjs'

// The funded fixture has ₦250,000.50 of principal and a flat charge of ₦22,500.05.
const total = 27250055
const first = 9083352
const last = 9083351
const portfolio = '/v1/servicing'
const shift = (date, days) =>
  new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10)
const step = (version, action, fields = {}) => ({ version, action, confirmed: true, ...fields })
const line = (receivedOn, amountKobo = 10000000) => ({
  receivedOn,
  amountKobo,
  reference: 'Rcpt-' + randomUUID(),
})
const match = (version, paymentId, details) => step(version, 'reconcile', { paymentId, ...details })
const correction = (version, paymentId) =>
  step(version, 'request_reversal', { paymentId, reason: 'Recorded against the wrong application' })

export function servicingFixtures(context) {
  const { pool, expect, account, admin } = context
  const { start, prepare, action } = fundingFixtures(context)

  async function ageLoan(loan, days) {
    // Only the test database owner can move the simulated payment back in time.
    await pool.query(
      `UPDATE pilot.funding_events SET recorded_at=now()-$1::integer*interval '24 hours'
       WHERE loan_id=$2 AND status='disbursed'`,
      [days, loan.id],
    )
  }

  // Reach servicing via the same signed agreement and two-person release as the browser.
  async function funded(age = 0, file = null, prepared = null) {
    const a = file ?? (await start())
    const page = prepared ?? (await prepare(a))
    const checker = await account('reviewer')
    await pool.query('INSERT INTO pilot.memberships(account_id,sme_id) VALUES ($1,$2)', [
      checker.id,
      a.shop.id,
    ])
    await pool.query('INSERT INTO pilot.release_grants(account_id,sme_id) VALUES ($1,$2)', [
      checker.id,
      a.shop.id,
    ])
    await a.openInvoice(checker.auth)
    await expect(checker.auth, a.funding, 200, action(page, 'disburse'))
    if (age) await ageLoan(a.loan, age)
    const path = a.resource + '/servicing'
    const read = (auth = a.lender) => expect(auth, path, 200)
    const post = (body, status = 200, key = undefined) => expect(a.lender, path, status, body, key)
    const check = (body, status = 200, key = undefined) =>
      expect(checker.auth, path, status, body, key)
    const grant = () => admin('grant-reconcile', checker.subject, a.shop.id)
    const { asOf } = await read()
    async function apply(version, amount, date = asOf) {
      const details = line(date, amount)
      const { id } = await post(step(version, 'record', details))
      await check(match(version + 1, id, details))
      return id
    }
    return { ...a, path, read, post, check, checker, grant, asOf, apply }
  }

  return { funded, ageLoan, start, prepare, action, shift, step, line, match, correction }
}

export async function checkServicing(t, context) {
  const { pool, expect, account, request, token, admin } = context
  const { funded, ageLoan, start, prepare } = servicingFixtures(context)

  await t.test(
    'servicing starts at disbursement and requires current SME access and reviewer MFA',
    async () => {
      const file = await start()
      const path = file.resource + '/servicing'
      await expect(file.lender, path, 409)
      const page = await prepare(file)
      await expect(file.lender, path, 409)
      await expect(file.lender, path, 409, step(0, 'record', line('2026-01-01')))
      assert.deepEqual((await expect(file.lender, portfolio, 200)).loans, [])
      const a = await funded(0, file, page)
      const body = step(0, 'record', line(a.asOf))
      const stranger = await account('reviewer')
      await expect(null, path, 401)
      await expect(await token(a.reviewer.subject), path, 403)
      await expect(stranger.auth, path, 404)
      await expect(stranger.auth, path, 404, body)
      await expect(a.borrower, path, 403, body)
      await expect(a.borrower, portfolio, 403)
      await expect(a.lender, portfolio, 405, body)
      assert.deepEqual((await expect(stranger.auth, portfolio, 200)).loans, [])
      const current = await a.read(a.borrower)
      assert.equal(current.version, 0)
      assert.equal(current.status, 'current')
      assert.equal(current.principalOutstandingKobo, 25000050)
      assert.equal(current.chargeOutstandingKobo, 2250005)
      assert.equal(current.outstandingKobo, total)
      assert.equal(current.dueKobo, 0)
      assert.deepEqual(current.actions, [])
      const funding = await file.read()
      assert.deepEqual(
        current.schedule.map(i => i.dueDate),
        funding.disbursement.dueDates,
      )
      assert.deepEqual(
        current.schedule.map(i => i.amountKobo),
        funding.terms.instalmentsKobo,
      )
      assert.deepEqual(
        current.schedule.map(i => i.chargeKobo),
        [750002, 750002, 750001],
      )
      assert.deepEqual(
        current.schedule.map(i => i.principalKobo),
        [8333350, 8333350, 8333350],
      )
      const key = randomUUID()
      await a.post(body, 200, key)
      await admin('revoke', a.reviewer.subject, a.shop.id)
      await a.post(body, 404, key)
      assert.deepEqual((await expect(a.lender, portfolio, 200)).loans, [])
    },
  )

  await t.test(
    'pending receipts reserve capacity once and bind the reference, account, loan and request key',
    async () => {
      const a = await funded()
      const details = line(a.asOf)
      const body = step(0, 'record', details)
      await a.post(body, 400, '')
      for (const bad of [
        { confirmed: false },
        { amountKobo: 0 },
        { amountKobo: 0.1 },
        { amountKobo: '1000' },
        { receivedOn: '2026-02-30' },
        { receivedOn: shift(a.asOf, -2) },
        { receivedOn: shift(a.asOf, 1) },
        { reference: ' ' },
        { reference: '_bad' },
        { reference: 'x'.repeat(61) },
        { allocations: [] },
        { status: 'reconciled' },
      ])
        await a.post({ ...body, ...bad }, 400)
      await a.post({ ...body, amountKobo: total + 1 }, 409)
      const key = randomUUID()
      const record = () => a.post(body, 200, key)
      const [saved, retry] = await Promise.all([record(), record()])
      assert.deepEqual(retry, saved)
      assert.equal(saved.version, 1)
      await a.post({ ...body, amountKobo: 1 }, 409, key)
      await expect(a.lender, a.funding, 409, body, key)
      await a.post(
        step(1, 'record', { ...details, reference: details.reference.toUpperCase() }),
        409,
      )
      await a.post(step(1, 'record', line(a.asOf, total - details.amountKobo + 1)), 409)
      const current = await a.read()
      assert.equal(current.payments.length, 1)
      assert.equal(current.payments[0].id, saved.id)
      assert.equal(current.payments[0].status, 'pending')
      assert.equal(current.payments[0].reference, details.reference.toUpperCase())
      assert.equal(current.pendingCount, 1)
      assert.equal(current.pendingKobo, details.amountKobo)
      assert.equal(current.outstandingKobo, total)
      const owner = await a.read(a.borrower)
      assert.deepEqual(owner.payments, [])
      assert.equal(owner.pendingKobo, 0)
      assert.equal(owner.reviewCount, 0)
      const other = await funded(1)
      await other.post(step(0, 'record', details), 409)
      await a.grant()
      const reject = step(1, 'reject', {
        paymentId: saved.id,
        reason: 'No matching line on statement',
      })
      await a.check({ ...reject, reason: ' ' }, 400)
      await a.check(reject)
      assert.equal((await a.read()).payments[0].status, 'rejected')
      assert.equal((await a.read()).pendingKobo, 0)
      assert.deepEqual(await record(), saved)
      await other.post(step(0, 'record', details))
      assert.deepEqual((await a.read(a.borrower)).payments, [])

      // SME locks are independent. A shared statement reference still has one winner.
      const shared = line(a.asOf, 1)
      const race = await Promise.all([
        request(a.lender, a.path, step(2, 'record', shared)),
        request(other.lender, other.path, step(1, 'record', shared)),
      ])
      assert.deepEqual(race.map(r => r.status).sort(), [200, 409])
      await admin('grant', a.reviewer.subject, other.shop.id)
      const queue = await expect(a.lender, portfolio, 200)
      assert.deepEqual(
        new Set(queue.loans.map(item => item.loanId)),
        new Set([a.loan.id, other.loan.id]),
      )
      assert.equal(
        queue.loans.reduce((sum, item) => sum + item.pendingKobo, 0),
        details.amountKobo + 1,
      )
    },
  )

  await t.test(
    'reconciliation requires a different authorised reviewer and an exact statement match',
    async () => {
      const a = await funded(5)
      const details = line(a.asOf)
      const { id } = await a.post(step(0, 'record', details))
      const reconcile = match(1, id, details)
      await a.check(reconcile, 403)
      await admin('grant-reconcile', a.reviewer.subject, a.shop.id)
      await a.post(reconcile, 403)
      await a.grant()
      for (const wrong of [
        { amountKobo: details.amountKobo + 1 },
        { reference: 'different' },
        { receivedOn: shift(a.asOf, -1) },
      ])
        await a.check({ ...reconcile, ...wrong }, 409)
      assert.equal((await a.read()).payments[0].status, 'pending')
      await admin('revoke-reconcile', a.checker.subject, a.shop.id)
      await a.check(reconcile, 403)
      const second = await account('reviewer')
      await assert.rejects(admin('grant-reconcile', second.subject, a.shop.id))
      await assert.rejects(admin('grant-reconcile', a.owner.subject, a.shop.id))
      await admin('grant', second.subject, a.shop.id)
      await admin('grant-reconcile', second.subject, a.shop.id)
      await admin('revoke', second.subject, a.shop.id)
      await admin('grant', second.subject, a.shop.id)
      await expect(second.auth, a.path, 403, reconcile)
      await admin('grant-reconcile', second.subject, a.shop.id)
      const statement = { ...reconcile, reference: details.reference.toUpperCase() }
      const keys = [randomUUID(), randomUUID()]
      const results = await Promise.all(
        keys.map(key => request(second.auth, a.path, statement, key)),
      )
      assert.deepEqual(results.map(r => r.status).sort(), [200, 409])
      const winner = results.findIndex(r => r.status === 200)
      assert.deepEqual(
        await expect(second.auth, a.path, 200, statement, keys[winner]),
        results[winner].data,
      )
      const paid = await a.read()
      assert.equal(paid.paidKobo, 10000000)
      assert.equal(paid.outstandingKobo, 17250055)
      assert.equal(paid.principalOutstandingKobo, 16500054)
      assert.equal(paid.chargeOutstandingKobo, 750001)
      assert.equal(paid.pendingCount, 0)
      assert.equal(paid.payments[0].status, 'reconciled')
      assert.deepEqual(
        paid.payments[0].history.map(event => event.action),
        ['record', 'reconcile'],
      )
      assert.deepEqual(paid.payments[0].allocations, [
        { no: 1, chargeKobo: 750002, principalKobo: 8333350 },
        { no: 2, chargeKobo: 750002, principalKobo: 166646 },
      ])
      const owner = await a.read(a.borrower)
      assert.equal(owner.pendingCount, 0)
      assert.equal(owner.pendingKobo, 0)
      assert.equal(owner.reviewCount, 0)
      assert.deepEqual(owner.payments[0].allocations, paid.payments[0].allocations)
      assert.deepEqual(owner.payments[0].history, [])
      assert.deepEqual(owner.payments[0].actions, [])
    },
  )

  await t.test(
    'arrears begin after the due date and private follow-ups disappear from the queue on cure',
    async () => {
      const a = await funded(30)
      await a.grant()
      const due = await a.read()
      assert.equal(due.status, 'due_today')
      assert.equal(due.daysPastDue, 0)
      assert.equal(due.overdueKobo, 0)
      assert.equal(due.dueKobo, first)
      assert.equal(due.nextDueDate, a.asOf)
      const contact = {
        kind: 'promise',
        note: 'Private collections note',
        followUpOn: shift(a.asOf, 2),
      }
      const note = step(0, 'follow_up', contact)
      await a.post(note, 409)
      await ageLoan(a.loan, 75)
      const overdue = await a.read()
      assert.equal(overdue.status, 'overdue')
      assert.equal(overdue.daysPastDue, 45)
      assert.equal(overdue.overdueKobo, 2 * first)
      assert.equal((await expect(a.lender, portfolio, 200)).loans[0].needsFollowUp, true)
      assert.deepEqual(
        overdue.schedule.map(i => i.daysPastDue),
        [45, 15, 0],
      )
      assert.equal(overdue.nextDueDate, shift(a.asOf, -45))
      for (const bad of [
        { kind: 'unknown' },
        { note: '' },
        { note: 'x'.repeat(501) },
        { followUpOn: shift(a.asOf, -1) },
      ])
        await a.post({ ...note, ...bad }, 400)
      await a.post(note)
      assert.equal((await a.read(a.checker.auth)).followUps[0].note, contact.note)
      const queue = await expect(a.lender, portfolio, 200)
      assert.equal(queue.loans.length, 1)
      assert.equal(queue.loans[0].smeId, a.shop.id)
      assert.equal(queue.loans[0].loanId, a.loan.id)
      assert.equal(queue.loans[0].followUpOn, contact.followUpOn)
      assert.equal(queue.loans[0].needsFollowUp, false)
      assert.equal(queue.loans[0].daysPastDue, 45)
      assert.deepEqual(queue.loans[0].upcoming, {
        dueDate: shift(a.asOf, 15),
        amountKobo: last,
        daysAhead: 15,
      })
      const loanFile = await expect(a.borrower, a.resource, 200)
      assert.deepEqual(loanFile.servicing.upcoming, queue.loans[0].upcoming)
      assert.equal((await expect(a.lender, portfolio + '?after=' + a.loan.id, 200)).loans.length, 0)
      await expect(a.lender, portfolio + '?after=invalid', 400)
      const owner = await a.read(a.borrower)
      assert.deepEqual(owner.followUps, [])
      assert.equal(owner.followUpOn, null)
      assert.equal((await expect(a.borrower, a.resource, 200)).servicing.followUpOn, null)
      await a.apply(1, first + 1)
      const partial = await a.read()
      assert.equal(partial.daysPastDue, 15)
      assert.equal(partial.overdueKobo, first - 1)
      assert.equal(partial.nextDueKobo, first - 1)
      assert.equal(partial.chargeOutstandingKobo, 1500002)
      await a.apply(3, first - 1)
      const cured = await a.read()
      assert.equal(cured.status, 'current')
      assert.equal(cured.followUpOn, null)
      assert.equal(cured.followUps.length, 1)
      assert.equal(cured.dueKobo, 0)
      assert.equal(cured.nextDueDate, shift(a.asOf, 15))
      assert.equal(cured.outstandingKobo, last)
      assert.equal(await a.reserved(), last)
      const detail = await expect(a.lender, a.resource, 200)
      assert.equal(detail.servicing.status, 'current')
      assert.equal(detail.fundingStatus, 'disbursed')
      assert.equal(detail.status, 'approved')
    },
  )

  await t.test(
    'settlement and checked reversals reallocate later repayments and restore underwriting reserves',
    async () => {
      const a = await funded(91)
      await a.grant()
      await admin('grant-reconcile', a.reviewer.subject, a.shop.id)
      const firstLine = line(a.asOf, first)
      const { id } = await a.post(step(0, 'record', firstLine))
      await a.check(match(1, id, firstLine))
      const later = await a.apply(2, total - first, shift(a.asOf, -1))
      const settled = await a.read()
      assert.equal(settled.status, 'repaid')
      assert.equal(settled.paidKobo, total)
      assert.equal(settled.outstandingKobo, 0)
      assert.equal(settled.nextDueDate, null)
      assert.equal(settled.overdueKobo, 0)
      assert.equal(settled.daysPastDue, 0)
      assert.equal(await a.reserved(), 0)
      assert.deepEqual(
        settled.payments.find(p => p.id === later).allocations.map(i => i.no),
        [2, 3],
      )
      await a.post(step(4, 'record', line(a.asOf, 1)), 409)
      await a.post(correction(4, id))
      const pending = await a.read()
      assert.equal(pending.reviewCount, 1)
      assert.equal(pending.outstandingKobo, 0)
      assert.equal(pending.payments.find(p => p.id === id).status, 'reversal_pending')
      const customer = await a.read(a.borrower)
      assert.equal(customer.payments.find(p => p.id === id).status, 'reconciled')
      assert.doesNotMatch(JSON.stringify(customer), /wrong application|reversal_pending/)
      await a.post(step(5, 'reverse', { paymentId: id }), 403)
      await a.check(
        step(5, 'decline_reversal', { paymentId: id, reason: 'Investigating reference' }),
      )
      assert.equal((await a.read()).paidKobo, total)
      await a.post(correction(6, id))
      const key = randomUUID()
      const reverse = step(7, 'reverse', { paymentId: id })
      const accepted = await a.check(reverse, 200, key)
      assert.deepEqual(await a.check(reverse, 200, key), accepted)
      const repeated = await a.check({ ...reverse, version: 8 }, 409)
      assert.match(repeated.error, /already been reversed/)
      const reopened = await a.read()
      assert.equal(reopened.status, 'overdue')
      assert.equal(reopened.paidKobo, total - first)
      assert.equal(reopened.outstandingKobo, first)
      assert.equal(reopened.overdueKobo, first)
      assert.equal(reopened.daysPastDue, 31)
      assert.equal(reopened.chargeOutstandingKobo, 750001)
      assert.equal(await a.reserved(), last)
      assert.deepEqual(reopened.payments.find(p => p.id === later).allocations, [
        { no: 1, chargeKobo: 750002, principalKobo: 8333350 },
        { no: 2, chargeKobo: 750002, principalKobo: 8333349 },
      ])
      const reversed = (await a.read(a.borrower)).payments.find(p => p.id === id)
      assert.equal(reversed.status, 'reversed')
      assert.ok(Date.parse(reversed.reversedAt))
      assert.deepEqual(reversed.allocations, [])
      assert.deepEqual(reversed.history, [])
      const corrected = await a.post(step(8, 'record', firstLine))
      await a.check(match(9, corrected.id, firstLine))
      assert.equal((await a.read()).status, 'repaid')
      assert.equal(await a.reserved(), 0)
    },
  )

  await t.test(
    'database policies protect pending evidence and prevent edits or self-reconciliation',
    async () => {
      const a = await funded()
      const details = line(a.asOf)
      const { id } = await a.post(step(0, 'record', details))
      await a.grant()
      await admin('grant-reconcile', a.reviewer.subject, a.shop.id)
      const scoped = (actor, query) =>
        transaction(pool, async db => {
          await db.query('SET LOCAL ROLE valo_api')
          await db.query(
            "SELECT set_config('pilot.actor',$1,true),set_config('pilot.role',$2,true)",
            [actor.id, actor.id === a.owner.id ? 'owner' : 'reviewer'],
          )
          return query(db)
        })
      const events = db =>
        db.query('SELECT action FROM pilot.servicing_events WHERE loan_id=$1', [a.loan.id])
      assert.equal((await scoped(a.owner, events)).rowCount, 0)
      assert.deepEqual((await scoped(a.reviewer, events)).rows, [{ action: 'record' }])
      for (const statement of [
        'SELECT * FROM pilot.active_references',
        'UPDATE pilot.servicing_events SET amount_kobo=1 WHERE false',
        'DELETE FROM pilot.servicing_events WHERE false',
        'DELETE FROM pilot.reconciliation_grants WHERE false',
      ])
        await assert.rejects(
          scoped(a.reviewer, db => db.query(statement)),
          { code: '42501' },
        )
      // Simulate a faulty API passing its own match, then a second reviewer passing a mismatched amount.
      for (const [actor, amount] of [
        [a.reviewer, details.amountKobo],
        [a.checker, details.amountKobo + 1],
      ]) {
        await assert.rejects(
          scoped(actor, db =>
            db.query(
              `INSERT INTO pilot.servicing_events
         (sme_id,loan_id,version,actor_id,action,confirmed,payment_id,reference,amount_kobo,received_on)
         VALUES ($1,$2,2,pilot.actor(),'reconcile',true,$3,$4,$5,$6)`,
              [a.shop.id, a.loan.id, id, details.reference.toUpperCase(), amount, a.asOf],
            ),
          ),
          { code: '23514' },
        )
      }
      await a.check(match(1, id, details))
      assert.deepEqual((await scoped(a.owner, events)).rows, [{ action: 'reconcile' }])
    },
  )
}
