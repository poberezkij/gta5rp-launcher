//! Observe top-level windows only. No hooks or access to the game or anti-cheat internals.
use crate::platform::Handle;
use std::{ffi::OsString, os::windows::ffi::OsStringExt, path::PathBuf};
use windows_sys::Win32::{Foundation::*, System::Threading::*, UI::WindowsAndMessaging::*};

pub(super) fn image(pid: u32) -> Option<PathBuf> {
    let process = Handle(unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) });
    process_image(&process)
}

fn process_image(process: &Handle) -> Option<PathBuf> {
    if process.0.is_null() {
        return None;
    }
    let mut buf = vec![0u16; 32768];
    let mut size = buf.len() as u32;
    (unsafe { QueryFullProcessImageNameW(process.0, 0, buf.as_mut_ptr(), &mut size) } != 0)
        .then(|| PathBuf::from(OsString::from_wide(&buf[..size as usize])))
}

// Only GTA processes qualify. Stop enumeration at the first matching surface.
pub(super) fn has_game_window(pid: u32) -> bool {
    struct Search {
        pid: u32,
        found: bool,
    }

    unsafe extern "system" fn visit(hwnd: HWND, param: LPARAM) -> i32 {
        let query = &mut *(param as *mut Search);
        let mut owner = 0;
        GetWindowThreadProcessId(hwnd, &mut owner);
        if owner != query.pid || IsWindowVisible(hwnd) == 0 || !GetWindow(hwnd, GW_OWNER).is_null()
        {
            return 1;
        }
        let mut placement = WINDOWPLACEMENT {
            length: std::mem::size_of::<WINDOWPLACEMENT>() as u32,
            ..Default::default()
        };
        if GetWindowPlacement(hwnd, &mut placement) == 0 {
            return 1;
        }
        let mut buf = [0u16; 128];
        let n = GetClassNameW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
        let r = placement.rcNormalPosition;
        query.found = is_game_surface(
            &String::from_utf16_lossy(&buf[..n as usize]),
            r.right - r.left,
            r.bottom - r.top,
        );
        i32::from(!query.found)
    }
    let mut search = Search { pid, found: false };
    unsafe {
        EnumWindows(Some(visit), (&mut search as *mut Search) as LPARAM);
    }
    search.found
}

fn is_game_surface(name: &str, width: i32, height: i32) -> bool {
    // RAGE MP can use a numeric window class and a localized title. Use restored
    // dimensions so minimizing the game does not end the active session.
    matches!(name, "grcWindow" | "grcWindow_Enhanced")
        || (!name.is_empty()
            && name.bytes().all(|c| c.is_ascii_digit())
            && width >= 640
            && height >= 360)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_a_game_window_confirms_the_game() {
        assert!(is_game_surface("grcWindow", 1280, 720));
        assert!(is_game_surface("grcWindow_Enhanced", 1280, 720));
        assert!(is_game_surface("64330", 1920, 1080));
        assert!(!is_game_surface("64330", 320, 200));
        assert!(!is_game_surface("", 1920, 1080));
        assert!(!is_game_surface("#32770", 1280, 720));
        assert!(!is_game_surface("Chrome_WidgetWin_1", 1280, 720));
    }
}
