$ErrorActionPreference = "Stop"

$Root = $PSScriptRoot
$ApiPath = Join-Path $Root "api"
$WebPath = Join-Path $Root "apps\web"
$SchemaPath = Join-Path $ApiPath "src\database\schema.sql"

Write-Host "`nStarting DocuMind AI..." -ForegroundColor Cyan

# Check required configuration
$RequiredFiles = @(
    (Join-Path $Root ".env"),
    (Join-Path $ApiPath ".env"),
    (Join-Path $WebPath ".env.local"),
    $SchemaPath
)

foreach ($File in $RequiredFiles) {
    if (!(Test-Path $File)) {
        throw "Required file not found: $File"
    }
}

# Check Docker
if (!(Get-Command docker -ErrorAction SilentlyContinue)) {
    throw "Docker is not installed or not available in PATH."
}

# Start PostgreSQL
Write-Host "`nStarting PostgreSQL..." -ForegroundColor Yellow
docker compose up -d db

if ($LASTEXITCODE -ne 0) {
    throw "Could not start PostgreSQL."
}

# Wait for PostgreSQL to become ready
Write-Host "Waiting for PostgreSQL..." -ForegroundColor Yellow

$Ready = $false

for ($i = 0; $i -lt 30; $i++) {
    docker compose exec -T db pg_isready -U documind -d documind *> $null

    if ($LASTEXITCODE -eq 0) {
        $Ready = $true
        break
    }

    Start-Sleep -Seconds 2
}

if (!$Ready) {
    throw "PostgreSQL did not become ready within 60 seconds."
}

# Apply the idempotent database schema
Write-Host "Checking database schema..." -ForegroundColor Yellow

Get-Content -Raw $SchemaPath | docker compose exec -T db psql -v ON_ERROR_STOP=1 -U documind -d documind

if ($LASTEXITCODE -ne 0) {
    throw "Database schema initialization failed."
}

# Start backend in a separate PowerShell window
Write-Host "`nStarting backend..." -ForegroundColor Yellow

Start-Process powershell.exe -ArgumentList @(
    "-NoExit",
    "-Command",
    "Set-Location -LiteralPath '$ApiPath'; npm run dev"
)

Start-Sleep -Seconds 3

# Start frontend in a separate PowerShell window
Write-Host "Starting frontend..." -ForegroundColor Yellow

Start-Process powershell.exe -ArgumentList @(
    "-NoExit",
    "-Command",
    "Set-Location -LiteralPath '$WebPath'; npm run dev"
)

Write-Host "`nDocuMind AI startup commands launched." -ForegroundColor Green
Write-Host "Frontend: http://localhost:3000"
Write-Host "Backend:  http://localhost:5000"
Write-Host "Database: localhost:55432"
Write-Host "`nKeep the backend and frontend terminal windows open." -ForegroundColor Cyan
