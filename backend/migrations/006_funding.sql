-- The original decision and its evidence remain immutable. One approved application
-- may have one offer, one acceptance and at most one simulated supplier payment.
CREATE TABLE pilot.release_grants (
    account_id uuid NOT NULL,
    sme_id uuid NOT NULL,
    granted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (account_id,sme_id),
    FOREIGN KEY (account_id,sme_id) REFERENCES pilot.memberships ON DELETE CASCADE
);
ALTER TABLE pilot.release_grants ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_release_grants ON pilot.release_grants FOR SELECT USING (account_id=pilot.actor());
GRANT SELECT ON pilot.release_grants TO valo_api;

-- Check the private report against the principal and approved price before copying
-- the three public payments. The last instalment absorbs the rounding difference.
CREATE FUNCTION pilot.offer_instalments(principal bigint, bps integer) RETURNS bigint[]
LANGUAGE sql IMMUTABLE STRICT AS $$
    SELECT ARRAY[first_due,first_due,total-2*first_due]
    FROM (
        SELECT total, (total+1)/3 AS first_due
        FROM (SELECT principal+round(principal::numeric*bps/10000)::bigint AS total) priced
    ) schedule
$$;

CREATE TABLE pilot.offers (
    id uuid PRIMARY KEY,
    sme_id uuid NOT NULL,
    loan_id uuid NOT NULL UNIQUE,
    issuer_id uuid NOT NULL REFERENCES pilot.accounts,
    lender text NOT NULL,
    supplier text NOT NULL CHECK (length(btrim(supplier)) BETWEEN 1 AND 120),
    invoice_ref text NOT NULL CHECK (length(btrim(invoice_ref)) BETWEEN 1 AND 60),
    rate_bps integer NOT NULL CHECK (rate_bps BETWEEN 100 AND 1200),
    instalments bigint[] NOT NULL CHECK (cardinality(instalments)=3 AND (0 <= ALL(instalments)) IS TRUE),
    last_month date NOT NULL,
    issued_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL CHECK (expires_at=issued_at+interval '168 hours'),
    agreement_text text NOT NULL CHECK (length(agreement_text) BETWEEN 1 AND 8192),
    digest text NOT NULL CHECK (digest=encode(sha256(convert_to(agreement_text,'UTF8')),'hex')),
    FOREIGN KEY (sme_id,loan_id) REFERENCES pilot.loans(sme_id,id),
    UNIQUE (sme_id,loan_id,id)
);
ALTER TABLE pilot.offers ENABLE ROW LEVEL SECURITY;
CREATE POLICY read_offers ON pilot.offers FOR SELECT USING (pilot.member_of(sme_id));
CREATE POLICY approved_pricing ON pilot.offers FOR INSERT WITH CHECK (
    pilot.member_of(sme_id) AND issuer_id=pilot.actor()
    AND current_setting('pilot.role',true)='reviewer'
    AND issued_at BETWEEN date_trunc('milliseconds',transaction_timestamp()) AND clock_timestamp()
    AND EXISTS (SELECT FROM pilot.profiles p WHERE p.account_id=issuer_id AND p.institution=lender)
    AND EXISTS (
        SELECT FROM pilot.loans l JOIN pilot.credit_assessments a ON a.id=l.assessment_id
        WHERE l.sme_id=offers.sme_id AND l.id=offers.loan_id AND l.status='approved'
          AND a.rate_bps=offers.rate_bps AND a.last_month=offers.last_month
          AND offers.instalments=pilot.offer_instalments(l.principal_kobo,a.rate_bps)
          AND a.result->'instalmentsKobo'=to_jsonb(offers.instalments)
          AND a.reviewer_id=pilot.actor() AND a.last_month=ANY(pilot.statement_months())
    )
);
GRANT SELECT, INSERT ON pilot.offers TO valo_api;

