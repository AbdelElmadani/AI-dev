// Run from the same OpenStory checkout that serves the app. No network access.
import { readFileSync, existsSync, lstatSync, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join, resolve, dirname, basename, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
function fail(message) { console.error(message); process.exit(1); }
const [file,kind,option] = process.argv.slice(2);
if (!file || !['MyFace','Artwork'].includes(kind) || (option && option !== '--sync'))
  fail('Usage: node verify-reference.mjs FILE MyFace|Artwork [--sync]');
const target=resolve('src/cast/server/upload-rights.ts');
if(!existsSync(target)) fail('WRONG_ROOT: run from the active OpenStory source directory.');
const text = p => readFileSync(p,'utf8');
const git=resolve(execFileSync('git',['rev-parse','--git-path','fictional-sheets-review.json'],{encoding:'utf8'}).trim());
if(!existsSync(git+'.folders-v4')||!existsSync(git)) fail('NO_V4: no V4 installation record in this checkout. Check launcher directory.');
const state=JSON.parse(text(git+'.folders-v4'));
if(state.path!==target||state.patched!==digest(text(target))||state.meta!==digest(text(git))) fail('SOURCE_CHANGED: inspect source and backups. No files modified.');
const root=join(homedir(),'OpenStory-Approved'), folder=join(root,kind);
if(!existsSync(file)) fail('NO_FILE: selected local file does not exist.');
if(!existsSync(folder)||lstatSync(root).isSymbolicLink()||lstatSync(folder).isSymbolicLink()||
   dirname(realpathSync(file))!==realpathSync(folder)) fail('WRONG_FOLDER: choose an original directly in '+kind+'. No automatic copying or authorization.');
const st=lstatSync(file);
if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||st.size<12||st.size>16777216||basename(file).startsWith('.')||!/^\.(?:jpe?g|webp|png)$/i.test(extname(file))) fail('UNSUPPORTED_FILE: expected an unlinked PNG, JPEG or WebP up to 16 MiB.');
const id=digest(readFileSync(file));
const index=join(dirname(target),'local-still-review.generated.ts');
function match(){
 if(!existsSync(index)) return null;
 const data=text(index).match(/new Map<string, string>\((\[.*\])\);/);
 if(!data)fail('UNEXPECTED_INDEX: inspect the generated module.');
 return new Map(JSON.parse(data[1])).get(id);
}
const before=match();
if(option==='--sync'){
 const helper=join(dirname(fileURLToPath(import.meta.url)),'folders.mjs');
 if(!existsSync(helper)) fail('NO_HELPER: keep the installed V4 folders.mjs next to this script.');
 execFileSync(process.execPath,[helper,'--sync'],{stdio:'inherit'});
}
const actual=match();
if(!actual)fail('UNINDEXED: exact bytes absent. Check --sync, image format and watcher.');
if(actual!==kind)fail('CATEGORY_CONFLICT: identical bytes indexed as '+actual+'. Check for duplicates in both folders.');
if(digest(readFileSync(file))!==id)fail('FILE_CHANGED: wait for the download to finish.');
console.log((before===actual?'INDEX_OK':'INDEX_REFRESHED')+' '+kind+' ('+st.size+' bytes). Disk only. Verify the live server after restart.');
