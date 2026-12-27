CREATE TABLE messaging_consent (
 tenant text NOT NULL, contact_hash text NOT NULL, channel text NOT NULL CHECK(channel IN ('sms','whatsapp')),
 granted_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz, evidence text NOT NULL,
 PRIMARY KEY(tenant,contact_hash,channel)
);
CREATE TABLE messaging_links (
 tenant text NOT NULL, contact_hash text NOT NULL, channel text NOT NULL CHECK(channel IN ('sms','whatsapp')),
 conversation_id uuid NOT NULL UNIQUE REFERENCES conversations(id),
 recipient_enc text NOT NULL, last_inbound_at timestamptz,
 PRIMARY KEY(tenant,contact_hash,channel)
);
CREATE TABLE message_outbox (
 id uuid PRIMARY KEY, tenant text NOT NULL, conversation_id uuid NOT NULL REFERENCES conversations(id),
 message_id bigint NOT NULL UNIQUE REFERENCES messages(id), purpose text NOT NULL,
 status text NOT NULL DEFAULT 'queued', provider_sid text UNIQUE, provider_status text,
 attempts int NOT NULL DEFAULT 0, next_attempt_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(), error_code text
);
CREATE INDEX message_outbox_due ON message_outbox(tenant,status,next_attempt_at);
CREATE TABLE message_inbox (
 provider_sid text PRIMARY KEY, tenant text NOT NULL, contact_hash text NOT NULL, channel text NOT NULL,
 conversation_id uuid, body_enc text, stop boolean NOT NULL DEFAULT false,
 status text NOT NULL DEFAULT 'queued', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX message_inbox_due ON message_inbox(tenant,status,created_at);
CREATE UNIQUE INDEX one_live_per_attempt ON conversations(tenant,awb,attempt_no) WHERE source='live';
