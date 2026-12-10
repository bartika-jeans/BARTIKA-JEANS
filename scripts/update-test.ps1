# Proves the updater on a clean Windows runner, without touching his shop PC.
#
# Part A: install the published 1.0.0, start it, and record exactly what it does (it is the build
#         that could not open the shop, so this shows whether it can ever reach the updater).
# Part B: install the published 1.0.1, point it at a local feed that carries a freshly built
#         1.0.2, let it download and install on quit, then relaunch and read the version.
$ErrorActionPreference = "Continue"
$fail = New-Object System.Collections.Generic.List[string]
function Pass($m) { Write-Host "PASS: $m" }
function Fail($m) { Write-Host "FAIL: $m"; $script:fail.Add($m) }
function Check($c, $ok, $bad) { if ($c) { Pass $ok } else { Fail $bad } }
function Stop-App {
  Get-Process -Name "BARTIKA JEANS" -ErrorAction SilentlyContinue | ForEach-Object { try { $_.CloseMainWindow() | Out-Null } catch { } }
  Start-Sleep -Seconds 4
  Get-Process -Name "BARTIKA JEANS" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Get-Process -Name "postgrest" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 2
}
function Find-AppExe { Get-ChildItem -Path "$env:LOCALAPPDATA\Programs" -Recurse -Filter "BARTIKA JEANS.exe" -ErrorAction SilentlyContinue | Select-Object -First 1 }
function Version-OnDisk($exe) {
  $v = Join-Path $exe.DirectoryName "resources\version.txt"
  if (Test-Path $v) { return (Get-Content $v -Raw).Trim() }
  return "unknown"
}
function Newest-Log { Get-ChildItem -Path $env:APPDATA -Recurse -Filter "startup.log" -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1 }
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

$root = (Get-Location).Path
$old = Join-Path $root "installers\BARTIKA-JEANS-1.0.0-Windows-Setup.exe"
$current = Join-Path $root "installers\BARTIKA-JEANS-1.0.1-Windows-Setup.exe"
foreach ($f in @($old, $current)) { if (-not (Test-Path $f)) { Fail "missing installer $f"; Write-Host "RESULT: FAIL"; exit 1 } }

# ---------------------------------------------------------------- Part A: what 1.0.0 does
Stop-App
$exe0 = Find-AppExe
if ($exe0) { Uninstall-App $exe0 }
$i0 = Start-Process -FilePath $old -ArgumentList "/S" -Wait -PassThru
Check ($i0.ExitCode -eq 0) "1.0.0 installed silently (exit 0)" "1.0.0 install exited $($i0.ExitCode)"
Start-Sleep -Seconds 3
$exe = Find-AppExe
if (-not $exe) { Fail "1.0.0 did not install"; Write-Host "RESULT: FAIL"; exit 1 }
Pass "1.0.0 on disk reports version $(Version-OnDisk $exe)"
$p = Start-Process -FilePath $exe.FullName -PassThru
Start-Sleep -Seconds 90
$log = Newest-Log
$text = if ($log) { Get-Content $log.FullName -Raw } else { "" }
Check ($text -match "app ready, version 1\.0\.0") "1.0.0 startup.log: app ready, version 1.0.0" "1.0.0 startup.log has no 'app ready, version 1.0.0' line"
$reachedUpdater = ($text -match "update available|update: up to date|update error")
Check $reachedUpdater "1.0.0 reached the updater (a line about the feed is in its log)" "1.0.0 never reached the updater: its log has no update line, so it cannot install 1.0.1 by itself"
$siteA = Wait-Http "http://127.0.0.1:3100/login" 30
if ($siteA) { Pass "1.0.0 bundled site answered 200" } else { Fail "1.0.0 bundled site did not answer (this is the defect 1.0.1 fixes)" }
Check ((Version-OnDisk $exe) -eq "1.0.0") "1.0.0 still on disk as 1.0.0 (no update happened)" "version on disk changed unexpectedly to $(Version-OnDisk $exe)"
Stop-App
Uninstall-App $exe

