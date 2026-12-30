# Local OpenStory review for fictional stills

For a personal Windows development checkout with Git, PowerShell and Node 20+. This is an installer, not a copy of OpenStory. It edits src/cast/server/upload-rights.ts. It does not change API keys, credits or generation prices.

1. Save your original PNG, JPEG or WebP files (16 MiB maximum each). Stop the dev server. Open PowerShell in the OpenStory source checkout containing package.json and src. Review [the code](review.mjs) before running.
2. Download the pinned installer and select all approved sheets together.

```powershell
Invoke-WebRequest 'https://raw.githubusercontent.com/AbdelElmadani/AI-dev/814df48d6caf830152b6ef1ae62712a8f75dd341/openstory/review.mjs' -OutFile "$env:TEMP\openstory-review.mjs"
node "$env:TEMP\openstory-review.mjs" --check
if ($LASTEXITCODE -eq 0) { node "$env:TEMP\openstory-review.mjs" --pick }
```

3. Confirm only if you have rights to use all selected files and reviewed them as fictional artwork with no identifiable real person. Cancel leaves the checkout unchanged.
4. Restart OpenStory with your normal launcher. Use Characters → Upload Sheet with the exact same originals. Start a fresh upload for a previously failed file.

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

Tested installation, restoration and ten isolated decisions using upstream source and mocked storage and provider calls. The Windows picker and full application still need live verification.
