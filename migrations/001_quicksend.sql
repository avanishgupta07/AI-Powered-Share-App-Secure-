BEGIN;
CREATE SCHEMA IF NOT EXISTS quicksend;
CREATE TABLE IF NOT EXISTS quicksend.sessions (
  id TEXT PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, created_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS quicksend.files (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES quicksend.sessions(id),
  name TEXT NOT NULL, size BIGINT NOT NULL, sha256 TEXT NOT NULL, ext TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'queued', intelligence_state TEXT NOT NULL DEFAULT 'pending',
  scan_report TEXT, summary TEXT, document_text TEXT, ai_opt_in INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0, next_run BIGINT NOT NULL DEFAULT 0,
  lease_until BIGINT NOT NULL DEFAULT 0, claim_id TEXT, error TEXT,
  created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS quicksend.shares (
  id TEXT PRIMARY KEY, file_id TEXT NOT NULL REFERENCES quicksend.files(id) ON DELETE CASCADE,
  token_hash TEXT UNIQUE NOT NULL, expires_at BIGINT NOT NULL,
  include_summary INTEGER NOT NULL, revoked INTEGER NOT NULL DEFAULT 0,
  downloads INTEGER NOT NULL DEFAULT 0, created_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS quicksend.audit (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, owner TEXT NOT NULL,
  file_id TEXT, action TEXT NOT NULL, created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS files_owner_idx ON quicksend.files(owner,created_at);
CREATE INDEX IF NOT EXISTS files_queue_idx ON quicksend.files(state,next_run,lease_until);
CREATE INDEX IF NOT EXISTS audit_owner_idx ON quicksend.audit(owner,created_at);
COMMIT;
