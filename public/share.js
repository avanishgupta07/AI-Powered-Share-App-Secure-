const panel=document.getElementById('shared');
const token=location.hash.slice(1);
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
try{
 if(!/^[A-Za-z0-9_-]{43}$/.test(token))throw Error('Invalid share link');
 const r=await fetch('/api/public/'+token),f=await r.json();if(!r.ok)throw Error(f.error);
 panel.replaceChildren(el('p','SHARED DOCUMENT','eyebrow'),el('h1',f.name),el('p',Math.ceil(f.size/1024)+' KB · Expires '+new Date(f.expiresAt).toLocaleString(),'subtle'));
 panel.append(el('p',f.security.verdict==='demo-approved'?'Demo approval only — real malware scanning was not performed.':'Malware scan: '+f.security.malware?.status+'. This does not guarantee safety.','notice warn'));
 if(f.summary){panel.append(el('h2','Document summary'),el('p',f.summary.aiOverview||f.summary.overview,'report'),el('p','Summary may be incomplete; verify with the original document.','subtle'));}
 const a=el('a','Download file','choose');a.href='/api/public/'+token+'/download';a.download=f.name;const box=el('div',null,'actions');box.append(a);panel.append(box);
}catch(e){panel.replaceChildren(el('h1','Share unavailable'),el('p',e.message,'subtle'));}