CREATE TABLE pilot.funding_events (
    sme_id uuid NOT NULL,
    loan_id uuid NOT NULL,
    offer_id uuid,
    version integer NOT NULL CHECK (version BETWEEN 1 AND 5),
    status text NOT NULL CHECK (status IN
      ('offered','accepted','rejected','signed','prepared','cancelled','disbursed')),
    actor_id uuid NOT NULL REFERENCES pilot.accounts,
    recorded_at timestamptz NOT NULL,
    reason text CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
    signer text,
    signed_digest text,
    confirmed boolean NOT NULL CHECK (confirmed),
    payment_ref uuid UNIQUE,
    invoice_digest bytea,
    invoice_key text,
    PRIMARY KEY (sme_id,loan_id,version),
    UNIQUE (loan_id,status),
    UNIQUE (offer_id,status),
    UNIQUE (sme_id,invoice_digest),
    UNIQUE (sme_id,invoice_key),
    FOREIGN KEY (sme_id,loan_id) REFERENCES pilot.loans(sme_id,id),
    FOREIGN KEY (sme_id,loan_id,offer_id) REFERENCES pilot.offers(sme_id,loan_id,id),
    CHECK (offer_id IS NOT NULL OR (version=1 AND status='cancelled')),
    CHECK ((status IN ('cancelled','rejected'))=(reason IS NOT NULL)),
    CHECK ((status='signed')=(signer IS NOT NULL) AND (status='signed')=(signed_digest IS NOT NULL)),
    CHECK ((status='disbursed')=(payment_ref IS NOT NULL)
       AND (status='disbursed')=(invoice_digest IS NOT NULL)
       AND (status='disbursed')=(invoice_key IS NOT NULL))
);

-- An issued offer must have an event by commit. The API cannot edit either.
ALTER TABLE pilot.offers ADD COLUMN first_status text GENERATED ALWAYS AS ('offered') STORED,
    ADD FOREIGN KEY (id,first_status) REFERENCES pilot.funding_events(offer_id,status)
      DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE pilot.funding_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY read_funding ON pilot.funding_events FOR SELECT USING (pilot.member_of(sme_id));
CREATE POLICY record_funding ON pilot.funding_events FOR INSERT WITH CHECK (
    pilot.member_of(sme_id) AND actor_id=pilot.actor()
);
GRANT SELECT, INSERT (sme_id,loan_id,offer_id,version,status,actor_id,reason,signer,signed_digest,confirmed)
    ON pilot.funding_events TO valo_api;

-- Share the account-wide idempotency key space with application decisions.
ALTER TABLE pilot.receipts ADD COLUMN funding_version integer,
    ADD CHECK (funding_version IS NULL OR loan_id IS NOT NULL),
    ADD FOREIGN KEY (sme_id,loan_id,funding_version) REFERENCES pilot.funding_events;

