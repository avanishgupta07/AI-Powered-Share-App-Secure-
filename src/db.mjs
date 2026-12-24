import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import crypto from 'node:crypto';
import {config} from './config.mjs';
const mode=process.env.DB_MODE||'sqlite';
if(!['sqlite','postgres'].includes(mode))throw Error('DB_MODE must be sqlite or postgres');
let pool,local;
if(mode==='postgres'){
 ({pool}=await import('./postgres.mjs'));
 try{await pool.query('SELECT storage_backend FROM quicksend.files LIMIT 0');}
 catch(e){await pool.end();throw Error('PostgreSQL schema/storage migration missing or unavailable: '+(e.code||e.name));}
}else{
 local=new DatabaseSync(path.join(config.dir,'quicksend.sqlite'));
 local.exec(`
PRAGMA busy_timeout=5000;
PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS sessions(
 id TEXT PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS files(
 id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES sessions(id), name TEXT NOT NULL,
 size INTEGER NOT NULL, sha256 TEXT NOT NULL, ext TEXT NOT NULL, storage_backend TEXT NOT NULL DEFAULT 'local',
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
 if(!local.prepare('PRAGMA table_info(files)').all().some(c=>c.name==='storage_backend')){
  try{local.exec("ALTER TABLE files ADD COLUMN storage_backend TEXT NOT NULL DEFAULT 'local'");}
  catch(e){if(!local.prepare('PRAGMA table_info(files)').all().some(c=>c.name==='storage_backend'))throw e;}
 }
}
const tableNames=new Set(['sessions','files','shares','audit']);
// Explicit placeholders for trusted identifiers. Values always use parameters.
function format(sql){
 let i=0;
 const names=sql.replace(/\{\{(\w+)\}\}/g,(_,name)=>{
  if(!tableNames.has(name))throw Error('Unknown database table');
  return mode==='postgres'?'quicksend.'+name:name;
 });
 return mode==='postgres'?names.replace(/\?/g,()=>'$'+(++i)):names;
}
const numeric=new Set(['size','created_at','updated_at','expires_at','next_run','lease_until','count','total','createdAt','expiresAt']);
function normalized(row){
 if(!row)return undefined;
 const copy={...row};
 for(const key of numeric){
  if(typeof copy[key]==='string'){
   const n=Number(copy[key]);if(!Number.isSafeInteger(n))throw Error('Database integer is outside safe range');
   copy[key]=n;
  }
 }
 return copy;
}
// SQLite remains available for offline development and tests. Serialize accesses
// within this process so asynchronous transactions cannot be interleaved.
let tail=Promise.resolve();
function locked(fn){
 const value=tail.then(fn,fn);tail=value.catch(()=>{});return value;
}
function statements(connection,serialize=false){
 const execute=(fn)=>serialize?locked(fn):Promise.resolve().then(fn);
 return {prepare(sql){
  const text=format(sql);
  return {
   get(...args){return execute(async()=>{
    return mode==='postgres'?normalized((await connection.query(text,args)).rows[0]):connection.prepare(text).get(...args);
   });},
   all(...args){return execute(async()=>{
    return mode==='postgres'?(await connection.query(text,args)).rows.map(normalized):connection.prepare(text).all(...args);
   });},
   run(...args){return execute(async()=>{
    return mode==='postgres'?{changes:(await connection.query(text,args)).rowCount}:connection.prepare(text).run(...args);
   });}
  };
 }};
}
export const db={
 mode,
 ...statements(mode==='postgres'?pool:local,mode==='sqlite'),
 async transaction(fn){
  if(mode==='postgres'){
   const client=await pool.connect();
   try{await client.query('BEGIN');const result=await fn(statements(client));await client.query('COMMIT');return result;}
   catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}
   finally{client.release();}
  }
  return locked(async()=>{
   local.exec('BEGIN IMMEDIATE');
   try{const result=await fn(statements(local));local.exec('COMMIT');return result;}
   catch(e){local.exec('ROLLBACK');throw e;}
  });
 },
 async close(){if(mode==='postgres')await pool.end();else await locked(()=>local.close());}
};
export const uuid=()=>crypto.randomUUID();
export const token=()=>crypto.randomBytes(32).toString('base64url');
export const hash=v=>crypto.createHash('sha256').update(v).digest('hex');
export const log=(owner,fileId,action)=>db.prepare('INSERT INTO {{audit}}(owner,file_id,action,created_at) VALUES(?,?,?,?)').run(owner,fileId,action,Date.now());
export const json=(str,fallback=null)=>str ? JSON.parse(str):fallback;
export function view(f) {
 return {id:f.id,name:f.name,size:f.size,sha256:f.sha256,type:f.ext,storageBackend:f.storage_backend||'local',
 state:f.state,intelligenceState:f.intelligence_state,security:json(f.scan_report),
 summary:json(f.summary),attempts:f.attempts,error:f.error,createdAt:f.created_at,updatedAt:f.updated_at};
}
export async function claim() {
 const now=Date.now(), claimId=uuid();
 // A single atomic UPDATE prevents multiple workers claiming the same job.
 await db.prepare("UPDATE {{files}} SET state='failed', intelligence_state='unavailable', error='Worker lease expired after maximum retries', claim_id=NULL, updated_at=? WHERE state='scanning' AND lease_until<=? AND attempts>=?").run(now,now,config.maxAttempts);
 await db.prepare("UPDATE {{files}} SET intelligence_state='failed', error='Intelligence worker lease expired', claim_id=NULL, updated_at=? WHERE state='ready' AND intelligence_state='processing' AND lease_until<=? AND attempts>=?").run(now,now,config.maxAttempts);
 return db.prepare(`UPDATE {{files}} SET state=CASE WHEN state='ready' THEN 'ready' ELSE 'scanning' END,
 intelligence_state=CASE WHEN state='ready' THEN 'processing' ELSE intelligence_state END,
 attempts=attempts+1,lease_until=?,claim_id=?,updated_at=? WHERE id=(
 SELECT id FROM {{files}} WHERE attempts<? AND (
 (state='queued' AND next_run<=?) OR (state='scanning' AND lease_until<=?) OR
 (state='ready' AND intelligence_state='processing' AND lease_until<=?))
 ORDER BY created_at LIMIT 1 ${db.mode==='postgres'?'FOR UPDATE SKIP LOCKED':''}) RETURNING *`).get(now+config.leaseMs,claimId,now,config.maxAttempts,now,now,now);
}
