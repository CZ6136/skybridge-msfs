$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $ProjectRoot

$SimConnectRoot = Join-Path $ProjectRoot "external\SimConnect"
$SimConnectHeader = Join-Path $SimConnectRoot "include\SimConnect.h"
$SimConnectLib = Join-Path $SimConnectRoot "lib\SimConnect.lib"
$SimConnectDll = Join-Path $SimConnectRoot "bin\SimConnect.dll"

Write-Host "Project root: $ProjectRoot" -ForegroundColor DarkGray
Write-Host "Checking SimConnect files..." -ForegroundColor Cyan
Write-Host "Header: $SimConnectHeader" -ForegroundColor DarkGray
Write-Host "Lib:    $SimConnectLib" -ForegroundColor DarkGray
Write-Host "Dll:    $SimConnectDll" -ForegroundColor DarkGray

if (!(Test-Path $SimConnectHeader)) { throw "Missing $SimConnectHeader" }
if (!(Test-Path $SimConnectLib)) { throw "Missing $SimConnectLib" }
if (!(Test-Path $SimConnectDll)) { Write-Warning "Missing $SimConnectDll. Build may succeed, run may fail." }

Write-Host "Cleaning CMake cache..." -ForegroundColor Cyan
Remove-Item -Recurse -Force (Join-Path $ProjectRoot "build") -ErrorAction SilentlyContinue

Write-Host "Configuring CMake..." -ForegroundColor Cyan
cmake -S . -B build -G "Visual Studio 17 2022" -A x64
if ($LASTEXITCODE -ne 0) { throw "CMake configure failed with exit code $LASTEXITCODE" }

Write-Host "Building Debug..." -ForegroundColor Cyan
cmake --build build --config Debug
if ($LASTEXITCODE -ne 0) { throw "CMake build failed with exit code $LASTEXITCODE" }

Write-Host "Done." -ForegroundColor Green
