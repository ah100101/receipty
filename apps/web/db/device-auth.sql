CREATE TABLE device_registration (
    device_id uuid PRIMARY KEY,
    grant_hash text UNIQUE,
    grant_expires_at timestamptz NOT NULL,
    public_key text UNIQUE,
    challenge text,
    challenge_expires_at timestamptz,
    session_hash text UNIQUE,
    session_expires_at timestamptz,
    revoked_at timestamptz
);
