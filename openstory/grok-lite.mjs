// Private OpenStory Simple. Reuse the Grok video slot, never submit a render here.
import {readFileSync as read,writeFileSync,existsSync,renameSync,unlinkSync,lstatSync} from 'node:fs';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {execFileSync} from 'node:child_process';
const model='grok-imagine-video-1.5-lite';
const edits={
 'src/models/grok-native.ts':[
 ["export const NATIVE_GROK_VIDEO_MODEL = 'grok-imagine-video-1.5';","export const NATIVE_GROK_VIDEO_MODEL = '"+model+"';"],
 ['const VIDEO_USD_PER_SECOND = 0.08;', 'const VIDEO_USD_PER_SECOND = 0.03; // Lite 720p estimate before input charges.']],
 'src/models/models.ts':[
 ["name: 'Grok Imagine Video 1.5',","name: 'Grok Imagine Video 1.5 Lite (xAI)',"]],
 'src/studio/server/studio-video-generation.ts':[
 ["  const googleKey = isNativeGeminiVideoModel(modelKey)", "  if (isNativeGrokVideoModel(modelKey) && !xaiKey) throw new Error('Grok Lite requires an xAI key. No fal fallback.');\n  const googleKey = isNativeGeminiVideoModel(modelKey)"]],
 'src/motion/server/motion-generation.ts':[
 ["    if (xaiKey) return { via: 'xai', xaiKey };","    if (xaiKey) return { via: 'xai', xaiKey };\n    throw new Error('Grok Lite requires an xAI key. No fal fallback.');"]]
};
function replace(p,s){
 const temp=p+'.lite-'+process.pid;
 writeFileSync(temp,s,{flag:'wx',mode:0o600});
 try{renameSync(temp,p)}finally{if(existsSync(temp))unlinkSync(temp)}
}
// Only print fixed labels. Provider errors sometimes echo user or key details.
function reason(status,body){
 const msg=[body?.error?.message,body?.message,body?.error,body?.detail,body?.code]
   .filter(v=>typeof v==='string').join(' ');
 if(/credits?|billing|spending limit|payment method|license|balance/i.test(msg))return 'BILLING_OR_LICENSE';
 if(/invalid api key|invalid token|incorrect api key|expired|revoked/i.test(msg)||status===401)return 'AUTH';
 if(/permission|forbidden|not authorized|not allowed|scope|access denied/i.test(msg)||status===403)return 'PERMISSION';
 if(status===429)return 'RATE_LIMIT';
 if(status>=500)return 'PROVIDER_ERROR';
 return 'REQUEST';
}
async function verifyLite(key){
 const reports=[];
 let listed=false;
 for(const path of ['models','video-generation-models']){
   const url='https://api.grok.com/v1/'+path;
   let res,body;
   try{
     res=await fetch(url,{method:'GET',headers:{Accept:'application/json',Authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(20000)});
     body=await res.json().catch(()=>null);
   }catch{
     throw Error('xAI network, redirect or timeout error. No changes.');
   }
   if(res.ok){
     const rows=Array.isArray(body?.data)?body.data:body?.models;
     if(Array.isArray(rows)){
       if(rows.some(x=>x?.id===model))return;
       listed=true;
       reports.push(path+' HTTP '+res.status+' LITE_NOT_LISTED');
     }else reports.push(path+' HTTP '+res.status+' UNKNOWN_FORMAT');
   }else{
     const why=reason(res.status,body);
     reports.push(path+' HTTP '+res.status+' '+why);
     if(['AUTH','BILLING_OR_LICENSE','RATE_LIMIT','PROVIDER_ERROR'].includes(why))break;
   }
 }
 throw Error(reports.join(' | ')+(listed?' Check Lite availability.':'')+' No changes.');
}
async function run(){
 const undo=process.argv[2]==='--undo';
 process.chdir(join(homedir(),'OpenStory-Simple','app'));
 const git=(...args)=>execFileSync('git',args,{encoding:'utf8',stdio:['ignore','pipe','pipe']});
 if(!git('rev-parse','HEAD').startsWith('d861478b8'))throw Error('Unexpected OpenStory revision');
 const plan=[];
 for(const [p,list] of Object.entries(edits)){
   if(!lstatSync(p).isFile())throw Error('Unexpected file');
   const original=git('show','HEAD:'+p).replaceAll('\r\n','\n');
   let changed=original;
   for(const [a,b] of list){
     if(changed.split(a).length!==2)throw Error('Unsupported source: '+p);
     changed=changed.replace(a,()=>b);
   }
   const old=read(p,'utf8');
   if(![original,changed].includes(old.replaceAll('\r\n','\n')))throw Error('Other edits in '+p);
   const next=(undo?original:changed).replaceAll('\n',old.includes('\r\n')?'\r\n':'\n');
   plan.push([p,old,next]);
 }
 if(!undo){
   const p='.env.local';
   if(!lstatSync(p).isFile()||!git('check-ignore',p).trim())throw Error('Expected ignored .env.local');
   const s=read(p,'utf8');
   if(/^\s*(?:export\s+)?XAI_BASE_URL\s*=\s*\S/m.test(s)||process.env.XAI_BASE_URL)throw Error('Custom xAI base URL configured');
   const key=read(0,'utf8').trim();
   if(!/^xai-[A-Za-z0-9_-]{15,300}$/.test(key))throw Error('Check API key format');
   const lines=s.split(/\r?\n/);
   const ids=lines.flatMap((x,i)=>/^\s*(?:export\s+)?XAI_API_KEY\s*=/.test(x)?[i]:[]);
   if(ids.length>1)throw Error('Duplicate key settings');
   const entry='XAI_API_KEY='+key;
   if(ids.length)lines[ids[0]]=entry;else lines.push(entry,'');
   await verifyLite(key);
   plan.push([p,s,lines.join(s.includes('\r\n')?'\r\n':'\n')]);
 }
 const done=[];
 try{
   for(const [p,old,next] of plan){
     if(old===next)continue;
     if(read(p,'utf8')!==old)throw Error('Concurrent change: '+p);
     replace(p,next);done.push([p,old]);
   }
 }catch(e){for(const [p,s] of done.reverse())replace(p,s);throw e}
 console.log(undo?'Standard video restored. Key retained.':'LITE_READY - xAI lists Lite. No video requested.');
}
run().catch(e=>{console.error(e.message);process.exitCode=1});
