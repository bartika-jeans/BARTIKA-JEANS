# Install test for the Windows build: install it silently, start it, take the network away,
# uninstall it, and install it again. Runs on the windows-latest runner that built it.
#
# Every check prints PASS or FAIL with the line that proves it, and the script exits non-zero
# when anything fails, so a build that does not install and run is never published.
$ErrorActionPreference = "Continue"
$fail = New-Object System.Collections.Generic.List[string]
function Pass($msg) { Write-Host "PASS: $msg" }
function Fail($msg) { Write-Host "FAIL: $msg"; $script:fail.Add($msg) }
function Check($cond, $ok, $bad) { if ($cond) { Pass $ok } else { Fail $bad } }

$root = (Get-Location).Path
$setup = Get-ChildItem -Path "device/electron/dist" -Filter "*Setup.exe" | Select-Object -First 1
if (-not $setup) { Fail "no Setup.exe in device/electron/dist"; Write-Host "RESULT: FAIL"; exit 1 }
Pass "installer is $($setup.Name) ($([math]::Round($setup.Length/1MB,1)) MB)"

function Find-AppExe {
  foreach ($candidate in @("D:\BARTIKA JEANS\BARTIKA JEANS.exe", (Join-Path $env:LOCALAPPDATA "Programs\BARTIKA JEANS\BARTIKA JEANS.exe"))) {
    if (Test-Path $candidate) { return Get-Item $candidate }
  }
  foreach ($root in @("D:\BARTIKA JEANS", (Join-Path $env:LOCALAPPDATA "Programs"))) {
    if (Test-Path $root) { $found = Get-ChildItem -Path $root -Recurse -Filter "BARTIKA JEANS.exe" -ErrorAction SilentlyContinue | Select-Object -First 1; if ($found) { return $found } }
  }
  return $null
}
function Stop-App {
  Get-Process -Name "BARTIKA JEANS" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Get-Process -Name "postgrest" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 3
}
function Wait-Http($url, $seconds) {
  $deadline = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $deadline) {
    try {
      $r = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 5
      if ($r.StatusCode -eq 200) { return $r }
    } catch { }
    Start-Sleep -Seconds 3
  }
  return $null
}
function Newest-Log {
  Get-ChildItem -Path $env:APPDATA -Recurse -Filter "startup.log" -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
}
function Find-CloudConfig {
  Get-ChildItem -Path $env:APPDATA -Recurse -Filter "cloud-sync.json" -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
}

# ---------------------------------------------------------------- 1. silent install
Stop-App
Get-Process -Name "Uninstall BARTIKA JEANS" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
$install = Start-Process -FilePath $setup.FullName -ArgumentList "/S" -Wait -PassThru
Check ($install.ExitCode -eq 0) "silent install exited 0" "silent install exited $($install.ExitCode)"
Start-Sleep -Seconds 3
$nsisLog = Join-Path $env:TEMP "bartika-nsis-install-path.log"
if (Test-Path $nsisLog) {
  Write-Host "NSIS PATH DIAGNOSTIC:"
  Get-Content $nsisLog | ForEach-Object { Write-Host "  $_" }
} else {
  Write-Host "NSIS PATH DIAGNOSTIC: customInit log was not created"
}
$exe = Find-AppExe
Check ($null -ne $exe) "install directory is $($exe.DirectoryName)" "no BARTIKA JEANS.exe in D: or the per-user fallback"
if (-not $exe) { Write-Host "RESULT: FAIL"; exit 1 }
$dProbe = Join-Path "D:\" ".bartika-write-test-$PID"
$dWritable = $false
try { New-Item -ItemType Directory -Path $dProbe -Force -ErrorAction Stop | Out-Null; Remove-Item -Path $dProbe -Force -ErrorAction Stop; $dWritable = $true } catch { }
if ($dWritable) {
  Check ($exe.DirectoryName -eq "D:\BARTIKA JEANS") "fresh install defaults to D:\BARTIKA JEANS" "fresh install did not use D:\BARTIKA JEANS (found $($exe.DirectoryName))"
} else {
  Check ($exe.DirectoryName -like "$env:LOCALAPPDATA\Programs*") "D: unavailable; per-user fallback selected" "installer did not fall back to the per-user path"
}
$uninstaller = Get-ChildItem -Path $exe.DirectoryName -Filter "Uninstall*.exe" | Select-Object -First 1
Check ($null -ne $uninstaller) "uninstaller is $($uninstaller.Name)" "no uninstaller in $($exe.DirectoryName)"
Check (Test-Path (Join-Path $exe.DirectoryName "resources\app.asar")) "resources\app.asar is installed" "resources\app.asar missing after install"

