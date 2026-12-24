import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import net from 'node:net';
import {once} from 'node:events';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function port(){const s=net.createServer();s.listen(0,'127.0.0.1');await once(s,'listening');const p=s.address().port;await new Promise(r=>s.close(r));return p;}
async function setup(mode='demo'){
 const data=await mkdtemp(join(tmpdir(),'quicksend-e2e-')),p=await port(),clam=await port(),children=[];
 const env={...process.env,HOST:'127.0.0.1',PORT:String(p),DATA_DIR:data,SCAN_MODE:mode,DB_MODE:'sqlite',STORAGE_MODE:'local',CLAM_HOST:'127.0.0.1',CLAM_PORT:String(clam),AI_API_KEY:'',AI_MODEL:''};
 let output='';
 const start=name=>{const c=spawn(process.execPath,['src/'+name+'.mjs'],{env,stdio:['ignore','pipe','pipe']});children.push(c);for(const fd of [c.stdout,c.stderr])fd.on('data',d=>output+=d.toString());return c;};
 const base='http://127.0.0.1:'+p;
 let apiChild=start('server');
 const waitApi=async()=>{for(let i=0;i<50;i++){try{const r=await fetch(base+'/health');if(r.ok)return;}catch{}await sleep(100);}throw Error('Server did not start: '+output);};
 await waitApi();
 async function request(path,{method='GET',auth,body,type}={}){
  const headers={};if(auth)headers.Authorization='Bearer '+auth;if(type)headers['Content-Type']=type;
  if(body!==undefined&&!type){headers['Content-Type']='application/json';body=JSON.stringify(body);}
  const res=await fetch(base+path,{method,headers,body});let data;
  if(res.headers.get('content-type')?.includes('json'))data=await res.json();else data=await res.text();
  return {status:res.status,data};
 }
 async function session(){const r=await request('/api/session',{method:'POST'});assert.equal(r.status,201);return r.data.token;}
 async function upload(auth,name,content){return request('/api/files?name='+encodeURIComponent(name),{method:'POST',auth,body:Buffer.from(content),type:'application/octet-stream'});}
 async function settle(auth,id,fn){for(let i=0;i<100;i++){const r=await request('/api/files/'+id,{auth});if(fn(r.data))return r.data;await sleep(120);}throw Error('File did not settle: '+output);}
 async function stop(c){if(c.exitCode!==null||c.signalCode!==null)return;const exited=once(c,'exit');c.kill();await exited;}
 async function close(){await Promise.all(children.map(stop));await rm(data,{recursive:true,force:true});}
 return {request,session,upload,settle,start,close,clam,restart:async()=>{await stop(apiChild);apiChild=start('server');await waitApi();}};
}
test('full upload, queue, intelligence, isolation, link revocation, persistence',async()=>{
 const app=await setup();try{
  const owner=await app.session(),other=await app.session();
  assert.equal((await app.request('/')).status,200);
  const accepted=await app.upload(owner,'leave-policy.txt','Annual leave is 24 days. Employees must request leave in advance.\nContact test@example.com.');
  assert.equal(accepted.status,202);const id=accepted.data.id;
  assert.equal(accepted.data.state,'queued');
  assert.equal((await app.request('/api/files/'+id+'/download',{auth:owner})).status,409);
  assert.equal((await app.request('/api/files/'+id,{auth:other})).status,404);
  assert.equal((await app.request('/api/files/'+id+'/shares',{auth:owner,method:'POST',body:{hours:24}})).status,409);
  app.start('worker');
  const approved=await app.settle(owner,id,f=>f.intelligenceState==='complete');
  assert.equal(approved.state,'ready');assert.equal(approved.security.verdict,'demo-approved');
  assert.equal(approved.security.malware.status,'not-scanned');assert.equal(approved.security.sensitive.email,1);
  assert.match(approved.summary.overview,/24 days/);
  const answer=await app.request('/api/files/'+id+'/ask',{auth:owner,method:'POST',body:{question:'annual leave'}});
  assert.equal(answer.status,200);assert.match(answer.data.sources[0].text,/24 days/);
  const link=await app.request('/api/files/'+id+'/shares',{auth:owner,method:'POST',body:{hours:1,includeSummary:true}});
  assert.equal(link.status,201);assert.match(link.data.token,/^[\w-]{43}$/);
  const shared=await app.request('/api/public/'+link.data.token);assert.equal(shared.status,200);assert.ok(shared.data.summary);
  const dl=await app.request('/api/public/'+link.data.token+'/download');assert.equal(dl.status,200);assert.match(dl.data,/24 days/);
  assert.equal((await app.request('/api/files/'+id+'/shares/'+link.data.id,{auth:other,method:'DELETE'})).status,404);
  assert.equal((await app.request('/api/files/'+id+'/shares/'+link.data.id,{auth:owner,method:'DELETE'})).status,200);
  assert.equal((await app.request('/api/public/'+link.data.token+'/download')).status,404);
  await app.restart();assert.equal((await app.request('/api/files/'+id,{auth:owner})).data.state,'ready');
  assert.ok((await app.request('/api/audit',{auth:owner})).data.events.length>=4);
  const second=await app.request('/api/files/'+id+'/shares',{auth:owner,method:'POST',body:{hours:24}});
  assert.equal((await app.request('/api/public/'+second.data.token)).data.summary,null);
  assert.equal((await app.request('/api/files/'+id,{auth:owner,method:'DELETE'})).status,200);
  assert.equal((await app.request('/api/public/'+second.data.token)).status,404);
 }finally{await app.close();}
});
test('unsafe formats, phishing fixture and inert malware marker are blocked',async()=>{
 const app=await setup();try{
  const owner=await app.session();app.start('worker');
  assert.equal((await app.upload(owner,'program.exe','fake')).status,415);
  for(const [name,text] of [['spoof.pdf','not a PDF'],['phishing.txt','Verify your password. Final warning. Pay now.'],['test-marker.txt','QUICKSEND_DEMO_THREAT']]){
   const a=await app.upload(owner,name,text);assert.equal(a.status,202);
   const f=await app.settle(owner,a.data.id,f=>f.state==='blocked');
   assert.equal(f.state,'blocked');
   assert.equal((await app.request('/api/files/'+f.id+'/download',{auth:owner})).status,409);
  }
 }finally{await app.close();}
});
test('required malware policy fails closed when ClamAV is unavailable',async()=>{
 const app=await setup('required');try{
  const owner=await app.session();app.start('worker');
  const a=await app.upload(owner,'normal.txt','This is a normal document.');
  const f=await app.settle(owner,a.data.id,f=>f.state==='failed');
  assert.equal(f.attempts,3);assert.match(f.error,/scanner unavailable/i);
  assert.equal((await app.request('/api/files/'+f.id+'/download',{auth:owner})).status,409);
 }finally{await app.close();}
});
test('required malware policy accepts a clean mocked ClamAV protocol response',async()=>{
 const app=await setup('required');let scanner;
 try{
  scanner=net.createServer(socket=>{let incoming=Buffer.alloc(0);socket.on('data',chunk=>{incoming=Buffer.concat([incoming,chunk]);if(incoming.length>=14&&incoming.subarray(-4).equals(Buffer.alloc(4)))socket.end('stream: OK\0');});});
  scanner.listen(app.clam,'127.0.0.1');await once(scanner,'listening');
  const owner=await app.session();app.start('worker');
  const a=await app.upload(owner,'clean.csv','product,amount\nA,10\nB,20');
  const f=await app.settle(owner,a.data.id,f=>f.intelligenceState==='complete');
  assert.equal(f.security.verdict,'approved');assert.equal(f.security.malware.engine,'ClamAV');
  assert.equal(f.summary.profile.fields[1].mean,15);
 }finally{if(scanner)await new Promise(r=>scanner.close(r));await app.close();}
});
