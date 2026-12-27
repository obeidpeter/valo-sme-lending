-- Administrative rights are additional to membership. Removing an assignment
-- also revokes the grant, without erasing the history of decisions.
CREATE TABLE pilot.administration_grants (
    account_id uuid NOT NULL,
    sme_id uuid NOT NULL,
    granted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (account_id,sme_id),
    FOREIGN KEY (account_id,sme_id) REFERENCES pilot.memberships ON DELETE CASCADE
);
ALTER TABLE pilot.administration_grants ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_admin_grants ON pilot.administration_grants FOR SELECT USING (account_id=pilot.actor());
GRANT SELECT ON pilot.administration_grants TO valo_api;

CREATE FUNCTION pilot.can_administer(org uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT current_setting('pilot.role',true)='reviewer' AND pilot.member_of(org)
        AND EXISTS (SELECT FROM pilot.administration_grants WHERE sme_id=org AND account_id=pilot.actor())
$$;

CREATE TABLE pilot.pilot_controls (
    sme_id uuid NOT NULL REFERENCES pilot.smes,
    version integer NOT NULL CHECK (version>0),
    actor_id uuid NOT NULL REFERENCES pilot.accounts,
    actor_name text NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    paused boolean NOT NULL,
    limit_kobo bigint CHECK (limit_kobo BETWEEN 1 AND 9007199254740991),
    reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
    PRIMARY KEY (sme_id,version)
);
ALTER TABLE pilot.pilot_controls ENABLE ROW LEVEL SECURITY;
CREATE POLICY admin_history ON pilot.pilot_controls FOR SELECT USING (pilot.can_administer(sme_id));
CREATE POLICY change_controls ON pilot.pilot_controls FOR INSERT WITH CHECK (
    actor_id=pilot.actor() AND pilot.can_administer(sme_id)
);
GRANT SELECT, INSERT (sme_id,version,actor_id,paused,limit_kobo,reason) ON pilot.pilot_controls TO valo_api;

CREATE FUNCTION pilot.operator_name() RETURNS text LANGUAGE sql STABLE AS $$
    SELECT coalesce((SELECT display_name FROM pilot.profiles WHERE account_id=pilot.actor()),
        'Reviewer ' || left(pilot.actor()::text,8))
$$;

CREATE FUNCTION pilot.check_controls() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prior pilot.pilot_controls%ROWTYPE;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended('verification/' || NEW.sme_id::text,0));
    SELECT * INTO prior FROM pilot.pilot_controls WHERE sme_id=NEW.sme_id ORDER BY version DESC LIMIT 1;
    IF NEW.version<>coalesce(prior.version,0)+1 OR
       (NEW.paused=coalesce(prior.paused,false) AND NEW.limit_kobo IS NOT DISTINCT FROM prior.limit_kobo) THEN
        RAISE EXCEPTION 'Unchanged or stale controls' USING ERRCODE='23514';
    END IF;
    NEW.actor_name := pilot.operator_name();
    RETURN NEW;
END
$$;
CREATE TRIGGER admin_change BEFORE INSERT ON pilot.pilot_controls
    FOR EACH ROW EXECUTE FUNCTION pilot.check_controls();

