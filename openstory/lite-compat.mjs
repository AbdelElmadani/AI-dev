// OpenStory Simple: fix Lite's compatibility with the installed Grok SDK.
// No real provider requests or secret reads. The installed SDK is smoke-tested first.
import {readFileSync,writeFileSync,renameSync,existsSync,unlinkSync,lstatSync,mkdtempSync,rmSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
const helperText="// Use the supported Grok 1.5 SDK adapter, with Lite as the actual wire model.\n// Only video generation and status calls to the official provider are allowed.\nexport const LITE_MODEL = 'grok-imagine-video-1.5-lite';\nexport const SDK_VIDEO_MODEL = 'grok-imagine-video-1.5';\nexport const XAI_VIDEO_BASE = 'https://api.grok.com/v1';\n\nexport function liteVideoFetch(send: typeof fetch): typeof fetch {\n  return (async (input: RequestInfo | URL, init?: RequestInit) => {\n    const request = new Request(input, init);\n    const url = new URL(request.url);\n    if (url.protocol !== 'https:' ||\n        !['api.x.ai', 'api.grok.com'].includes(url.hostname) ||\n        url.port || url.username || url.password) {\n      throw new Error('Lite video: unexpected provider URL');\n    }\n    if (request.method === 'GET' && /^\\/v1\\/videos\\/[^/]+$/.test(url.pathname)) {\n      return send(request, {redirect: 'error'});\n    }\n    if (request.method !== 'POST' || url.pathname !== '/v1/videos/generations') {\n      throw new Error('Lite video: unexpected endpoint');\n    }\n    const body = await request.json() as Record<string, unknown>;\n    if (!body || body.model !== SDK_VIDEO_MODEL) {\n      throw new Error('Lite video: unexpected SDK model. Request not sent.');\n    }\n    const headers = new Headers(request.headers);\n    headers.delete('content-length');\n    headers.set('content-type', 'application/json');\n    return send(new Request(request.url, {\n      method: 'POST',\n      headers,\n      body: JSON.stringify({...body, model: LITE_MODEL}),\n      signal: request.signal,\n      redirect: 'error'\n    }));\n  }) as typeof fetch;\n}\n";
const smokeText="import assert from 'node:assert/strict';\nimport {createGrokVideo} from '@tanstack/ai-grok';\nimport {generateVideo} from '@tanstack/ai';\nimport {LITE_MODEL, SDK_VIDEO_MODEL, XAI_VIDEO_BASE, liteVideoFetch} from './transport.ts';\nconst source='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=';\nlet calls=0;\nconst send=async (req:Request) => {\n  calls++;\n  assert.equal(req.method,'POST');\n  assert.equal(req.url,XAI_VIDEO_BASE+'/videos/generations');\n  const body=await req.json();\n  assert.equal(body.model,LITE_MODEL);\n  assert.equal(body.duration,5);\n  assert.equal(body.resolution,'720p');\n  assert.equal(body.aspect_ratio,'16:9');\n  assert.equal(body.image?.url,source);\n  return Response.json({request_id:'local-lite-test'});\n};\nconst directFetch=liteVideoFetch(send);\nconst adapter=createGrokVideo(SDK_VIDEO_MODEL,'xai-mock-only-no-real-key',{baseURL:XAI_VIDEO_BASE,fetch:directFetch});\nconst job=await generateVideo({\n  adapter, prompt:[{type:'text',content:'Local no-cost smoke test.'},{type:'image',source:{type:'url',value:source},metadata:{role:'start_frame'}}],\n  duration:5,size:'16:9_720p',threadId:'local-lite-test',timeout:5000,debug:false\n});\nassert.equal(job.jobId,'local-lite-test');\nassert.equal(calls,1);\nconsole.log('SDK_SMOKE_OK (one mocked request, no provider calls)');\n";
const helper='src/models/grok-lite-transport.ts';
const undo=process.argv[2]==='--undo';
const read=p=>readFileSync(p,'utf8');
const norm=s=>s.replaceAll('\r\n','\n');
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
process.chdir(join(homedir(),'OpenStory-Simple','app'));
check(execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).startsWith('d861478b8'),'Unexpected OpenStory revision');
check(read('src/models/grok-native.ts').includes("NATIVE_GROK_VIDEO_MODEL = 'grok-imagine-video-1.5-lite'"),'Lite v2 must already be installed');
if(existsSync(helper))check(lstatSync(helper).isFile()&&norm(read(helper))===helperText,'Existing Lite helper differs');
const plan=[];
for(const path of ['src/studio/server/studio-video-generation.ts','src/motion/server/motion-generation.ts']){
 const old=read(path);let s=norm(old);
 const declaration="import { createGrokVideo } from '@tanstack/ai-grok';";
 const imported=declaration+"\nimport { SDK_VIDEO_MODEL, XAI_VIDEO_BASE, liteVideoFetch } from '@/models/grok-lite-transport';";
 const before="  const env = getEnv();\n  return createGrokVideo(NATIVE_GROK_VIDEO_MODEL, apiKey, {\n    fetch: workersSafeFetch,\n    ...(env.XAI_BASE_URL && { baseURL: env.XAI_BASE_URL }),\n  });";
 const after="  return createGrokVideo(SDK_VIDEO_MODEL, apiKey, {\n    fetch: liteVideoFetch(workersSafeFetch),\n    baseURL: XAI_VIDEO_BASE,\n  });";
 if(undo){
    if(!s.includes(after)&&!s.includes(imported)&&s.includes(before))continue;
    check(s.split(after).length===2&&s.split(imported).length===2,'Unexpected patched '+path);
    s=s.replace(after,before).replace(imported,declaration);
 }else{
    if(s.includes(after)&&s.includes(imported))continue;
    check(s.split(before).length===2&&s.split(declaration).length===2&&!s.includes(imported),'Unexpected source '+path);
    s=s.replace(before,after).replace(declaration,imported);
 }
 plan.push([path,old,s.replaceAll('\n',old.includes('\r\n')?'\r\n':'\n')]);
}
if(!undo){
 // A temporary directory inside the app resolves the actual installed dependencies.
 const probe=mkdtempSync(join(process.cwd(),'.lite-smoke-'));
 try{
   writeFileSync(join(probe,'transport.ts'),helperText,{flag:'wx'});
   writeFileSync(join(probe,'probe.ts'),smokeText,{flag:'wx'});
   let stdout;
   try{
     stdout=execFileSync('bun',['run',join(probe,'probe.ts')],{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000});
   }catch(e){
     throw Error('SDK_SMOKE_FAILED. No changes. The installed adapter did not pass the mocked request test.');
   }
   check(stdout.includes('SDK_SMOKE_OK'),'No SDK smoke test confirmation');
   console.log('SDK_SMOKE_OK - no real video request made');
 }finally{
   rmSync(probe,{recursive:true,force:true});
 }
}
function replace(path,data){
 const temp=path+'.lite-compat-'+process.pid;
 writeFileSync(temp,data,{flag:'wx'});
 try{renameSync(temp,path)}finally{if(existsSync(temp))unlinkSync(temp)}
}
const madeHelper=!undo&&!existsSync(helper);
const done=[];
try{
 if(madeHelper)writeFileSync(helper,helperText,{flag:'wx'});
 for(const [path,old,next] of plan){
   check(read(path)===old,'Concurrent edit');
   replace(path,next);done.push([path,old]);
 }
 if(undo&&existsSync(helper))unlinkSync(helper);
}catch(e){
 for(const [path,old] of done.reverse())replace(path,old);
 if(madeHelper&&existsSync(helper))unlinkSync(helper);
 throw e;
}
console.log(undo?'LITE_COMPAT_UNDONE':'LITE_COMPAT_READY - real generation has not been run');
