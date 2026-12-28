-- The migration owner and the unprivileged valo_api role must be distinct.
CREATE TABLE pilot.accounts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    issuer text NOT NULL CHECK (issuer <> ''),
    subject text NOT NULL CHECK (length(subject) BETWEEN 1 AND 255),
    role text NOT NULL CHECK (role IN ('owner', 'reviewer')),
    disabled_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (issuer, subject)
);

CREATE TABLE pilot.smes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
    created_by uuid NOT NULL REFERENCES pilot.accounts,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE pilot.memberships (
    account_id uuid NOT NULL REFERENCES pilot.accounts,
    sme_id uuid NOT NULL REFERENCES pilot.smes,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (account_id, sme_id)
);

-- A loan is an application file. Approval creates no disbursement or debt.
CREATE TYPE pilot.loan_status AS ENUM ('submitted', 'in_review', 'withdrawn', 'approved', 'declined');
CREATE TABLE pilot.loans (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    sme_id uuid NOT NULL REFERENCES pilot.smes,
    submitted_by uuid NOT NULL REFERENCES pilot.accounts,
    principal_kobo bigint NOT NULL CHECK (principal_kobo BETWEEN 1 AND 9007199254740991),
    purpose text NOT NULL CHECK (length(btrim(purpose)) BETWEEN 1 AND 240),
    consented_at timestamptz NOT NULL DEFAULT now(),
    status pilot.loan_status NOT NULL DEFAULT 'submitted',
    version integer NOT NULL DEFAULT 1 CHECK (version > 0),
    reason text CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
    CHECK ((status = 'declined') = (reason IS NOT NULL)),
    UNIQUE (sme_id, id)
);

CREATE TABLE pilot.loan_events (
    sme_id uuid NOT NULL,
    loan_id uuid NOT NULL,
    version integer NOT NULL,
    actor_id uuid NOT NULL REFERENCES pilot.accounts,
    status pilot.loan_status NOT NULL,
    reason text,
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (sme_id, loan_id, version),
    FOREIGN KEY (sme_id, loan_id) REFERENCES pilot.loans(sme_id, id)
);

-- A receipt points to immutable fields and the exact historical version, never to a bearer token or request body.
CREATE TABLE pilot.receipts (
    account_id uuid NOT NULL REFERENCES pilot.accounts,
    request_id uuid NOT NULL,
    fingerprint bytea NOT NULL,
    sme_id uuid NOT NULL REFERENCES pilot.smes,
    loan_id uuid,
    version integer,
    PRIMARY KEY (account_id, request_id),
    CHECK ((loan_id IS NULL) = (version IS NULL)),
    FOREIGN KEY (sme_id, loan_id, version) REFERENCES pilot.loan_events
);

-- Transaction-local settings disappear at commit/rollback. A reused connection can report the empty string.
CREATE FUNCTION pilot.actor() RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT nullif(current_setting('pilot.actor', true), '')::uuid
$$;

CREATE FUNCTION pilot.member_of(org uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT FROM pilot.memberships WHERE account_id = pilot.actor() AND sme_id = org)
$$;

ALTER TABLE pilot.accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE pilot.smes ENABLE ROW LEVEL SECURITY;
ALTER TABLE pilot.memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE pilot.loans ENABLE ROW LEVEL SECURITY;
ALTER TABLE pilot.loan_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE pilot.receipts ENABLE ROW LEVEL SECURITY;

CREATE POLICY current_identity ON pilot.accounts FOR SELECT USING (
    issuer = current_setting('pilot.issuer', true)
    AND subject = current_setting('pilot.subject', true) AND disabled_at IS NULL
);
CREATE POLICY own_memberships ON pilot.memberships FOR SELECT USING (account_id = pilot.actor());
CREATE POLICY visible_smes ON pilot.smes FOR SELECT USING (created_by = pilot.actor() OR pilot.member_of(id));
CREATE POLICY create_sme ON pilot.smes FOR INSERT WITH CHECK (
    created_by = pilot.actor() AND current_setting('pilot.role', true) = 'owner'
);
CREATE POLICY join_created_sme ON pilot.memberships FOR INSERT WITH CHECK (
    account_id = pilot.actor() AND EXISTS (
        SELECT FROM pilot.smes WHERE id = sme_id AND created_by = pilot.actor()
    )
);
CREATE POLICY read_loans ON pilot.loans FOR SELECT USING (pilot.member_of(sme_id));
CREATE POLICY submit_loan ON pilot.loans FOR INSERT WITH CHECK (
    pilot.member_of(sme_id) AND submitted_by = pilot.actor() AND current_setting('pilot.role', true) = 'owner'
);
CREATE POLICY transition_loan ON pilot.loans FOR UPDATE
    USING (pilot.member_of(sme_id) AND status IN ('submitted', 'in_review'))
    WITH CHECK (pilot.member_of(sme_id) AND (
        (current_setting('pilot.role', true) = 'owner' AND status = 'withdrawn')
        OR (current_setting('pilot.role', true) = 'reviewer' AND status IN ('in_review', 'approved', 'declined'))
    ));
CREATE POLICY read_history ON pilot.loan_events FOR SELECT USING (pilot.member_of(sme_id));
CREATE POLICY own_receipts ON pilot.receipts USING (account_id = pilot.actor() AND pilot.member_of(sme_id));

-- Only this trigger can append an event for the service. No API grant to edit or delete history.
CREATE FUNCTION pilot.record_loan_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND (
        NEW.version <> OLD.version + 1 OR NOT (
            (OLD.status = 'submitted' AND NEW.status IN ('in_review', 'withdrawn'))
            OR (OLD.status = 'in_review' AND NEW.status IN ('approved', 'declined', 'withdrawn'))
        )
    ) THEN
        RAISE EXCEPTION 'Invalid loan transition' USING ERRCODE = '23514';
    END IF;
    INSERT INTO pilot.loan_events(sme_id, loan_id, version, actor_id, status, reason)
    VALUES (NEW.sme_id, NEW.id, NEW.version, pilot.actor(), NEW.status, NEW.reason);
    RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION pilot.record_loan_event() FROM PUBLIC;
CREATE TRIGGER loan_history AFTER INSERT OR UPDATE ON pilot.loans
    FOR EACH ROW EXECUTE FUNCTION pilot.record_loan_event();

GRANT USAGE ON SCHEMA pilot TO valo_api;
GRANT SELECT ON pilot.accounts, pilot.smes, pilot.memberships, pilot.loans, pilot.loan_events, pilot.receipts TO valo_api;
GRANT INSERT (name, created_by) ON pilot.smes TO valo_api;
GRANT INSERT (account_id, sme_id) ON pilot.memberships TO valo_api;
GRANT INSERT (sme_id, submitted_by, principal_kobo, purpose), UPDATE (status, version, reason) ON pilot.loans TO valo_api;
GRANT INSERT ON pilot.receipts TO valo_api;
