import path from 'node:path';
import fs from 'node:fs';
if (fs.existsSync('.env')) {
  if (process.loadEnvFile) process.loadEnvFile('.env');
}
const num = (name, fallback, min, max) => {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value < min || value > max) throw Error('Invalid '+name);
  return value;
};
const scanMode = process.env.SCAN_MODE || 'demo';
if (!['demo','required'].includes(scanMode)) throw Error('SCAN_MODE must be demo or required');
export const config = Object.freeze({
  host: process.env.HOST || '127.0.0.1',
  port: num('PORT',3000,1,65535),
  dir: path.resolve(process.env.DATA_DIR || 'data'),
  maxBytes: num('MAX_UPLOAD_MB',15,1,25)*1024*1024,
  scanMode, clamHost: process.env.CLAM_HOST || '127.0.0.1',
  clamPort:num('CLAM_PORT',3310,1,65535),
  pdfTool:process.env.PDFTOTEXT || 'pdftotext',
  aiKey:process.env.AI_API_KEY || '',
  aiBase:(process.env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/,''),
  aiModel:process.env.AI_MODEL || '',
  maxAttempts:3,
  leaseMs:180000
});
fs.mkdirSync(config.dir,{recursive:true,mode:0o700});
fs.mkdirSync(path.join(config.dir,'objects'),{recursive:true,mode:0o700});
export const objectPath = id => {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw Error('Invalid object identifier');
  return path.join(config.dir,'objects',id);
};
