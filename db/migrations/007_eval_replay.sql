CREATE TABLE eval_idempotency (
 scope_hash text NOT NULL,
 key_hash text NOT NULL,
 request_hash text NOT NULL,
 response_enc text,
 response_status integer,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(scope_hash,key_hash)
);
ALTER TABLE eval_idempotency ADD COLUMN tenant text;
ALTER TABLE eval_idempotency ADD COLUMN awb text;
CREATE INDEX eval_idempotency_shipment ON eval_idempotency(tenant,awb);
