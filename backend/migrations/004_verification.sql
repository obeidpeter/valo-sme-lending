-- Append-only revisions. Sequence numbers, rather than client timestamps, determine the latest upload.
CREATE TABLE pilot.kyc_profiles (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    revision bigint GENERATED ALWAYS AS IDENTITY,
    sme_id uuid NOT NULL REFERENCES pilot.smes,
    submitted_by uuid NOT NULL REFERENCES pilot.accounts,
    legal_name text NOT NULL CHECK (length(btrim(legal_name)) BETWEEN 1 AND 120),
    registration_number text NOT NULL CHECK (length(btrim(registration_number)) BETWEEN 1 AND 40),
    address text NOT NULL CHECK (length(btrim(address)) BETWEEN 1 AND 240),
    representative text NOT NULL CHECK (length(btrim(representative)) BETWEEN 1 AND 120),
    capacity text NOT NULL CHECK (capacity IN ('owner', 'director', 'authorised')),
    identity_type text NOT NULL CHECK (identity_type IN ('passport', 'national_id', 'driving_licence')),
    consented_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (sme_id, id)
);
CREATE INDEX latest_kyc ON pilot.kyc_profiles (sme_id, revision DESC);

-- Keep normalised, inert scans private. No file names or original active content.
CREATE TABLE pilot.documents (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    revision bigint GENERATED ALWAYS AS IDENTITY,
    sme_id uuid NOT NULL REFERENCES pilot.smes,
    profile_id uuid,
    loan_id uuid,
    kind text NOT NULL CHECK (kind IN ('identity', 'registration', 'address', 'invoice')),
    uploaded_by uuid NOT NULL REFERENCES pilot.accounts,
    uploaded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    digest bytea NOT NULL CHECK (octet_length(digest) = 32),
    pages bytea[] NOT NULL CHECK (cardinality(pages) BETWEEN 1 AND 5 AND array_position(pages, NULL) IS NULL),
    page_count integer GENERATED ALWAYS AS (cardinality(pages)) STORED,
    CHECK ((kind = 'invoice') = (loan_id IS NOT NULL) AND (kind = 'invoice') = (profile_id IS NULL)),
    FOREIGN KEY (sme_id, profile_id) REFERENCES pilot.kyc_profiles(sme_id, id),
    FOREIGN KEY (sme_id, loan_id) REFERENCES pilot.loans(sme_id, id),
    UNIQUE (sme_id, id)
);
CREATE INDEX latest_scan ON pilot.documents (sme_id, profile_id, loan_id, kind, revision DESC);

CREATE TABLE pilot.document_views (
    sme_id uuid NOT NULL,
    document_id uuid NOT NULL,
    actor_id uuid NOT NULL REFERENCES pilot.accounts,
    page integer NOT NULL CHECK (page BETWEEN 1 AND 5),
    opened_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY (sme_id, document_id) REFERENCES pilot.documents(sme_id, id),
    PRIMARY KEY (document_id, actor_id, page)
);

CREATE TABLE pilot.document_reviews (
    sme_id uuid NOT NULL,
    document_id uuid PRIMARY KEY,
    reviewer_id uuid NOT NULL REFERENCES pilot.accounts,
    reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    status text NOT NULL CHECK (status IN ('verified', 'rejected')),
    reason text CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
    CHECK ((status = 'rejected') = (reason IS NOT NULL)),
    FOREIGN KEY (sme_id, document_id) REFERENCES pilot.documents(sme_id, id)
);

ALTER TABLE pilot.kyc_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE pilot.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE pilot.document_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE pilot.document_reviews ENABLE ROW LEVEL SECURITY;

