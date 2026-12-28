CREATE TABLE pilot.browser_sessions (
    digest bytea PRIMARY KEY CHECK (octet_length(digest) = 32),
    kind text NOT NULL CHECK (kind IN ('pending', 'session')),
    data jsonb NOT NULL CHECK (jsonb_typeof(data) = 'object'),
    expires_at timestamptz NOT NULL
);
CREATE INDEX browser_sessions_expiry ON pilot.browser_sessions (expires_at);

-- The same predicate applies to reads, deletes and new rows. No UPDATE grant.
ALTER TABLE pilot.browser_sessions ENABLE ROW LEVEL SECURITY;
CREATE POLICY current_browser ON pilot.browser_sessions TO valo_api USING (
    digest = decode(nullif(current_setting('pilot.browser', true), ''), 'hex')
    AND expires_at > statement_timestamp()
);
GRANT SELECT, INSERT, DELETE ON pilot.browser_sessions TO valo_api;

-- Permit housekeeping without disclosing another browser's session, even after expiry.
CREATE FUNCTION pilot.purge_expired_browser_sessions() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
    DELETE FROM pilot.browser_sessions WHERE expires_at <= statement_timestamp()
$$;
REVOKE ALL ON FUNCTION pilot.purge_expired_browser_sessions() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pilot.purge_expired_browser_sessions() TO valo_api;
