# Runs the Xamar Homes demo upgrade on the skypro demo database (same steps as the local rehearsal).
# Usage (from anywhere):  powershell -ExecutionPolicy Bypass -File C:\Users\Ahmed\Desktop\saas\property\server\scripts\run-xamar-upgrade.ps1 "<skypro connection string>"
param([Parameter(Mandatory = $true)][string]$Url)
$ErrorActionPreference = "Stop"
if ($Url -notmatch "/skypro(\?|$)") { throw "Refused: this is only for the skypro demo database" }
Set-Location "C:\Users\Ahmed\Desktop\saas\property\server"
$env:DATABASE_URL = $Url
$env:XAMAR_UPGRADE_CONFIRM = "yes"

Write-Host "== 1/5 schema (adds new collections and indexes only)"
npx prisma db push --skip-generate
if ($LASTEXITCODE -ne 0) { throw "prisma db push failed" }

Write-Host "== 2/5 Books Start Date -> 1 Oct 2026"
npx ts-node -r tsconfig-paths/register scripts/upgrade-xamar-demo.ts start
if ($LASTEXITCODE -ne 0) { throw "phase start failed" }

Write-Host "== 3/5 migrations"
foreach ($s in "books", "stock-batches", "shop-stock-batches") {
  npm run -s "db:migrate:$s"
  if ($LASTEXITCODE -ne 0) { throw "migration $s failed" }
}

Write-Host "== 4/5 upgrade (stock, opening balances, October activity)"
npx ts-node -r tsconfig-paths/register scripts/upgrade-xamar-demo.ts upgrade
if ($LASTEXITCODE -ne 0) { throw "phase upgrade failed" }

Write-Host "== 5/5 done. Look for: Balance Sheet balanced=true and Health check: 11/11 ok"
