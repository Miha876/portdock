# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.0-beta.1]

- Introduced light and dark Glass layouts, grid and list modes, active and pinned filters, quick theme switching and console shortcuts.
- Added directory discovery, portdock.json import, Git and environment diagnostics, combined log filtering and export, loopback domains and PowerShell control.
- Added process, TCP, HTTP and custom path checks with stop, continue or rollback policies.
- Restricted embedded static file serving, revalidated external process owners and corrected failed tunnel response handling.
- Restored loopback by default for static hosting with explicit LAN opt-in. The beta includes previous stack, tunnel, tray, environment editor and command palette changes.

## [0.4.1]

### Fixed

- Built-in Static HTML server now binds to `0.0.0.0:{port}` so "Open on phone (QR)" works over local Wi-Fi out of the box.
- Fixed QR modal header overflow on long project names so the close button (`×`) never clips against the right border.
- Clicking the sidebar update pill or update toast action now smoothly scrolls to and highlights the Updates section in Settings.

### Added

- Link to the Telegram channel (`@PortDock`) in Settings → About.

## [0.4.0]

### Added

- **Launch with Windows (silent to tray)** — optional Windows startup registry entry (`--minimized`) with zero window flash on boot.
- **Adaptive Port Radar** — pauses completely when minimized to tray or viewing Settings (0% background CPU), polls at normal interval in Radar, and slows down in Library.
- **Smarter update checks** — automatic 30s retry on startup network error, throttled re-check when restoring from tray (at most once per hour), and an actionable update toast.
- **Library search & type filter** — search by name or port plus a filter popover (`All` / `Static HTML` / `Node` / `Python` / `Custom`).
- **Pin projects** — pin key projects to the top of the Library with a header pin indicator.
- **Open on phone (QR / LAN URL)** — local SVG QR code modal with LAN IPv4 detection and one-click copy.
- **Drag & Drop folders** — drop any folder onto the PortDock window to open the Add Project panel with auto-detected stack and port.
- **Two-tier project deletion** — separate **Remove from PortDock** and **Delete from PC** (moves folder to the Windows Recycle Bin after typing the project name, with protected system path checks).

### Changed

- **Cleaner project card footer** — reduced to primary button + 3 quick actions (Console, VS Code, `•••` menu with labeled secondary actions).
- **Sidebar spacing fix** — adjusted nav item spacing so hover states no longer touch the active item border.

## [0.3.0]

### Added

- Project card quick actions to open any project folder in VS Code or Windows Terminal (with PowerShell/cmd fallback).
- In-app **Report a bug** button in Settings → About (pre-fills PortDock version and Windows OS version in the GitHub Issue form).
- One-click **Copy diagnostics** button in Settings → About (version, OS, project counts, and last 40 log lines with masked user paths).
- GitHub Issue form templates (`bug_report.yml`, `feature_request.yml`).
- Portable Windows `.zip` release package (`PortDock_<version>_x64-portable.zip`) alongside the NSIS installer.
- GitHub Build Provenance Attestations (`actions/attest-build-provenance`) for release binaries.
- Static landing page (`site/`) deployed automatically to GitHub Pages.

### Changed

- Relicensed PortDock from PolyForm Noncommercial 1.0.0 to **GNU GPLv3** (`GPL-3.0-only`).

## [0.2.0]

### Added

- Built-in update checks using `tauri-plugin-updater`, with explicit user confirmation before installation.
- Automated Windows builds and GitHub Releases publishing through GitHub Actions.
- Updater metadata generation for release builds.

## [0.1.0]

### Added

- Initial PortDock release.
- Visual project library with automatic stack detection and process management.
- Smart port radar for discovering and managing local servers.
- Automatic website thumbnails and previews.
- System tray integration with quick project controls.
- English and Russian localization.

[Unreleased]: https://github.com/Miha876/portdock/compare/v0.4.1...HEAD
[0.4.1]: https://github.com/Miha876/portdock/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/Miha876/portdock/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/Miha876/portdock/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/Miha876/portdock/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/Miha876/portdock/releases/tag/v0.1.0
