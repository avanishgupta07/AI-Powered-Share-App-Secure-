import net from 'node:net';
import {config} from './config.mjs';
const rules=[
 {name:'Urgent credential request',pattern:/verify (?:your )?(?:account|password|login)|confirm (?:your )?(?:password|credentials)/i,weight:45},
 {name:'Suspicious payment pressure',pattern:/(?:pay now|payment required immediately|send money immediately|wire transfer today)/i,weight:35},
 {name:'Unsolicited prize claim',pattern:/(?:claim your prize|you(?: have|'ve) won|guaranteed winnings|lottery winner)/i,weight:35},
 {name:'Threat or urgency',pattern:/(?:account (?:will be )?suspended|act now|within 24 hours|final warning)/i,weight:20},
 {name:'Obfuscated link',pattern:/https?:\/\/(?:\d{1,3}\.){3}\d{1,3}(?:[:/]|\b)|https?:\/\/[^\s/]*@[^\s/]+/i,weight:25}
];
export function analyzeText(text){
 const signals=rules.filter(r=>r.pattern.test(text));
 const score=Math.min(100,signals.reduce((v,r)=>v+r.weight,0));
 const count=pattern=>(text.match(pattern)||[]).length;
 return {
  spam:{score,level:score>=70?'high':score>=30?'review':'low',signals:signals.map(r=>r.name),method:'Local heuristic rules; not a calibrated ML classifier'},
  sensitive:{email:count(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi),
   phoneLike:count(/(?:\+91[ -]?)?\b[6-9]\d{9}\b/g),panLike:count(/\b[A-Z]{5}\d{4}[A-Z]\b/g),
   aadhaarLike:count(/\b[2-9]\d{3}[ -]\d{4}[ -]\d{4}\b/g),
   secretLike:count(/\b(?:api[_ -]?key|password|secret|access[_ -]?token)\s*[:=]\s*[^\s,;]{8,}/gi)}
 };
}
export function clamScan(buffer){
 return new Promise((resolve,reject)=>{
  let data='',settled=false;
  const socket=net.createConnection({host:config.clamHost,port:config.clamPort});
  const finish=(err,result)=>{if(settled)return;settled=true;socket.destroy();err?reject(err):resolve(result);};
  socket.setTimeout(30000);
  socket.on('connect',()=>{
   // INSTREAM protocol: size-prefixed chunks terminated by a zero-length chunk.
   socket.write(Buffer.from('zINSTREAM\0'));
   for(let off=0;off<buffer.length;off+=65536){
    const chunk=buffer.subarray(off,off+65536),header=Buffer.alloc(4);header.writeUInt32BE(chunk.length);
    socket.write(header);socket.write(chunk);
   }
   socket.write(Buffer.alloc(4));
  });
  socket.on('data',chunk=>{
   data+=chunk.toString('utf8');
   if(data.length>4096)return finish(Error('Invalid scanner response'));
   if(data.includes('\0')||data.includes('\n')){
    if(/\bFOUND\s*[\0\n]/.test(data))finish(null,{status:'detected',engine:'ClamAV'});
    else if(/^stream: OK\s*[\0\n]/.test(data))finish(null,{status:'no-threat-detected',engine:'ClamAV'});
    else finish(Error('ClamAV did not return a valid verdict'));
   }
  });
  socket.on('timeout',()=>finish(Error('ClamAV timeout')));
  socket.on('error',()=>finish(Error('ClamAV connection unavailable')));
  socket.on('end',()=>finish(Error('Scanner closed without a verdict')));
 });
}
export async function malwareCheck(buffer){
 // Inert fixture supports demonstration without spreading real malware.
 if(buffer.includes(Buffer.from('QUICKSEND_DEMO_THREAT')))return {status:'detected',engine:'Inert test marker'};
 if(config.scanMode==='demo')return {status:'not-scanned',engine:'Demo rules only'};
 return clamScan(buffer);
}
