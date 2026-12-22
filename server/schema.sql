-- Only a minimized projection of each sandbox event enters the desk.
CREATE TABLE IF NOT EXISTS ndr (
  tenant text NOT NULL,
  ndr_id text NOT NULL,
  awb text NOT NULL,
  brand text NOT NULL,
  reason text NOT NULL,
  attempt_no integer NOT NULL,
  attempted_at timestamptz NOT NULL,
  language text,
  status text NOT NULL CHECK (status IN ('open','closed')),
  imported_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant, ndr_id)
);
CREATE INDEX IF NOT EXISTS ndr_by_awb ON ndr(tenant, awb, attempted_at DESC);
CREATE INDEX IF NOT EXISTS ndr_queue ON ndr(tenant, status, attempted_at DESC);
CREATE TABLE IF NOT EXISTS conversation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant text NOT NULL,
  ndr_id text NOT NULL,
  opening text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant, ndr_id),
  FOREIGN KEY (tenant, ndr_id) REFERENCES ndr (tenant, ndr_id)
);
CREATE TABLE IF NOT EXISTS sync_cursor (
  tenant text PRIMARY KEY,
  feed text NOT NULL DEFAULT 'open',
  page integer NOT NULL DEFAULT 1,
  last_complete timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS request_slot (
  tenant text NOT NULL,
  reserved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  background boolean NOT NULL
);
CREATE INDEX IF NOT EXISTS request_slot_by_time ON request_slot(tenant, reserved_at);
CREATE TABLE IF NOT EXISTS pause_until (
  tenant text PRIMARY KEY,
  resume_at timestamptz NOT NULL
);

-- A keyed contact tag suppresses future outreach without storing a phone.
ALTER TABLE ndr ADD COLUMN IF NOT EXISTS contact_tag text;
CREATE INDEX IF NOT EXISTS ndr_contact ON ndr(tenant,contact_tag);
ALTER TABLE conversation ADD COLUMN IF NOT EXISTS phase text NOT NULL DEFAULT 'collecting';
ALTER TABLE conversation ADD COLUMN IF NOT EXISTS proposal jsonb NOT NULL DEFAULT '{}';
ALTER TABLE conversation ADD COLUMN IF NOT EXISTS version int NOT NULL DEFAULT 0;
ALTER TABLE conversation ADD COLUMN IF NOT EXISTS locale text;
ALTER TABLE conversation ADD COLUMN IF NOT EXISTS owner text NOT NULL DEFAULT 'agent';
CREATE TABLE IF NOT EXISTS suppression (
  tenant text NOT NULL, contact_tag text NOT NULL,
  stopped_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant,contact_tag)
);
CREATE TABLE IF NOT EXISTS chat_event (
  seq bigserial PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES conversation(id) ON DELETE CASCADE,
  trace uuid NOT NULL,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor text NOT NULL,
  kind text NOT NULL,
  detail text NOT NULL
);
CREATE INDEX IF NOT EXISTS chat_history ON chat_event(conversation_id,seq);
-- Each row is both a durable job and the record of its TMS result.
CREATE TABLE IF NOT EXISTS write_job (
  id uuid PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES conversation(id) ON DELETE CASCADE,
  version integer NOT NULL,
  trace uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('reattempt','opt-out')),
  payload jsonb NOT NULL,
  attempts int NOT NULL DEFAULT 0,
  status text NOT NULL CHECK (status IN ('pending','review','verified','blocked')),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (conversation_id,version,action)
);
CREATE INDEX IF NOT EXISTS job_pending ON write_job(status,updated_at);
CREATE TABLE IF NOT EXISTS eval_session (
  handle uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL UNIQUE REFERENCES conversation(id) ON DELETE CASCADE,
  sealed_key text NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS eval_expiry ON eval_session(expires_at);

-- A timer starts when an opener reaches a channel. Feed imports alone do not contact anyone.
ALTER TABLE conversation ADD COLUMN IF NOT EXISTS opened_at timestamptz;
ALTER TABLE conversation ADD COLUMN IF NOT EXISTS replied_at timestamptz;
ALTER TABLE conversation ADD COLUMN IF NOT EXISTS reminded_at timestamptz;
ALTER TABLE conversation ADD COLUMN IF NOT EXISTS misses integer NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS conversation_waiting ON conversation(opened_at)
  WHERE replied_at IS NULL AND phase='collecting' AND owner='agent';
DO $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='write_job'::regclass AND conname='write_job_actions_v3') THEN
    ALTER TABLE write_job DROP CONSTRAINT IF EXISTS write_job_action_check;
    ALTER TABLE write_job ADD CONSTRAINT write_job_actions_v3
      CHECK (action IN ('reattempt','opt-out','address','payment-mode','rto'));
  END IF;
END $$;

ALTER TABLE conversation ADD COLUMN IF NOT EXISTS assigned_at timestamptz;
ALTER TABLE conversation ADD COLUMN IF NOT EXISTS suggestion text;
ALTER TABLE write_job ADD COLUMN IF NOT EXISTS authorized_by text NOT NULL DEFAULT 'agent';
CREATE INDEX IF NOT EXISTS events_kind ON chat_event(kind,conversation_id);
