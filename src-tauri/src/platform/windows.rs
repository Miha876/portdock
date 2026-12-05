use super::Listener;
use crate::error::{AppError, Result};
use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::sync::OnceLock;
use windows::core::PCWSTR;
use windows::Win32::Foundation::HANDLE;
use windows::Win32::Globalization::{MultiByteToWideChar, CP_OEMCP, MULTI_BYTE_TO_WIDE_CHAR_FLAGS};
use windows::Win32::NetworkManagement::IpHelper::{
    GetExtendedTcpTable, MIB_TCP6TABLE_OWNER_PID, MIB_TCPTABLE_OWNER_PID,
    TCP_TABLE_OWNER_PID_LISTENER,
};
use windows::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
    SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
};
use windows::Win32::System::Threading::{OpenProcess, PROCESS_SET_QUOTA, PROCESS_TERMINATE};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const CREATE_NEW_CONSOLE: u32 = 0x0000_0010;
const AF_INET: u32 = 2;
const AF_INET6: u32 = 23;
const ERROR_INSUFFICIENT_BUFFER: u32 = 122;

/// Fetch a raw owner-PID TCP table into a byte buffer.
fn tcp_table(af: u32) -> Result<Vec<u8>> {
    let mut size: u32 = 0;
    let mut buf: Vec<u8> = Vec::new();
    for _ in 0..5 {
        let ptr = if buf.is_empty() { None } else { Some(buf.as_mut_ptr() as *mut _) };
        let rc = unsafe { GetExtendedTcpTable(ptr, &mut size, false, af, TCP_TABLE_OWNER_PID_LISTENER, 0) };
        match rc {
            0 => return Ok(buf),
            ERROR_INSUFFICIENT_BUFFER => buf = vec![0u8; size as usize + 512],
            e => return Err(AppError::msg(format!("GetExtendedTcpTable failed: {e}"))),
        }
    }
    Err(AppError::msg("GetExtendedTcpTable: buffer kept growing"))
}

pub fn listeners() -> Result<Vec<Listener>> {
    let mut out: Vec<Listener> = Vec::new();

    let buf = tcp_table(AF_INET)?;
    if buf.len() >= std::mem::size_of::<u32>() {
        unsafe {
            let table = buf.as_ptr() as *const MIB_TCPTABLE_OWNER_PID;
            let n = (*table).dwNumEntries as usize;
            let rows = std::slice::from_raw_parts((*table).table.as_ptr(), n);
            for r in rows {
                let ip = std::net::Ipv4Addr::from(u32::from_be(r.dwLocalAddr));
                out.push(Listener {
                    port: u16::from_be(r.dwLocalPort as u16),
                    pid: r.dwOwningPid,
                    addr: ip.to_string(),
                });
            }
        }
    }

    let buf = tcp_table(AF_INET6)?;
    if buf.len() >= std::mem::size_of::<u32>() {
        unsafe {
            let table = buf.as_ptr() as *const MIB_TCP6TABLE_OWNER_PID;
            let n = (*table).dwNumEntries as usize;
            let rows = std::slice::from_raw_parts((*table).table.as_ptr(), n);
            for r in rows {
                let ip = std::net::Ipv6Addr::from(r.ucLocalAddr);
                out.push(Listener {
                    port: u16::from_be(r.dwLocalPort as u16),
                    pid: r.dwOwningPid,
                    addr: ip.to_string(),
                });
            }
        }
    }

    out.sort_by(|a, b| (a.port, a.pid, &a.addr).cmp(&(b.port, b.pid, &b.addr)));
    out.dedup();
    Ok(out)
}

