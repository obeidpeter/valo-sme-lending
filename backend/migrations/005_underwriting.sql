-- Financial evidence belongs to one application. Preserve all pre-migration approvals.
ALTER TABLE pilot.documents DROP CONSTRAINT documents_kind_check, DROP CONSTRAINT documents_check;
ALTER TABLE pilot.documents ADD CONSTRAINT documents_kind_check
    CHECK (kind IN ('registration','identity','address','invoice','statement')),
    ADD CONSTRAINT documents_scope_check CHECK (
      (kind IN ('invoice','statement')) = (loan_id IS NOT NULL)
      AND (kind IN ('invoice','statement')) = (profile_id IS NULL)
    );

CREATE OR REPLACE FUNCTION pilot.approval_set(org uuid, application uuid) RETURNS uuid[]
LANGUAGE sql STABLE AS $$
    SELECT array_agg(d.id ORDER BY d.kind) FROM pilot.current_documents(org, application) d
    JOIN pilot.document_reviews r ON r.document_id = d.id
    WHERE r.status = 'verified' HAVING count(*) = 5
$$;

-- The pilot has no settlement ledger. Reserve every earlier approved peak, including
-- a conservative estimate at the demo's 12% ceiling for legacy unpriced approvals.
CREATE FUNCTION pilot.peak_payment(principal bigint, bps integer) RETURNS bigint
LANGUAGE sql IMMUTABLE STRICT AS $$
    SELECT ceil((principal + round(principal::numeric * bps / 10000)) / 3)::bigint
$$;

ALTER TABLE pilot.loans ADD COLUMN approved_peak_kobo bigint CHECK (approved_peak_kobo > 0);
CREATE INDEX approved_by_sme ON pilot.loans(sme_id) WHERE status='approved';

CREATE FUNCTION pilot.commitments(org uuid, application uuid) RETURNS numeric
LANGUAGE sql STABLE AS $$
    SELECT coalesce(sum(coalesce(approved_peak_kobo, pilot.peak_payment(principal_kobo,1200))),0)
    FROM pilot.loans WHERE sme_id=org AND id<>application AND status='approved'
$$;

CREATE FUNCTION pilot.statement_months() RETURNS date[]
LANGUAGE sql STABLE AS $$
    SELECT ARRAY[(m - interval '1 month')::date, (m - interval '2 months')::date]
    FROM (SELECT date_trunc('month', current_timestamp AT TIME ZONE 'UTC') AS m) t
$$;

CREATE FUNCTION pilot.opened_statement(ids uuid[]) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT FROM pilot.documents d WHERE d.id=ANY(ids) AND d.kind='statement'
        AND d.page_count=(SELECT count(*) FROM pilot.document_views v
                         WHERE v.document_id=d.id AND v.actor_id=pilot.actor())
    )
$$;

-- Recheck the binding 10% scenario independently of the saved JSON report.
-- Cash flow is a six-by-four array in whole naira. The result is in kobo.
CREATE FUNCTION pilot.stressed_ceiling(flow integer[][]) RETURNS bigint
LANGUAGE sql IMMUTABLE STRICT AS $$
    SELECT floor(greatest(0,
      (sales[3]+sales[4])::bigint*45 - (expenses[3]+expenses[4])::bigint*50 - debt::bigint*100
    )*2::numeric/3)::bigint
    FROM (
      SELECT array_agg(flow[i][1]-flow[i][2] ORDER BY flow[i][1]-flow[i][2]) AS sales,
             array_agg(flow[i][3] ORDER BY flow[i][3]) AS expenses, max(flow[i][4]) AS debt
      FROM generate_subscripts(flow,1) i
      HAVING bool_and(flow[i][1]>=flow[i][2])
    ) typical
$$;

