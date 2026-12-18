# PortDock · 1.0.0-beta.1

Run your local web projects from one Windows desktop. Start an API and a frontend together, see what owns a port and compare service logs in one timeline.

[Stable downloads](https://github.com/Miha876/portdock/releases/latest) · [Website](https://miha876.github.io/portdock/) · [Telegram](https://t.me/PortDock) · [Security](SECURITY.md)

![PortDock project library with dark glass controls and three web project previews](site/assets/library.jpg)

## First launch

1. Close any running copy of PortDock, including the tray icon. The beta and stable builds use the same local configuration under `%APPDATA%/dev.portdock.app`. Back up config.json before testing.
2. Open **Import** and select [examples/duo](examples/duo). Review the two static services, then import. No dependency installation is needed for this example.
3. Start the stack and use the terminal button beside its controls for combined logs. Switch themes with the sun or moon at the top right.

Windows x64 and WebView2 are required. The beta branch is for testing. The stable download link points to the last published release.

## Daily workflow

| Task | Where |
| --- | --- |
| Discover projects | Import scans up to eight levels, 12,000 entries and 200 candidates. Hidden directories and common build folders are skipped. |
| Diagnose startup | Open the activity icon for PATH, project files, port conflict hints, recent errors and Git details. |
| Start dependent services | Use Stack, select projects, order them and configure checks. |
| Read logs | Filter by service, search, pause, show errors or export. The view renders the last 1,000 matches. Export includes all filtered lines still in memory. |
| Open a local domain | Start a managed project, then use diagnostics → .localhost. An IPv4 loopback proxy starts on port 80 or 17880. The app must accept that Host header. |
| Inspect ports | Radar lists listeners. External stops require a matching process identity and current port ownership. |
| Share a preview | Use the project menu for LAN QR, Cloudflare Quick Tunnel or localhost.run. Public tunnels require third-party clients and network access. |
| Use the keyboard | Ctrl+K opens commands, Ctrl+N adds a project, Ctrl+1/2/3 switch views. |

![Combined log view](site/assets/logs.jpg)

## Workspace configuration

Select a directory containing `portdock.json` through Import. Paths are relative to that directory. Services are sorted by dependencies and started sequentially. Independent branches also run in sequence. Import checks paths and validates the whole batch before saving it. It does not execute commands.

```json
{
  "name": "Storefront",
  "services": [
    {"name":"API","cwd":"backend","command":"python -m uvicorn main:app --port {PORT}","port":8000,"healthcheck":"/health"},
    {"name":"Web","cwd":"frontend","command":"npm run dev -- --port {PORT} --strictPort","port":5173,"dependsOn":["API"],"healthcheck":"http"}
  ]
}
```

A check can be `process`, `tcp`, `http` (GET / with 2xx or 3xx), or a path such as `/health` (2xx). The startup budget is 25 seconds per check. The stack editor lets you stop, continue or roll back newly started services after a failure. Existing services are preserved during rollback. Stop Stack stops all active members in reverse order.

## PowerShell CLI

Place [portdock.ps1](cli/portdock.ps1) beside the matching executable. The client starts PortDock minimized if necessary. Use a unique project name or ID.

```powershell
.\portdock.ps1 list
.\portdock.ps1 ports
.\portdock.ps1 start Web
.\portdock.ps1 logs Web
.\portdock.ps1 restart Web
.\portdock.ps1 stop Web
.\portdock.ps1 stack start Storefront
.\portdock.ps1 stack stop Storefront
.\portdock.ps1 stop-all
```

## Privacy and trust

No account or telemetry. Configuration, logs and thumbnails stay local. Updates contact GitHub. Dev servers and pages may contact external services. Public tunnels explicitly send traffic through their providers. Only launch trusted projects. Static file restrictions do not apply to third-party servers. Review logs and diagnostic text before sharing.

## Build and test

Install Node.js 22.12+ or a current LTS, stable Rust MSVC, Visual Studio C++ Build Tools, the Windows SDK and WebView2.

```powershell
npm ci
npm run build
cargo test --locked --manifest-path src-tauri/Cargo.toml --lib
npm run tauri dev
```

For a local unsigned executable run `cargo build --locked --release --manifest-path src-tauri/Cargo.toml --features tauri/custom-protocol` after the frontend build. The NSIS updater workflow requires the maintainer's signing credentials. Run `npm run dev` for a browser demo with mock projects.

[Contributing](CONTRIBUTING.md) · [Roadmap](ROADMAP.md) · [Changelog](CHANGELOG.md)

GPL-3.0-only. Created by Miha876 / waspel.py with assistance from ChatGPT (OpenAI) on the 1.0 redesign and implementation.
