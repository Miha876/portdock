# Build unsigned local packages. No keys, network publishing or GitHub releases.
param([string]$MakeNSIS = "$env:LOCALAPPDATA\tauri\NSIS-3.13\Bin\makensis.exe")
$ErrorActionPreference = 'Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    & "$PSScriptRoot\check.ps1"
    cargo build --manifest-path src-tauri/Cargo.toml --release --locked --features tauri/custom-protocol
    if ($LASTEXITCODE) { throw 'Application build failed' }
    $stage = Join-Path (Get-Location).Path ('src-tauri\target\package-' + [guid]::NewGuid().ToString())
    $portable = Join-Path $stage 'portable'
    [void][IO.Directory]::CreateDirectory($portable)
    [void][IO.Directory]::CreateDirectory("$stage\src-tauri\icons")
    Copy-Item src-tauri\icons\icon.ico "$stage\src-tauri\icons"
    Copy-Item LICENSE,scripts\beta.nsi $stage
    Copy-Item src-tauri\target\release\portdock.exe,cli\portdock.ps1,README.md,LICENSE,scripts\START-RU.txt $portable
    Copy-Item examples\duo "$portable\Duo" -Recurse
    'PortDock GPL-3.0-only. See package-lock.json and Cargo.lock for pinned dependencies.' | Set-Content "$portable\NOTICE.txt"
    foreach ($name in 'react','react-dom','scheduler','zustand','lucide-react','motion','motion-dom','motion-utils','framer-motion','tslib','uqr','tailwindcss') {
        if (Test-Path "node_modules\$name") {
            Add-Content "$portable\NOTICE.txt" $name
            Get-ChildItem "node_modules\$name\LICENSE*" -File | ForEach-Object {Get-Content $_ -Raw | Add-Content "$portable\NOTICE.txt"}
        }
    }
    Compress-Archive "$portable\*" "$stage\PortDock-1.0.0-beta.1-win64.zip"
    Write-Output $stage
    & $MakeNSIS /V3 "$stage\beta.nsi"
    if ($LASTEXITCODE) { throw 'Installer build failed' }
    Get-ChildItem $stage -File | Where-Object Extension -In '.zip','.exe' | Get-FileHash
} finally { Pop-Location }
