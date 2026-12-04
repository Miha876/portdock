# PortDock Design System

## Direction

PortDock is an **Operate**-mode native desktop utility for developers. Visual restraint, scanability, and tactile responsiveness take priority over decoration.

- **Aesthetic:** Dense, precise developer instrument inspired by modern native tools (Linear / Warp / Windows 11 native).
- **No AI clichés:** No purple gradients, no glassmorphism chrome, no emoji icons, no uppercase eyebrow labels above headings.
- **Themes:** First-class Dark and Light themes, defaulting to system preference (`prefers-color-scheme`).

## Color Tokens

| Token | Dark | Light | Role |
|---|---|---|---|
| `--bg` | `#12171c` | `#eceff2` | App canvas, log background, inputs |
| `--panel` | `#171d23` | `#f6f7f9` | Sidebar, console header, slide-over drawer |
| `--raised` | `#1e252c` | `#ffffff` | Project cards, table surface, buttons |
| `--hover` | `#252d35` | `#e8ecf0` | Interactive hover surface |
| `--line` | `#29323b` | `#d6dce2` | Hairline borders and dividers |
| `--line-strong` | `#394552` | `#bcc5ce` | Input/button borders, elevated chrome |
| `--text` | `#e8ecf0` | `#161b20` | Primary foreground |
| `--muted` | `#a0abb6` | `#4d5964` | Secondary labels and metadata |
| `--faint` | `#7f8b97` | `#66717c` | Hints, paths, timestamps |
| `--accent` | `#f2a93b` | `#f2a93b` | Primary CTA fill, active logo mark, Starting pulse |
| `--accent-fg` | `#f2a93b` | `#8f5500` | Accent text, focus rings, system log lines |
| `--ok` | `#4cc38a` | `#167a4c` | Running indicator, active card border tint |
| `--err` | `#f07a6d` | `#bf3b2e` | Crashed state, stderr lines, destructive actions |

## Typography

Self-hosted WOFF2 fonts bundled in `src/assets/fonts/`:

- **UI (`--font-sans`):** `Hanken Grotesk`, fallback to `Segoe UI Variable Text`, `Segoe UI`, `system-ui`. Base size `13px/1.45`.
- **Data & Logs (`--font-mono`):** `JetBrains Mono` with `font-variant-numeric: tabular-nums` for ports, PIDs, CPU %, RAM, uptime, file paths, and log streams.

## Layout & Surfaces

- **Shell:** Fixed `212px` left sidebar + fluid main workspace.
- **Library:** Auto-fill responsive card grid (`minmax(290px, 1fr)`, `16px` gap). Each card leads with a `16:10` live site thumbnail carrying status and `:port` pills, followed by compact name/stack/path metadata, live stats, and single-row actions.
- **Radar:** Full-width dense 7-column table (`Port`, `Type`, `Process`, `Title`, `PID`, `Memory`, hover/focus actions) with `Web servers` / `All ports` segmented toggle and two-step destructive Kill confirmation.
- **Console Drawer:** Bottom slide-up panel with vertical drag-resize grip, sticky auto-scroll with floating `Latest` return button, ANSI stripping, copy, and clear.
- **Add / Edit Project:** Right-hand `440px` slide-over panel with folder picker, auto-detection banner, script selector, port finder, and env-var editor.

## Motion

All transitions use exponential ease-out (`cubic-bezier(0.16, 1, 0.3, 1)`):

- **Card hover:** `-2px` lift with deepened shadow and subtle thumbnail zoom (`1.025x`).
- **Status transitions:** Pulsing ring on `Running`, breathing dot + scanning bar on `Starting`, desaturated dimmed thumbnail when `Stopped` or `Crashed`.
- **Drawers & Panels:** `340ms` slide-in/out with delayed unmount so exit animations complete cleanly.
- **Radar discoveries:** One-shot accent highlight on newly detected ports.
- **Accessibility:** `@media (prefers-reduced-motion: reduce)` disables all animations, transitions, hover lifts, and scanning effects.
