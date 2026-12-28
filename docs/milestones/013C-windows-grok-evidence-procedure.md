# What Eric does on the PC after the merge of 013C

One read-only report about the Grok question that already failed. **It asks Grok nothing and uses no launch.** Grok must
not be started in any way before this report has been reviewed, because a new start could change its log files.

Not repeated: Grok folder, unpacking, sign-ins, work root, native tests. Boardroom is not started and `npm ci` is not
needed. Your database and the record of used launches are not touched.

1. In the browser in which you are signed in to GitHub, open
   `https://github.com/ericmwr/boardroom/archive/<merge commit>.zip`. The download is called
   `boardroom-<merge commit>.zip`. Leave it in your Downloads folder.
2. Open a **new Windows PowerShell** window, normally (not as administrator). Fill in the first line with the 40
   characters of the merge commit, then paste the whole block at once:

```powershell
$commit = "<merge commit, 40 characters>"

& {
  $ErrorActionPreference = "Stop"; $ProgressPreference = "SilentlyContinue"
  $zip = "$env:USERPROFILE\Downloads\boardroom-$commit.zip"
  $folder = "$env:USERPROFILE\Boardroom-013C"
  try {
    if ($commit -cnotmatch '^[0-9a-f]{40}$') { throw "the merge commit is not filled in correctly" }
    if (-not (Test-Path -LiteralPath $zip -PathType Leaf)) { throw "the ZIP file is not in the Downloads folder" }
    if (Test-Path -LiteralPath $folder) { throw "the folder Boardroom-013C already exists" }
    Expand-Archive -LiteralPath $zip -DestinationPath $folder
    Set-Location -LiteralPath "$folder\boardroom-$commit"
  } catch { "STOP: $($_.Exception.Message). Nothing was read."; return }
  npm.cmd run --silent grok:evidence
}
```

3. The first line of the output must be `SOURCE 2ac6a3e49aeb4a7a` or it is another version: then say so. Send the **whole
   output**, from `SOURCE` to `RESULT`. It is made to be shared: it holds times, sizes, fixed words and names that
   Boardroom knows. Please still look over it; if anything in it looks private, do not send that line and say so.
4. Also useful, from [the usage page](https://grok.com/dashboard/usage): has any use of the weekly pool or any charge
   appeared since the question?

Then **stop**. Do not ask Grok a second question. That needs your separate authorization after the review.
