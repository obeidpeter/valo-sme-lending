// Exercise the pilot API with bearer tokens, including requests the UI deliberately never offers.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { transaction } from './db.mjs'
import { pdf } from './sample-pdf.mjs'
import { saveAssessment } from './underwriting-checks.mjs'

const profile = {
  previous: null,
  legalName: 'Sample shop limited',
  registrationNumber: 'RC1234567',
  address: '5 Fictional Road, Example Town',
  representative: 'Sample applicant',
  capacity: 'director',
  identityType: 'passport',
  consent: true,
}
const verified = { status: 'verified' }
const approve = { version: 2, status: 'approved' }
const kinds = ['registration', 'identity', 'address']
const scan = background =>
  sharp({ create: { width: 128, height: 96, channels: 3, background } })
    .png()
    .toBuffer()
const [first, second] = await Promise.all([scan('green'), scan('blue')])

export function files(url, expect, smeId) {
  const base = '/v1/smes/' + smeId
  const kyc = base + '/verification'
  const loanPath = loan => base + '/loans/' + loan.id
  const document = id => base + '/documents/' + id
  const review = (auth, id, body = verified, status = 200) =>
    expect(auth, document(id) + '/review', status, body)

  async function bytes(auth, path, status, options = {}) {
    const response = await fetch(url + path, {
      ...options,
      headers: { Authorization: 'Bearer ' + auth, ...options.headers },
    })
    const image = response.headers.get('content-type') === 'image/jpeg'
    const data = image ? Buffer.from(await response.arrayBuffer()) : await response.json()
    assert.equal(response.status, status, path + ' ' + (image ? 'JPEG' : JSON.stringify(data)))
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.equal(response.headers.get('content-encoding'), null)
    assert.equal(response.headers.get('cross-origin-resource-policy'), 'same-origin')
    assert.equal(response.headers.get('etag'), null)
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
    if (image) {
      assert.equal(status, 200)
      assert.equal((await sharp(data).metadata()).format, 'jpeg')
    }
    return data
  }

  function upload(
    auth,
    kind,
    {
      profileId = null,
      loan = null,
      previous = 'none',
      body = first,
      type = 'image/png',
      status = 200,
    } = {},
  ) {
    const path = (loan ? loanPath(loan) : base) + '/documents/' + kind
    return bytes(auth, path, status, {
      method: 'PUT',
      headers: {
        'Content-Type': type,
        'X-Valo-Previous': previous,
        ...(profileId && { 'X-Valo-Profile': profileId }),
      },
      body,
    })
  }
  const preview = async (auth, id, status = 200, number = 1) => {
    const page = await bytes(auth, document(id) + '/pages/' + number, status)
    if (status === 200) assert.ok(Buffer.isBuffer(page))
  }
  return { kyc, review, upload, preview, loanPath }
}

export async function prepareEvidence(url, expect, owner, reviewer, loan) {
  const api = files(url, expect, loan.smeId)
  const { id: profileId } = await expect(owner.auth, api.kyc, 200, profile)
  for (const kind of [...kinds, 'invoice', 'statement']) {
    if (kind === 'statement') {
      const pending = await expect(reviewer.auth, api.loanPath(loan) + '/verification', 200)
      assert.equal(pending.approvalRef, null)
      assert.equal(pending.documents.find(d => d.kind === 'statement').status, 'missing')
    }
    const target = kinds.includes(kind) ? { profileId } : { loan }
    const { id } = await api.upload(owner.auth, kind, target)
    await api.preview(reviewer.auth, id)
    await api.review(reviewer.auth, id)
  }
  const current = await expect(reviewer.auth, api.loanPath(loan) + '/verification', 200)
  assert.equal(current.status, 'verified')
  assert.ok(current.approvalRef)
  return current.approvalRef
}

export async function prepareApproval(url, expect, owner, reviewer, loan) {
  const approvalRef = await prepareEvidence(url, expect, owner, reviewer, loan)
  const path = files(url, expect, loan.smeId).loanPath(loan)
  const saved = await saveAssessment(expect, reviewer.auth, path, approvalRef)
  return { approvalRef, assessmentId: saved.id }
}

