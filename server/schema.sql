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