CREATE POLICY read_kyc ON pilot.kyc_profiles FOR SELECT USING (pilot.member_of(sme_id));
CREATE POLICY submit_kyc ON pilot.kyc_profiles FOR INSERT WITH CHECK (
    pilot.member_of(sme_id) AND submitted_by = pilot.actor() AND current_setting('pilot.role', true) = 'owner'
);
CREATE POLICY read_scans ON pilot.documents FOR SELECT USING (pilot.member_of(sme_id));
CREATE POLICY submit_scan ON pilot.documents FOR INSERT WITH CHECK (
    pilot.member_of(sme_id) AND uploaded_by = pilot.actor() AND current_setting('pilot.role', true) = 'owner'
);
CREATE POLICY read_views ON pilot.document_views FOR SELECT USING (
    pilot.member_of(sme_id) AND actor_id = pilot.actor()
);
CREATE POLICY record_view ON pilot.document_views FOR INSERT WITH CHECK (
    pilot.member_of(sme_id) AND actor_id = pilot.actor()
    AND page <= (SELECT page_count FROM pilot.documents WHERE id = document_id)
);
CREATE POLICY read_reviews ON pilot.document_reviews FOR SELECT USING (pilot.member_of(sme_id));
CREATE POLICY review_scan ON pilot.document_reviews FOR INSERT WITH CHECK (
    pilot.member_of(sme_id) AND reviewer_id = pilot.actor() AND current_setting('pilot.role', true) = 'reviewer'
    AND (status = 'rejected' OR
      (SELECT count(*) FROM pilot.document_views v
       WHERE v.document_id = document_reviews.document_id AND v.actor_id = pilot.actor())
      = (SELECT page_count FROM pilot.documents WHERE id = document_reviews.document_id))
);

GRANT SELECT ON pilot.kyc_profiles, pilot.documents, pilot.document_views, pilot.document_reviews TO valo_api;
GRANT INSERT (sme_id, submitted_by, legal_name, registration_number, address, representative, capacity, identity_type)
    ON pilot.kyc_profiles TO valo_api;
GRANT INSERT (sme_id, profile_id, loan_id, kind, uploaded_by, digest, pages) ON pilot.documents TO valo_api;
GRANT INSERT (sme_id, document_id, actor_id, page) ON pilot.document_views TO valo_api;
GRANT INSERT (sme_id, document_id, reviewer_id, status, reason) ON pilot.document_reviews TO valo_api;

-- One authoritative selection for the checklist, stale review checks and approval gate.
CREATE FUNCTION pilot.current_documents(org uuid, application uuid) RETURNS TABLE(id uuid, kind text)
LANGUAGE sql STABLE AS $$
    SELECT DISTINCT ON (d.kind) d.id, d.kind FROM pilot.documents d
    WHERE d.sme_id = org AND (d.loan_id = application OR d.profile_id = (
        SELECT p.id FROM pilot.kyc_profiles p WHERE p.sme_id = org ORDER BY p.revision DESC LIMIT 1
    ))
    ORDER BY d.kind, d.revision DESC
$$;

CREATE FUNCTION pilot.approval_set(org uuid, application uuid) RETURNS uuid[]
LANGUAGE sql STABLE AS $$
    SELECT array_agg(d.id ORDER BY d.kind) FROM pilot.current_documents(org, application) d
    JOIN pilot.document_reviews r ON r.document_id = d.id
    WHERE r.status = 'verified' HAVING count(*) = 4
$$;

-- Pins the reviewed revisions permanently, even if a later application changes the KYC file.
-- Existing approvals remain untouched and have no snapshot.
ALTER TABLE pilot.loans ADD COLUMN approval_documents uuid[];

CREATE FUNCTION pilot.verify_approval() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended('verification/' || NEW.sme_id::text, 0));
    NEW.approval_documents := pilot.approval_set(NEW.sme_id, NEW.id);
    IF NEW.approval_documents IS NULL THEN
        RAISE EXCEPTION 'Verification incomplete' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER verify_approval BEFORE UPDATE OF status ON pilot.loans
    FOR EACH ROW WHEN (NEW.status = 'approved') EXECUTE FUNCTION pilot.verify_approval();
