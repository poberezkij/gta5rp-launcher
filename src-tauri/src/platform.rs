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
