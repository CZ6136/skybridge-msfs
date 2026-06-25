$ErrorActionPreference = "Stop"

$base = Split-Path -Parent $MyInvocation.MyCommand.Path

$files = @(
  "external\SimConnect\include\SimConnect.h",
  "external\SimConnect\lib\SimConnect.lib",
  "external\SimConnect\bin\SimConnect.dll"
)

$missing = @()

foreach ($file in $files) {
  $full = Join-Path $base $file
  if (Test-Path $full) {
    Write-Host "[OK] $file"
  } else {
    Write-Host "[MISSING] $file" -ForegroundColor Yellow
    $missing += $file
  }
}

if ($missing.Count -gt 0) {
  Write-Host ""
  Write-Host "请从 MSFS 2024 SDK 复制上述缺失文件到对应目录。" -ForegroundColor Yellow
  Write-Host "常见 SDK 目录可能类似："
  Write-Host "C:\MSFS 2024 SDK\SimConnect SDK\include\SimConnect.h"
  Write-Host "C:\MSFS 2024 SDK\SimConnect SDK\lib\SimConnect.lib"
  Write-Host "C:\MSFS 2024 SDK\SimConnect SDK\lib\SimConnect.dll 或 SDK redist/bin 目录"
  exit 1
}

Write-Host ""
Write-Host "SimConnect 文件齐全，可以构建。" -ForegroundColor Green
