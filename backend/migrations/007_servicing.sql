-- Reconciliation is a separate assignment from releasing a supplier payment.
CREATE TABLE pilot.reconciliation_grants (
    account_id uuid NOT NULL,
    sme_id uuid NOT NULL,
    granted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (account_id,sme_id),
    FOREIGN KEY (account_id,sme_id) REFERENCES pilot.memberships ON DELETE CASCADE
);
ALTER TABLE pilot.reconciliation_grants ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_reconciliation_grants ON pilot.reconciliation_grants FOR SELECT
    USING (account_id=pilot.actor());
GRANT SELECT ON pilot.reconciliation_grants TO valo_api;

-- Entries are immutable. A record proposes a receipt, reconciliation credits it
-- and a separately approved reversal debits it. No other action changes money.
CREATE TABLE pilot.servicing_events (
    id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    sme_id uuid NOT NULL,
    loan_id uuid NOT NULL,
    version integer NOT NULL CHECK (version>0),
    actor_id uuid NOT NULL REFERENCES pilot.accounts,
    action text NOT NULL CHECK (action IN ('record','reconcile','reject','request_reversal',
        'reverse','decline_reversal','follow_up')),
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    confirmed boolean NOT NULL CHECK (confirmed),
    payment_id uuid,
    reference text CHECK (reference COLLATE "C" ~ '^[A-Z0-9][A-Z0-9._/-]{0,59}$'),
    amount_kobo bigint CHECK (amount_kobo BETWEEN 1 AND 9007199254740991),
    received_on date CHECK (isfinite(received_on)),
    reason text CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
    kind text CHECK (kind IN ('contacted','promise','escalated')),
    follow_up_on date CHECK (isfinite(follow_up_on)),
    PRIMARY KEY (sme_id,loan_id,version),
    FOREIGN KEY (sme_id,loan_id) REFERENCES pilot.loans(sme_id,id),
    FOREIGN KEY (payment_id) REFERENCES pilot.servicing_events(id),
    CHECK ((action='follow_up')=(payment_id IS NULL)
       AND (action='follow_up')=(follow_up_on IS NOT NULL)
       AND (action='follow_up')=(kind IS NOT NULL)),
    CHECK ((action IN ('follow_up','reject','request_reversal','decline_reversal'))=(reason IS NOT NULL)),
    CHECK ((action IN ('record','reconcile','reject','reverse'))=(amount_kobo IS NOT NULL)
       AND (amount_kobo IS NULL)=(received_on IS NULL)
       AND (amount_kobo IS NULL)=(reference IS NULL))
);
CREATE INDEX servicing_payment_history ON pilot.servicing_events(payment_id,version DESC);
ALTER TABLE pilot.servicing_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY read_servicing ON pilot.servicing_events FOR SELECT USING (
    pilot.member_of(sme_id) AND (current_setting('pilot.role',true)='reviewer'
        OR action IN ('reconcile','reverse'))
);
CREATE POLICY append_servicing ON pilot.servicing_events FOR INSERT WITH CHECK (
    pilot.member_of(sme_id) AND current_setting('pilot.role',true)='reviewer' AND actor_id=pilot.actor()
);
GRANT SELECT, INSERT (sme_id,loan_id,version,actor_id,action,confirmed,payment_id,
    reference,amount_kobo,received_on,reason,kind,follow_up_on) ON pilot.servicing_events TO valo_api;

ALTER TABLE pilot.receipts ADD COLUMN servicing_version integer,
    ADD CHECK (servicing_version IS NULL OR (loan_id IS NOT NULL AND funding_version IS NULL)),
    ADD FOREIGN KEY (sme_id,loan_id,servicing_version) REFERENCES pilot.servicing_events;

-- One shared simulated statement. Constraints serialise the same reference even
-- across unrelated loans. The API cannot query or modify this private index.
CREATE TABLE pilot.active_references (
    reference text PRIMARY KEY,
    payment_id uuid NOT NULL UNIQUE REFERENCES pilot.servicing_events(id)
);
CREATE FUNCTION pilot.track_reference() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
    IF NEW.action='record' THEN
        INSERT INTO pilot.active_references VALUES (NEW.reference,NEW.id);
    ELSIF NEW.action IN ('reject','reverse') THEN
        DELETE FROM pilot.active_references WHERE payment_id=NEW.payment_id;
    END IF;
    RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION pilot.track_reference() FROM PUBLIC;
CREATE TRIGGER servicing_reference AFTER INSERT ON pilot.servicing_events
    FOR EACH ROW EXECUTE FUNCTION pilot.track_reference();

-- Start from the frozen agreement, including payments simulated before migration.
-- The invoker's row policies apply to both the funding and repayment records.
CREATE VIEW pilot.servicing_accounts WITH (security_invoker=true) AS
SELECT f.sme_id,f.loan_id,l.version AS loan_version,l.principal_kobo,o.instalments,
    (f.recorded_at AT TIME ZONE 'Africa/Lagos')::date AS disbursed_on,
    (statement_timestamp() AT TIME ZONE 'Africa/Lagos')::date AS as_of,
    o.instalments[1]+o.instalments[2]+o.instalments[3] AS total_kobo,
    totals.version,totals.paid_kobo,
    CASE WHEN current_setting('pilot.role',true)='reviewer' THEN totals.pending_kobo ELSE 0 END AS pending_kobo,
    CASE WHEN current_setting('pilot.role',true)='reviewer' THEN totals.pending_count ELSE 0 END AS pending_count,
    CASE WHEN current_setting('pilot.role',true)='reviewer' THEN totals.review_count ELSE 0 END AS review_count,
    note.follow_up_on,(note.recorded_at AT TIME ZONE 'Africa/Lagos')::date AS noted_on
