import {promisify} from 'node:util';
import {execFile} from 'node:child_process';
import {inflateRawSync} from 'node:zlib';
import {config} from './config.mjs';
const run=promisify(execFile);
export const extensions=new Set(['txt','md','csv','json','pdf','docx','png','jpg','jpeg']);
export const textTypes=new Set(['txt','md','csv','json']);
const utf8=new TextDecoder('utf-8',{fatal:true});
export function decodeText(b){const t=utf8.decode(b);if(t.includes('\0'))throw Error('Binary content in text file');return t;}
const begins=(b,bytes)=>b.subarray(0,bytes.length).equals(Buffer.from(bytes));
function xmlText(xml){
 return xml.replace(/<\/w:p\s*>/g,'\n').replace(/<w:tab\s*\/>/g,'\t').replace(/<[^>]*>/g,'').replace(/&(?:amp|lt|gt|quot|apos);/g, s=>({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'"}[s]));
}
// Minimal, bounded DOCX reader: no extraction to disk, no XML entity resolution.
function docx(buffer){
 const start=Math.max(0,buffer.length-65557);
 let end=-1;
 for(let i=buffer.length-22;i>=start;i--)if(buffer.readUInt32LE(i)===0x06054b50){end=i;break;}
 if(end<0)throw Error('Invalid DOCX archive');
 if(buffer.readUInt16LE(end+4)||buffer.readUInt16LE(end+6))throw Error('Multi-disk archives not supported');
 const count=buffer.readUInt16LE(end+10), size=buffer.readUInt32LE(end+12), offset=buffer.readUInt32LE(end+16);
 if(count>300||offset+size>end)throw Error('Archive bounds exceeded');
 let cursor=offset,total=0,found=null,types=false;
 const names=new Set();
 for(let j=0;j<count;j++){
  if(cursor+46>offset+size||buffer.readUInt32LE(cursor)!==0x02014b50)throw Error('Invalid archive directory');
  const flags=buffer.readUInt16LE(cursor+8),method=buffer.readUInt16LE(cursor+10),compressed=buffer.readUInt32LE(cursor+20),raw=buffer.readUInt32LE(cursor+24);
  const nameLen=buffer.readUInt16LE(cursor+28),extraLen=buffer.readUInt16LE(cursor+30),commentLen=buffer.readUInt16LE(cursor+32),local=buffer.readUInt32LE(cursor+42);
  if(cursor+46+nameLen+extraLen+commentLen>offset+size)throw Error('Invalid entry');
  const name=buffer.toString('utf8',cursor+46,cursor+46+nameLen);
  if(names.has(name)||name.includes('..')||name.startsWith('/')||name.includes('\\')||(flags&1)||![0,8].includes(method))throw Error('Unsafe archive entry');
  names.add(name);total+=raw;
  if(total>50*1024*1024 || raw>20*1024*1024 || (raw>1024*1024&&raw>compressed*100))throw Error('Archive expansion limit exceeded');
  if(/vbaProject|^word\/embeddings\/|^word\/activeX\//i.test(name))throw Error('Active content is not accepted');
  if(name==='[Content_Types].xml')types=true;
  if(name==='word/document.xml'){
   if(raw>2*1024*1024||local+30>offset||buffer.readUInt32LE(local)!==0x04034b50)throw Error('Invalid document entry');
   const localName=buffer.readUInt16LE(local+26),localExtra=buffer.readUInt16LE(local+28),from=local+30+localName+localExtra;
   if(from+compressed>offset||buffer.toString('utf8',local+30,local+30+localName)!==name)throw Error('Invalid document bounds');
   const contents=buffer.subarray(from,from+compressed);
   const data=method===0?contents:inflateRawSync(contents,{maxOutputLength:2*1024*1024});
   if(data.length!==raw)throw Error('Invalid document size');
   found=xmlText(decodeText(data));
  }
  cursor+=46+nameLen+extraLen+commentLen;
 }
 if(!types||found===null)throw Error('Not a supported DOCX');
 return found;
}
export function validateType(ext,b){
 if(!extensions.has(ext))throw Error('Unsupported file type');
 if(!b.length)throw Error('Empty file');
 if(textTypes.has(ext)){const t=decodeText(b);if(ext==='json')JSON.parse(t); return;}
 if(ext==='pdf'&&!begins(b,[37,80,68,70,45]))throw Error('PDF signature mismatch');
 if(ext==='png'&&!begins(b,[137,80,78,71,13,10,26,10]))throw Error('PNG signature mismatch');
 if(['jpg','jpeg'].includes(ext)&&!begins(b,[255,216,255]))throw Error('JPEG signature mismatch');
 if(ext==='docx')docx(b);
}
export async function extract(ext,b,filePath){
 if(textTypes.has(ext))return {text:decodeText(b).slice(0,200000),note:b.length>200000?'Text limited to first 200,000 characters':null};
 if(ext==='docx')return {text:docx(b).slice(0,200000),note:'Main document text only; embedded content is not summarized'};
 if(ext==='pdf'){
  try {const {stdout}=await run(config.pdfTool,['-f','1','-l','40','-enc','UTF-8',filePath,'-'],{timeout:20000,maxBuffer:1024*1024,windowsHide:true});
   return {text:stdout.slice(0,200000),note:'PDF extraction limited to first 40 pages; OCR not included'};
  }catch{return {text:'',note:'PDF text extraction unavailable. Install Poppler pdftotext; encrypted or scanned PDFs may need additional processing.'};}
 }
 return {text:'',note:'Image accepted for sharing; OCR is not included'};
}
