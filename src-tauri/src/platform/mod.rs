//! OS-specific operations behind a small, uniform API.

use crate::error::Result;
use std::path::PathBuf;

#[cfg(windows)]
mod windows;
#[cfg(windows)]
use self::windows as imp;

#[cfg(not(windows))]
mod unix;
#[cfg(not(windows))]
use self::unix as imp;

/// A TCP socket in LISTEN state.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct Listener {
    pub port: u16,
    pub pid: u32,
    /// Bound address, e.g. `127.0.0.1`, `0.0.0.0`, `::1`.
    pub addr: String,
}

impl Listener {
    /// Host to use when probing this listener over HTTP.
    pub fn probe_host(&self) -> &'static str {
        if self.addr == "::1" { "[::1]" } else { "127.0.0.1" }
    }
}

/// All listening TCP sockets with their owning PID.
pub fn listeners() -> Result<Vec<Listener>> {
    imp::listeners()
}

/// Kill a process and all of its descendants.
pub fn kill_tree(pid: u32) -> Result<()> {
    imp::kill_tree(pid)
}

/// Tie a child process to the application lifetime so it dies if PortDock dies.
pub fn bind_to_app_lifetime(pid: u32) {
    imp::bind_to_app_lifetime(pid)
}

/// Locate a Chromium-based browser for headless screenshots.
pub fn find_browser() -> Option<PathBuf> {
    imp::find_browser()
}

/// Open a URL or folder with the OS default handler.
pub fn open_path_or_url(target: &str) -> Result<()> {
    imp::open_path_or_url(target)
}

/// Open a folder in VS Code.
pub fn open_in_editor(path: &str) -> Result<()> {
    imp::open_in_editor(path)
}

/// Open a terminal window rooted at the given folder.
pub fn open_in_terminal(path: &str) -> Result<()> {
    imp::open_in_terminal(path)
}

/// Human-readable OS name and version for diagnostics and bug reports.
pub fn os_version() -> String {
    sysinfo::System::long_os_version()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| format!("{} {}", std::env::consts::OS, std::env::consts::ARCH))
}

/// Enable or disable launching PortDock automatically at OS login (minimized to tray).
pub fn set_launch_at_startup(enabled: bool) -> Result<()> {
    imp::set_launch_at_startup(enabled)
}

/// Build the shell invocation for a command line.
pub fn shell_command(command_line: &str) -> tokio::process::Command {
    imp::shell_command(command_line)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_own_listener() {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        let found = listeners().unwrap();
        let me = found.iter().find(|x| x.port == port).expect("listener not found");
        assert_eq!(me.pid, std::process::id());
        assert_eq!(me.addr, "127.0.0.1");
    }

    #[test]
    fn finds_ipv6_listener() {
        let Ok(l) = std::net::TcpListener::bind("[::1]:0") else { return };
        let port = l.local_addr().unwrap().port();
        let found = listeners().unwrap();
        assert!(found.iter().any(|x| x.port == port && x.addr == "::1"));
    }

    #[test]
    fn kill_tree_kills_child_and_grandchild() {
        // cmd -> ping (grandchild); killing the root must end both.
        let mut child = std::process::Command::new("cmd")
            .args(["/C", "ping -n 30 127.0.0.1 >nul"])
            .spawn()
            .unwrap();
        std::thread::sleep(std::time::Duration::from_millis(500));
        kill_tree(child.id()).unwrap();
        let status = child.wait().unwrap();
        assert!(!status.success());
    }
}
