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
   const res=await fetch('https://api.x.ai/v1/video-generation-models',{headers:{Authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(20000)});
   if(!res.ok)throw Error('xAI model list HTTP '+res.status+'. No changes.');
   const models=(await res.json()).models;
   if(!Array.isArray(models)||!models.some(x=>x.id===model))throw Error('Lite not listed for this key. No changes.');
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
