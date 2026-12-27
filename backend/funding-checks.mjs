import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { transaction } from './db.mjs'

const principalKobo = 25000050
const institution = 'Sample finance'
const issue = {
  version: 0,
  action: 'issue',
  confirmed: true,
  supplier: 'Example wholesale',
  invoiceRef: 'INV-101',
}
const action = (page, name, extras = {}) => ({
  version: page.version,
  action: name,
  offerId: page.offer.id,
  confirmed: true,
  ...extras,
})
const signature = page =>
  action(page, 'sign', { signer: page.terms.representative, digest: page.agreement.digest })

export function fundingFixtures({ url, expect, fixture, order, review, prepareApproval, files }) {
  async function start(existing = null) {
    const { owner, reviewer, shop, path } = existing ?? (await fixture())
    const lender = reviewer.auth
    const borrower = owner.auth
    const loan = await expect(borrower, path, 201, { ...order, principalKobo })
    const resource = path + '/' + loan.id
    const funding = resource + '/funding'
    const api = files(url, expect, shop.id)
    const read = (auth = borrower) => expect(auth, funding, 200)
    const approve = async () => {
      const changes = resource + '/transitions'
      await expect(lender, changes, 200, review)
      const evidence = await prepareApproval(url, expect, owner, reviewer, loan)
      await expect(lender, changes, 200, { status: 'approved', version: 2, ...evidence })
    }
    const onboard = () =>
      expect(lender, '/v1/onboarding', 200, {
        displayName: 'Sample lender',
        acknowledged: true,
        institution,
      })
    const openInvoice = async auth => {
      const { documents } = await expect(auth, resource + '/verification', 200)
      await api.preview(auth, documents.find(d => d.kind === 'invoice').id)
    }
    // Measure the reserve visible to the next application's underwriter.
    const reserved = async () => {
      const next = await expect(borrower, path, 201, order)
      return (await expect(lender, path + '/' + next.id + '/underwriting', 200)).committedKobo
    }
    return {
      owner,
      reviewer,
      shop,
      path,
      loan,
      resource,
      lender,
      borrower,
      funding,
      api,
      approve,
      onboard,
      openInvoice,
      reserved,
      read,
    }
  }

  async function offer(a, terms = issue) {
    await a.approve()
    await a.onboard()
    await expect(a.lender, a.funding, 200, terms)
    return a.read()
  }

  async function prepare(a, terms = issue) {
    const offered = await offer(a, terms)
    await expect(a.borrower, a.funding, 200, action(offered, 'accept'))
    await expect(a.borrower, a.funding, 200, signature(await a.read()))
    await expect(a.lender, a.funding, 200, action(await a.read(), 'prepare'))
    return a.read()
  }

  return { start, offer, prepare, action }
}

