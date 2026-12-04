# One-click setup script for inob (Windows PowerShell)
param([switch]$NoPause)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location $root

Write-Host "=== inob (Intelligent Objects) Setup ===" -ForegroundColor Cyan

# 1. Check Node.js >= 22.18
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
  Write-Host "[ERROR] Node.js is not installed. Please install Node.js >= 22.18 from https://nodejs.org/" -ForegroundColor Red
  exit 1
}
$verRaw = (& node -v).TrimStart("v")
$parts = $verRaw.Split(".")
$maj = [int]$parts[0]; $min = [int]$parts[1]
if ($maj -lt 22 -or ($maj -eq 22 -and $min -lt 18)) {
  Write-Host "[ERROR] Node.js $verRaw detected, but >= 22.18 is required." -ForegroundColor Red
  exit 1
}
Write-Host "[OK] Node.js v$verRaw" -ForegroundColor Green

# 2. Install workspace dependencies and build packages
Write-Host "`nInstalling workspace dependencies (npm install)..." -ForegroundColor Yellow
& npm install
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "`nBuilding core skeleton and helper tools (npm run build)..." -ForegroundColor Yellow
& npm run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "`nValidating object assets (npm run validate:all)..." -ForegroundColor Yellow
& npm run validate:all
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 3. Check optional local AI / GPU services
Write-Host "`nChecking optional local services:" -ForegroundColor Cyan
try {
  $null = Invoke-WebRequest -Uri "http://127.0.0.1:11434/api/tags" -UseBasicParsing -TimeoutSec 2
  Write-Host "  [OK] Ollama is running on http://127.0.0.1:11434" -ForegroundColor Green
} catch {
  Write-Host "  [INFO] Ollama not detected on 127.0.0.1:11434 (optional: run 'ollama pull qwen3:8b' for local AI; apps still work offline)." -ForegroundColor DarkYellow
}
try {
  $null = Invoke-WebRequest -Uri "http://127.0.0.1:9880" -UseBasicParsing -TimeoutSec 1
  Write-Host "  [OK] Local TTS server detected on 127.0.0.1:9880" -ForegroundColor Green
} catch {
  Write-Host "  [INFO] GPT-SoVITS not detected on 127.0.0.1:9880 (optional: apps automatically fall back to browser Web Speech)." -ForegroundColor DarkYellow
}

Write-Host "`n========================================" -ForegroundColor Green
Write-Host "Setup complete!" -ForegroundColor Green
Write-Host "Run either app locally from the repo root:" -ForegroundColor White
Write-Host "  Dr. Bonez:      npm run dev:bonez     (or: cd dr-bonez && npm run dev)" -ForegroundColor Cyan
Write-Host "  Slash It Out!:  npm run dev:slash     (or: cd slash-it-out && npm run dev)" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Green
