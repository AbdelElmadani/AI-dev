/** Run from a personal, local OpenStory checkout. No network calls. */
import {readFileSync, writeFileSync, statSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';

const target = 'src/cast/server/upload-rights.ts';
let [mode, ...files] = process.argv.slice(2);
if ((!mode || mode === '--pick') && process.platform === 'win32') {
  const picker = `
    Add-Type -AssemblyName System.Windows.Forms
    [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
    $p = New-Object System.Windows.Forms.OpenFileDialog
    $p.Title = 'Select only fictional artwork you own or can use, with no identifiable real person'
    $p.Multiselect = $true
    $p.Filter = 'Images|*.png;*.jpg;*.jpeg;*.webp'
    if ($p.ShowDialog() -ne 'OK') { exit 0 }
    $msg = 'I reviewed these ' + $p.FileNames.Count + ' files. They are fictional, depict no identifiable real person, and I have rights to use them. Add these files to local review?'
    if ([System.Windows.Forms.MessageBox]::Show($msg,'OpenStory local review','YesNo') -eq 'Yes') {
      $p.FileNames | ConvertTo-Json -Compress
    }
  `;
  const selected = execFileSync('powershell.exe',['-NoProfile','-STA','-Command',picker],{encoding:'utf8'}).trim();
  if (!selected) process.exit(0);
  files = [JSON.parse(selected)].flat();
  mode = '--reviewed-fictional';
}
const marker = '// Local fictional sheets v1';
const hash = data => createHash('sha256').update(data).digest('hex');
function stop(reason) { throw new Error(reason); }
if (!['--reviewed-fictional','--undo','--check'].includes(mode))
  stop('Run with --check, --reviewed-fictional image.png [more images], or --undo.');
const recoveryMarker = '// Local review recovery v3';
function addRecovery(source) {
  const before = `export async function uploadRightsOnRecord(
  scopedDb: UploadRightsReader,
  url: string
): Promise<UploadRights | null> {
  const row = await latestRow(scopedDb, url);
  return row ? rightsFromRow(row) : null;
}`;
  const after = `${recoveryMarker}
// The UI reads this before checking the workflow status. Recover an exact
// operator-reviewed local still even if the workflow ended without a verdict.
export async function uploadRightsOnRecord(
  scopedDb: LikenessCheckDb,
  url: string
): Promise<UploadRights | null> {
  requireCheckable(url, scopedDb.organizationId);
  const row = await latestRow(scopedDb, url);
  if (row) return rightsFromRow(row);
  const digest = await reviewedDigest(url);
  if (!digest) return null;
  const concurrent = await latestRow(scopedDb, url);
  if (concurrent) return rightsFromRow(concurrent);
  await record(scopedDb, url, LOCAL_FICTION, 'sha256:' + digest, {});
  const written = await latestRow(scopedDb, url);
  if (!written) throw new ValidationError('Local review was not saved. Check local database access.');
  return rightsFromRow(written);
}`;
  if (source.includes(after)) return source;
  if (source.split(before).length !== 2) stop('Unsupported upload-rights.ts. Nothing changed.');
  return source.replace(before,after);
}
const original = readFileSync(target,'utf8');
const eol = original.includes('\r\n') ? '\r\n' : '\n';
let src = original.replaceAll('\r\n','\n');
const backup = execFileSync('git',['rev-parse','--git-path','fictional-sheets-review.json'],{encoding:'utf8'}).trim();
if (mode === '--undo') {
  const saved = JSON.parse(readFileSync(backup,'utf8'));
  if (!src.includes(marker) || saved.path !== resolve(target) || hash(original)!==saved.patched)
    stop('Source changed since installation. Refusing to overwrite edits.');
  writeFileSync(target,saved.original);
  console.log('Original source restored. Restart OpenStory. Existing ledger entries remain.');
  process.exit(0);
}

const reviewed = new Map();
for (const file of files) {
  const stat = statSync(file);
  if (!stat.isFile() || stat.size > 16*1024*1024) stop('Expected a regular image up to 16 MiB.');
  const b = readFileSync(file);
  if (!(b.subarray(0,8).toString('hex')==='89504e470d0a1a0a' ||
    b.subarray(0,3).toString('hex')==='ffd8ff' ||
    (b.toString('ascii',0,4)==='RIFF' && b.toString('ascii',8,12)==='WEBP')))
    stop('Expected PNG, JPEG or WebP.');
  reviewed.set(hash(b),b.length);
}
if (mode==='--reviewed-fictional' && !reviewed.size) stop('Specify the exact reviewed files.');
if (src.includes(marker)) {
  const metadata = readFileSync(backup,'utf8');
  const saved = JSON.parse(metadata);
  if (saved.path !== resolve(target) || hash(original) !== saved.patched ||
      typeof saved.original !== 'string' || saved.original.includes(marker))
    stop('Source or backup mismatch. No changes made.');
  const matches = [...original.matchAll(/^const reviewedFiles = new Map<string, number>\((\[.*\])\);/gm)];
  if (matches.length !== 1) stop('Unrecognized review list. No changes made.');
  const list = matches[0][1];
  const all = new Map(JSON.parse(list));
  for (const [id,size] of all)
    if (!/^[a-f0-9]{64}$/.test(id) || !Number.isSafeInteger(size) || size<1 || size>16*1024*1024)
      stop('Unexpected review entry.');
  const migrated = addRecovery(src).replaceAll("\n",eol);
  if (mode === '--check') {
    console.log(migrated === original ? 'Recovery v3 installed.' : 'Upgrade ready. Run --pick.', 'Reviewed files:',all.size);
    process.exit(0);
  }
  const initial = all.size;
  for (const [id,size] of reviewed) all.set(id,size);
  if (all.size===initial && migrated===original) {
    console.log('These files are already on the review list. No changes.');
    process.exit(0);
  }
  const updated = migrated.replace(matches[0][0],matches[0][0].replace(list,JSON.stringify([...all])));
  if (original !== readFileSync(target,'utf8') || metadata !== readFileSync(backup,'utf8'))
    stop('Another process changed the files. No changes made.');
  writeFileSync(backup+'.previous',metadata,{mode:0o600});
  writeFileSync(backup+'.previous-source',original,{mode:0o600});
  try {
    writeFileSync(target,updated);
    writeFileSync(backup,JSON.stringify({...saved,patched:hash(updated)}));
  } catch(err) {
    writeFileSync(target,original);
    writeFileSync(backup,metadata);
    throw err;
  }
  console.log('Recovery v3 installed. Added',all.size-initial,'file(s). Total:',all.size,'Restart the dev server and upload the same files.');
  process.exit(0);
}
function replaceOnce(before, after) {
  if (src.split(before).length !== 2) stop('Unsupported OpenStory version. No changes made: '+before);
  src=src.replace(before,()=>after);
}
replaceOnce("import { keyOwner } from '@/platform/server/storage/buckets';",
  "import { readStorageObject } from '#storage';\nimport { isLocalStorageServing, keyOwner } from '@/platform/server/storage/buckets';");
const declaration = 'function rightsFromRow(row: UploadAttestation): UploadRights {';
replaceOnce(declaration, `${marker}
const LOCAL_FICTION: AttestationStatement = {
  version: 'local-fiction-v1',
  label: 'Locally reviewed fictional artwork',
  text: 'The local operator reviewed this exact file as fictional artwork with no identifiable real person. Matched by SHA-256.',
  requiresBasis: true,
};
const reviewedFiles = new Map<string, number>(${JSON.stringify([...reviewed])});

async function reviewedDigest(url: string): Promise<string | null> {
  if (!import.meta.env.DEV || !isLocalStorageServing() || !url.startsWith('/r2/')) return null;
  const key = r2KeyFromUrl(url);
  if (!key || !['png', 'jpeg', 'jpg', 'webp'].includes(getExtensionFromUrl(url).toLowerCase())) return null;
  const object = await readStorageObject(key);
  if (!object) throw new ValidationError('Local review could not read the uploaded file.');
  const bytes = object.bytes;
  if (bytes.length > 16 * 1024 * 1024) return null;
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
  const hex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  return reviewedFiles.get(hex) === bytes.length ? hex : null;
}

${declaration}`);
replaceOnce('    case LIKENESS_CLEARED_V1.version:',`    case LOCAL_FICTION.version:
      if (!import.meta.env.DEV || !isLocalStorageServing()) {
        throw new AttestationRequiredError('Local review only. Re-upload for standard checks.');
      }
      return { status: 'cleared' };
    case LIKENESS_CLEARED_V1.version:`);
replaceOnce('statement !== LIKENESS_CLEARED_V1,','statement !== LIKENESS_CLEARED_V1 && statement !== LOCAL_FICTION,');
replaceOnce('row.statementVersion !== LIKENESS_CLEARED_V1.version',`row.statementVersion !== LIKENESS_CLEARED_V1.version &&
      !(import.meta.env.DEV && isLocalStorageServing() && row.statementVersion === LOCAL_FICTION.version)`);
replaceOnce('  const analysis = await analyzeUpload(opts);',`  const digest = await reviewedDigest(opts.url);
  if (digest) {
    const concurrent = await latestRow(opts.scopedDb, opts.url);
    if (concurrent) return rightsFromRow(concurrent);
    await record(opts.scopedDb, opts.url, LOCAL_FICTION, 'sha256:' + digest, opts.request);
    return { status: 'cleared' };
  }
  const analysis = await analyzeUpload(opts);`);
if (!src.includes(`  requireCheckable(opts.url, opts.scopedDb.organizationId);
  const existing = await latestRow(opts.scopedDb, opts.url);
  if (existing) return rightsFromRow(existing);
  const digest = await reviewedDigest(opts.url);`)) stop('Unsupported guard layout.');
if (mode==='--check') {
  addRecovery(src);
  console.log('Source anchors match. No changes written.');
  process.exit(0);
}
const patched=addRecovery(src).replaceAll('\n',eol);
writeFileSync(backup,JSON.stringify({path:resolve(target),original,patched:hash(patched)}),{mode:0o600});
writeFileSync(target,patched);
console.log('Installed local review for '+reviewed.size+' distinct files. Restart the dev server and upload the same files again.');
