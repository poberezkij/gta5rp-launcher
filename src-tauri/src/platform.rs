//! Shared Windows handles, UTF-16 conversion and registry access.
use std::os::windows::ffi::OsStrExt;
use windows_sys::Win32::Foundation::{CloseHandle, HANDLE, INVALID_HANDLE_VALUE};
use winreg::RegKey;
pub fn wide(s: impl AsRef<std::ffi::OsStr>) -> Vec<u16> {
    s.as_ref().encode_wide().chain([0]).collect()
}
pub fn reg(h: winreg::HKEY, path: &str, key: &str) -> Option<String> {
    RegKey::predef(h)
        .open_subkey(path)
        .ok()?
        .get_value(key)
        .ok()
}
pub struct Handle(pub HANDLE);
impl Drop for Handle {
    fn drop(&mut self) {
        unsafe {
            if !self.0.is_null() && self.0 != INVALID_HANDLE_VALUE {
                CloseHandle(self.0);
            }
        }
    }
}

// Windows owns presentation and quiet hours. The in-app notification remains available
// even if Explorer is absent or notification banners are disabled.
pub fn slot_notice(window: &crate::Window, names: &str) {
    use windows_sys::Win32::UI::Shell::*;
    let Ok(hwnd) = window.hwnd() else { return };
    let mut data = NOTIFYICONDATAW {
        cbSize: std::mem::size_of::<NOTIFYICONDATAW>() as u32,
        hWnd: hwnd.0,
        uID: 0x5250,
        uFlags: NIF_INFO | NIF_TIP,
        dwInfoFlags: NIIF_INFO | NIIF_RESPECT_QUIET_TIME,
        ..Default::default()
    };
    let title = wide("GTA5RP Launcher");
    data.szInfoTitle[..title.len()].copy_from_slice(&title);
    data.szTip[..title.len()].copy_from_slice(&title);
    let text = wide(format!(
        "Есть свободные места · {}",
        names.chars().take(105).collect::<String>()
    ));
    data.szInfo[..text.len()].copy_from_slice(&text);
    unsafe {
        if Shell_NotifyIconW(NIM_ADD, &data) == 0 {
            return;
        }
    }
    let handle = hwnd.0 as usize;
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(15));
        let icon = NOTIFYICONDATAW {
            cbSize: std::mem::size_of::<NOTIFYICONDATAW>() as u32,
            hWnd: handle as _,
            uID: 0x5250,
            ..Default::default()
        };
        unsafe {
            Shell_NotifyIconW(NIM_DELETE, &icon);
        }
    });
}
