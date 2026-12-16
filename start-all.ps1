param(
    [switch]$WithMobile
)

$Root = $PSScriptRoot
Write-Host "=== Khoi dong He thong Quan ly Nha tro (Boarding House Management System) ===" -ForegroundColor Cyan

# 1. AI Microservice (FastAPI - Port 8000)
$AiDir = Join-Path $Root "ai-service"
$UvicornExe = Join-Path $AiDir ".venv\Scripts\uvicorn.exe"
if (Test-Path $UvicornExe) {
    $AiCmd = "Set-Location '$AiDir'; & '$UvicornExe' app:app --host 0.0.0.0 --port 8000"
} else {
    $AiCmd = "Set-Location '$AiDir'; python -m uvicorn app:app --host 0.0.0.0 --port 8000"
}
Start-Process powershell -ArgumentList "-NoExit", "-Command", "`$Host.UI.RawUI.WindowTitle='[1] AI Service (:8000)'; $AiCmd"

# 2. Backend REST API (Express 5 - Port 5000)
$BackendDir = Join-Path $Root "backend"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "`$Host.UI.RawUI.WindowTitle='[2] Backend API (:5000)'; Set-Location '$BackendDir'; npm run dev"

# 3. Web Frontend (React + Vite - Port 5173)
$WebDir = Join-Path $Root "web"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "`$Host.UI.RawUI.WindowTitle='[3] Web Frontend (:5173)'; Set-Location '$WebDir'; npm run dev"

# 4. Mobile App (Expo - Optional with -WithMobile)
if ($WithMobile) {
    $MobileDir = Join-Path $Root "mobile"
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "`$Host.UI.RawUI.WindowTitle='[4] Mobile App (Expo)'; Set-Location '$MobileDir'; npx expo start"
}

Write-Host ""
Write-Host "Da mo cac cua so dich vu:" -ForegroundColor Green
Write-Host "  - AI Service : http://localhost:8000/health"
Write-Host "  - Backend API: http://localhost:5000"
Write-Host "  - Web App    : http://localhost:5173"
if ($WithMobile) {
    Write-Host "  - Mobile App : Expo Dev Server"
} else {
    Write-Host "  (Them co -WithMobile de mo kem Mobile Expo: .\start-all.ps1 -WithMobile)" -ForegroundColor Yellow
}
