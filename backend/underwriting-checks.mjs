import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { calculate } from './affordability.mjs'
import { transaction } from './db.mjs'

// Valo's reference case. The bank summary and charge fit at 10% stress but not at 20%.
const rows = Array.from({ length: 6 }, () => [5250000, 100000, 3000000, 200000])
const rationale = 'Compared collections and scheduled commitments with the verified statement.'
const decision = saved => ({
  status: 'approved',
  version: 2,
  approvalRef: saved.approvalRef,
  assessmentId: saved.id,
})

async function inputs(expect, lender, path, approvalRef) {
  const { current, periods } = await expect(lender, path, 200)
  const facts = { version: 2, approvalRef, lastMonth: periods[0], rateBps: 900, rows }
  return { facts, previous: current?.id ?? null }
}

async function submission(expect, lender, path, approvalRef, changes = {}) {
  const { facts, previous } = await inputs(expect, lender, path, approvalRef)
  const data = { ...facts, ...changes }
  const { previewRef } = await expect(lender, path + '/preview', 200, data)
  return { ...data, previous, previewRef, rationale, confirmed: true }
}

export async function saveAssessment(expect, lender, resource, approvalRef) {
  const path = resource + '/underwriting'
  const body = await submission(expect, lender, path, approvalRef)
  return expect(lender, path, 200, body)
}

