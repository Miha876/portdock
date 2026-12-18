# PortDock

**A lightweight local port manager and visual launcher for web projects.**

[![Website](https://img.shields.io/badge/Website-miha876.github.io%2Fportdock-f5a623.svg)](https://miha876.github.io/portdock/)
[![Telegram](https://img.shields.io/badge/Telegram-%40PortDock-26A5E4.svg)](https://t.me/PortDock)
[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](LICENSE)
[![Tauri v2](https://img.shields.io/badge/Tauri-v2-24C8D8.svg)](https://v2.tauri.app/)
[![Rust](https://img.shields.io/badge/Rust-2021-DEA584.svg)](https://www.rust-lang.org/)
[![Installer Size](https://img.shields.io/badge/Windows%20installer-2.4%20MB-4cc38a.svg)](#installation)

![PortDock demo](docs/demo.gif)

---

The upcoming 1.0 interface is designed by waspel.py with assistance from ChatGPT (OpenAI). PortDock itself runs locally and requires no AI service.

## Why PortDock?

Running a handful of local web projects usually means juggling terminal tabs, guessing which port is occupied (`netstat -ano` + `taskkill`), or spinning up heavy Docker Desktop containers just to serve a Vite app or static site.

| | PortDock | Docker Desktop | Manual terminals + `netstat` |
|---|---|---|---|
| **Footprint** | ~6.3 MB binary (~2.4 MB NSIS installer), minimal RAM | GBs of RAM + VM overhead | Zero, but messy fast |
| **Setup** | Pick a folder — auto-detects stack & free port | Write `Dockerfile` & `compose.yml` | Remember commands & ports |
| **Visual preview** | Automatic 16:10 live site thumbnails | None | None |
| **Orphaned processes** | Killed via Windows Job Object + process tree | Container-scoped | Stranded `node`/`python` processes |
| **External servers** | Radar discovers & lets you **Take over** or kill | Only sees containers | Manual PID lookup |

## Features

- **Visual Project Library** — Add any folder (`Ctrl+N` or **Drag & Drop** onto the window) with automatic stack detection for **Static HTML** (served in-process via embedded Rust `axum`), **Node.js** (Vite, Next.js, Astro, Nuxt, CRA with `npm`/`pnpm`/`yarn` lockfile detection), **Python** (Django, FastAPI, Flask, or stdlib HTTP), or any custom command. Search by name or port, filter by stack type, and **Pin** key projects to the top.
- **Clean Cards, 16:10 Previews & Quick Actions** — Automatically captured 16:10 site thumbnails (headless Edge/Chrome, cached locally) paired with a streamlined card footer: **Console**, **VS Code**, and a `•••` menu with **Open on phone** (local SVG QR code + LAN IPv4 URL), **Terminal**, **Open folder**, **Pin**, and safe two-tier deletion (**Remove from PortDock** or move to the **Windows Recycle Bin** with name confirmation).
- **Adaptive Smart Port Radar** — Natively scans listening TCP ports (IPv4 & IPv6), probes HTTP status and `Content-Type` to separate real websites from desktop background services, filters by **Websites / All HTTP / All ports**, and pauses completely when minimized to tray (**0% background CPU**).
- **External Process Detection & Takeover** — If a project's port is already running outside PortDock, the card shows **External** with PID & RAM, letting you open it, stop the process tree, or **Take over** (stop external + restart inside PortDock).
- **Live Logs, Autostart & System Tray** — Real-time `stdout`/`stderr` slide-up console, live uptime / CPU / RAM across the process tree, optional **Launch with Windows** silently to tray (`--minimized`), tray quick controls, Dark/Light themes, and **English / Russian** localization.
- **Built-in Updates** — Uses `tauri-plugin-updater` with startup network retry and throttled tray re-checks; always asks for explicit user confirmation before installing an update.

## Screenshots

| Project Library | Smart Port Radar |
|---|---|
| ![PortDock Project Library](docs/screenshot-library.png) | ![PortDock Radar](docs/screenshot-radar.png) |

## Installation

### Download from Releases (Windows 10/11)

Download the latest Windows release from [GitHub Releases](https://github.com/Miha876/portdock/releases/latest). Choose the **NSIS installer** for a standard installation, or download the portable `.zip`, extract it, and run `portdock.exe` without installing.

### Windows SmartScreen

PortDock is an indie app without a paid EV code-signing certificate, so Windows SmartScreen may show a warning. All releases are built transparently in public GitHub Actions, where you can inspect the workflow and build logs, or you can build PortDock from source yourself.
Release binaries include GitHub Build Provenance Attestation and can be verified with `gh attestation verify`.

### Build from Source

**Prerequisites (Windows):**
- [Node.js](https://nodejs.org/) 20+
- [Rust](https://rustup.rs/) stable (`x86_64-pc-windows-msvc`)
- Visual Studio 2022 Build Tools (Desktop development with C++)
- Microsoft Edge WebView2 (preinstalled on Windows 10/11)

```bash
git clone https://github.com/Miha876/portdock.git
cd portdock
npm install
npm run tauri dev      # Run in development mode
npm run tauri build    # Build release binary + NSIS installer
```

To preview the UI in a regular browser with mock data (no Rust rebuild required):

```bash
npm run dev
```

## Try it in 5 seconds with `examples/`

The repository includes two tiny zero-dependency demo projects so you can test PortDock immediately:

- [`examples/static-demo/`](examples/static-demo/index.html) — Add this folder to test PortDock's built-in Rust static server (`axum`), automatic thumbnail capture, and one-click browser launch.
- [`examples/python-demo/`](examples/python-demo/server.py) — Add this folder to test external process supervision, `PORT` forwarding, live stdout logs, CPU/RAM stats, and clean process-tree shutdown.

## Architecture

```text
portdock/
├── src/                      # React + TypeScript + Tailwind v4 + Zustand + motion/react
│   ├── components/           # Sidebar, LibraryView, ProjectCard, RadarView, ConsoleDrawer, ProjectPanel, SettingsView
│   └── lib/                  # Typed Tauri IPC wrappers, i18n (EN/RU), formatters
├── src-tauri/src/
│   ├── config/               # Atomic JSON config store & schema (%APPDATA%/dev.portdock.app/config.json)
│   ├── detect/               # Stack auto-detection (Static, Node/Vite/Next, Python/FastAPI/Flask/Django)
│   ├── platform/             # OS abstraction (Windows: GetExtendedTcpTable, Job Object, OEM taskkill; unix.rs stub)
│   ├── radar/                # Concurrent TCP listener scanner + HTTP HTML/status/<title> probe
│   ├── runtime/              # Process supervisor, batched log ring buffer, sysinfo tree stats
│   ├── static_server.rs      # Embedded axum + tower-http static file server on 127.0.0.1
│   ├── thumbs/               # Serialized headless Edge/Chrome screenshot capture & cache
│   └── tray.rs               # Dynamic localized system tray menu
├── examples/                 # Ready-to-run Static HTML & Python demos
└── docs/                     # Design tokens (DESIGN.md), demo.gif, screenshots
```

Security & permissions: Tauri capabilities are locked down to the minimum required (`dialog:allow-open`, window controls, and `$APPCACHE/thumbs/**` asset scope). All process spawning, tree termination, and file I/O stay strictly inside validated Rust commands.

## Contributing

Contributions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines, especially if you'd like to help implement `src-tauri/src/platform/unix.rs` for macOS and Linux.

## License

Copyright © 2026 [Miha876](https://github.com/Miha876).

Licensed under the [GNU General Public License v3.0](LICENSE) (`GPL-3.0-only`). You may freely use PortDock for any purpose, including at work. Distributed modified versions and derivative works must remain open source under GPLv3.

Built with **Google Antigravity**.
