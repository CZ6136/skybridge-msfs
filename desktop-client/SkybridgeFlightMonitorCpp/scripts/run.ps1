$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $ProjectRoot

$Exe = Join-Path $ProjectRoot "build\Debug\SkybridgeFlightMonitorCpp.exe"
$Dll = Join-Path $ProjectRoot "external\SimConnect\bin\SimConnect.dll"
$TargetDll = Join-Path $ProjectRoot "build\Debug\SimConnect.dll"

if (!(Test-Path $Exe)) {
  throw "Executable not found: $Exe. Run .\scripts\build.ps1 first."
}

if (Test-Path $Dll) {
  Copy-Item $Dll $TargetDll -Force
}

& $Exe
