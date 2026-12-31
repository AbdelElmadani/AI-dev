// Private local studio only. Run with Node from an existing OpenStory clone.
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {homedir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';

const rights='src/cast/server/upload-rights.ts';
const check='src/cast/server/upload-check.ts';
const hash=s=>createHash('sha256').update(s).digest('hex');
const read=p=>readFileSync(p,'utf8').replaceAll('\r\n','\n');
function edit(s,a,b){
  if(s.split(a).length!==2) throw Error('Unsupported OpenStory revision at '+a);
  return s.replace(a,()=>b);
}
export function patch(r,c){
  if(hash(r)!=='144f21654953a153ec2b130ce4eed1c1531878c6ef15ee805c52560ba1a2a79e')
    throw Error('Unsupported upload-rights.ts revision. Use original sources.');
  r=edit(r,'import { keyOwner }','import { isLocalStorageServing, keyOwner }');
  r=edit(r,'function rightsFromRow(',`// Simple Studio: an unclassified local still is not an AI verdict or signature.
// Treat it as potentially depicting a person for downstream model selection.
const LOCAL_STILL: AttestationStatement = {
  version: 'local-unclassified-v1',
  label: 'Private studio import',
  text: 'Local still imported without likeness analysis. No rights assertion made.',
  requiresBasis: false,
};
function localStudio() {
  return import.meta.env.DEV && isLocalStorageServing();
}
export function localStill(url: string) {
  return localStudio() && url.startsWith('/r2/') &&
    !mediaUrlHasTraversal(url) && !!r2KeyFromUrl(url) &&
    ['png','jpg','jpeg','webp'].includes(getExtensionFromUrl(url).toLowerCase());
}
function rightsFromRow(`);
  r=edit(r,'    case LIKENESS_CLEARED_V1.version:',`    case LOCAL_STILL.version:
      if (!localStudio()) throw new AttestationRequiredError('Private studio import only');
      return { status: 'cleared' };
    case LIKENESS_CLEARED_V1.version:`);
  r=edit(r,'  scopedDb: UploadRightsReader,\n  url: string\n): Promise<UploadRights | null> {\n  const row = await latestRow(scopedDb, url);\n  return row ? rightsFromRow(row) : null;',`  scopedDb: LikenessCheckDb,
  url: string
): Promise<UploadRights | null> {
  requireCheckable(url, scopedDb.organizationId);
  const row = await latestRow(scopedDb, url);
  if (row) return rightsFromRow(row);
  if (!localStill(url)) return null;
  await record(scopedDb, url, LOCAL_STILL, null, {});
  return { status: 'cleared' };`);
  r=edit(r,'  const existing = await latestRow(opts.scopedDb, opts.url);\n  if (existing) return rightsFromRow(existing);',`  const existing = await uploadRightsOnRecord(opts.scopedDb, opts.url);
  if (existing) return existing;`);
  r=edit(r,"depictsRealPerson: rights.status === 'signed'", "depictsRealPerson: row.statementVersion === LOCAL_STILL.version || rights.status === 'signed'");
  r=edit(r,'  switch (rightsFromRow(row).status) {',`  if (localStudio() && row.statementVersion === LOCAL_STILL.version) return 'real';
  switch (rightsFromRow(row).status) {`);
  c=edit(c,'  classifyUpload,','  classifyUpload,\n  localStill,');
  c=edit(c,'  await startUploadCheck({\n    userId: opts.userId,',`  if (opts.contentType.startsWith('image/') && localStill(getPublicUrl(opts.bucket, opts.path))) return;
  await startUploadCheck({
    userId: opts.userId,`);
  return [r,c];
}

function install(){
 const source=process.cwd();
 const root=join(homedir(),'OpenStory-Simple');
 const app=join(root,'app');
 const launch=join(root,'Start-Studio.cmd');
 if(!existsSync(rights)) throw Error('Run inside your OpenStory checkout.');
 if(existsSync(root)) throw Error('OpenStory-Simple already exists. No changes made.');
 const git=(...args)=>execFileSync('git',args,{encoding:'utf8',maxBuffer:2000000}).trimEnd();
 const original=p=>git('show','HEAD:'+p).replaceAll('\r\n','\n')+'\n';
 const [r,c]=patch(original(rights),original(check));
 if(!original('scripts/state-dir.ts').includes('OPENSTORY_DATA_DIR'))throw Error('Unsupported state layout');
 execFileSync('bun',['--version']);
 const commit=git('rev-parse','HEAD');
 mkdirSync(root);
 git('clone','--no-hardlinks','--no-checkout',source,app);
 process.chdir(app);
 git('checkout','--detach',commit);
 git('remote','remove','origin');
 if(read(rights).trimEnd()!==original(rights).trimEnd()||read(check).trimEnd()!==original(check).trimEnd())throw Error('Source mismatch');
 writeFileSync(rights,r);
 writeFileSync(check,c);
 const data=join(root,'data','.openstory');
 mkdirSync(data,{recursive:true});
 writeFileSync(join(data,'openstory.json'),JSON.stringify({v:1,createdAt:new Date().toISOString()}),{flag:'wx'});
 writeFileSync(launch,[
   '@echo off','setlocal','cd /d "%~dp0app" || exit /b 1',
   'set "OPENSTORY_DATA_DIR=%~dp0data"','set "PORT=3000"',
   'if not exist "%OPENSTORY_DATA_DIR%\\.openstory\\openstory.json" goto failed',
   'if not exist node_modules\\.bin\\vite.cmd (',
   '  bun install --frozen-lockfile || goto failed',')',
   'bun run dev','exit /b %errorlevel%',':failed','echo Studio setup failed.','pause','exit /b 1',''
 ].join('\r\n'),{flag:'wx'});
 console.log('Studio created:',launch);
}
if(resolve(process.argv[1])===fileURLToPath(import.meta.url))install();