-- Do not expose other accounts or their membership records to the API. A disabled
-- applicant or an unassigned approving lender cannot be relied on for a new release.
CREATE FUNCTION pilot.parties_active(org uuid, application uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
    SELECT pilot.member_of(org) AND EXISTS (
        SELECT FROM pilot.loans l
        JOIN pilot.loan_events e ON e.loan_id=l.id AND e.version=l.version
        JOIN pilot.memberships m ON m.account_id=e.actor_id AND m.sme_id=l.sme_id
        JOIN pilot.memberships b ON b.account_id=l.submitted_by AND b.sme_id=l.sme_id
        JOIN pilot.accounts a ON a.id=m.account_id AND a.disabled_at IS NULL
        JOIN pilot.accounts u ON u.id=b.account_id AND u.disabled_at IS NULL
        WHERE l.sme_id=org AND l.id=application AND l.status='approved'
    )
$$;
REVOKE ALL ON FUNCTION pilot.parties_active(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pilot.parties_active(uuid,uuid) TO valo_api;

CREATE FUNCTION pilot.opened_invoice(ids uuid[]) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT FROM pilot.documents d WHERE d.id=ANY(ids) AND d.kind='invoice'
        AND d.page_count=(SELECT count(*) FROM pilot.document_views v
                         WHERE v.document_id=d.id AND v.actor_id=pilot.actor())
    )
$$;

-- Payment checks run in the same transaction as the receipt. Derive the payment
-- reference and invoice identity here. A client can supply neither amount nor account.
CREATE FUNCTION pilot.check_funding() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    file pilot.loans%ROWTYPE;
    terms pilot.offers%ROWTYPE;
    prior pilot.funding_events%ROWTYPE;
    issuer uuid;
    maker boolean;
    borrower boolean;
    checker boolean;
    allowed boolean;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended('verification/' || NEW.sme_id::text, 0));
    SELECT * INTO file FROM pilot.loans WHERE sme_id=NEW.sme_id AND id=NEW.loan_id;
    SELECT actor_id INTO issuer FROM pilot.loan_events WHERE sme_id=file.sme_id
        AND loan_id=file.id AND version=file.version;
    SELECT * INTO terms FROM pilot.offers WHERE loan_id=file.id;
    SELECT * INTO prior FROM pilot.funding_events WHERE sme_id=file.sme_id AND loan_id=file.id
        ORDER BY version DESC LIMIT 1;

    NEW.recorded_at := clock_timestamp();
    maker := current_setting('pilot.role',true)='reviewer' AND issuer=pilot.actor();
    borrower := current_setting('pilot.role',true)='owner' AND file.submitted_by=pilot.actor();
    checker := current_setting('pilot.role',true)='reviewer' AND issuer<>pilot.actor()
        AND EXISTS (SELECT FROM pilot.release_grants WHERE sme_id=NEW.sme_id AND account_id=pilot.actor());

    allowed := CASE NEW.status
      WHEN 'offered' THEN prior.version IS NULL AND maker
      WHEN 'accepted' THEN prior.status='offered' AND borrower
      WHEN 'rejected' THEN prior.status='offered' AND borrower
      WHEN 'signed' THEN prior.status='accepted' AND borrower AND terms.digest=NEW.signed_digest
        AND EXISTS (SELECT FROM pilot.kyc_profiles p JOIN pilot.documents d ON d.profile_id=p.id
                    WHERE d.id=ANY(file.approval_documents) AND p.representative=NEW.signer)
      WHEN 'prepared' THEN prior.status='signed' AND maker
      WHEN 'disbursed' THEN prior.status='prepared' AND checker
      WHEN 'cancelled' THEN (maker AND (prior.version IS NULL OR prior.status IN ('offered','accepted','signed','prepared')))
        OR (borrower AND prior.status IN ('accepted','signed','prepared'))
        OR (checker AND prior.status='prepared')
    END;
    IF allowed IS NOT TRUE OR file.status IS DISTINCT FROM 'approved' OR file.assessment_id IS NULL
       OR NEW.version<>coalesce(prior.version,0)+1 OR NEW.offer_id IS DISTINCT FROM terms.id
       OR (terms.id IS NOT NULL AND (terms.expires_at<=NEW.recorded_at OR terms.issuer_id<>issuer))
       OR (NEW.status IN ('offered','disbursed') AND NOT pilot.opened_invoice(file.approval_documents)) THEN
        RAISE EXCEPTION 'Funding step unavailable' USING ERRCODE='23514';
    END IF;

    IF NEW.status NOT IN ('rejected','cancelled') AND (
       NOT pilot.parties_active(file.sme_id,file.id)
       OR NOT (terms.last_month=ANY(pilot.statement_months()))
       OR file.approval_documents IS DISTINCT FROM pilot.approval_set(file.sme_id,file.id)) THEN
        RAISE EXCEPTION 'Approval evidence changed' USING ERRCODE='23514';
    END IF;
    IF NEW.status='disbursed' THEN
        SELECT digest INTO NEW.invoice_digest FROM pilot.documents
            WHERE id=ANY(file.approval_documents) AND kind='invoice';
        NEW.invoice_key := lower(jsonb_build_array(btrim(terms.supplier),btrim(terms.invoice_ref))::text);
        NEW.payment_ref := gen_random_uuid();
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER funding_step BEFORE INSERT ON pilot.funding_events
    FOR EACH ROW EXECUTE FUNCTION pilot.check_funding();

-- Documented expiry needs no scheduler. Terminal outcomes always take precedence.
CREATE FUNCTION pilot.funding_status(org uuid, application uuid) RETURNS text LANGUAGE sql STABLE AS $$
    SELECT coalesce((
        SELECT CASE WHEN e.status IN ('disbursed','rejected','cancelled') THEN e.status
                    WHEN o.expires_at<=statement_timestamp() THEN 'expired' ELSE e.status END
        FROM pilot.funding_events e LEFT JOIN pilot.offers o ON o.id=e.offer_id
        WHERE e.sme_id=org AND e.loan_id=application ORDER BY e.version DESC LIMIT 1
    ),'approved')
$$;

CREATE OR REPLACE FUNCTION pilot.commitments(org uuid, application uuid) RETURNS numeric
LANGUAGE sql STABLE AS $$
    SELECT coalesce(sum(coalesce(approved_peak_kobo, pilot.peak_payment(principal_kobo,1200))),0)
    FROM pilot.loans WHERE sme_id=org AND id<>application AND status='approved'
      AND pilot.funding_status(org,id) NOT IN ('cancelled','rejected','expired')
$$;
