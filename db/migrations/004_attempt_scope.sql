ALTER TABLE conversations ADD COLUMN attempt_no int NOT NULL DEFAULT 1;
UPDATE conversations c SET attempt_no=s.attempt_no FROM shipments s WHERE c.tenant=s.tenant AND c.awb=s.awb;
DROP INDEX one_outreach_per_awb;
CREATE UNIQUE INDEX one_outreach_per_attempt ON conversations(tenant,awb,attempt_no) WHERE source='outreach';
