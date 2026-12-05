# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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

[Unreleased]: https://github.com/Miha876/portdock/compare/v0.3.0...HEAD
[0.3.0]: https://github.com/Miha876/portdock/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/Miha876/portdock/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/Miha876/portdock/releases/tag/v0.1.0
