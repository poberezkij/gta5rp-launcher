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
pub(crate) fn set_taskbar_icon(window: &crate::Window) {
    use windows_sys::Win32::{
        System::LibraryLoader::GetModuleHandleW,
        UI::WindowsAndMessaging::{LoadIconW, PostMessageW, ICON_BIG, WM_SETICON},
    };
    let Ok(hwnd) = window.hwnd() else { return };
    // Tauri sets ICON_SMALL. LoadIconW shares the EXE resource for the process lifetime.
    unsafe {
        let module = GetModuleHandleW(std::ptr::null());
        if module.is_null() {
            return;
        }
        let id = tauri::utils::platform::WINDOWS_APP_ICON_RESOURCE_ID;
        let icon = LoadIconW(module, id as usize as *const u16);
        if !icon.is_null() {
            PostMessageW(hwnd.0, WM_SETICON, ICON_BIG as usize, icon as isize);
        }
    }
}

// The updater replaces the executable in place. Invalidate this item only.
pub fn refresh_launcher_icon() {
    use windows_sys::Win32::UI::Shell::{
        SHChangeNotify, SHCNE_UPDATEITEM, SHCNF_FLUSHNOWAIT, SHCNF_PATHW,
    };
    if let Ok(path) = std::env::current_exe() {
        let path = wide(path);
        unsafe {
            SHChangeNotify(
                SHCNE_UPDATEITEM as i32,
                SHCNF_PATHW | SHCNF_FLUSHNOWAIT,
                path.as_ptr().cast(),
                std::ptr::null(),
            );
        }
    }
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
    notice(window, &format!("Есть свободные места · {names}"));
}

fn notice(window: &crate::Window, message: &str) {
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
    let title = wide(crate::branding::TITLE);
    data.szInfoTitle[..title.len()].copy_from_slice(&title);
    data.szTip[..title.len()].copy_from_slice(&title);
    for (slot, unit) in data.szInfo.iter_mut().zip(message.encode_utf16().take(127)) {
        *slot = unit;
    }
    if (0xd800..=0xdbff).contains(&data.szInfo[126]) {
        data.szInfo[126] = 0;
    }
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
