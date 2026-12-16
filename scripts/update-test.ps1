# Proves the updater on a clean Windows runner, without touching his shop PC.
#
# Part A: install the published 1.0.0 and record exactly what it does. Its two known defects are
#         reported as KNOWN, not as failures, so a red run always means a real regression.
#         It is the build that
#         could not open the shop, so this documents, on a real machine, that it never reaches
#         the updater. Nothing depends on it: it is the "why the manual installer was the only
#         route onto 1.0.1" evidence.
# Part B: install the published 1.0.2 - the version the owner will actually install - point it at
#         a local feed carrying a locally built 1.0.3 (never published), let it download the
#         update, close the app normally so the installer runs on quit, and read the version back.
#         That is the question that matters: can the build he is given update itself?
#
# Two rules this script learned the hard way:
#   - A version is only installed over a machine where the previous one is fully stopped. A live
#     copy holds the data folder, and the next version then dies on a locked, half-written
#     database instead of on anything to do with updates.
#   - Each part starts from an empty app-data folder, so what is tested is the update, not the
#     leftovers of the part before it.
$ErrorActionPreference = "Continue"
$fail = New-Object System.Collections.Generic.List[string]
function Pass($m) { Write-Host "PASS: $m" }
function Fail($m) { Write-Host "FAIL: $m"; $script:fail.Add($m) }
function Known($m) { Write-Host "KNOWN: $m" }
function Check($c, $ok, $bad) { if ($c) { Pass $ok } else { Fail $bad } }
function CheckKnown($c, $ok, $bad) { if ($c) { Pass $ok } else { Known $bad } }

function Get-AppProcesses {
  @(Get-Process -ErrorAction SilentlyContinue | Where-Object {
      $_.ProcessName -like "BARTIKA*" -or $_.ProcessName -eq "postgrest" -or
      ($_.ProcessName -eq "electron" )
    })
}

# Close the window first, the way a person does, then wait for every child to be gone.
function Stop-App {
  Get-Process -Name "BARTIKA JEANS" -ErrorAction SilentlyContinue | ForEach-Object { try { $_.CloseMainWindow() | Out-Null } catch { } }
  Start-Sleep -Seconds 5
  for ($i = 0; $i -lt 20; $i++) {
    if ((Get-AppProcesses).Count -eq 0) { return }
    Get-AppProcesses | ForEach-Object { try { $_.Kill() } catch { } }
    Start-Sleep -Seconds 2
  }
  Write-Host "note: processes still alive after Stop-App: $((Get-AppProcesses | ForEach-Object { $_.ProcessName }) -join ', ')"
}

function Wait-NoApp($seconds) {
  $deadline = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $deadline) {
    if ((Get-AppProcesses).Count -eq 0) { return $true }
    Start-Sleep -Seconds 2
  }
  return ((Get-AppProcesses).Count -eq 0)
}

# Every part starts from nothing, so an inherited half-written database can never be mistaken
# for an update failure. This is a throwaway runner: no shop data lives here.
function Reset-AppData {
  Stop-App | Out-Null
  foreach ($p in @((Join-Path $env:APPDATA "BARTIKA JEANS"), (Join-Path $env:APPDATA "shop-device"))) {
    if (Test-Path $p) { Remove-Item -Path $p -Recurse -Force -ErrorAction SilentlyContinue }
  }
  Start-Sleep -Seconds 2
}

