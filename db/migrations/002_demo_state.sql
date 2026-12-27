-- Durable synthetic TMS state only. Avoid collisions and survive a server restart.
CREATE TABLE demo_shipments (
  key_hash text NOT NULL,
  awb text NOT NULL,
  row_data jsonb NOT NULL,
  PRIMARY KEY (key_hash, awb)
);
CREATE TABLE demo_idempotency (
  key_hash text NOT NULL,
  idem_key text NOT NULL,
  response jsonb NOT NULL,
  PRIMARY KEY (key_hash, idem_key)
);
CREATE INDEX tms_actions_tenant_status ON tms_actions(tenant,status,updated_at);
CREATE INDEX audit_log_decisions ON audit_log(tenant,action,id DESC);
