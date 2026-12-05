use super::Listener;
use crate::error::{AppError, Result};
use std::path::PathBuf;

// Non-Windows backends are stubs until the macOS/Linux ports (planned for post-0.1).

pub fn listeners() -> Result<Vec<Listener>> {
    Err(AppError::msg("Port scanning is not implemented on this OS yet"))
}

pub fn kill_tree(pid: u32) -> Result<()> {
    std::process::Command::new("kill").args(["-9", &pid.to_string()]).status()?;
    Ok(())
}

pub fn bind_to_app_lifetime(_pid: u32) {}

pub fn find_browser() -> Option<PathBuf> {
    None
}

pub fn open_path_or_url(target: &str) -> Result<()> {
    std::process::Command::new("xdg-open").arg(target).spawn()?;
    Ok(())
}

pub fn open_in_editor(path: &str) -> Result<()> {
    std::process::Command::new("code")
        .arg(path)
        .spawn()
        .map_err(|_| AppError::msg("VS Code (code) not found in PATH"))?;
    Ok(())
}

pub fn open_in_terminal(path: &str) -> Result<()> {
    std::process::Command::new("x-terminal-emulator")
        .current_dir(path)
        .spawn()
        .map_err(|e| AppError::msg(format!("Failed to open terminal: {e}")))?;
    Ok(())
}

pub fn set_launch_at_startup(_enabled: bool) -> Result<()> {
    Ok(())
}

pub fn shell_command(command_line: &str) -> tokio::process::Command {
    let mut c = tokio::process::Command::new("sh");
    c.args(["-c", command_line]);
    c
}
