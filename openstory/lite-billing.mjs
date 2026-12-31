// Local OpenStory Simple. Route Clips reservations to the actual BYOK provider.
// No database writes, no key reads, no external calls. Requires grok-lite v2.
import {readFileSync,writeFileSync,renameSync,existsSync,unlinkSync,lstatSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
const undo=process.argv[2]==='--undo';
process.chdir(join(homedir(),'OpenStory-Simple','app'));
const read=p=>readFileSync(p,'utf8');
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
check(execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).startsWith('d861478b8'),'Different OpenStory revision');
check(read('src/models/grok-native.ts').includes("NATIVE_GROK_VIDEO_MODEL = 'grok-imagine-video-1.5-lite'"),'Install Grok Lite v2 first');
const plan=[];
function edit(p,a,b){
 check(lstatSync(p).isFile(),'Unexpected file: '+p);
 const old=read(p),s=old.replaceAll('\r\n','\n');
 if(undo)[a,b]=[b,a];
 if(s.includes(b)&&!s.includes(a))return;
 check(s.split(a).length===2&&!s.includes(b),'Unexpected code: '+p);
 const next=s.replace(a,()=>b).replaceAll('\n',old.includes('\r\n')?'\r\n':'\n');
 plan.push([p,old,next]);
}
edit('src/billing/server/preflight.ts',
 "export type Provider = 'fal' | 'openrouter';",
 "export type Provider = 'fal' | 'openrouter' | 'xai';");
edit('src/studio/server/create-studio-asset.ts',
`  const reservationIds: Array<string | undefined> = [];
  try {
    for (let index = 0; index < input.count; index += 1) {
      reservationIds.push(
        await reserveRunCredits(scopedDb, perItemCost, {
          errorMessage: creditErrorMessage,`,
`  const directLite = input.activity === 'video' && input.videoModel === 'grok_imagine_video_1_5';
  if (directLite) {
    const key = await scopedDb.apiKeys.resolveOptionalKey('xai');
    if (key?.source !== 'organization') {
      throw new ValidationError('Add your team xAI key under Settings > API Keys for direct Lite billing.');
    }
  }
  const reservationIds: Array<string | undefined> = [];
  try {
    for (let index = 0; index < input.count; index += 1) {
      reservationIds.push(
        await reserveRunCredits(scopedDb, perItemCost, {
          providers: directLite ? ['xai'] : ['fal'],
          errorMessage: creditErrorMessage,`);
edit('src/studio/server/studio-video-generation.ts',
 "  if (isNativeGrokVideoModel(modelKey) && !xaiKey) throw new Error('Grok Lite requires an xAI key. No fal fallback.');",
 "  if (isNativeGrokVideoModel(modelKey) && xaiKey?.source !== 'organization') throw new Error('Grok Lite requires the team xAI key. No platform or fal fallback.');");
edit('src/studio/ui/studio-composer.tsx',
`          <ActionCost
            estimate={estimate}
            align="end"
            amountWidth={activity === 'video' ? 'double' : 'single'}
          />`,
`          {activity === 'video' && compatibleVideoModel === 'grok_imagine_video_1_5' ? (
            <span className="text-xs text-muted-foreground" title="Direct team xAI billing. Estimate only.">
              {effectiveMode === 'frames' && resolution === '720p' && startFrame && !endFrame
                ? 'xAI ~$' + ((0.01 + 0.03 * studioBillableSeconds(pricedDuration, compatibleVideoModel)) * count).toFixed(2)
                : 'xAI direct'}
            </span>
          ) : (
            <ActionCost estimate={estimate} align="end" amountWidth={activity === 'video' ? 'double' : 'single'} />
          )}`);
function replace(p,data){
 const t=p+'.billing-'+process.pid;
 writeFileSync(t,data,{flag:'wx'});
 try{renameSync(t,p)}finally{if(existsSync(t))unlinkSync(t)}
}
const done=[];
try{
 for(const [p,old,next] of plan){
   check(read(p)===old,'File changed during install');
   replace(p,next);done.push([p,old]);
 }
}catch(e){for(const [p,old] of done.reverse())replace(p,old);throw e}
console.log(undo?'Billing patch removed':'LITE_BILLING_READY - use Settings > API Keys > xAI');