export async function checkFunding(t, context) {
  const { request, expect, pool, token, admin, account, order } = context
  const { start, offer, prepare } = fundingFixtures(context)

  await t.test(
    'only the deciding lender can offer the assessed price on a current approval',
    async () => {
      const a = await start()
      const { borrower, lender, funding, reviewer, shop, loan } = a
      const other = await account('reviewer')
      await expect(lender, funding, 409)
      await expect(lender, funding, 409, issue)
      await a.approve()
      await expect(null, funding, 401)
      await expect(await token(reviewer.subject), funding, 403, issue)
      await expect(other.auth, funding, 404)
      await expect(other.auth, funding, 404, issue)
      await admin('grant', other.subject, shop.id)
      await expect(borrower, funding, 403, issue)
      await expect(other.auth, funding, 403, issue)
      assert.equal((await a.read()).terms, null)
      assert.equal((await a.read(other.auth)).terms, null)
      assert.deepEqual((await a.read(lender)).actions, [])
      await a.onboard()
      const initial = await a.read(lender)
      assert.equal(initial.status, 'approved')
      assert.deepEqual(initial.actions, ['issue'])
      await expect(lender, funding, 400, issue, '')
      for (const bad of [
        { supplier: ' ' },
        { invoiceRef: 'X'.repeat(61) },
        { rateBps: 100 },
        { principalKobo: 1 },
        { confirmed: false },
        { expiresAt: '2999-01-01' },
      ])
        await expect(lender, funding, 400, { ...issue, ...bad })
      // Simulate approval with an invoice reviewed by a different colleague.
      await pool.query(
        `DELETE FROM pilot.document_views v USING pilot.documents d
       WHERE v.document_id=d.id AND d.loan_id=$1 AND d.kind='invoice' AND v.actor_id=$2`,
        [loan.id, reviewer.id],
      )
      await expect(lender, funding, 409, issue)
      await a.openInvoice(lender)
      const key = randomUUID()
      const submit = () => expect(lender, funding, 200, issue, key)
      const [first, retry] = await Promise.all([submit(), submit()])
      assert.deepEqual(first, { version: 1, status: 'offered' })
      assert.deepEqual(retry, first)
      await expect(lender, a.resource + '/transitions', 409, issue, key)
      await expect(lender, funding, 409, { ...issue, supplier: 'Someone else' }, key)
      await expect(lender, funding, 409, issue)
      const { terms, offer, agreement, events } = await a.read()
      assert.deepEqual(terms, initial.terms)
      assert.deepEqual(terms, {
        principalKobo,
        rateBps: 900,
        chargeKobo: 2250005,
        totalKobo: 27250055,
        instalmentsKobo: [9083352, 9083352, 9083351],
        lender: institution,
        borrower: 'Sample shop limited',
        registrationNumber: 'RC1234567',
        representative: 'Sample applicant',
        purpose: order.purpose,
      })
      assert.equal(offer.supplier, issue.supplier)
      assert.equal(offer.invoiceRef, issue.invoiceRef)
      assert.equal(Date.parse(offer.expiresAt) - Date.parse(offer.issuedAt), 7 * 86400000)
      assert.equal(agreement.digest, createHash('sha256').update(agreement.text).digest('hex'))
      for (const field of [offer.supplier, offer.invoiceRef, terms.borrower, terms.lender])
        assert.ok(agreement.text.includes(field))
      assert.equal(agreement.signedAt, null)
      assert.equal(events.length, 1)
      assert.doesNotMatch(JSON.stringify(await a.read()), /rationale|committedKobo|risk|salesKobo/)
      const listed = (await expect(borrower, a.path, 200)).loans[0]
      assert.equal(listed.fundingStatus, 'offered')
      assert.equal(listed.offerExpiresAt, offer.expiresAt)
      assert.equal(listed.documents, null)
    },
  )

  await t.test(
    'acceptance and signature bind the submitting SME to the exact loan agreement',
    async () => {
      const a = await start()
      const { borrower, lender, funding } = a
      const offered = await offer(a)
      const accept = action(offered, 'accept')
      const other = await account('owner')
      await pool.query('INSERT INTO pilot.memberships (account_id,sme_id) VALUES ($1,$2)', [
        other.id,
        a.shop.id,
      ])
      await expect(other.auth, funding, 403, accept)
      await expect(lender, funding, 403, accept)
      await expect(borrower, funding, 409, signature(offered))
      await expect(borrower, funding, 409, { ...accept, offerId: randomUUID() })
      await expect(borrower, funding, 409, { ...accept, version: 0 })
      await expect(borrower, funding, 400, { ...accept, confirmed: false })
      const key = randomUUID()
      const accepted = await expect(borrower, funding, 200, accept, key)
      const page = await a.read()
      assert.equal(page.status, 'accepted')
      assert.deepEqual(page.agreement, offered.agreement)
      const sign = signature(page)
      await expect(lender, funding, 409, action(page, 'prepare'))
      await expect(other.auth, funding, 403, sign)
      await expect(borrower, funding, 400, { ...sign, signer: 'Different name' })
      await expect(borrower, funding, 409, { ...sign, digest: '0'.repeat(64) })
      await expect(borrower, funding, 400, { ...sign, confirmed: false })
      await expect(borrower, funding, 200, sign)
      const signed = await a.read(lender)
      assert.equal(signed.status, 'signed')
      assert.equal(signed.agreement.signer, offered.terms.representative)
      assert.ok(Date.parse(signed.agreement.signedAt))
      assert.equal(signed.agreement.text, offered.agreement.text)
      assert.equal(signed.agreement.digest, offered.agreement.digest)
      assert.deepEqual(await expect(borrower, funding, 200, accept, key), accepted)
      assert.equal((await a.read()).events.length, 3)
      await expect(borrower, funding, 403, action(signed, 'prepare'))
      await expect(borrower, funding, 409, sign)
    },
  )

  await t.test(
    'the checker needs separate authority, MFA and a personal invoice review',
    async () => {
      const a = await start()
      const { shop, borrower, lender, reviewer, funding } = a
      const checker = await account('reviewer')
      const page = await prepare(a)
      assert.equal(page.status, 'prepared')
      assert.equal(page.disbursement, null)
      const pay = action(page, 'disburse')
      await expect(borrower, funding, 403, pay)
      await admin('grant-release', reviewer.subject, shop.id)
      await expect(lender, funding, 403, pay)
      // A service attempting to skip the second reviewer also fails at the database.
      await assert.rejects(
        transaction(pool, async db => {
          await db.query('SET LOCAL ROLE valo_api')
          await db.query(
            "SELECT set_config('pilot.actor',$1,true), set_config('pilot.role','reviewer',true)",
            [reviewer.id],
          )
          await db.query(
            `INSERT INTO pilot.funding_events
             (sme_id,loan_id,offer_id,version,status,actor_id,confirmed)
             VALUES ($1,$2,$3,5,'disbursed',pilot.actor(),true)`,
            [shop.id, a.loan.id, page.offer.id],
          )
        }),
        { code: '23514' },
      )
      await expect(checker.auth, funding, 404, pay)
      await assert.rejects(admin('grant-release', checker.subject, shop.id))
      await assert.rejects(admin('grant-release', a.owner.subject, shop.id))
      await admin('grant', checker.subject, shop.id)
      await expect(checker.auth, funding, 403, pay)
      await admin('grant-release', checker.subject, shop.id)
      await expect(await token(checker.subject), funding, 403, pay)
      await expect(checker.auth, funding, 409, pay)
      await a.openInvoice(checker.auth)
      await expect(checker.auth, funding, 400, { ...pay, amountKobo: 1 })
      await expect(checker.auth, funding, 400, { ...pay, supplier: 'Different payee' })
      await admin('revoke-release', checker.subject, shop.id)
      await expect(checker.auth, funding, 403, pay)
      await admin('grant-release', checker.subject, shop.id)
      await admin('revoke', checker.subject, shop.id)
      await admin('grant', checker.subject, shop.id)
      await expect(checker.auth, funding, 403, pay)
      await admin('grant-release', checker.subject, shop.id)
      assert.ok((await a.read(checker.auth)).actions.includes('disburse'))
      assert.ok(!(await a.read(lender)).actions.includes('disburse'))

      // A new reference cannot turn one invoice into two purchases.
      const duplicate = await start(a)
      const other = await prepare(duplicate, { ...issue, invoiceRef: 'ANOTHER-REF' })
      await duplicate.openInvoice(checker.auth)
      const keys = [randomUUID(), randomUUID()]
      const results = await Promise.all(keys.map(key => request(checker.auth, funding, pay, key)))
      assert.deepEqual(results.map(result => result.status).sort(), [200, 409])
      const winner = results.findIndex(result => result.status === 200)
      assert.deepEqual(await expect(checker.auth, funding, 200, pay, keys[winner]), {
        version: 5,
        status: 'disbursed',
      })
      await expect(checker.auth, duplicate.funding, 409, action(other, 'disburse'))
      assert.equal((await duplicate.read()).disbursement, null)
      await expect(
        borrower,
        duplicate.funding,
        200,
        action(other, 'cancel', { reason: 'Duplicate invoice' }),
      )
      const final = await a.read()
      assert.deepEqual(final.actions, [])
      assert.deepEqual(final.agreement, page.agreement)
      assert.deepEqual(
        final.events.map(event => event.status),
        ['offered', 'accepted', 'signed', 'prepared', 'disbursed'],
      )
      const payout = final.disbursement
      assert.match(payout.reference, /^SIM-.+/)
      assert.equal(payout.amountKobo, principalKobo)
      const lagosTime = Date.parse(payout.disbursedAt) + 3600000
      assert.deepEqual(
        payout.dueDates,
        [30, 60, 90].map(days => new Date(lagosTime + days * 86400000).toISOString().slice(0, 10)),
      )
      assert.deepEqual((await a.read(lender)).disbursement, payout)
      assert.equal((await expect(borrower, a.resource, 200)).fundingStatus, 'disbursed')
      assert.equal(await a.reserved(), 9083352)
      const history = await pool.query(
        'SELECT actor_id FROM pilot.funding_events WHERE loan_id=$1 ORDER BY version',
        [a.loan.id],
      )
      assert.deepEqual(
        history.rows.map(row => row.actor_id),
        [reviewer.id, a.owner.id, a.owner.id, reviewer.id, checker.id],
      )
      await expect(checker.auth, funding, 409, action(final, 'disburse'))
      await expect(borrower, funding, 409, action(final, 'cancel', { reason: 'Too late' }))
    },
  )

  await t.test(
    'rejection and cancellation release the reserve without erasing the approval',
    async () => {
      for (const name of ['reject', 'cancel']) {
        const a = await start()
        const page = name === 'reject' ? await offer(a) : await prepare(a)
        assert.equal(await a.reserved(), 9083352)
        const auth = name === 'reject' ? a.borrower : a.lender
        const reason = 'Stock no longer needed'
        await expect(auth, a.funding, 400, action(page, name, { reason: ' ' }))
        await expect(auth, a.funding, 200, action(page, name, { reason }))
        const closed = await a.read()
        assert.equal(closed.status, name === 'reject' ? 'rejected' : 'cancelled')
        assert.equal(closed.events.at(-1).reason, reason)
        assert.deepEqual(closed.actions, [])
        assert.equal(closed.disbursement, null)
        assert.equal((await expect(a.lender, a.resource, 200)).status, 'approved')
        await expect(a.lender, a.funding, 409, { ...issue, version: closed.version })
        assert.equal(await a.reserved(), 0)
      }
    },
  )

  await t.test(
    'expiry applies through release and frees the reserve even without a visit',
    async () => {
      const a = await start()
      const checker = await account('reviewer')
      const page = await prepare(a)
      await admin('grant', checker.subject, a.shop.id)
      await admin('grant-release', checker.subject, a.shop.id)
      await a.openInvoice(checker.auth)
      await pool.query(
        `UPDATE pilot.offers SET issued_at=now()-interval '8 days', expires_at=now()-interval '1 day'
       WHERE loan_id=$1`,
        [a.loan.id],
      )
      assert.equal(await a.reserved(), 0)
      await expect(checker.auth, a.funding, 409, action(page, 'disburse'))
      const expired = await a.read(checker.auth)
      assert.equal(expired.status, 'expired')
      assert.deepEqual(expired.actions, [])
      assert.equal(expired.disbursement, null)
      assert.equal((await expect(a.borrower, a.resource, 200)).fundingStatus, 'expired')
    },
  )

  await t.test(
    'changed business evidence stops release but preserves the signed agreement',
    async () => {
      const a = await start()
      const checker = await account('reviewer')
      const prepared = await prepare(a)
      await admin('grant', checker.subject, a.shop.id)
      await admin('grant-release', checker.subject, a.shop.id)
      await a.openInvoice(checker.auth)
      await admin('revoke', a.reviewer.subject, a.shop.id)
      await expect(checker.auth, a.funding, 409, action(prepared, 'disburse'))
      await admin('grant', a.reviewer.subject, a.shop.id)
      const { profile } = await expect(a.borrower, a.api.kyc, 200)
      await expect(a.borrower, a.api.kyc, 200, {
        previous: profile.id,
        consent: true,
        legalName: 'New business name',
        address: profile.address,
        registrationNumber: profile.registrationNumber,
        representative: profile.representative,
        capacity: profile.capacity,
        identityType: profile.identityType,
      })
      await expect(checker.auth, a.funding, 409, action(prepared, 'disburse'))
      const stale = await a.read(checker.auth)
      assert.ok(stale.blocked)
      assert.deepEqual(stale.actions, ['cancel'])
      assert.deepEqual(stale.agreement, prepared.agreement)
      await expect(checker.auth, a.funding, 200, action(stale, 'cancel', { reason: 'KYC changed' }))
      assert.equal(await a.reserved(), 0)
    },
  )

  await t.test('an incorrect approved schedule cannot be copied into an offer', async () => {
    const a = await start()
    await a.approve()
    await a.onboard()
    // Model bad historical data with the migration owner. The service has no UPDATE grant.
    await pool.query(
      `UPDATE pilot.credit_assessments SET result=jsonb_set(result,'{instalmentsKobo}','[1,1,1]')
       WHERE loan_id=$1`,
      [a.loan.id],
    )
    const page = await a.read(a.lender)
    assert.ok(page.blocked)
    assert.equal(page.terms, null)
    await expect(a.lender, a.funding, 409, issue)
    assert.equal((await a.read()).version, 0)
  })

  await t.test('an obsolete approval can be closed without issuing terms', async () => {
    const a = await start()
    await a.approve()
    await a.onboard()
    await pool.query(
      `UPDATE pilot.credit_assessments SET last_month='2000-01-01' WHERE loan_id=$1`,
      [a.loan.id],
    )
    await expect(a.lender, a.funding, 409, issue)
    const stale = await a.read(a.lender)
    assert.deepEqual(stale.actions, ['cancel'])
    assert.equal(stale.offer, null)
    await expect(a.lender, a.funding, 200, {
      version: 0,
      action: 'cancel',
      reason: 'Statement out of date',
      confirmed: true,
    })
    assert.equal((await a.read()).status, 'cancelled')
    assert.equal(await a.reserved(), 0)
  })

  await t.test(
    'legacy approvals cannot produce offers and API callers cannot alter history',
    async () => {
      const a = await start()
      await a.onboard()
      // Seed a pre-assessment approval as the migration owner, preserving the audit trigger.
      const loan = await transaction(pool, async db => {
        await db.query("SELECT set_config('pilot.actor',$1,true)", [a.reviewer.id])
        const { rows } = await db.query(
          `INSERT INTO pilot.loans (sme_id,submitted_by,principal_kobo,purpose,status,version)
           VALUES ($1,$2,$3,'Earlier purchase','approved',3) RETURNING id`,
          [a.shop.id, a.owner.id, principalKobo],
        )
        return rows[0]
      })
      const funding = a.path + '/' + loan.id + '/funding'
      const legacy = await expect(a.lender, funding, 200)
      assert.ok(legacy.blocked)
      assert.deepEqual(legacy.actions, [])
      await expect(a.lender, funding, 409, issue)
      for (const table of ['offers', 'funding_events', 'release_grants'])
        await assert.rejects(
          transaction(pool, async db => {
            await db.query('SET LOCAL ROLE valo_api')
            assert.equal((await db.query('SELECT 1 FROM pilot.' + table)).rowCount, 0)
            await db.query('DELETE FROM pilot.' + table + ' WHERE sme_id=$1', [a.shop.id])
          }),
          { code: '42501' },
        )
    },
  )
}
