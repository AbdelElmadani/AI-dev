# V4 • Automatic local reference folders

Use on a private, single-operator development checkout with V3 already installed. This is opt-in and applies to this checkout, not a particular sequence. Do not use on a shared machine, shared database or public server. No scheduled task, external service, generation or API key is needed.

**One-time setup.** Stop OpenStory. From its source root in Windows PowerShell run:

```powershell
$dir = Join-Path $env:LOCALAPPDATA 'OpenStoryReview'
New-Item -ItemType Directory -Force $dir | Out-Null
$script = Join-Path $dir 'folders.mjs'
Invoke-WebRequest 'https://raw.githubusercontent.com/AbdelElmadani/AI-dev/7dd3db08bb367603cab7b5c98c2d9c7e42fc73aa/openstory/folders.mjs' -OutFile $script
node $script --enable
if ($LASTEXITCODE -ne 0) { throw 'Check V3 installation before proceeding.' }
```

**Launcher integration.** Keep your current OpenStory working directory, development command, port and environment. Run the watcher once alongside that process, from the same checkout. For a PowerShell launcher wrap its existing blocking dev command in try/finally as below. Do not start a second server. If the launcher starts a detached server, tie watcher lifetime to that server instead. Avoid duplicate watchers.

```powershell
$script = Join-Path $env:LOCALAPPDATA 'OpenStoryReview\folders.mjs'
node $script --sync
if ($LASTEXITCODE -ne 0) { throw 'Review sync failed.' }
$watch = Start-Process node -ArgumentList @(('"' + $script + '"'), '--watch') -WorkingDirectory (Get-Location).Path -PassThru -WindowStyle Minimized
try {
    bun run dev  # use your existing blocking dev command here
} finally {
    if (!$watch.HasExited) { $watch.Kill() }
}
```

**Your choice of folder is your authorization.** Manually save only your authorized files directly into these two dedicated directories. Do not link, bulk import, sync downloads, or let other users write there.

- `%USERPROFILE%\OpenStory-Approved\Artwork` — your authorized fictional artwork and locations without identifiable real people.
- `%USERPROFILE%\OpenStory-Approved\MyFace` — your own likeness only. Placing an image here authorizes its use for your film. Registered as a real likeness under a separate local owner record. Never place third-party portraits here.

Wait for indexing (normally a few seconds), then upload the exact same file in the existing OpenStory page. PNG, JPEG and WebP, 16 MiB maximum per file. If the dev server does not pick up source changes, restart it once. No per-image picker. The watcher writes only a local fingerprint index to src/cast/server/local-still-review.generated.ts. Never commit this or patched sources. Changes can trigger Vite reloads. Outside files keep the existing flow, which may contact a provider. Existing ledger decisions take precedence. Removing a file updates the index but cannot revoke records already made.

**Rollback.** Stop both processes, undo the launcher integration and run `node "$env:LOCALAPPDATA\OpenStoryReview\folders.mjs" --undo` from the checkout. V3 is restored. Existing local-only V4 records may require fresh uploads after rollback. Never run the V3 installer while V4 is enabled.

Tested on a local fixture with simulated storage and ledger, including watcher additions and rollback. Windows startup and actual OpenStory uploads still require verification.

---

# Local OpenStory review for fictional stills

For a personal Windows development checkout with Git, PowerShell and Node 20+. This is an installer, not a copy of OpenStory. It edits src/cast/server/upload-rights.ts. It does not change API keys, credits or generation prices.

1. Save your original PNG, JPEG or WebP files (16 MiB maximum each). Stop the dev server. Open PowerShell in the OpenStory source checkout containing package.json and src. Review [the code](review.mjs) before running.
2. Download the pinned installer and select all approved sheets together.

```powershell
Invoke-WebRequest 'https://raw.githubusercontent.com/AbdelElmadani/AI-dev/a406419b6fb574ab399ef9105ce1e987b711ba08/openstory/review.mjs' -OutFile "$env:TEMP\openstory-review.mjs"
node "$env:TEMP\openstory-review.mjs" --check
if ($LASTEXITCODE -eq 0) { node "$env:TEMP\openstory-review.mjs" --pick }
```

3. Confirm only if you have rights to use all selected files and reviewed them as fictional artwork with no identifiable real person. Cancel leaves the checkout unchanged.
4. Restart OpenStory with your normal launcher. Use Characters → Upload Sheet with the exact same originals. Start a fresh upload for a previously failed file.

## Recovery v3

If an upload says “The check for a real person stopped”, use the commands above even if the image was previously selected. Select the exact original file once more. This upgrades an earlier installation in place, preserving its list. If --check reports only source anchors, this checkout has no existing patch. Verify the folder before installing. If it reports a mismatch, stop and review the local changes.

After restarting the development server, use Upload Reference for a location or Upload Sheet for a character. The status and retry paths now consult the stored file when there is no verdict. An exact match to a locally reviewed image writes a local record and verifies it can be read back before returning success. A prior decision always takes precedence. No new approval is inferred from a failed provider call. This does not repair the AI provider or give you generation credits.

## Limits

Only file lengths and SHA-256 fingerprints are added to your local source. Keep this patch local. No files are sent by the installer. Organization checks and previous ledger decisions take priority. Only matching bytes at local /r2/ URLs in development mode qualify. A separate local-fiction-v1 review record stores evidence of the match. Re-encoded images, external URLs, videos and other files follow standard checks and may incur provider charges. No portrait releases are signed. Do not use with a production or shared database.

## Add more images without uninstalling

If you used the original installer, first download the updated script above. Stop the dev server, run the same --pick command from the same checkout and select just the new fictional stills. Existing fingerprints remain. An identical file is a no-op. Restart the server and upload the same original bytes through Upload Reference or Upload Sheet. For an empty mountain scene use Locations → Mountain Summit → Upload Reference. The installer does not create a location or perform uploads. Never share the patched source or local backups.

If --check reports a source or backup mismatch, leave the local edits intact and inspect the difference before proceeding. Do not automatically undo. If a matching file still fails, check development mode, storage URLs and whether the uploaded file was recompressed.

## Undo

Stop the server. From the same directory run:

```powershell
node "$env:TEMP\openstory-review.mjs" --undo
```

Restart afterward. If the script is gone repeat the download line first. A backup under Git metadata restores the original source. Undo refuses to overwrite later edits. It leaves existing local records in the database. Unmodified OpenStory may require fresh uploads. To remove entries undo first, then select the complete set.

On other platforms use `node /path/to/review.mjs --reviewed-fictional file1.png file2.png` after review. Use --check for a no-write source compatibility check.

Tested fresh installation, V2 migration with new and duplicate files, rollback, and the upstream read and retry functions against simulated terminated runs with mocked database and storage. The Windows picker and full application still need live verification.
