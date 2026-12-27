-- Additive migration; existing shipments, consent and conversation records are retained.
CREATE TABLE auth_tenants (
  tenant text PRIMARY KEY,
  tms_key_enc text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE auth_users (
  id uuid PRIMARY KEY,
  tenant text NOT NULL REFERENCES auth_tenants(tenant),
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  role text NOT NULL CHECK(role IN ('admin','operations','viewer')),
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE auth_sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_sessions_user ON auth_sessions(user_id);
CREATE TABLE auth_attempts (
  bucket text NOT NULL,
  interval_start timestamptz NOT NULL,
  hits int NOT NULL,
  PRIMARY KEY(bucket, interval_start)
);
CREATE TABLE auth_reset_tokens (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE TABLE privacy_tombstones (
  tenant text NOT NULL,
  awb text NOT NULL,
  anonymized_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant,awb)
);
ALTER TABLE shipments ADD COLUMN anonymized_at timestamptz;
