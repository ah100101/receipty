CREATE TABLE IF NOT EXISTS virtual_printer (
  device_id uuid PRIMARY KEY REFERENCES device_registration(device_id),
  owner_hash text NOT NULL,
  private_key text NOT NULL,
  grant_secret text,
  session_token text,
  last_status text NOT NULL DEFAULT 'Ready',
  busy_until timestamptz,
  cycle_id uuid,
  paper_state text NOT NULL DEFAULT 'ready',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS virtual_print_attempt (
  attempt_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  device_id uuid NOT NULL REFERENCES virtual_printer(device_id),
  job_id text NOT NULL,
  expected_bytes integer NOT NULL,
  accepted_bytes bytea NOT NULL,
  outcome text NOT NULL,
  visible boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