# ---------------------------------------------------------------- 2. first start
$p = Start-Process -FilePath $exe.FullName -PassThru
$login = Wait-Http "http://127.0.0.1:3100/login" 240
Check ($null -ne $login) "bundled site answered http://127.0.0.1:3100/login with 200" "bundled site never answered on 127.0.0.1:3100 within 240s"
$health = Wait-Http "http://127.0.0.1:3002/health" 60
Check ($null -ne $health) "device server answered http://127.0.0.1:3002/health with $($health.Content)" "device server never answered /health"
$title = ""
for ($i = 0; $i -lt 20; $i++) { $p.Refresh(); $title = $p.MainWindowTitle; if ($title) { break }; Start-Sleep -Seconds 3 }
Check ([bool]$title) "window opened with title ""$title""" "the app process is up but no window title appeared"
Check (-not $p.HasExited) "app still running after first start (pid $($p.Id))" "app exited during first start with code $($p.ExitCode)"
$log = Newest-Log
if ($log) {
  $text = Get-Content $log.FullName -Raw
  Check ($text -match "database up") "startup.log: database up" "startup.log has no 'database up' line"
  Check ($text -match "device server up") "startup.log: device server up" "startup.log has no 'device server up' line"
  Check ($text -match "cloud settings copied into the data folder") "startup.log: cloud settings copied into the data folder" "startup.log does not show the cloud settings being put in the data folder"
  Check ($text -notmatch "fatal|0x[0-9A-F]{8}") "startup.log: no fatal error line" "startup.log contains a fatal error: $((Select-String -Path $log.FullName -Pattern 'fatal|0x[0-9A-F]{8}' | Select-Object -First 1).Line)"
} else { Fail "no startup.log written under %APPDATA%" }
Stop-App

# ---------------------------------------------------------------- 3. no network
$cfgFile = Find-CloudConfig
Check ($null -ne $cfgFile) "device cloud settings live at $($cfgFile.FullName)" "no cloud-sync.json written under %APPDATA%"
if ($cfgFile) {
  $cfg = Get-Content $cfgFile.FullName -Raw | ConvertFrom-Json
  $savedUrl = $cfg.url
  $cfg.url = "http://127.0.0.1:9"   # nothing listens there: the cloud is unreachable, the machine is not
  $cfg | ConvertTo-Json | Set-Content $cfgFile.FullName -Encoding UTF8
  Pass "cloud address forced to an unreachable host ($($cfg.url)) to simulate no network"
  $p2 = Start-Process -FilePath $exe.FullName -PassThru
  $offline = Wait-Http "http://127.0.0.1:3100/login" 240
  Check ($null -ne $offline) "with the cloud unreachable the bundled site still answered 200" "with the cloud unreachable the bundled site never answered"
  $status = Wait-Http "http://127.0.0.1:3002/setup-status" 60
  Check ($null -ne $status) "with the cloud unreachable /setup-status answered $($status.Content)" "with the cloud unreachable /setup-status never answered"
  Check (-not $p2.HasExited) "app still running with no cloud reachable (pid $($p2.Id))" "app exited when the cloud was unreachable with code $($p2.ExitCode)"
  $log2 = Newest-Log
  if ($log2) {
    $t2 = Get-Content $log2.FullName -Raw
    Check ($t2 -match "sync enabled: http://127\.0\.0\.1:9") "startup.log: sync enabled against the unreachable address" "startup.log does not show sync picking up the unreachable address"
    Check ($t2 -notmatch "fatal") "startup.log: no fatal error while offline" "startup.log reports a fatal error while offline"
  }
  Stop-App
  $cfg = Get-Content $cfgFile.FullName -Raw | ConvertFrom-Json
  $cfg.url = $savedUrl
  $cfg | ConvertTo-Json | Set-Content $cfgFile.FullName -Encoding UTF8
}

# ---------------------------------------------------------------- 4. uninstall
$dataBefore = Test-Path (Join-Path $env:APPDATA "BARTIKA JEANS\shop-data")
if ($uninstaller) {
  $u = Start-Process -FilePath $uninstaller.FullName -ArgumentList "/S" -Wait -PassThru
  Check ($u.ExitCode -eq 0) "uninstaller exited 0" "uninstaller exited $($u.ExitCode)"
  Start-Sleep -Seconds 5
  Check (-not (Test-Path $exe.FullName)) "program files removed ($($exe.FullName) is gone)" "the app binary is still there after uninstall"
  Check (-not (Test-Path (Join-Path $exe.DirectoryName "resources\app.asar"))) "installed resources removed" "installed resources still on disk after uninstall"
  if ($dataBefore) {
    Check (Test-Path (Join-Path $env:APPDATA "BARTIKA JEANS\shop-data")) "shop data kept in %APPDATA%\BARTIKA JEANS\shop-data" "uninstall deleted the shop data folder"
  }
  # ---------------------------------------------------------------- 5. reinstall
  $again = Start-Process -FilePath $setup.FullName -ArgumentList "/S" -Wait -PassThru
  Check ($again.ExitCode -eq 0) "reinstall over a clean machine exited 0" "reinstall exited $($again.ExitCode)"
  Start-Sleep -Seconds 3
  $exe2 = Find-AppExe
  Check ($null -ne $exe2) "reinstall put the app back at $($exe2.DirectoryName)" "reinstall left no BARTIKA JEANS.exe"
} else { Fail "skipped uninstall/reinstall: no uninstaller was found" }

Stop-App
if ($fail.Count -gt 0) {
  Write-Host ""
  Write-Host "INSTALL TEST FAILED ($($fail.Count)):"
  foreach ($f in $fail) { Write-Host " - $f" }
  Write-Host "RESULT: FAIL"
  exit 1
}
Write-Host ""
Write-Host "RESULT: PASS - install, launch, offline, uninstall and reinstall succeeded; D: path or fallback verified"