# ---------------------------------------------------------------- Part B: 1.0.1 -> 1.0.2 over the feed
$i1 = Start-Process -FilePath $current -ArgumentList "/S" -Wait -PassThru
Check ($i1.ExitCode -eq 0) "1.0.1 installed silently (exit 0)" "1.0.1 install exited $($i1.ExitCode)"
Start-Sleep -Seconds 3
$exe = Find-AppExe
if (-not $exe) { Fail "1.0.1 did not install"; Write-Host "RESULT: FAIL"; exit 1 }
Check ((Version-OnDisk $exe) -eq "1.0.1") "1.0.1 on disk reports version $(Version-OnDisk $exe)" "1.0.1 on disk reports $(Version-OnDisk $exe)"
$env:BARTIKA_UPDATE_URL = "http://127.0.0.1:8080/"
$p2 = Start-Process -FilePath $exe.FullName -PassThru -Environment @{ BARTIKA_UPDATE_URL = "http://127.0.0.1:8080/" }
$ok = Wait-Http "http://127.0.0.1:3100/login" 240
Check ($null -ne $ok) "1.0.1 bundled site answered 200 before the update" "1.0.1 bundled site never answered"
$log = Newest-Log
$logText = if ($log) { Get-Content $log.FullName -Raw } else { "" }
Check ($logText -match "update available: 1\.0\.2") "1.0.1 saw the feed and reported update available: 1.0.2" "1.0.1 never reported update available 1.0.2"
$deadline = (Get-Date).AddSeconds(180)
while ((Get-Date) -lt $deadline) {
  $log = Newest-Log
  $logText = if ($log) { Get-Content $log.FullName -Raw } else { "" }
  if ($logText -match "update downloaded: 1\.0\.2") { break }
  Start-Sleep -Seconds 5
}
Check ($logText -match "update downloaded: 1\.0\.2") "1.0.1 downloaded the 1.0.2 update" "1.0.1 never finished downloading the update"
# A normal window close is what installs on quit; a force kill would skip it.
Get-Process -Name "BARTIKA JEANS" -ErrorAction SilentlyContinue | ForEach-Object { try { $_.CloseMainWindow() | Out-Null } catch { } }
Start-Sleep -Seconds 45
Get-Process -Name "BARTIKA JEANS" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 20
$exe = Find-AppExe
$after = if ($exe) { Version-OnDisk $exe } else { "missing" }
Check ($after -eq "1.0.2") "after the update the install reports version $after" "after the update the install reports $after, expected 1.0.2"
if ($exe -and $after -eq "1.0.2") {
  $p3 = Start-Process -FilePath $exe.FullName -PassThru
  $ok2 = Wait-Http "http://127.0.0.1:3100/login" 240
  Check ($null -ne $ok2) "the updated 1.0.2 app opened its site (200 on 127.0.0.1:3100)" "the updated 1.0.2 app did not open its site"
  $log3 = Newest-Log
  $t3 = if ($log3) { Get-Content $log3.FullName -Raw } else { "" }
  Check ($t3 -match "app ready, version 1\.0\.2") "1.0.2 startup.log: app ready, version 1.0.2" "1.0.2 startup.log does not say app ready, version 1.0.2"
  Check ($t3 -notmatch "fatal") "1.0.2 startup.log: no fatal error" "1.0.2 startup.log reports a fatal error"
  Stop-App
}

if ($fail.Count -gt 0) {
  Write-Host ""
  Write-Host "UPDATE TEST FAILED ($($fail.Count)):"
  foreach ($f in $fail) { Write-Host " - $f" }
  Write-Host "RESULT: FAIL"
  exit 1
}
Write-Host ""
Write-Host "RESULT: PASS - 1.0.1 takes an update over the feed and comes back as the new version"