-- Share only the current limits with assigned reviewers. Reasons and the change
-- log remain private to administrators for this business.
CREATE FUNCTION pilot.current_limits(org uuid) RETURNS TABLE(paused boolean,limit_kobo bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
    SELECT c.paused,c.limit_kobo FROM pilot.pilot_controls c
    WHERE c.sme_id=org AND pilot.member_of(org) AND current_setting('pilot.role',true)='reviewer'
    ORDER BY version DESC LIMIT 1
$$;
REVOKE ALL ON FUNCTION pilot.current_limits(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pilot.current_limits(uuid) TO valo_api;

-- For funded loans subtract the principal component of each paid instalment.
-- Match the signed schedule and charge-first waterfall in repayments.mjs down
-- to the final rounding adjustment. An open unfunded approval reserves face value.
CREATE FUNCTION pilot.committed_principal(org uuid) RETURNS numeric LANGUAGE sql STABLE AS $$
    SELECT coalesce(sum(l.principal_kobo - coalesce(allocation.principal_paid,0)),0)
    FROM pilot.loans l
    LEFT JOIN pilot.servicing_accounts a ON a.loan_id=l.id AND a.sme_id=l.sme_id
    LEFT JOIN LATERAL (
        SELECT sum(greatest(0,least(a.instalments[n],a.paid_kobo-(n-1)*a.instalments[1])
            - CASE WHEN n=3 THEN charge-2*part ELSE part END)) AS principal_paid
        FROM generate_series(1,3) n,
            (SELECT a.total_kobo-a.principal_kobo AS charge,(a.total_kobo-a.principal_kobo+1)/3 AS part) price
        WHERE a.loan_id IS NOT NULL
    ) allocation ON true
    WHERE l.sme_id=org AND l.status='approved'
      AND pilot.funding_status(org,l.id) NOT IN ('cancelled','rejected','expired')
$$;

-- Borrowers can see why funding is on hold, never the cap, actor or reason.
CREATE FUNCTION pilot.lending_block(org uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
    SELECT CASE WHEN c.paused THEN 'paused'
        WHEN c.limit_kobo IS NOT NULL AND pilot.committed_principal(org)>c.limit_kobo THEN 'limit' END
    FROM (SELECT * FROM pilot.pilot_controls WHERE sme_id=org AND pilot.member_of(org)
          ORDER BY version DESC LIMIT 1) c
$$;
REVOKE ALL ON FUNCTION pilot.lending_block(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pilot.lending_block(uuid) TO valo_api;

-- Check AFTER approval so the sum includes the new reservation exactly once.
-- All workflows use the same per-business transaction lock, including reversals.
CREATE FUNCTION pilot.enforce_limits() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE blocked text;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended('verification/' || NEW.sme_id::text,0));
    blocked := pilot.lending_block(NEW.sme_id);
    IF blocked='paused' THEN
        RAISE EXCEPTION 'Lending paused' USING ERRCODE='V0001';
    ELSIF blocked='limit' THEN
        RAISE EXCEPTION 'Commitment limit exceeded' USING ERRCODE='V0002';
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER approval_limit AFTER UPDATE OF status ON pilot.loans
    FOR EACH ROW WHEN (NEW.status='approved') EXECUTE FUNCTION pilot.enforce_limits();
CREATE TRIGGER funding_limit BEFORE INSERT ON pilot.funding_events
    FOR EACH ROW WHEN (NEW.status NOT IN ('cancelled','rejected')) EXECUTE FUNCTION pilot.enforce_limits();

-- Claim/release and contact work share an immutable case version. Each contact
-- adds one ordinary servicing follow-up in the same transaction. The version
-- here is the repayment history seen by the collector BEFORE the decision.
CREATE TABLE pilot.collection_events (
    sme_id uuid NOT NULL,
    loan_id uuid NOT NULL,
    version integer NOT NULL CHECK (version>0),
    servicing_version integer NOT NULL CHECK (servicing_version>=0),
    actor_id uuid NOT NULL REFERENCES pilot.accounts,
    actor_name text NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    action text NOT NULL CHECK (action IN ('claim','release','contacted','promise','escalated')),
    note text NOT NULL CHECK (length(btrim(note)) BETWEEN 1 AND 500),
    follow_up_on date CHECK (isfinite(follow_up_on)),
    amount_kobo bigint CHECK (amount_kobo BETWEEN 1 AND 9007199254740991),
    PRIMARY KEY (sme_id,loan_id,version),
    FOREIGN KEY (sme_id,loan_id) REFERENCES pilot.loans(sme_id,id),
    CHECK ((action='promise')=(amount_kobo IS NOT NULL)),
    CHECK ((action IN ('claim','release'))=(follow_up_on IS NULL))
);
ALTER TABLE pilot.collection_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY read_cases ON pilot.collection_events FOR SELECT USING (
    pilot.member_of(sme_id) AND current_setting('pilot.role',true)='reviewer'
);
CREATE POLICY append_cases ON pilot.collection_events FOR INSERT WITH CHECK (
    pilot.member_of(sme_id) AND current_setting('pilot.role',true)='reviewer' AND actor_id=pilot.actor()
);
GRANT SELECT, INSERT (sme_id,loan_id,version,servicing_version,actor_id,action,note,follow_up_on,amount_kobo)
    ON pilot.collection_events TO valo_api;

-- A revoked or disabled collector must not strand a case. Re-granting membership
-- does not revive an old assignment. Never expose an account or membership list.
CREATE FUNCTION pilot.collector(org uuid, application uuid) RETURNS TABLE(id uuid,name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
    SELECT e.actor_id,e.actor_name FROM (
        SELECT * FROM pilot.collection_events WHERE sme_id=org AND loan_id=application
            AND action IN ('claim','release') ORDER BY version DESC LIMIT 1
    ) e JOIN pilot.accounts a ON a.id=e.actor_id
        JOIN pilot.memberships m ON m.account_id=a.id AND m.sme_id=e.sme_id
    WHERE e.action='claim' AND a.disabled_at IS NULL AND m.created_at<=e.recorded_at
        AND pilot.member_of(org) AND current_setting('pilot.role',true)='reviewer'
$$;
REVOKE ALL ON FUNCTION pilot.collector(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pilot.collector(uuid,uuid) TO valo_api;

-- Only subsequent posted receipts on or before the promised day qualify.
-- Reversals remove their own receipt even when approved after the deadline.
CREATE VIEW pilot.latest_promises WITH (security_invoker=true) AS
SELECT p.sme_id,p.loan_id,p.amount_kobo,p.follow_up_on,
    (SELECT coalesce(sum(r.amount_kobo),0) FROM pilot.servicing_events r
        WHERE r.sme_id=p.sme_id AND r.loan_id=p.loan_id AND r.version>p.servicing_version
        AND r.action='reconcile' AND (r.recorded_at AT TIME ZONE 'Africa/Lagos')::date<=p.follow_up_on
        AND NOT EXISTS (SELECT FROM pilot.servicing_events v
            WHERE v.payment_id=r.payment_id AND v.action='reverse')) AS paid_kobo
FROM (SELECT DISTINCT ON (sme_id,loan_id) * FROM pilot.collection_events WHERE action='promise'
      ORDER BY sme_id,loan_id,version DESC) p;
GRANT SELECT ON pilot.latest_promises TO valo_api;

CREATE FUNCTION pilot.check_collection() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    account pilot.servicing_accounts%ROWTYPE;
    assigned uuid;
    latest integer;
    overdue bigint;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended('verification/' || NEW.sme_id::text,0));
    SELECT * INTO account FROM pilot.servicing_accounts WHERE sme_id=NEW.sme_id AND loan_id=NEW.loan_id;
    SELECT max(version) INTO latest FROM pilot.collection_events WHERE sme_id=NEW.sme_id AND loan_id=NEW.loan_id;
    SELECT id INTO assigned FROM pilot.collector(NEW.sme_id,NEW.loan_id);
    SELECT coalesce(sum(account.instalments[n]),0)-account.paid_kobo INTO overdue
        FROM generate_series(1,3) n WHERE account.disbursed_on+30*n<account.as_of;
    IF account.loan_id IS NULL OR NEW.version<>coalesce(latest,0)+1 OR NEW.servicing_version<>account.version
       OR (NEW.action<>'release' AND overdue<=0)
       OR (NEW.action='claim' AND assigned IS NOT NULL)
       OR (NEW.action='release' AND (assigned IS NULL OR
            (assigned<>pilot.actor() AND NOT pilot.can_administer(NEW.sme_id))))
       OR (NEW.follow_up_on IS NOT NULL AND (assigned IS DISTINCT FROM pilot.actor() OR NEW.follow_up_on<account.as_of))
       OR (NEW.action='promise' AND (NEW.amount_kobo>account.total_kobo-account.paid_kobo OR EXISTS (
            SELECT FROM pilot.latest_promises p WHERE p.sme_id=NEW.sme_id AND p.loan_id=NEW.loan_id
                AND p.paid_kobo<p.amount_kobo AND p.follow_up_on>=account.as_of))) THEN
        RAISE EXCEPTION 'Collection unavailable or stale' USING ERRCODE='23514';
    END IF;
    NEW.actor_name := pilot.operator_name();
    IF NEW.follow_up_on IS NOT NULL THEN
        INSERT INTO pilot.servicing_events(sme_id,loan_id,version,actor_id,action,confirmed,kind,reason,follow_up_on)
        VALUES (NEW.sme_id,NEW.loan_id,account.version+1,NEW.actor_id,'follow_up',true,NEW.action,NEW.note,NEW.follow_up_on);
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER collection_step BEFORE INSERT ON pilot.collection_events
    FOR EACH ROW EXECUTE FUNCTION pilot.check_collection();

-- Earlier clients can still enter servicing notes on unassigned loans. Once a
-- collector claims a case the same ownership rule covers both entry points.
CREATE FUNCTION pilot.can_follow_up(org uuid, application uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT NOT EXISTS (SELECT FROM pilot.collector(org,application) WHERE id<>pilot.actor())
$$;
CREATE POLICY collection_owner ON pilot.servicing_events AS RESTRICTIVE FOR INSERT WITH CHECK (
    action<>'follow_up' OR pilot.can_follow_up(sme_id,loan_id)
);
