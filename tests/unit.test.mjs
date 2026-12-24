import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const temp=mkdtempSync(join(tmpdir(),'quicksend-unit-'));process.env.DATA_DIR=temp;
const {validateType}=await import('../src/extract.mjs');
const {analyzeText}=await import('../src/security.mjs');
const {summarize,retrieve}=await import('../src/intelligence.mjs');
process.on('exit',()=>rmSync(temp,{recursive:true,force:true}));
test('file signature validation rejects spoofed PDF and binary text',()=>{
 assert.throws(()=>validateType('pdf',Buffer.from('not pdf')));
 assert.throws(()=>validateType('txt',Buffer.from([0,1,2])));
 assert.doesNotThrow(()=>validateType('pdf',Buffer.from('%PDF-1.4\n')));
 assert.throws(()=>validateType('json',Buffer.from('{broken')));
});
test('risk scoring identifies combined phishing signals',()=>{
 const result=analyzeText('Verify your password. Final warning! Pay now.');
 assert.equal(result.spam.level,'high');assert.ok(result.spam.score>=70);
 assert.equal(analyzeText('The delivery report contains 12 shipments.').spam.level,'low');
});
test('PII detection returns counts (not raw values)',()=>{
 const result=analyzeText('Contact sample@example.com; PAN ABCDE1234F');
 assert.equal(result.sensitive.email,1);assert.equal(result.sensitive.panLike,1);
 assert.ok(!JSON.stringify(result).includes('sample@example.com'));
});
test('CSV profile calculates exact sample statistics',()=>{
 const s=summarize('item,amount\na,10\nb,20\nc,\n','csv');
 assert.equal(s.profile.rowsAnalyzed,3);
 const amount=s.profile.fields[1];assert.equal(amount.mean,15);assert.equal(amount.missing,1);
});
test('quoted CSV fields are parsed without splitting embedded commas',()=>{
 const s=summarize('name,amount\n"Widget, small",10\n"Widget, large",30','csv');
 assert.equal(s.profile.columns,2);assert.equal(s.profile.fields[1].mean,20);
});
test('document retrieval returns matched evidence and abstains on no match',()=>{
 assert.match(retrieve('Annual leave is 24 days.\n\nLunch is at noon.','annual leave')[0].text,/24 days/);
 assert.deepEqual(retrieve('Annual leave is 24 days.','astronomy telescope'),[]);
});
