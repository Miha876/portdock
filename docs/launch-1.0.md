# PortDock 1.0 launch drafts

Use after a stable build has passed the Windows checks. Point readers to the repository with its example workspace and published release.

## Show HN

**Show HN: PortDock – A local web project launcher and port radar for Windows**

I built PortDock to manage several web projects without keeping a terminal tab open for each one. The Windows app uses Rust, Tauri and WebView2. It can start a frontend after an API responds, combine their logs and show what owns a busy port.

Try the Duo folder in the repository. It runs two static services with no Node or Python setup. I’d like feedback on how you handle slow startup and partial failures in mixed stacks.

## r/webdev

**What happens when your frontend starts before your API is ready?**

My local development setup kept running into this problem, so I built a desktop launcher that waits for a check before starting the next project. The demo shows the checks, combined console and port inspector. Which failure should stop a stack in your workflow?

## r/rust

**Building a Windows process supervisor in Rust with Tauri, Tokio and Axum**

The difficult part was distinguishing a live process, an open TCP port and an application that can serve requests. PortDock treats them as separate readiness checks. I’d appreciate a review of the cancellation and cleanup behavior in src-tauri/src/commands/stacks.rs and runtime/mod.rs.

## r/SideProject

**I built a Windows app to reopen my local dev projects**

I wanted to come back to a side project after a month and see its command, port, preview and logs in one place. PortDock imports a folder and lets you review the detected projects before saving them. What would help you pick up an old project faster?
