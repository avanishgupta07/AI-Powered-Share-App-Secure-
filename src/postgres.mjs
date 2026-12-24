import pg from 'pg';
import fs from 'node:fs';
import './config.mjs';

if (!process.env.DATABASE_URL) throw Error('DATABASE_URL is missing');
// Explicit TLS verification. Do not put TLS parameters in DATABASE_URL because
// they can override the ssl object in node-postgres.
const connectionURL = new URL(process.env.DATABASE_URL);
for (const key of ['sslmode','sslcert','sslkey','sslrootcert']) {
 if (connectionURL.searchParams.has(key)) throw Error('Remove '+key+' from DATABASE_URL; TLS is configured explicitly');
}
const ca = process.env.DATABASE_CA_BASE64
 ? Buffer.from(process.env.DATABASE_CA_BASE64,'base64').toString('utf8')
 : fs.readFileSync(process.env.DATABASE_CA_PATH || new URL('../certs/supabase.crt',import.meta.url),'utf8');
export const pool=new pg.Pool({
 connectionString:process.env.DATABASE_URL,
 ssl:{ca,rejectUnauthorized:true},
 max:5,idleTimeoutMillis:30000,connectionTimeoutMillis:10000
});
pool.on('error',err=>console.error('[postgres] idle pool connection error',err.code||err.name));
export async function query(sql,params=[]){return pool.query(sql,params);}
