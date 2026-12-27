-- Completing the profile records the fictional-data acknowledgement. Role and access
-- come exclusively from accounts and memberships, never from an institution label.
CREATE TABLE pilot.profiles (
    account_id uuid PRIMARY KEY REFERENCES pilot.accounts,
    display_name text NOT NULL CHECK (length(btrim(display_name)) BETWEEN 1 AND 80),
    institution text CHECK (length(btrim(institution)) BETWEEN 1 AND 120),
    completed_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE pilot.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_profile ON pilot.profiles FOR SELECT USING (account_id = pilot.actor());
CREATE POLICY complete_profile ON pilot.profiles FOR INSERT WITH CHECK (
    account_id = pilot.actor() AND (
        (current_setting('pilot.role', true) = 'owner' AND institution IS NULL)
        OR (current_setting('pilot.role', true) = 'reviewer' AND institution IS NOT NULL)
    )
);
GRANT SELECT, INSERT (account_id, display_name, institution) ON pilot.profiles TO valo_api;