/// Decode Windows console tool output (which uses the system OEM codepage, e.g. CP866 on RU Windows).
fn decode_oem(bytes: &[u8]) -> String {
    if bytes.is_empty() {
        return String::new();
    }
    if let Ok(s) = std::str::from_utf8(bytes) {
        return s.to_string();
    }
    unsafe {
        let len = MultiByteToWideChar(CP_OEMCP, MULTI_BYTE_TO_WIDE_CHAR_FLAGS(0), bytes, None);
        if len <= 0 {
            return String::from_utf8_lossy(bytes).into_owned();
        }
        let mut wide = vec![0u16; len as usize];
        let written = MultiByteToWideChar(CP_OEMCP, MULTI_BYTE_TO_WIDE_CHAR_FLAGS(0), bytes, Some(&mut wide));
        if written <= 0 {
            return String::from_utf8_lossy(bytes).into_owned();
        }
        String::from_utf16_lossy(&wide[..written as usize])
    }
}

pub fn kill_tree(pid: u32) -> Result<()> {
    let out = std::process::Command::new("taskkill")
        .args(["/T", "/F", "/PID", &pid.to_string()])
        .creation_flags(CREATE_NO_WINDOW)
        .output()?;
    if out.status.success() {
        return Ok(());
    }
    // 128 = process not found: already gone, which is fine.
    if out.status.code() == Some(128) {
        return Ok(());
    }
    let text = format!("{}{}", decode_oem(&out.stdout), decode_oem(&out.stderr));
    let low = text.to_lowercase();
    if low.contains("not found") || low.contains("не найден") {
        return Ok(());
    }
    Err(AppError::msg(format!("taskkill failed for PID {pid}: {}", text.trim())))
}

struct Job(HANDLE);
// The handle is a process-wide kernel object used only through thread-safe Win32 calls.
unsafe impl Send for Job {}
unsafe impl Sync for Job {}

fn job() -> Option<&'static Job> {
    static JOB: OnceLock<Option<Job>> = OnceLock::new();
    JOB.get_or_init(|| unsafe {
        let h = CreateJobObjectW(None, PCWSTR::null()).ok()?;
        let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        SetInformationJobObject(
            h,
            JobObjectExtendedLimitInformation,
            &info as *const _ as *const _,
            std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
        )
        .ok()?;
        Some(Job(h))
    })
    .as_ref()
}

pub fn bind_to_app_lifetime(pid: u32) {
    let Some(job) = job() else { return };
    unsafe {
        if let Ok(h) = OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, false, pid) {
            let _ = AssignProcessToJobObject(job.0, h);
            let _ = windows::Win32::Foundation::CloseHandle(h);
        }
    }
}

pub fn find_browser() -> Option<PathBuf> {
    let pf86 = std::env::var("ProgramFiles(x86)").unwrap_or_default();
    let pf = std::env::var("ProgramFiles").unwrap_or_default();
    let local = std::env::var("LOCALAPPDATA").unwrap_or_default();
    [
        format!(r"{pf86}\Microsoft\Edge\Application\msedge.exe"),
        format!(r"{pf}\Microsoft\Edge\Application\msedge.exe"),
        format!(r"{pf}\Google\Chrome\Application\chrome.exe"),
        format!(r"{pf86}\Google\Chrome\Application\chrome.exe"),
        format!(r"{local}\Google\Chrome\Application\chrome.exe"),
    ]
    .into_iter()
    .map(PathBuf::from)
    .find(|p| p.is_file())
}

pub fn open_path_or_url(target: &str) -> Result<()> {
    let is_http_url = target
        .get(..7)
        .is_some_and(|p| p.eq_ignore_ascii_case("http://"))
        || target
            .get(..8)
            .is_some_and(|p| p.eq_ignore_ascii_case("https://"));

    if is_http_url {
        // rundll32 url.dll,FileProtocolHandler opens URLs in the default browser without
        // shell metacharacter parsing and preserves query strings (`?` / `&`), which
        // explorer.exe mishandles by silently opening Documents.
        std::process::Command::new("rundll32.exe")
            .args(["url.dll,FileProtocolHandler", target])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()?;
        return Ok(());
    }

    // explorer.exe takes local paths as a single argument, so no shell metacharacter injection.
    std::process::Command::new("explorer.exe").arg(target).creation_flags(CREATE_NO_WINDOW).spawn()?;
    Ok(())
}