FROM pilot.funding_events f
JOIN pilot.offers o ON o.id=f.offer_id
JOIN pilot.loans l ON l.id=f.loan_id
CROSS JOIN LATERAL (
    SELECT count(*)::integer AS version,
      coalesce(sum(CASE action WHEN 'reconcile' THEN amount_kobo WHEN 'reverse' THEN -amount_kobo END),0)::bigint AS paid_kobo,
      coalesce(sum(CASE action WHEN 'record' THEN amount_kobo
         WHEN 'reject' THEN -amount_kobo WHEN 'reconcile' THEN -amount_kobo END),0)::bigint AS pending_kobo,
      count(*) FILTER (WHERE action='record') - count(*) FILTER (WHERE action IN ('reconcile','reject')) AS pending_count,
      count(*) FILTER (WHERE action IN ('record','request_reversal'))
        - count(*) FILTER (WHERE action IN ('reconcile','reject','reverse','decline_reversal')) AS review_count,
      max(version) FILTER (WHERE action='follow_up') AS last_follow_up
    FROM pilot.servicing_events e WHERE e.loan_id=f.loan_id AND e.sme_id=f.sme_id
) totals
LEFT JOIN pilot.servicing_events note ON note.sme_id=f.sme_id AND note.loan_id=f.loan_id
    AND note.version=totals.last_follow_up
WHERE f.status='disbursed';
GRANT SELECT ON pilot.servicing_accounts TO valo_api;

CREATE FUNCTION pilot.check_servicing() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    account pilot.servicing_accounts%ROWTYPE;
    prior pilot.servicing_events%ROWTYPE;
    receipt pilot.servicing_events%ROWTYPE;
    allowed boolean;
    overdue bigint;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended('verification/' || NEW.sme_id::text,0));
    SELECT * INTO account FROM pilot.servicing_accounts WHERE sme_id=NEW.sme_id AND loan_id=NEW.loan_id;
    IF NOT FOUND OR NEW.version<>account.version+1 OR NEW.actor_id IS DISTINCT FROM pilot.actor()
       OR current_setting('pilot.role',true) IS DISTINCT FROM 'reviewer' THEN
        RAISE EXCEPTION 'Servicing unavailable or stale' USING ERRCODE='23514';
    END IF;
    IF NEW.action='record' THEN
        NEW.payment_id := NEW.id;
        allowed := NEW.amount_kobo<=account.total_kobo-account.paid_kobo-account.pending_kobo
            AND NEW.received_on BETWEEN account.disbursed_on AND account.as_of;
    ELSIF NEW.action='follow_up' THEN
        SELECT coalesce(sum(account.instalments[n]),0) - account.paid_kobo INTO overdue
            FROM generate_series(1,3) n WHERE account.disbursed_on+30*n<account.as_of;
        allowed := overdue>0 AND NEW.follow_up_on>=account.as_of;
    ELSE
        SELECT * INTO receipt FROM pilot.servicing_events WHERE id=NEW.payment_id
            AND sme_id=NEW.sme_id AND loan_id=NEW.loan_id AND action='record';
        SELECT * INTO prior FROM pilot.servicing_events WHERE payment_id=receipt.id ORDER BY version DESC LIMIT 1;
        IF receipt.id IS NULL THEN
            RAISE EXCEPTION 'Unknown receipt' USING ERRCODE='23514';
        END IF;
        IF NEW.action='request_reversal' THEN
            allowed := prior.action IN ('reconcile','decline_reversal');
        ELSE
            allowed := prior.actor_id<>pilot.actor() AND EXISTS (
                SELECT FROM pilot.reconciliation_grants WHERE sme_id=NEW.sme_id AND account_id=pilot.actor()
            ) AND CASE NEW.action
                WHEN 'reconcile' THEN prior.action='record' AND NEW.amount_kobo=receipt.amount_kobo
                    AND NEW.reference=receipt.reference AND NEW.received_on=receipt.received_on
                WHEN 'reject' THEN prior.action='record'
                WHEN 'reverse' THEN prior.action='request_reversal'
                WHEN 'decline_reversal' THEN prior.action='request_reversal'
            END;
        END IF;
        IF NEW.action IN ('reject','reverse') THEN
            NEW.amount_kobo := receipt.amount_kobo;
            NEW.reference := receipt.reference;
            NEW.received_on := receipt.received_on;
        END IF;
    END IF;
    IF allowed IS NOT TRUE THEN
        RAISE EXCEPTION 'Invalid receipt or servicing step' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER servicing_step BEFORE INSERT ON pilot.servicing_events
    FOR EACH ROW EXECUTE FUNCTION pilot.check_servicing();

-- Oldest instalment first. Reserve the largest remaining payment, including
-- any balance restored by a reversal. Preserve earlier unpriced approvals.
CREATE OR REPLACE FUNCTION pilot.commitments(org uuid, application uuid) RETURNS numeric
LANGUAGE sql STABLE AS $$
    SELECT coalesce(sum(CASE WHEN a.loan_id IS NULL
        THEN coalesce(l.approved_peak_kobo, pilot.peak_payment(l.principal_kobo,1200))
        ELSE greatest(0,a.instalments[1]-a.paid_kobo,
           least(a.instalments[2],a.instalments[1]+a.instalments[2]-a.paid_kobo),
           least(a.instalments[3],a.total_kobo-a.paid_kobo))
        END),0)
    FROM pilot.loans l LEFT JOIN pilot.servicing_accounts a ON a.loan_id=l.id AND a.sme_id=l.sme_id
    WHERE l.sme_id=org AND l.id<>application AND l.status='approved'
      AND pilot.funding_status(org,l.id) NOT IN ('cancelled','rejected','expired')
$$;