function Find-AppExe {
  foreach ($candidate in @("D:\BARTIKA JEANS\BARTIKA JEANS.exe", (Join-Path $env:LOCALAPPDATA "Programs\BARTIKA JEANS\BARTIKA JEANS.exe"))) {
    if (Test-Path $candidate) { return Get-Item $candidate }
  }
  foreach ($root in @("D:\BARTIKA JEANS", (Join-Path $env:LOCALAPPDATA "Programs"))) {
    if (Test-Path $root) {
      $found = Get-ChildItem -Path $root -Recurse -Filter "BARTIKA JEANS.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
      if ($found) { return $found }
    }
  }
  return $null
}
function Version-OnDisk($exe) {
  $v = Join-Path $exe.DirectoryName "resources\version.txt"
  if (Test-Path $v) { return (Get-Content $v -Raw).Trim() }
  return "unknown"
}
function Newest-Log { Get-ChildItem -Path $env:APPDATA -Recurse -Filter "startup.log" -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1 }
function Log-Text { $l = Newest-Log; if ($l) { return (Get-Content $l.FullName -Raw) } return "" }
function Wait-Http($url, $seconds) {
  $deadline = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $deadline) {
    try { $r = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 5; if ($r.StatusCode -eq 200) { return $r } } catch { }
    Start-Sleep -Seconds 3
  }
  return $null
}
function Uninstall-App($exe) {
  $u = Get-ChildItem -Path $exe.DirectoryName -Filter "Uninstall*.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($u) { Start-Process -FilePath $u.FullName -ArgumentList "/S" -Wait | Out-Null; Start-Sleep -Seconds 5 }
}
function Install-Exe($path) { (Start-Process -FilePath $path -ArgumentList "/S" -Wait -PassThru).ExitCode }

$root = (Get-Location).Path
$old = Join-Path $root "installers\BARTIKA-JEANS-1.0.0-Windows-Setup.exe"
$current = Join-Path $root "installers\BARTIKA-JEANS-1.0.2-Windows-Setup.exe"
$targetVersion = "1.0.3"
$feed = "http://127.0.0.1:8080/"
foreach ($f in @($old, $current)) { if (-not (Test-Path $f)) { Fail "missing installer $f"; Write-Host "RESULT: FAIL"; exit 1 } }

# ---------------------------------------------------------------- Part A: what 1.0.0 does
Reset-AppData
$exe0 = Find-AppExe
if ($exe0) { Uninstall-App $exe0 }
Check ((Install-Exe $old) -eq 0) "1.0.0 installed silently (exit 0)" "1.0.0 install did not exit 0"
Start-Sleep -Seconds 3
$exe = Find-AppExe
if (-not $exe) { Fail "1.0.0 did not install"; Write-Host "RESULT: FAIL"; exit 1 }
Pass "1.0.0 on disk reports version $(Version-OnDisk $exe)"
Start-Process -FilePath $exe.FullName -Environment @{ BARTIKA_UPDATE_URL = $feed } | Out-Null
Start-Sleep -Seconds 60
$text = Log-Text
Check ($text -match "app ready, version 1\.0\.0") "1.0.0 startup.log: app ready, version 1.0.0" "1.0.0 startup.log has no 'app ready, version 1.0.0' line"
CheckKnown ($text -match "update available|update: up to date|update error|update check failed") "1.0.0 reached the updater (a line about the feed is in its log)" "1.0.0 never reached the updater: its log has no update line, so it cannot install a newer version by itself (known 1.0.0 defect, fixed from 1.0.1)"
if (Wait-Http "http://127.0.0.1:3100/login" 30) { Pass "1.0.0 bundled site answered 200" } else { Known "1.0.0 bundled site did not answer (known 1.0.0 defect, fixed in 1.0.1)" }
Check ((Version-OnDisk $exe) -eq "1.0.0") "1.0.0 still on disk as 1.0.0 (no update happened)" "version on disk changed unexpectedly to $(Version-OnDisk $exe)"
Stop-App
if (-not (Wait-NoApp 60)) { Fail "1.0.0 processes were still running after the stop" }
Uninstall-App $exe

# ---------------------------------------------------------------- Part B: 1.0.2 -> 1.0.3 over the feed
Reset-AppData
Check ((Install-Exe $current) -eq 0) "1.0.2 installed silently (exit 0)" "1.0.2 install did not exit 0"
Start-Sleep -Seconds 3
$exe = Find-AppExe
if (-not $exe) { Fail "1.0.2 did not install"; Write-Host "RESULT: FAIL"; exit 1 }
Check ((Version-OnDisk $exe) -eq "1.0.2") "1.0.2 on disk reports version $(Version-OnDisk $exe)" "1.0.2 on disk reports $(Version-OnDisk $exe)"

