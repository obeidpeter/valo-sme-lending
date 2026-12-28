-- Readiness checks compare installed migration names and digests with this release.
GRANT SELECT ON pilot.migrations TO valo_api;

-- Keep the database login for accountability, and an application actor for
-- automatic owner membership. Never copy issuer, subject, token or cookie data.
CREATE TABLE pilot.access_events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    operator_name name NOT NULL DEFAULT session_user,
    actor_id uuid DEFAULT pilot.actor(),
    change_ref text DEFAULT nullif(current_setting('pilot.change_ref',true),'')
        CHECK (change_ref COLLATE "C" ~ '^[A-Z]{2,10}-[1-9][0-9]{0,11}$'),
    action text NOT NULL CHECK (action IN (
        'provision','disable','enable','update-account','delete-account',
        'grant','revoke','grant-release','revoke-release','grant-reconcile','revoke-reconcile',
        'grant-admin','revoke-admin','revoke-sessions','revoke-all-sessions'
    )),
    account_id uuid,
    account_role text CHECK (account_role IN ('owner','reviewer')),
    sme_id uuid,
    sessions_removed bigint CHECK (sessions_removed>=0),
    CHECK ((action='revoke-all-sessions')=(account_id IS NULL)),
    CHECK ((action IN ('revoke-sessions','revoke-all-sessions'))=(sessions_removed IS NOT NULL))
);
CREATE INDEX access_by_account ON pilot.access_events(account_id,id DESC);
CREATE INDEX browser_revocations ON pilot.access_events(id DESC)
    WHERE action IN ('revoke-sessions','revoke-all-sessions');
ALTER TABLE pilot.access_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON pilot.access_events FROM PUBLIC, valo_api;

-- Global revocation also discards pending requests. Before the provider exchange
-- a pending request has no subject, so targeted revocation additionally checks
-- the login generation when the callback returns. Serialize the barrier with
-- issuance only, never across an external identity provider request.
CREATE FUNCTION pilot.revoke_sessions(target uuid) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
    removed bigint;
    identity pilot.accounts%ROWTYPE;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended('pilot/browser-revocation',0));
    IF target IS NULL THEN
        DELETE FROM pilot.browser_sessions;
    ELSE
        SELECT * INTO STRICT identity FROM pilot.accounts WHERE id=target;
        DELETE FROM pilot.browser_sessions
        WHERE kind='session' AND data->>'issuer'=identity.issuer AND data->>'subject'=identity.subject;
    END IF;
    GET DIAGNOSTICS removed = ROW_COUNT;
    INSERT INTO pilot.access_events(action,account_id,sessions_removed)
    VALUES (CASE WHEN target IS NULL THEN 'revoke-all-sessions' ELSE 'revoke-sessions' END,target,removed);
    RETURN removed;
END
$$;
REVOKE ALL ON FUNCTION pilot.revoke_sessions(uuid) FROM PUBLIC, valo_api;

CREATE FUNCTION pilot.check_login_generation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
    generation bigint;
    target uuid;
BEGIN
    PERFORM pg_advisory_xact_lock_shared(hashtextextended('pilot/browser-revocation',0));
    IF NEW.kind='pending' THEN
        SELECT coalesce(max(id),0) INTO generation FROM pilot.access_events
        WHERE action IN ('revoke-sessions','revoke-all-sessions');
        NEW.data := NEW.data || jsonb_build_object('loginEpoch',generation::text);
    ELSE
        SELECT id INTO target FROM pilot.accounts
        WHERE issuer=NEW.data->>'issuer' AND subject=NEW.data->>'subject' AND disabled_at IS NULL;
        generation := (NEW.data->>'loginEpoch')::bigint;
        IF target IS NULL OR generation IS NULL OR EXISTS (
            SELECT FROM pilot.access_events WHERE action IN ('revoke-sessions','revoke-all-sessions')
            AND id>generation AND (account_id IS NULL OR account_id=target)
        ) THEN
            RAISE EXCEPTION 'Sign-in expired' USING ERRCODE='V0010';
        END IF;
        NEW.data := NEW.data - 'loginEpoch';
    END IF;
    RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION pilot.check_login_generation() FROM PUBLIC;
CREATE TRIGGER login_generation BEFORE INSERT ON pilot.browser_sessions
    FOR EACH ROW WHEN (NEW.kind='pending' OR NEW.data ? 'issuer')
    EXECUTE FUNCTION pilot.check_login_generation();
CREATE POLICY identified_session ON pilot.browser_sessions AS RESTRICTIVE FOR INSERT TO valo_api
    WITH CHECK (kind='pending' OR data ? 'issuer');

CREATE FUNCTION pilot.log_account_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE operation text;
BEGIN
    IF TG_OP='DELETE' THEN
        INSERT INTO pilot.access_events(action,account_id,account_role)
        VALUES ('delete-account',OLD.id,OLD.role);
        RETURN OLD;
    END IF;
    operation := CASE
        WHEN TG_OP='INSERT' THEN 'provision'
        WHEN OLD.disabled_at IS NULL AND NEW.disabled_at IS NOT NULL THEN 'disable'
        WHEN OLD.disabled_at IS NOT NULL AND NEW.disabled_at IS NULL THEN 'enable'
        ELSE 'update-account' END;
    INSERT INTO pilot.access_events(action,account_id,account_role)
    VALUES (operation,NEW.id,NEW.role);
    IF operation='disable' THEN
        PERFORM pilot.revoke_sessions(NEW.id);
    END IF;
    RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION pilot.log_account_change() FROM PUBLIC;
CREATE TRIGGER audit_account AFTER INSERT OR UPDATE OR DELETE ON pilot.accounts
    FOR EACH ROW EXECUTE FUNCTION pilot.log_account_change();

-- Record automatic membership and cascading revocations as well as direct grants.
-- A rolled-back change cannot leave a successful audit event behind.
CREATE FUNCTION pilot.log_grant_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
    IF TG_OP IN ('DELETE','UPDATE') THEN
        INSERT INTO pilot.access_events(action,account_id,sme_id)
        VALUES ('revoke'||TG_ARGV[0],OLD.account_id,OLD.sme_id);
    END IF;
    IF TG_OP IN ('INSERT','UPDATE') THEN
        INSERT INTO pilot.access_events(action,account_id,sme_id)
        VALUES ('grant'||TG_ARGV[0],NEW.account_id,NEW.sme_id);
    END IF;
    RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION pilot.log_grant_change() FROM PUBLIC;
CREATE TRIGGER audit_membership AFTER INSERT OR UPDATE OR DELETE ON pilot.memberships
    FOR EACH ROW EXECUTE FUNCTION pilot.log_grant_change('');
CREATE TRIGGER audit_release AFTER INSERT OR UPDATE OR DELETE ON pilot.release_grants
    FOR EACH ROW EXECUTE FUNCTION pilot.log_grant_change('-release');
CREATE TRIGGER audit_reconciliation AFTER INSERT OR UPDATE OR DELETE ON pilot.reconciliation_grants
    FOR EACH ROW EXECUTE FUNCTION pilot.log_grant_change('-reconcile');
CREATE TRIGGER audit_administration AFTER INSERT OR UPDATE OR DELETE ON pilot.administration_grants
    FOR EACH ROW EXECUTE FUNCTION pilot.log_grant_change('-admin');
