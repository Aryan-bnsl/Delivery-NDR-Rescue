CREATE TABLE shipments (
  tenant text NOT NULL,
  awb text NOT NULL,
  ndr_id text,
  brand text,
  reason_code text,
  courier_remark text,
  attempt_no int NOT NULL DEFAULT 1,
  attempted_at timestamptz,
  payment_mode text,
  cod_amount numeric,
  customer_name text,
  phone text,
  preferred_language text,
  address jsonb,
  tms_status text,
  recovery_outcome text,
  last_communication_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant, awb)
);
CREATE INDEX shipments_reason ON shipments (tenant, reason_code);

CREATE TABLE conversations (
  id uuid PRIMARY KEY,
  tenant text NOT NULL,
  awb text NOT NULL,
  source text NOT NULL,
  mode text NOT NULL DEFAULT 'agent',
  status text NOT NULL DEFAULT 'awaiting_customer',
  language text NOT NULL DEFAULT 'en',
  state jsonb NOT NULL DEFAULT '{}',
  outcome jsonb,
  api_key_enc text,
  reminder_sent_at timestamptz,
  resolved_at timestamptz,
  locked_until timestamptz,
  llm_cost_inr numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX conversations_tenant ON conversations (tenant, updated_at DESC);
-- at most one proactive (outreach) conversation per shipment
CREATE UNIQUE INDEX one_outreach_per_awb ON conversations (tenant, awb) WHERE source = 'outreach';

CREATE TABLE messages (
  id bigserial PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('customer','agent','human','system')),
  text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX messages_conv ON messages (conversation_id, id);

CREATE TABLE audit_log (
  id bigserial PRIMARY KEY,
  tenant text NOT NULL,
  awb text,
  conversation_id uuid,
  actor text NOT NULL,
  action text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_awb ON audit_log (tenant, awb, id);

-- Outbox for TMS writes. dedupe_key is what prevents a second re-attempt.
CREATE TABLE tms_actions (
  dedupe_key text PRIMARY KEY,
  idempotency_key text NOT NULL,
  tenant text NOT NULL,
  awb text NOT NULL,
  kind text NOT NULL,
  payload jsonb NOT NULL,
  status text NOT NULL,
  attempts int NOT NULL DEFAULT 0,
  error text,
  conversation_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE opt_outs (
  tenant text NOT NULL,
  contact_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant, contact_hash)
);

CREATE TABLE tms_requests (
  id bigserial PRIMARY KEY,
  key_hash text NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX tms_requests_key ON tms_requests (key_hash, at);

CREATE TABLE sync_state (
  tenant text PRIMARY KEY,
  next_page int NOT NULL DEFAULT 1,
  last_full_sync timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
