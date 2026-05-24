# Start frontend development server

Write-Host "Starting frontend server..." -ForegroundColor Cyan
Write-Host "Server will be available at http://localhost:8080" -ForegroundColor Yellow
Write-Host ""

Set-Location frontend/www

Write-Host "Starting Python HTTP server on port 8080..." -ForegroundColor Green
python -m http.server 8080
