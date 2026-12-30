// Local V3 add-on. Run from a private OpenStory checkout with Node 20+.
// Only the operator can populate the two dedicated approval folders.
import {readFileSync,writeFileSync,renameSync,existsSync,mkdirSync,lstatSync,readdirSync,realpathSync,unlinkSync} from 'node:fs';
import {join,resolve,dirname,relative,isAbsolute} from 'node:path';
import {homedir} from 'node:os';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const hash=b=>createHash('sha256').update(b).digest('hex');
const read=p=>readFileSync(p,'utf8');
const target=resolve('src/cast/server/upload-rights.ts');
const root=resolve(homedir(),'OpenStory-Approved');
const git=resolve(execFileSync('git',['rev-parse','--git-path','fictional-sheets-review.json'],{encoding:'utf8'}).trim());
const state=git+'.folders-v4';
const config=join(dirname(target),'local-still-review.generated.ts');
const mode=process.argv[2];
function check(test,msg){if(!test)throw Error(msg)}
function atomic(file,data){
 const temp=file+'.'+process.pid+'.tmp';
 writeFileSync(temp,data,{flag:'wx',mode:0o600});
 renameSync(temp,file);
}
const header='// Private local review v4. Generated file. Do not publish.\n';
function snapshot(){
 const entries=new Map();
 for(const kind of ['Artwork','MyFace']){
  const folder=join(root,kind);
  mkdirSync(folder,{recursive:true});
  for(const dir of [root,folder])check(!lstatSync(dir).isSymbolicLink(),'No linked approval folders');
  const rel=relative(realpathSync(root),realpathSync(folder));
  check(!isAbsolute(rel)&&rel===kind,'Unexpected folder path');
  for(const f of readdirSync(folder,{withFileTypes:true})){
   if(!f.isFile()||f.name.startsWith('.')||!/[.](png|jpe?g|webp)$/i.test(f.name))continue;
   const path=join(folder,f.name),st=lstatSync(path);
   if(!st.isFile()||st.nlink!==1||st.size>16777216||st.size<12)continue;
   const data=readFileSync(path);
   if(data.length!==st.size)continue;
   if(!(data.subarray(0,8).toString('hex')==='89504e470d0a1a0a'||data.subarray(0,3).toString('hex')==='ffd8ff'||(data.toString('ascii',0,4)==='RIFF'&&data.toString('ascii',8,12)==='WEBP')))continue;
   entries.set(hash(data),kind);
  }
 }
 const next=header+'export const localStills = new Map<string, string>('+JSON.stringify([...entries].sort())+');\n';
 if(existsSync(config)){
  const prev=read(config);
  check(prev.startsWith(header),'Unknown generated file. Stopping.');
  if(prev===next)return;
 }
 atomic(config,next);
 console.log('Indexed',entries.size,'local stills. Upload those same originals.');
}
function patch(old){
 const eol=old.includes('\r\n')?'\r\n':'\n';
 let s=old.replaceAll('\r\n','\n');
 function edit(a,b,count=1){
  check(s.split(a).length===count+1,'Unsupported V3 layout. No source edits: '+a);
  s=s.replaceAll(a,()=>b);
 }
 check(s.includes('// Local review recovery v3'),'Install V3 first.');
 edit("import { readStorageObject } from '#storage';",`import { localStills } from './local-still-review.generated';
import { readStorageObject } from '#storage';`);
 edit('const LOCAL_FICTION:',`const OWNER_SELF: AttestationStatement = {
  version: 'local-owner-self-v1',
  label: 'Owner supplied own portrait',
  text: 'For private local use, the operator designates this exact image as their own likeness and authorizes its use for their film.',
  requiresBasis: true,
};
const OWNER_ART: AttestationStatement = {
  version: 'local-owner-art-v1',
  label: 'Original fictional artwork',
  text: 'The operator placed this file in the dedicated folder for authorized artwork with no identifiable real person.',
  requiresBasis: true,
};
function localStatement(hex: string) {
  const kind = localStills.get(hex);
  return kind === 'MyFace' ? OWNER_SELF : kind === 'Artwork' ? OWNER_ART : LOCAL_FICTION;
}
const LOCAL_FICTION:`);
 edit('return reviewedFiles.get(hex) === bytes.length ? hex : null;', 'return (localStills.has(hex) || reviewedFiles.get(hex) === bytes.length) ? hex : null;');
 edit('case LOCAL_FICTION.version:',`case OWNER_SELF.version:
      if (!import.meta.env.DEV || !isLocalStorageServing()) {
        throw new AttestationRequiredError('Local portrait only. Use the standard review.');
      }
      return { status: 'signed' };
    case OWNER_ART.version:
    case LOCAL_FICTION.version:`);
 edit('statement !== LOCAL_FICTION,','statement !== LOCAL_FICTION && statement !== OWNER_ART,');
 edit('row.statementVersion === LOCAL_FICTION.version','(row.statementVersion === LOCAL_FICTION.version || row.statementVersion === OWNER_ART.version)');
 edit("LOCAL_FICTION, 'sha256:' + digest","localStatement(digest), 'sha256:' + digest",2);
 edit("await record(opts.scopedDb, opts.url, localStatement(digest), 'sha256:' + digest, opts.request);\n    return { status: 'cleared' };",`await record(opts.scopedDb, opts.url, localStatement(digest), 'sha256:' + digest, opts.request);
    const written = await latestRow(opts.scopedDb, opts.url);
    if (!written) throw new ValidationError('Local review was not saved.');
    return rightsFromRow(written);`);
 return s.replaceAll('\n',eol);
}
function installed(){
 const saved=JSON.parse(read(state));
 check(saved.path===target&&saved.patched===hash(read(target))&&saved.meta===hash(read(git)),'Source or backup changed. No overwrite.');
 return saved;
}
if(mode==='--enable'){
 if(!existsSync(state)){
  const src=read(target),v3=JSON.parse(read(git));
  check(v3.path===target&&hash(src)===v3.patched,'V3 metadata mismatch. No changes.');
  check(!existsSync(config),'Generated path occupied. No changes.');
  const updated=patch(src);
  snapshot();
  writeFileSync(state,JSON.stringify({path:target,patched:hash(updated),original:src,meta:hash(read(git))}),{flag:'wx',mode:0o600});
  try{atomic(target,updated)}catch(e){unlinkSync(state);unlinkSync(config);throw e}
 }
 installed();snapshot();
 console.log('Enabled. Use --watch while OpenStory is running. Approved folders:',root);
}else if(mode==='--undo'){
 const saved=installed();
 check(hash(saved.original)===JSON.parse(read(git)).patched,'Backup mismatch.');
 atomic(target,saved.original);
 if(existsSync(config)&&read(config).startsWith(header))unlinkSync(config);
 unlinkSync(state);
 console.log('Restored V3 source. Local database records remain.');
}else if(mode==='--watch'||mode==='--sync'){
 installed();snapshot();
 if(mode==='--watch'){
  console.log('Monitoring',root,'(Ctrl+C to stop)');
  let previous='';
  function signature(){return JSON.stringify(['Artwork','MyFace'].map(k=>{
   const dir=join(root,k);
   check(!lstatSync(root).isSymbolicLink()&&!lstatSync(dir).isSymbolicLink(),'No linked folders');
   return readdirSync(dir).map(n=>{let s=lstatSync(join(dir,n));return [n,s.mtimeMs,s.size,s.ctimeMs]});
  }))}
  setInterval(()=>{try{const now=signature();if(now!==previous){installed();snapshot();previous=now}}catch(e){console.error(e.message);previous=''}},1500);
 }
}else throw Error('Run --enable, --watch, --sync or --undo. Use only on a private local V3 install.');
