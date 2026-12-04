# PortDock

**A lightweight local port manager and visual launcher for web projects.**

Think "Docker Desktop for local web projects, without Docker": a fast native Rust + Tauri v2 desktop app (~10 MB binary, minimal RAM) that discovers active local HTTP servers, lets you add any local web project in one click, manage start/stop/restart with live logs and resource stats, and preview every site with an automatically captured 16:10 thumbnail.

<!-- Replace with a recorded demo GIF before tagging v0.1.0 -->
![PortDock demo placeholder](docs/demo.gif)

---

## Features

- **Port Radar**
  - Natively enumerates listening local TCP ports (IPv4 & IPv6) via OS APIs (`GetExtendedTcpTable` on Windows), resolving PID, process name, executable path, and memory usage.
  - Probes `127.0.0.1:<port>` with a short HTTP timeout to separate real web servers from system services and extracts `<title>`.
  - Kill a process tree in one click (two-step confirmation) or import a running server directly into your Library.
- **Visual Project Library**
  - Add any folder via the native file dialog (`Ctrl+N`) with automatic stack detection:
    - **Static HTML** (`index.html`) — served directly in-process by an embedded `axum` static server on `127.0.0.1`.
    - **Node.js** (`package.json`) — detects Vite, Next.js, Astro, Nuxt, CRA, and lockfile runner (`npm` / `pnpm` / `yarn`) with script selection and automatic port forwarding.
    - **Python** (`manage.py`, `app.py`, `main.py`) — detects Django, FastAPI (`uvicorn`), Flask, or falls back to `python -m http.server`.
    - **Custom** — any shell command with `{PORT}` placeholder and custom environment variables.
  - Automatic 16:10 site thumbnails captured in the background via headless Edge/Chrome once a server answers over HTTP, cached locally with a manual refresh button.
- **Process Supervision, Stats & Logs**
  - Start, stop, restart, open in browser, or open folder from cards, the console drawer, or the system tray.
  - Live per-project status (`Starting` -> `Running` / `Stopped` / `Crashed`), uptime, CPU %, and RAM (aggregated across the full process tree via `sysinfo`).
  - Resizable slide-up log console streaming `stdout` / `stderr` in real time with ANSI stripping, copy, and clear.
  - Clean shutdown on exit: Windows Job Object (`KILL_ON_JOB_CLOSE`) plus full process-tree termination (`taskkill /T /F`) so no orphaned `node` or `python` processes are left behind.
- **System Tray & Single Instance**
  - Tray icon with quick per-project Start / Stop / Restart / Open actions and optional close-to-tray behavior.

## Tech Stack

- **Core / Backend:** Rust, Tauri v2, Tokio, Axum (`tower-http`), `sysinfo`, `reqwest` (rustls), `windows` Win32 APIs, `serde`.
- **Frontend:** Vite, React, TypeScript, Tailwind CSS v4, Zustand, Lucide icons.
- **Target OS:** Windows 10/11 for v0.1 (cross-platform `platform/` module structure ready for macOS and Linux).

## Building from Source

### Prerequisites (Windows)

- [Node.js](https://nodejs.org/) 20+
- [Rust](https://rustup.rs/) (stable MSVC toolchain)
- Visual Studio 2022 Build Tools (Desktop development with C++)
- Microsoft Edge WebView2 (preinstalled on Windows 10/11)

### Development

```bash
git clone https://github.com/portdock/portdock.git
cd portdock
npm install
npm run tauri dev
```

To iterate on the UI in a regular browser with mock data (no Rust rebuild required):

```bash
npm run dev
```

### Tests & Lint

```bash
cd src-tauri
cargo test
cargo clippy --all-targets
cd ..
npx tsc --noEmit
npm run build
```

### Production Build (NSIS Installer)

```bash
npm run tauri build
```

The standalone executable and NSIS installer are generated under `src-tauri/target/release/` and `src-tauri/target/release/bundle/nsis/`.

## Configuration

Settings and projects are stored atomically as JSON in your app data directory:

- Windows: `%APPDATA%\dev.portdock.app\config.json`
- Thumbnail cache: `%LOCALAPPDATA%\dev.portdock.app\thumbs\`

## License

[MIT](LICENSE)