CREATE TABLE pilot.credit_assessments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    revision bigint GENERATED ALWAYS AS IDENTITY,
    sme_id uuid NOT NULL,
    loan_id uuid NOT NULL,
    reviewer_id uuid NOT NULL REFERENCES pilot.accounts,
    loan_version integer NOT NULL,
    document_ids uuid[] NOT NULL CHECK (cardinality(document_ids)=5),
    policy text NOT NULL CHECK (policy='cash-flow-v1'),
    last_month date NOT NULL,
    cash_flow integer[][] NOT NULL CHECK (
        array_dims(cash_flow)='[1:6][1:4]' AND cardinality(cash_flow)=24
        AND (0 <= ALL(cash_flow)) IS TRUE AND 1000000000 >= ALL(cash_flow)
        AND pilot.stressed_ceiling(cash_flow) IS NOT NULL
    ),
    rate_bps integer NOT NULL CHECK (rate_bps BETWEEN 100 AND 1200),
    committed_kobo bigint NOT NULL CHECK (committed_kobo>=0),
    result jsonb NOT NULL CHECK (jsonb_typeof(result)='object'),
    rationale text NOT NULL CHECK (length(btrim(rationale)) BETWEEN 1 AND 1000),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY (sme_id,loan_id) REFERENCES pilot.loans(sme_id,id),
    UNIQUE (sme_id,loan_id,id)
);
CREATE INDEX latest_assessment ON pilot.credit_assessments (loan_id, reviewer_id, revision DESC);
ALTER TABLE pilot.loans ADD COLUMN assessment_id uuid,
    ADD FOREIGN KEY (sme_id,id,assessment_id) REFERENCES pilot.credit_assessments(sme_id,loan_id,id);

ALTER TABLE pilot.credit_assessments ENABLE ROW LEVEL SECURITY;
CREATE POLICY private_credit_file ON pilot.credit_assessments USING (
    pilot.member_of(sme_id) AND current_setting('pilot.role',true)='reviewer'
    AND reviewer_id=pilot.actor()
);
CREATE POLICY assess_current_file ON pilot.credit_assessments AS RESTRICTIVE FOR INSERT WITH CHECK (
    document_ids=pilot.approval_set(sme_id,loan_id) AND pilot.opened_statement(document_ids)
    AND last_month=ANY(pilot.statement_months())
    AND committed_kobo=pilot.commitments(sme_id,loan_id)
    AND EXISTS (SELECT FROM pilot.loans l WHERE l.id=credit_assessments.loan_id
                AND l.status='in_review' AND l.version=credit_assessments.loan_version)
);
GRANT SELECT ON pilot.credit_assessments TO valo_api;
GRANT INSERT (sme_id,loan_id,reviewer_id,loan_version,document_ids,policy,last_month,cash_flow,
    rate_bps,committed_kobo,result,rationale) ON pilot.credit_assessments TO valo_api;

-- The existing BEFORE trigger calls this function. Only it sets the immutable approval links.
CREATE OR REPLACE FUNCTION pilot.verify_approval() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE assessment pilot.credit_assessments%ROWTYPE;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended('verification/' || NEW.sme_id::text, 0));
    NEW.approval_documents := pilot.approval_set(NEW.sme_id, NEW.id);
    SELECT * INTO assessment FROM pilot.credit_assessments
      WHERE loan_id=NEW.id AND sme_id=NEW.sme_id AND reviewer_id=pilot.actor()
      ORDER BY revision DESC LIMIT 1;
    IF NEW.approval_documents IS NULL OR assessment.id IS NULL
       OR assessment.id::text IS DISTINCT FROM current_setting('pilot.assessment',true)
       OR assessment.loan_version<>OLD.version OR assessment.policy<>'cash-flow-v1'
       OR assessment.document_ids IS DISTINCT FROM NEW.approval_documents
       OR NOT pilot.opened_statement(NEW.approval_documents)
       OR NOT (assessment.last_month=ANY(pilot.statement_months()))
       OR assessment.committed_kobo<>pilot.commitments(NEW.sme_id,NEW.id)
       OR assessment.result->'eligible' IS DISTINCT FROM 'true'::jsonb THEN
        RAISE EXCEPTION 'Current assessment required' USING ERRCODE = '23514';
    END IF;
    NEW.approved_peak_kobo := pilot.peak_payment(NEW.principal_kobo,assessment.rate_bps);
    IF NEW.approved_peak_kobo + assessment.committed_kobo > pilot.stressed_ceiling(assessment.cash_flow) THEN
        RAISE EXCEPTION 'Insufficient stressed cash flow' USING ERRCODE = '23514';
    END IF;
    NEW.assessment_id := assessment.id;
    RETURN NEW;
END
$$;