fn find_vscode() -> Option<PathBuf> {
    if let Some(path_env) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_env) {
            for bin in ["code.cmd", "code.exe"] {
                let candidate = dir.join(bin);
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }
    let local = std::env::var("LOCALAPPDATA").unwrap_or_default();
    let pf = std::env::var("ProgramFiles").unwrap_or_default();
    let pf86 = std::env::var("ProgramFiles(x86)").unwrap_or_default();
    [
        format!(r"{local}\Programs\Microsoft VS Code\bin\code.cmd"),
        format!(r"{pf}\Microsoft VS Code\bin\code.cmd"),
        format!(r"{pf86}\Microsoft VS Code\bin\code.cmd"),
    ]
    .into_iter()
    .map(PathBuf::from)
    .find(|p| p.is_file())
}

pub fn open_in_editor(path: &str) -> Result<()> {
    let vscode = find_vscode().ok_or_else(|| AppError::msg("VS Code (code) not found in PATH"))?;
    std::process::Command::new(&vscode)
        .arg(path)
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|e| AppError::msg(format!("Failed to launch VS Code: {e}")))?;
    Ok(())
}

pub fn open_in_terminal(path: &str) -> Result<()> {
    // Prefer Windows Terminal when installed.
    if std::process::Command::new("wt").args(["-d", path]).spawn().is_ok() {
        return Ok(());
    }
    // Fall back to PowerShell, then cmd.exe, each in its own visible console window.
    if std::process::Command::new("powershell.exe")
        .args(["-NoExit"])
        .current_dir(path)
        .creation_flags(CREATE_NEW_CONSOLE)
        .spawn()
        .is_ok()
    {
        return Ok(());
    }
    std::process::Command::new("cmd.exe")
        .args(["/K"])
        .current_dir(path)
        .creation_flags(CREATE_NEW_CONSOLE)
        .spawn()
        .map_err(|e| AppError::msg(format!("Failed to open terminal: {e}")))?;
    Ok(())
}

const RUN_REG_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
const RUN_REG_VALUE: &str = "PortDock";

pub fn set_launch_at_startup(enabled: bool) -> Result<()> {
    if enabled {
        let exe = std::env::current_exe()
            .map_err(|e| AppError::msg(format!("Failed to locate PortDock executable: {e}")))?;
        let value = format!("\"{}\" --minimized", exe.display());
        let out = std::process::Command::new("reg.exe")
            .args(["add", RUN_REG_KEY, "/v", RUN_REG_VALUE, "/t", "REG_SZ", "/d", &value, "/f"])
            .creation_flags(CREATE_NO_WINDOW)
            .output()?;
        if !out.status.success() {
            let text = format!("{}{}", decode_oem(&out.stdout), decode_oem(&out.stderr));
            return Err(AppError::msg(format!("Failed to enable Windows startup: {}", text.trim())));
        }
        return Ok(());
    }

    // Only delete if the registry value currently exists so disabling is idempotent across OS locales.
    let query = std::process::Command::new("reg.exe")
        .args(["query", RUN_REG_KEY, "/v", RUN_REG_VALUE])
        .creation_flags(CREATE_NO_WINDOW)
        .output()?;
    if !query.status.success() {
        return Ok(());
    }

    let out = std::process::Command::new("reg.exe")
        .args(["delete", RUN_REG_KEY, "/v", RUN_REG_VALUE, "/f"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()?;
    if !out.status.success() {
        let text = format!("{}{}", decode_oem(&out.stdout), decode_oem(&out.stderr));
        return Err(AppError::msg(format!("Failed to disable Windows startup: {}", text.trim())));
    }
    Ok(())
}

pub fn shell_command(command_line: &str) -> tokio::process::Command {
    let mut c = tokio::process::Command::new("cmd");
    // raw_arg keeps the user's quoting intact instead of re-escaping it.
    c.raw_arg("/D /S /C").raw_arg(format!("\"{command_line}\""));
    c.creation_flags(CREATE_NO_WINDOW);
    c
}