export async function checkUnderwriting(
  t,
  {
    url,
    request,
    expect,
    fixture,
    pool,
    token,
    admin,
    order,
    review,
    account,
    prepareEvidence,
    files,
  },
) {
  async function start(business) {
    const { owner, reviewer, path } = business
    const loan = await expect(owner.auth, path, 201, order)
    const resource = path + '/' + loan.id
    const credit = resource + '/underwriting'
    const transitions = resource + '/transitions'
    const lender = reviewer.auth
    await expect(lender, transitions, 200, review)
    const ref = await prepareEvidence(url, expect, owner, reviewer, loan)
    return { loan, resource, credit, transitions, lender, ref }
  }

  await t.test(
    'database affordability agrees with the displayed kobo figures at rounding boundaries',
    async () => {
      const equal = rows.map(() => [100, 0, 0, 0])
      const varied = rows.map((_, i) => [i < 3 ? 99 : 100, 0, i < 3 ? 10 : 11, i])
      for (const [principalKobo, rateBps, flow] of [
        [17822, 100, equal],
        [17823, 100, equal],
        [25000050, 1050, varied],
        [200000000, 900, rows],
      ]) {
        const result = calculate({ principalKobo, rateBps, rows: flow, committedKobo: 0 })
        const {
          rows: [sql],
        } = await pool.query(
          'SELECT pilot.peak_payment($1,$2) AS peak,pilot.stressed_ceiling($3) AS ceiling',
          [principalKobo, rateBps, flow],
        )
        assert.equal(Number(sql.peak), result.peakKobo)
        assert.equal(Number(sql.ceiling), result.scenarios[1].ceilingKobo)
      }
    },
  )

  await t.test(
    'only an assigned lender who opened the verified statement can underwrite',
    async () => {
      const business = await fixture()
      const { owner, reviewer, shop, path } = business
      const borrower = owner.auth
      const lender = reviewer.auth
      const other = await account('reviewer')
      const loan = await expect(borrower, path, 201, order)
      const resource = path + '/' + loan.id
      const credit = resource + '/underwriting'
      const preview = credit + '/preview'
      const transitions = resource + '/transitions'
      await expect(null, credit, 401)
      await expect(borrower, credit, 403)
      await expect(other.auth, credit, 404)
      await expect(await token(reviewer.subject), credit, 403)
      const { facts } = await inputs(expect, lender, credit, randomUUID())
      await expect(lender, preview, 409, facts)
      const ref = await prepareEvidence(url, expect, owner, reviewer, loan)
      facts.approvalRef = ref
      await expect(lender, preview, 409, facts)
      await expect(lender, transitions, 200, review)
      await admin('grant', other.subject, shop.id)
      await expect(other.auth, preview, 409, facts)
      await expect(borrower, preview, 403, facts)
      const body = await submission(expect, lender, credit, ref)
      await expect(borrower, credit, 403, body)
      const saved = await expect(lender, credit, 200, body)
      const different = await expect(other.auth, credit, 200)
      assert.deepEqual(different.history, [])
      assert.equal(different.current, null)
      assert.equal(different.ready, false)
      await expect(other.auth, transitions, 409, decision(saved))
      const api = files(url, expect, shop.id)
      const { documents } = await expect(other.auth, resource + '/verification', 200)
      await api.preview(other.auth, documents.find(d => d.kind === 'statement').id)
      await expect(other.auth, preview, 200, facts)
      await expect(other.auth, credit, 409, body)
      const publicLoan = await expect(borrower, resource, 200)
      assert.ok(!JSON.stringify(publicLoan).includes(rationale))
      await admin('revoke', reviewer.subject, shop.id)
      await expect(lender, credit, 404)
      await expect(lender, credit, 404, body)
      await expect(lender, transitions, 404, decision(saved))
    },
  )

  await t.test(
    'previews bind the submitted inputs, saves are retry-safe and newer assessments supersede old ones',
    async () => {
      const { credit, ref, lender, transitions } = await start(await fixture())
      const preview = credit + '/preview'
      const { facts } = await inputs(expect, lender, credit, ref)
      const approve = { status: 'approved', version: 2, approvalRef: ref }
      await expect(lender, transitions, 409, approve)
      for (const invalid of [
        { rows: rows.slice(1) },
        { rows: [[1, 2, 3, 4], ...rows.slice(1)] },
        { rateBps: 1201 },
        { principalKobo: 1 },
        { committedKobo: 0 },
        { eligible: true },
      ])
        await expect(lender, preview, 400, { ...facts, ...invalid })
      await expect(lender, preview, 409, { ...facts, version: 1 })
      await expect(lender, preview, 409, { ...facts, approvalRef: randomUUID() })
      const calculation = await expect(lender, preview, 200, facts)
      assert.equal(calculation.committedKobo, 0)
      assert.equal(calculation.result.risk, 'watch')
      assert.equal(calculation.result.eligible, true)
      assert.equal(calculation.result.peakKobo, 72666667)
      assert.equal(calculation.result.scenarios[1].ceilingKobo, 95666666)
      assert.equal(calculation.result.scenarios[2].gapKobo, -11333334)
      const body = {
        ...facts,
        previewRef: calculation.previewRef,
        previous: null,
        rationale,
        confirmed: true,
      }
      for (const invalid of [
        { confirmed: false },
        { rationale: '  ' },
        { result: calculation.result },
      ])
        await expect(lender, credit, 400, { ...body, ...invalid })
      await expect(lender, credit, 409, { ...body, rateBps: 800 })
      assert.equal((await expect(lender, credit, 200)).current, null)
      const [saved, retry] = await Promise.all([
        expect(lender, credit, 200, body),
        expect(lender, credit, 200, body),
      ])
      assert.deepEqual(saved, retry)
      assert.deepEqual(saved.result, calculation.result)
      assert.deepEqual(saved.rows, rows)
      assert.equal(saved.rationale, rationale)
      const report = await expect(lender, credit, 200)
      assert.equal(report.ready, true)
      assert.equal(report.history.length, 1)
      assert.equal(report.current.id, saved.id)
      await expect(lender, transitions, 409, { ...approve, assessmentId: randomUUID() })
      const stressed = await submission(expect, lender, credit, ref, {
        rows: rows.map(() => [100000, 0, 90000, 0]),
      })
      await expect(lender, credit, 409, { ...stressed, previous: null })
      const adverse = await expect(lender, credit, 200, stressed)
      assert.equal(adverse.result.risk, 'high')
      assert.equal(adverse.result.eligible, false)
      const revised = await expect(lender, credit, 200)
      assert.equal(revised.ready, false)
      assert.equal(revised.history.length, 2)
      assert.equal(revised.current.id, adverse.id)
      await expect(lender, transitions, 409, decision(saved))
      await expect(lender, transitions, 409, decision(adverse))
      const declined = await expect(lender, transitions, 200, {
        status: 'declined',
        version: 2,
        reason: 'Insufficient cash flow.',
      })
      assert.equal(declined.status, 'declined')
      await expect(lender, preview, 409, facts)
    },
  )

  await t.test(
    'the database blocks missing assessments and a stale statement period prevents approval',
    async () => {
      const business = await fixture()
      const { loan, resource, credit, transitions, lender, ref } = await start(business)
      const { reviewer } = business
      const scoped = (work, setup = null) =>
        transaction(pool, async db => {
          if (setup) await setup(db)
          await db.query('SET LOCAL ROLE valo_api')
          await db.query(
            "SELECT set_config('pilot.actor',$1,true), set_config('pilot.role','reviewer',true)",
            [reviewer.id],
          )
          return work(db)
        })
      await assert.rejects(
        scoped(db =>
          db.query("UPDATE pilot.loans SET status='approved',version=3 WHERE id=$1", [loan.id]),
        ),
        { code: '23514' },
      )
      const { facts } = await inputs(expect, lender, credit, ref)
      for (const lastMonth of ['2000-01', '2999-01', 'bad']) {
        await expect(lender, credit + '/preview', 400, { ...facts, lastMonth })
      }
      const saved = await saveAssessment(expect, lender, resource, ref)
      await transaction(pool, async db => {
        await db.query('SET LOCAL ROLE valo_api')
        assert.equal((await db.query('SELECT * FROM pilot.credit_assessments')).rowCount, 0)
      })
      await assert.rejects(
        scoped(db => db.query('DELETE FROM pilot.credit_assessments WHERE id=$1', [saved.id])),
        { code: '42501' },
      )
      // Simulate a faulty service reporting eligibility despite an unaffordable statement.
      // The owner's fixture change rolls back with the rejected service-role transaction.
      await assert.rejects(
        scoped(
          async db => {
            await db.query("SELECT set_config('pilot.assessment',$1,true)", [saved.id])
            await db.query("UPDATE pilot.loans SET status='approved',version=3 WHERE id=$1", [
              loan.id,
            ])
          },
          db =>
            db.query('UPDATE pilot.credit_assessments SET cash_flow=$2 WHERE id=$1', [
              saved.id,
              rows.map(() => [100000, 0, 90000, 0]),
            ]),
        ),
        { code: '23514' },
      )
      // Simulate a month boundary without sleeping or changing the server clock.
      await pool.query("UPDATE pilot.credit_assessments SET last_month='2000-01-01' WHERE id=$1", [
        saved.id,
      ])
      assert.equal((await expect(lender, credit, 200)).ready, false)
      await expect(lender, transitions, 409, decision(saved))
      const latest = await expect(lender, resource, 200)
      assert.equal(latest.status, 'in_review')
      assert.equal(latest.events.length, 2)
    },
  )

  await t.test(
    'concurrent approvals reserve the first loan’s payments before checking the second',
    async () => {
      const business = await fixture()
      const a = await start(business)
      const b = await start(business)
      for (const item of [a, b])
        item.saved = await saveAssessment(expect, item.lender, item.resource, item.ref)
      await expect(a.lender, a.transitions, 409, { ...decision(a.saved), assessmentId: b.saved.id })
      const results = await Promise.all(
        [a, b].map(item => request(item.lender, item.transitions, decision(item.saved))),
      )
      assert.deepEqual(results.map(r => r.status).sort(), [200, 409])
      const [winner, loser] = results[0].status === 200 ? [a, b] : [b, a]
      const accepted = await expect(winner.lender, winner.credit, 200)
      assert.equal(accepted.current.id, winner.saved.id)
      assert.equal(accepted.current.committedKobo, 0)
      const stale = await expect(loser.lender, loser.credit, 200)
      assert.equal(stale.ready, false)
      assert.equal(stale.stale, true)
      assert.equal(stale.committedKobo, winner.saved.result.peakKobo)
      const reassessed = await saveAssessment(expect, loser.lender, loser.resource, loser.ref)
      assert.equal(reassessed.committedKobo, winner.saved.result.peakKobo)
      assert.equal(reassessed.result.eligible, false)
      assert.equal(reassessed.result.risk, 'high')
      await expect(loser.lender, loser.transitions, 409, decision(reassessed))
      assert.equal((await expect(loser.lender, loser.resource, 200)).status, 'in_review')
    },
  )
}
