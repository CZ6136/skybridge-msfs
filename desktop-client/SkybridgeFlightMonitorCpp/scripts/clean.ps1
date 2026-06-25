$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $ProjectRoot

if (Test-Path ".\build") {
  Remove-Item ".\build" -Recurse -Force
}
Write-Host "Cleaned build directory." -ForegroundColor Green
