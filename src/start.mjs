import {spawn} from 'node:child_process';
import './config.mjs';
const children=['server','worker'].map(name=>spawn(process.execPath,['src/'+name+'.mjs'],{stdio:'inherit',env:process.env}));
let stopping=false;
function stop(code=0){if(stopping)return;stopping=true;for(const child of children)child.kill();process.exitCode=code;}
for(const child of children)child.on('exit',code=>{if(!stopping)stop(code||1);});
process.on('SIGINT',()=>stop());
process.on('SIGTERM',()=>stop());
