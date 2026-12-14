# Smoke test for the unpacked Windows build: the app starts, stays up, and
# the bundle contains the engine and the receiver plugin ZIP.
param([Parameter(Mandatory = $true)][string]$AppDir)
$ErrorActionPreference = 'Stop'

$exe = Join-Path $AppDir 'WPShip.exe'
if (-not (Test-Path $exe)) { throw "missing $exe" }
$zip = Join-Path $AppDir 'resources\wpship-receiver.zip'
if (-not (Test-Path $zip)) { throw "missing $zip" }

$asar = Join-Path $AppDir 'resources\app.asar'
if (Test-Path $asar) {
  $list = npx --yes @electron/asar@4.3.4 list $asar
  if (-not ($list | Select-String -Pattern 'engine' -SimpleMatch)) { throw 'engine not found inside app.asar' }
  Write-Host "app.asar: $($list.Count) entries, engine present"
}

$env:ELECTRON_ENABLE_LOGGING = '1'
$log = Join-Path $env:RUNNER_TEMP 'wpship-smoke.log'
$p = Start-Process -FilePath $exe -PassThru -RedirectStandardError $log -RedirectStandardOutput "$log.out"
Start-Sleep -Seconds 20
if ($p.HasExited) {
  Get-Content $log -ErrorAction SilentlyContinue | Select-Object -Last 50
  throw "WPShip exited early with code $($p.ExitCode)"
}
Write-Host 'WPShip is running after 20 s'
Get-Process -Name WPShip -ErrorAction SilentlyContinue | Stop-Process -Force
Get-Content $log -ErrorAction SilentlyContinue | Select-String -Pattern 'Error|Uncaught' | Select-Object -First 20
