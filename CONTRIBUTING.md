# Contributing to PortDock

Thanks for your interest in contributing to PortDock!

## Development Setup

1. Install [Node.js](https://nodejs.org/) 20+ and [Rust](https://rustup.rs/) stable.
2. On Windows, install Visual Studio 2022 Build Tools (Desktop development with C++).
3. Clone the repo and install frontend dependencies:

```bash
npm install
npm run tauri dev
```

For UI-only changes, `npm run dev` runs the frontend in a regular browser with mock data (`src/dev/mock.ts`).

## Before Opening a Pull Request

Run all checks locally and make sure they pass without warnings:

```bash
npx tsc --noEmit
npm run build
cd src-tauri
cargo test
cargo clippy --all-targets -- -D warnings
```

## Guidelines

- Keep PRs focused and well-scoped.
- Follow the design tokens and restraint guidelines in [`docs/DESIGN.md`](docs/DESIGN.md).
- OS-specific code belongs in `src-tauri/src/platform/` behind the shared platform interface. macOS and Linux implementations in `platform/unix.rs` are especially welcome!
- Update translations in both `en` and `ru` in `src/lib/i18n.ts` when adding user-facing UI strings.
