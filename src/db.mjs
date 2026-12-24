import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import crypto from 'node:crypto';
import {config} from './config.mjs';
export const db = new DatabaseSync(path.join(config.dir,'quicksend.sqlite'));
db.exec(`
PRAGMA busy_timeout=5000;
PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS sessions(
 id TEXT PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS files(
 id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES sessions(id), name TEXT NOT NULL,
 size INTEGER NOT NULL, sha256 TEXT NOT NULL, ext TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT 'queued', intelligence_state TEXT NOT NULL DEFAULT 'pending',
 scan_report TEXT, summary TEXT, document_text TEXT, ai_opt_in INTEGER NOT NULL DEFAULT 0,
 attempts INTEGER NOT NULL DEFAULT 0, next_run INTEGER NOT NULL DEFAULT 0,
 lease_until INTEGER NOT NULL DEFAULT 0, claim_id TEXT,
 error TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS files_owner ON files(owner,created_at);
CREATE INDEX IF NOT EXISTS queue_idx ON files(state,next_run,lease_until);
CREATE TABLE IF NOT EXISTS shares(
 id TEXT PRIMARY KEY, file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
 token_hash TEXT UNIQUE NOT NULL, expires_at INTEGER NOT NULL, include_summary INTEGER NOT NULL,
 revoked INTEGER NOT NULL DEFAULT 0, downloads INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS audit(
 id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, file_id TEXT, action TEXT NOT NULL,
 created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS audit_owner ON audit(owner,created_at);
`);
export const uuid=()=>crypto.randomUUID();
export const token=()=>crypto.randomBytes(32).toString('base64url');
export const hash=v=>crypto.createHash('sha256').update(v).digest('hex');
export const log=(owner,fileId,action)=>db.prepare('INSERT INTO audit(owner,file_id,action,created_at) VALUES(?,?,?,?)').run(owner,fileId,action,Date.now());
export const json=(str,fallback=null)=>str ? JSON.parse(str):fallback;
export function view(f) {
 return {id:f.id,name:f.name,size:f.size,sha256:f.sha256,type:f.ext,
 state:f.state,intelligenceState:f.intelligence_state,security:json(f.scan_report),
 summary:json(f.summary),attempts:f.attempts,error:f.error,createdAt:f.created_at,updatedAt:f.updated_at};
}
export function claim() {
 const now=Date.now(), claimId=uuid();
 // A single atomic UPDATE prevents multiple workers claiming the same job.
 db.prepare("UPDATE files SET state='failed', intelligence_state='unavailable', error='Worker lease expired after maximum retries', claim_id=NULL, updated_at=? WHERE state='scanning' AND lease_until<=? AND attempts>=?").run(now,now,config.maxAttempts);
 db.prepare("UPDATE files SET intelligence_state='failed', error='Intelligence worker lease expired', claim_id=NULL, updated_at=? WHERE state='ready' AND intelligence_state='processing' AND lease_until<=? AND attempts>=?").run(now,now,config.maxAttempts);
 return db.prepare(`UPDATE files SET state=CASE WHEN state='ready' THEN 'ready' ELSE 'scanning' END,
 intelligence_state=CASE WHEN state='ready' THEN 'processing' ELSE intelligence_state END,
 attempts=attempts+1,lease_until=?,claim_id=?,updated_at=? WHERE id=(
 SELECT id FROM files WHERE attempts<? AND (
 (state='queued' AND next_run<=?) OR (state='scanning' AND lease_until<=?) OR
 (state='ready' AND intelligence_state='processing' AND lease_until<=?))
 ORDER BY created_at LIMIT 1) RETURNING *`).get(now+config.leaseMs,claimId,now,config.maxAttempts,now,now,now);
}