export async function checkVerification(
  t,
  { url, request, expect, fixture, pool, token, admin, order, review },
) {
  async function setup() {
    const { owner, reviewer, shop, path } = await fixture()
    const api = files(url, expect, shop.id)
    return { ...api, owner, reviewer, shop, path }
  }

  await t.test(
    'KYC requires owner consent and restricts upload, viewing and decisions by membership',
    async () => {
      const a = await setup()
      const b = await setup()
      const owner = a.owner.auth
      const lender = a.reviewer.auth
      await expect(null, a.kyc, 401)
      await expect(b.owner.auth, a.kyc, 404)
      await expect(lender, a.kyc, 403, profile)
      for (const change of [
        { consent: false },
        { capacity: 'other' },
        { identityType: 'other' },
        { legalName: ' ' },
        { registrationNumber: '' },
        { representative: '' },
        { address: '' },
        { status: 'verified' },
      ])
        await expect(owner, a.kyc, 400, { ...profile, ...change })
      assert.equal((await expect(owner, a.kyc, 200)).profile, null)
      const saved = await expect(owner, a.kyc, 200, profile)
      assert.deepEqual(await expect(owner, a.kyc, 200, profile), saved)
      await expect(owner, a.kyc, 409, { ...profile, address: 'Address changed' })
      const options = { profileId: saved.id }
      await a.upload(lender, 'identity', { ...options, status: 403 })
      await a.upload(b.owner.auth, 'identity', { ...options, status: 404 })
      await a.upload(owner, 'identity', { ...options, body: Buffer.from('bad'), status: 400 })
      await a.upload(owner, 'identity', { ...options, type: 'text/plain', status: 415 })
      await a.upload(owner, 'identity', {
        ...options,
        body: Buffer.alloc(5 * 1024 * 1024 + 1),
        status: 413,
      })
      const before = await expect(lender, a.kyc, 200)
      assert.equal(before.status, 'incomplete')
      assert.ok(before.documents.every(item => item.status === 'missing'))
      assert.equal(before.profile.id, saved.id)
      assert.ok(Date.parse(before.profile.consentedAt))
      const [image, retry] = await Promise.all([
        a.upload(owner, 'identity', options),
        a.upload(owner, 'identity', options),
      ])
      assert.deepEqual(retry, image)
      await a.upload(owner, 'identity', { ...options, body: second, status: 409 })
      await a.preview(owner, image.id)
      await a.preview(await token(a.reviewer.subject), image.id, 403)
      await a.preview(b.reviewer.auth, image.id, 404)
      await b.preview(b.reviewer.auth, image.id, 404)
      await a.review(b.reviewer.auth, image.id, verified, 404)
      await a.review(owner, image.id, verified, 403)
      await a.review(lender, image.id, verified, 409)
      await a.preview(lender, image.id)
      await admin('revoke', a.reviewer.subject, a.shop.id)
      await a.preview(lender, image.id, 404)
      await a.review(lender, image.id, verified, 404)
    },
  )

  await t.test(
    'rejections explain what to replace and a stale review never verifies the replacement',
    async () => {
      const a = await setup()
      const owner = a.owner.auth
      const lender = a.reviewer.auth
      const { id: profileId } = await expect(owner, a.kyc, 200, profile)
      const { id } = await a.upload(owner, 'registration', { profileId })
      await a.preview(lender, id)
      await a.review(lender, id, { status: 'rejected' }, 400)
      const rejection = { status: 'rejected', reason: 'Registration number is unclear' }
      await a.review(lender, id, rejection)
      await expect(owner, a.path, 201, order)
      const progress = async () => (await expect(owner, a.path, 200)).loans[0].documents
      assert.deepEqual(await progress(), { uploaded: 1, rejected: 1, verified: 0 })
      assert.equal(
        (await expect(owner, a.kyc, 200)).documents.find(d => d.id === id).reason,
        rejection.reason,
      )
      await a.review(lender, id, verified, 409)
      const next = await a.upload(owner, 'registration', {
        profileId,
        previous: id,
        body: pdf(2),
        type: 'application/pdf',
      })
      assert.notEqual(next.id, id)
      assert.deepEqual(await progress(), { uploaded: 1, rejected: 0, verified: 0 })
      await a.preview(lender, id, 404)
      await a.review(lender, id, verified, 409)
      await a.review(lender, next.id, verified, 409)
      await a.preview(lender, next.id)
      await a.preview(owner, next.id, 200, 2)
      await a.review(lender, next.id, verified, 409)
      await a.preview(lender, next.id, 200, 2)
      await a.review(lender, next.id)
      await a.review(lender, next.id)
      assert.deepEqual(await progress(), { uploaded: 1, rejected: 0, verified: 1 })
      const updated = await expect(owner, a.kyc, 200, {
        ...profile,
        previous: profileId,
        address: 'New example street',
      })
      assert.notEqual(updated.id, profileId)
      await a.upload(owner, 'address', { profileId, status: 409 })
      await a.preview(lender, next.id, 404)
      const revised = await expect(lender, a.kyc, 200)
      assert.equal(revised.status, 'incomplete')
      assert.ok(revised.documents.every(d => d.status === 'missing'))
      assert.deepEqual(await progress(), { uploaded: 0, rejected: 0, verified: 0 })
    },
  )

  await t.test(
    'the database independently enforces document isolation and blocks approval without evidence',
    async () => {
      const a = await setup()
      const loan = await expect(a.owner.auth, a.path, 201, order)
      await expect(a.reviewer.auth, a.loanPath(loan) + '/transitions', 200, review)
      const { id } = await a.upload(a.owner.auth, 'invoice', { loan })
      await a.preview(a.reviewer.auth, id)
      await a.review(a.reviewer.auth, id)
      await assert.rejects(
        transaction(pool, async db => {
          await db.query('SET LOCAL ROLE valo_api')
          for (const table of ['kyc_profiles', 'documents', 'document_views', 'document_reviews'])
            assert.equal((await db.query('SELECT 1 FROM pilot.' + table)).rowCount, 0)
          await db.query(
            "SELECT set_config('pilot.actor', $1, true), set_config('pilot.role', 'reviewer', true)",
            [a.reviewer.id],
          )
          const rows = await db.query(
            'SELECT reviewer_id FROM pilot.document_reviews WHERE document_id=$1',
            [id],
          )
          assert.deepEqual(rows.rows, [{ reviewer_id: a.reviewer.id }])
          await db.query("UPDATE pilot.loans SET status='approved', version=3 WHERE id=$1", [
            loan.id,
          ])
        }),
        { code: '23514' },
      )
      await assert.rejects(
        transaction(pool, async db => {
          await db.query('SET LOCAL ROLE valo_api')
          await db.query('DELETE FROM pilot.document_reviews WHERE document_id=$1', [id])
        }),
        { code: '42501' },
      )
      const unchanged = await expect(a.owner.auth, a.loanPath(loan), 200)
      assert.equal(unchanged.status, 'in_review')
      assert.equal(unchanged.events.length, 2)
    },
  )

  await t.test(
    'concurrent profile changes never attach unreviewed details to an approval',
    async () => {
      const a = await setup()
      const loan = await expect(a.owner.auth, a.path, 201, order)
      const path = a.loanPath(loan)
      await expect(a.reviewer.auth, path + '/transitions', 200, review)
      const evidence = await prepareApproval(url, expect, a.owner, a.reviewer, loan)
      const previous = (await expect(a.owner.auth, a.kyc, 200)).profile.id
      const [decision, update] = await Promise.all([
        request(a.reviewer.auth, path + '/transitions', { ...approve, ...evidence }),
        expect(a.owner.auth, a.kyc, 200, {
          ...profile,
          previous,
          representative: 'Another applicant',
        }),
      ])
      assert.notEqual(update.id, previous)
      const record = await expect(a.reviewer.auth, path + '/verification', 200)
      const current = await expect(a.owner.auth, path, 200)
      if (decision.status === 200) {
        assert.equal(current.status, 'approved')
        assert.equal(record.profile.id, previous)
        assert.equal(record.approvalRef, evidence.approvalRef)
      } else {
        assert.equal(decision.status, 409)
        assert.equal(current.status, 'in_review')
        assert.equal(record.profile.id, update.id)
        assert.equal(record.approvalRef, null)
      }
    },
  )

  await t.test(
    'approval requires the current verified SME and the invoice for this exact loan',
    async () => {
      const a = await setup()
      const owner = a.owner.auth
      const lender = a.reviewer.auth
      const loan = await expect(owner, a.path, 201, order)
      const other = await expect(owner, a.path, 201, order)
      const changes = a.loanPath(loan) + '/transitions'
      const verification = a.loanPath(loan) + '/verification'
      await expect(lender, changes, 200, review)
      await expect(lender, changes, 409, approve)
      await expect(lender, changes, 409, { ...approve, approvalRef: randomUUID() })
      const prior = await prepareApproval(url, expect, a.owner, a.reviewer, loan)
      const original = await expect(lender, verification, 200)
      const listed = (await expect(owner, a.path, 200)).loans
      const counts = id => listed.find(item => item.id === id).documents
      assert.deepEqual(counts(loan.id), { uploaded: 5, rejected: 0, verified: 5 })
      assert.deepEqual(counts(other.id), { uploaded: 3, rejected: 0, verified: 3 })
      const otherChanges = a.loanPath(other) + '/transitions'
      await expect(lender, otherChanges, 200, review)
      await expect(lender, otherChanges, 409, { ...approve, ...prior })
      assert.equal(
        (await expect(lender, a.loanPath(other) + '/verification', 200)).approvalRef,
        null,
      )

      const previous = original.documents.find(d => d.kind === 'invoice').id
      const invoice = await a.upload(owner, 'invoice', { loan, previous, body: second })
      assert.equal((await expect(lender, verification, 200)).approvalRef, null)
      const credit = a.loanPath(loan) + '/underwriting'
      assert.equal((await expect(lender, credit, 200)).stale, true)
      await expect(lender, changes, 409, { ...approve, ...prior })
      await a.preview(lender, invoice.id)
      await a.review(lender, invoice.id)
      const ready = await expect(lender, verification, 200)
      assert.ok(ready.approvalRef)
      assert.notEqual(ready.approvalRef, prior.approvalRef)
      await expect(lender, changes, 409, { ...approve, ...prior })
      await expect(lender, changes, 409, { ...approve, ...prior, approvalRef: ready.approvalRef })
      const updated = await saveAssessment(expect, lender, a.loanPath(loan), ready.approvalRef)
      const key = randomUUID()
      const body = { ...approve, approvalRef: ready.approvalRef, assessmentId: updated.id }
      const result = await expect(lender, changes, 200, body, key)
      assert.equal(result.status, 'approved')
      await a.upload(owner, 'invoice', { loan, previous: invoice.id, status: 409 })

      await expect(owner, a.kyc, 200, {
        ...profile,
        previous: original.profile.id,
        address: 'New sample shop',
      })
      assert.equal((await expect(owner, a.kyc, 200)).status, 'incomplete')
      const history = await expect(lender, verification, 200)
      assert.equal(history.approvalRef, ready.approvalRef)
      assert.equal(history.profile.id, original.profile.id)
      const accepted = await expect(lender, credit, 200)
      assert.equal(accepted.current.id, updated.id)
      assert.equal(accepted.current.approvalRef, history.approvalRef)
      assert.equal(accepted.history.length, 2)
      await a.preview(lender, original.documents.find(d => d.kind === 'identity').id)
      assert.deepEqual(await expect(lender, changes, 200, body, key), result)
      assert.equal(
        (await pool.query('SELECT * FROM pilot.loan_events WHERE loan_id=$1', [loan.id])).rowCount,
        3,
      )
    },
  )
}
