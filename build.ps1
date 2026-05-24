# Build script for Genome Aligner WASM project

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "Genome Aligner - Build Script" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

# Check if wasm-pack is installed
Write-Host "[1/3] Checking wasm-pack..." -ForegroundColor Yellow
try {
    wasm-pack --version | Out-Null
    Write-Host "✓ wasm-pack is installed" -ForegroundColor Green
} catch {
    Write-Host "✗ wasm-pack not found. Installing..." -ForegroundColor Red
    cargo install wasm-pack
}

# Build Rust WASM
Write-Host ""
Write-Host "[2/3] Building Rust WASM..." -ForegroundColor Yellow
Set-Location frontend
wasm-pack build --target web --out-dir www/pkg
if ($LASTEXITCODE -eq 0) {
    Write-Host "✓ WASM build successful" -ForegroundColor Green
} else {
    Write-Host "✗ WASM build failed" -ForegroundColor Red
    exit 1
}

# Go back to root
Set-Location ..

Write-Host ""
Write-Host "[3/3] Build complete!" -ForegroundColor Green
Write-Host ""
Write-Host "To start the backend server:" -ForegroundColor Cyan
Write-Host "  cd backend" -ForegroundColor Gray
Write-Host "  pip install -r requirements.txt" -ForegroundColor Gray
Write-Host "  python main.py" -ForegroundColor Gray
Write-Host ""
Write-Host "To start the frontend server:" -ForegroundColor Cyan
Write-Host "  cd frontend/www" -ForegroundColor Gray
Write-Host "  python -m http.server 8080" -ForegroundColor Gray
Write-Host ""
Write-Host "Then visit http://localhost:8080" -ForegroundColor Cyan
