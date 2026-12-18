$ErrorActionPreference = 'Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    npm ci
    if ($LASTEXITCODE) { throw 'npm ci failed' }
    npm run build
    if ($LASTEXITCODE) { throw 'Frontend build failed' }
    cargo test --locked --manifest-path src-tauri/Cargo.toml --lib
    if ($LASTEXITCODE) { throw 'Rust tests failed' }
} finally { Pop-Location }