Start-Process -FilePath $exe.FullName -Environment @{ BARTIKA_UPDATE_URL = $feed } | Out-Null
Check ($null -ne (Wait-Http "http://127.0.0.1:3100/login" 300)) "1.0.2 bundled site answered 200 on a clean machine" "1.0.2 bundled site never answered"

$deadline = (Get-Date).AddSeconds(300)
$logText = ""
while ((Get-Date) -lt $deadline) {
  $logText = Log-Text
  if ($logText -match "update available: $([regex]::Escape($targetVersion))") { break }
  if ($logText -match "update error|update check failed") { break }
  Start-Sleep -Seconds 5
}
Check ($logText -match "update available: $([regex]::Escape($targetVersion))") "1.0.2 saw the feed and reported update available: $targetVersion" "1.0.2 never reported update available $targetVersion (log: $(if ($logText -match 'update error.*') { $Matches[0] } else { 'no update line' }))"

$deadline = (Get-Date).AddSeconds(300)
while ((Get-Date) -lt $deadline) {
  $logText = Log-Text
  if ($logText -match "update downloaded: $([regex]::Escape($targetVersion))") { break }
  if ($logText -match "update error") { break }
  Start-Sleep -Seconds 5
}
$downloaded = ($logText -match "update downloaded: $([regex]::Escape($targetVersion))")
Check $downloaded "1.0.2 downloaded the $targetVersion update" "1.0.2 never finished downloading the update"

# The app asks before restarting, and the default button is "later", so an update installed on
# quit is exactly the quiet path a shop owner gets: dismiss the question, close the window.
if ($downloaded) {
  try {
    Add-Type -AssemblyName System.Windows.Forms
    $wshell = New-Object -ComObject wscript.shell
    $wshell.AppActivate("تحديث جاهز") | Out-Null
    Start-Sleep -Seconds 2
    [System.Windows.Forms.SendKeys]::SendWait("{ENTER}")
    Start-Sleep -Seconds 3
  } catch { Write-Host "note: could not dismiss the update dialog by keyboard: $($_.Exception.Message)" }
  Get-Process -Name "BARTIKA JEANS" -ErrorAction SilentlyContinue | ForEach-Object { try { $_.CloseMainWindow() | Out-Null } catch { } }
  $quit = Wait-NoApp 180
  if (-not $quit) {
    Fail "the app never quit after the update was downloaded, so it could not install on quit"
    Get-AppProcesses | ForEach-Object { try { $_.Kill() } catch { } }
  } else {
    Pass "the app quit normally with the update waiting"
  }
  Start-Sleep -Seconds 25
  $exe = Find-AppExe
  $after = if ($exe) { Version-OnDisk $exe } else { "missing" }
  Check ($after -eq $targetVersion) "after the update the install reports version $after" "after the update the install reports $after, expected $targetVersion"
  if ($exe -and $after -eq $targetVersion) {
    Start-Process -FilePath $exe.FullName | Out-Null
    Check ($null -ne (Wait-Http "http://127.0.0.1:3100/login" 300)) "the updated app opened its site (200 on 127.0.0.1:3100)" "the updated app did not open its site"
    $t3 = Log-Text
    Check ($t3 -match "app ready, version $([regex]::Escape($targetVersion))") "$targetVersion startup.log: app ready, version $targetVersion" "$targetVersion startup.log does not say app ready, version $targetVersion"
    Check ($t3 -notmatch "FATAL") "$targetVersion startup.log: no fatal error" "$targetVersion startup.log reports a fatal error"
    Stop-App
  }
}

if ($fail.Count -gt 0) {
  Write-Host ""
  Write-Host "UPDATE TEST FAILED ($($fail.Count)):"
  foreach ($f in $fail) { Write-Host " - $f" }
  Write-Host "RESULT: FAIL"
  exit 1
}
Write-Host ""
Write-Host "RESULT: PASS - 1.0.2 takes a $targetVersion update over the feed and comes back as $targetVersion"
