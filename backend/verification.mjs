import { fields, found, label, permitted, requireThat } from './validation.mjs'

const company = ['registration', 'identity', 'address']
const stale = 'The verification file changed. Refresh before continuing.'

// Take this lock before reading revisions, including when a loan is being approved.
// Different businesses remain independent. Decoding scans happens outside any transaction.
export async function lock(db, smeId, shared = false) {
  const fn = shared ? 'pg_advisory_xact_lock_shared' : 'pg_advisory_xact_lock'
  await db.query(`SELECT ${fn}(hashtextextended($1,0))`, ['verification/' + smeId])
}

export async function checkTransition(db, { smeId, loanId }, { status, approvalRef }) {
  await lock(db, smeId)
  if (status !== 'approved') return
  const { rows } = await db.query(
    `SELECT array_to_string(pilot.approval_set(sme_id,id), ':') AS ref FROM pilot.loans
      WHERE sme_id=$1 AND id=$2`,
    [smeId, loanId],
  )
  const expected = found(rows[0]).ref
  requireThat(
    expected && expected === approvalRef,
    409,
    'Verify the business documents, financial statement and invoice before approval. Refresh the application.',
    'verification_required',
  )
}

async function latestProfile(db, smeId, snapshot = null) {
  const { rows } = await db.query(
    `SELECT p.id, legal_name AS "legalName", registration_number AS "registrationNumber",
        address, representative, capacity, identity_type AS "identityType", consented_at AS "consentedAt"
     FROM pilot.kyc_profiles p WHERE sme_id=$1 AND
       ($2::uuid[] IS NULL OR EXISTS (SELECT 1 FROM pilot.documents d WHERE d.profile_id=p.id AND d.id=ANY($2)))
     ORDER BY revision DESC LIMIT 1`,
    [smeId, snapshot],
  )
  return rows[0] ?? null
}

async function saveProfile(db, actor, { smeId, body }) {
  permitted(actor.role === 'owner')
  const values = {
    legalName: label(body.legalName, 120),
    registrationNumber: label(body.registrationNumber, 40),
    address: label(body.address, 240),
    representative: label(body.representative, 120),
    capacity: body.capacity,
    identityType: body.identityType,
  }
  fields(body, ['previous', 'consent', ...Object.keys(values)])
  requireThat(
    body.consent === true &&
      ['owner', 'director', 'authorised'].includes(values.capacity) &&
      ['passport', 'national_id', 'driving_licence'].includes(values.identityType),
  )
  const latest = await latestProfile(db, smeId)
  if (latest && Object.entries(values).every(([key, value]) => latest[key] === value))
    return { id: latest.id }
  requireThat((latest?.id ?? null) === body.previous, 409, stale)
  const { rows } = await db.query(
    `INSERT INTO pilot.kyc_profiles
      (sme_id, submitted_by, legal_name, registration_number, address, representative, capacity, identity_type)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [smeId, actor.id, ...Object.values(values)],
  )
  return rows[0]
}

async function loan(db, smeId, loanId) {
  const { rows } = await db.query(
    'SELECT status,approval_documents FROM pilot.loans WHERE sme_id=$1 AND id=$2',
    [smeId, loanId],
  )
  return found(rows[0])
}

const open = application =>
  requireThat(
    ['submitted', 'in_review'].includes(application.status),
    409,
    'This application is closed.',
  )

async function checklist(db, { smeId, loanId }) {
  const application = loanId && (await loan(db, smeId, loanId))
  // A pre-migration approval cannot be attributed to a later verification.
  const snapshot =
    application?.status === 'approved' ? (application.approval_documents ?? []) : null
  const profile = await latestProfile(db, smeId, snapshot)
  const { rows } = await db.query(
    `SELECT d.id,d.kind, d.page_count AS "pageCount",d.uploaded_at AS "uploadedAt",
        coalesce(r.status,'pending') AS status, r.reason, r.reviewed_at AS "reviewedAt"
     FROM pilot.documents d LEFT JOIN pilot.document_reviews r ON r.document_id=d.id
     WHERE d.sme_id=$1 AND (CASE WHEN $3::uuid[] IS NULL THEN
       d.id IN (SELECT id FROM pilot.current_documents($1,$2)) ELSE d.id=ANY($3) END)`,
    [smeId, loanId ?? null, snapshot],
  )
  // Retain the exact four-item checklist for applications approved before underwriting.
  const kinds = loanId
    ? [...company, 'invoice', ...(snapshot?.length === 4 ? [] : ['statement'])]
    : company
  const documents = kinds.map(
    kind => rows.find(d => d.kind === kind) ?? { kind, id: null, status: 'missing', pageCount: 0 },
  )
  const statuses = documents.map(d => d.status)
  const status = statuses.includes('rejected')
    ? 'rejected'
    : statuses.includes('missing')
      ? 'incomplete'
      : statuses.includes('pending')
        ? 'pending'
        : 'verified'
  const approvalRef =
    loanId && status === 'verified'
      ? (
          snapshot ??
          (await db.query('SELECT pilot.approval_set($1,$2) AS ids', [smeId, loanId])).rows[0].ids
        ).join(':')
      : null
  return { profile, status, documents, approvalRef, legacy: snapshot?.length === 0 }
}

async function upload(db, actor, { smeId, loanId, kind, scan, preflight }) {
  permitted(actor.role === 'owner')
  if (loanId) open(await loan(db, smeId, loanId))
  else {
    const profile = await latestProfile(db, smeId)
    requireThat(
      profile && profile.id === scan.profile,
      409,
      'Save or refresh the business details before uploading.',
    )
  }
  if (preflight) return
  const current = (
    await db.query(
      `SELECT d.id,d.digest FROM pilot.current_documents($1,$2) c
     JOIN pilot.documents d ON d.id=c.id WHERE c.kind=$3`,
      [smeId, loanId ?? null, kind],
    )
  ).rows[0]
  if (current?.digest.equals(scan.digest)) {
    requireThat(
      current.id !== scan.previous,
      409,
      'Choose a different file to replace this document.',
    )
    return { id: current.id }
  }
  requireThat((current?.id ?? 'none') === scan.previous, 409, stale)
  const { rows } = await db.query(
    `INSERT INTO pilot.documents(sme_id,profile_id,loan_id,kind,uploaded_by,digest,pages)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [smeId, loanId ? null : scan.profile, loanId ?? null, kind, actor.id, scan.digest, scan.pages],
  )
  return rows[0]
}

