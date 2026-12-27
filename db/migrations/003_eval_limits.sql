-- Fixed one-minute request buckets, shared across instances; no raw key stored.
CREATE TABLE eval_rate_buckets (
  key_hash text NOT NULL,
  minute timestamptz NOT NULL,
  requests integer NOT NULL,
  PRIMARY KEY(key_hash,minute)
);