async function documentInfo(db, smeId, documentId) {
  const { rows } = await db.query(
    `SELECT d.loan_id, d.page_count, r.status, r.reason, r.reviewer_id,
       EXISTS (SELECT FROM pilot.current_documents(d.sme_id,d.loan_id) c WHERE c.id=d.id) AS current,
       EXISTS (SELECT FROM pilot.loans l WHERE l.sme_id=d.sme_id AND d.id=ANY(l.approval_documents)) AS pinned
     FROM pilot.documents d LEFT JOIN pilot.document_reviews r ON r.document_id=d.id
     WHERE d.sme_id=$1 AND d.id=$2`,
    [smeId, documentId],
  )
  return found(rows[0])
}

async function preview(db, actor, { smeId, documentId, page }) {
  const doc = await documentInfo(db, smeId, documentId)
  found((doc.current || doc.pinned) && page <= doc.page_count)
  await db.query(
    `INSERT INTO pilot.document_views(sme_id,document_id,actor_id,page) VALUES ($1,$2,$3,$4)
     ON CONFLICT DO NOTHING`,
    [smeId, documentId, actor.id, page],
  )
  const { rows } = await db.query(
    'SELECT pages[$3] AS jpeg FROM pilot.documents WHERE sme_id=$1 AND id=$2',
    [smeId, documentId, page],
  )
  return rows[0].jpeg
}

async function review(db, actor, { smeId, documentId, body }) {
  permitted(actor.role === 'reviewer')
  const { status } = body
  requireThat(['verified', 'rejected'].includes(status))
  fields(body, status === 'rejected' ? ['status', 'reason'] : ['status'])
  const reason = status === 'rejected' ? label(body.reason, 500) : null
  const doc = await documentInfo(db, smeId, documentId)
  requireThat(doc.current, 409, stale)
  if (doc.status) {
    requireThat(
      doc.status === status && doc.reason === reason && doc.reviewer_id === actor.id,
      409,
      stale,
    )
    return { id: documentId }
  }
  if (doc.loan_id) open(await loan(db, smeId, doc.loan_id))
  const views = await db.query(
    'SELECT page FROM pilot.document_views WHERE sme_id=$1 AND document_id=$2 AND actor_id=$3',
    [smeId, documentId, actor.id],
  )
  requireThat(
    status === 'rejected' || views.rowCount === doc.page_count,
    409,
    'Open every document page before verifying.',
  )
  await db.query(
    `INSERT INTO pilot.document_reviews(sme_id,document_id,reviewer_id,status,reason)
     VALUES ($1,$2,$3,$4,$5)`,
    [smeId, documentId, actor.id, status, reason],
  )
  return { id: documentId }
}

export async function verification(db, actor, request) {
  await lock(db, request.smeId, !request.write || request.preflight)
  switch (request.verification) {
    case 'checklist':
      return checklist(db, request)
    case 'profile':
      return saveProfile(db, actor, request)
    case 'upload':
      return upload(db, actor, request)
    case 'preview':
      return preview(db, actor, request)
    case 'review':
      return review(db, actor, request)
  }
}
