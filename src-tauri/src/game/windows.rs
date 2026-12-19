//! Observe top-level windows only. No hooks or access to the game or anti-cheat internals.
use crate::platform::Handle;
use std::{ffi::OsString, os::windows::ffi::OsStringExt, path::PathBuf};
use windows_sys::Win32::{Foundation::*, System::Threading::*, UI::WindowsAndMessaging::*};

pub(super) fn image(pid: u32) -> Option<PathBuf> {
    let process = Handle(unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) });
    if process.0.is_null() {
        return None;
    }
    let mut buf = vec![0u16; 32768];
    let mut size = buf.len() as u32;
    (unsafe { QueryFullProcessImageNameW(process.0, 0, buf.as_mut_ptr(), &mut size) } != 0)
        .then(|| PathBuf::from(OsString::from_wide(&buf[..size as usize])))
}

pub(super) fn owner(hwnd: HWND) -> u32 {
    let mut pid = 0;
    unsafe {
        GetWindowThreadProcessId(hwnd, &mut pid);
    }
    pid
}
fn class(hwnd: HWND) -> String {
    let mut buf = [0u16; 128];
    let n = unsafe { GetClassNameW(hwnd, buf.as_mut_ptr(), 128) };
    String::from_utf16_lossy(&buf[..n as usize])
}
fn title(hwnd: HWND) -> String {
    let mut buf = [0u16; 96];
    let n = unsafe { GetWindowTextW(hwnd, buf.as_mut_ptr(), 96) };
    String::from_utf16_lossy(&buf[..n as usize])
}
pub(super) fn each(mut f: impl FnMut(HWND)) {
    unsafe extern "system" fn visit(hwnd: HWND, param: LPARAM) -> i32 {
        if IsWindowVisible(hwnd) != 0 && GetWindow(hwnd, GW_OWNER).is_null() {
            let handler = &mut *(param as *mut &mut dyn FnMut(HWND));
            handler(hwnd);
        }
        1
    }
    let mut handler: &mut dyn FnMut(HWND) = &mut f;
    unsafe {
        EnumWindows(
            Some(visit),
            (&mut handler as *mut &mut dyn FnMut(HWND)) as LPARAM,
        );
    }
}

// The RAGE folder contains both GTA executable names. A game window also works
// when Windows denies limited image queries for a protected process.
pub(super) fn game_window(pid: u32) -> Option<HWND> {
    let mut found = None;
    each(|hwnd| {
        if owner(hwnd) != pid {
            return;
        }
        let mut placement = WINDOWPLACEMENT {
            length: std::mem::size_of::<WINDOWPLACEMENT>() as u32,
            ..Default::default()
        };
        if unsafe { GetWindowPlacement(hwnd, &mut placement) } == 0 {
            return;
        }
        let r = placement.rcNormalPosition;
        if is_game_surface(&class(hwnd), r.right - r.left, r.bottom - r.top) {
            found = Some(hwnd);
        }
    });
    found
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

// A temporary change to our own window only. The guard follows the launch
// attempt, including early exits, and never resets an existing user preference.
struct FrontLayer(usize);

fn position(hwnd: HWND, after: HWND) -> bool {
    owner(hwnd) == std::process::id()
        && unsafe {
            SetWindowPos(
                hwnd,
                after,
                0,
                0,
                0,
                0,
                SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_NOOWNERZORDER | SWP_ASYNCWINDOWPOS,
            ) != 0
        }
}
impl FrontLayer {
    fn acquire(launcher: HWND) -> Option<Self> {
        if unsafe { GetWindowLongW(launcher, GWL_EXSTYLE) } as u32 & WS_EX_TOPMOST != 0 {
            return None;
        }
        position(launcher, HWND_TOPMOST)
            .then_some(launcher as usize)
            .map(Self)
    }
}
impl Drop for FrontLayer {
    fn drop(&mut self) {
        position(self.0 as HWND, HWND_NOTOPMOST);
    }
}

#[derive(Default)]
pub(super) struct Background {
    released: bool,
    attempted: Vec<(usize, u32)>,
    minimized: Vec<(usize, u32)>,
    launcher: usize,
    behind: Option<(usize, u32)>,
    layer: Option<FrontLayer>,
}
impl Background {
    pub fn from_launcher(launcher: usize) -> Self {
        Self {
            launcher,
            ..Default::default()
        }
    }

    pub fn stop_covering(&mut self) {
        self.layer = None;
    }

    fn keep_visible(&mut self, client: HWND, pid: u32) -> bool {
        let launcher = self.launcher as HWND;
        if self.launcher == 0 || owner(launcher) != std::process::id() || owner(client) != pid {
            return false;
        }
        unsafe {
            let foreground = GetForegroundWindow();
            if (foreground != client && foreground != launcher)
                || IsIconic(launcher) != 0
                || IsWindowVisible(launcher) == 0
                || IsIconic(client) != 0
                || GetLastActivePopup(client) != client
                || GetLastActivePopup(launcher) != launcher
            {
                return false;
            }
        }
        if self.layer.is_none() {
            self.layer = FrontLayer::acquire(launcher);
        }
        if self.layer.is_some() {
            self.behind = Some((client as usize, pid));
        }
        self.layer.is_some()
    }

    pub fn reveal(&mut self) {
        self.release();
        if let Some((raw, pid)) = self.behind.take() {
            let hwnd = raw as HWND;
            if owner(hwnd) == pid && unsafe { IsWindowVisible(hwnd) } != 0 {
                unsafe {
                    SetForegroundWindow(hwnd);
                }
            }
        }
    }

    pub fn release(&mut self) {
        self.released = true;
        self.stop_covering();
        // A user can request restoration between posting and the next poll.
        for key in self.attempted.drain(..) {
            if !self.minimized.contains(&key) {
                self.minimized.push(key);
            }
        }
        for (raw, pid) in self.minimized.drain(..) {
            let hwnd = raw as HWND;
            if owner(hwnd) == pid && unsafe { IsIconic(hwnd) } != 0 {
                unsafe {
                    ShowWindowAsync(hwnd, SW_SHOWNOACTIVATE);
                }
            }
        }
    }

    pub fn update(&mut self, updater: u32, rage: u32, rockstar: u32) {
        if self.released || (updater == 0 && rage == 0 && rockstar == 0) {
            self.stop_covering();
            return;
        }
        let mut covered = false;
        each(|hwnd| {
            let pid = owner(hwnd);
            if pid == 0 || ![updater, rage, rockstar].contains(&pid) {
                return;
            }
            let key = (hwnd as usize, pid);
            if self.minimized.contains(&key)
                || unsafe { GetWindowLongW(hwnd, GWL_STYLE) } as u32 & WS_DISABLED != 0
                || unsafe { GetLastActivePopup(hwnd) } != hwnd
            {
                return;
            }
            let kind = class(hwnd);
            let name = title(hwnd);
            let passive =
                unsafe { GetWindowLongW(hwnd, GWL_EXSTYLE) } as u32 & WS_EX_NOACTIVATE != 0;
            if !can_fold(&kind, &name, pid == rockstar, passive) {
                return;
            }
            if unsafe { IsIconic(hwnd) } != 0 {
                self.minimized.push(key);
                return;
            }
            // An accepted asynchronous request may be ignored. Verify the
            // actual window on the following poll instead of trusting the result.
            if !self.attempted.contains(&key) {
                self.attempted.push(key);
                if owner(hwnd) != pid {
                    return;
                }
                if unsafe { ShowWindowAsync(hwnd, SW_SHOWMINNOACTIVE) } != 0 {
                    if unsafe { IsIconic(hwnd) } != 0 {
                        self.minimized.push(key);
                    }
                    return;
                }
            }
            if pid == rage && kind == "CefBrowserWindow" && !covered {
                covered = self.keep_visible(hwnd, pid);
            }
        });
        if !covered {
            self.stop_covering();
        }
    }
}
fn can_fold(kind: &str, title: &str, rockstar: bool, passive: bool) -> bool {
    if kind == "#32770" {
        return false;
    }
    if rockstar {
        // A sign-in page can share the title of the main Rockstar window.
        return passive && title == "Rockstar Games Launcher";
    }
    matches!(
        title.trim(),
        "RAGE Multiplayer" | "RAGE MP" | "RAGE:MP" | "RAGE Multiplayer Updater"
    ) && (passive
        || matches!(
            kind,
            "CefBrowserWindow"
                | "Chrome_WidgetWin_1"
                | "RAGE Multiplayer"
                | "RAGEMP"
                | "CEF-OSC-WIDGET"
        ))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn temporary_layer_is_removed_on_release_and_drop() {
        unsafe {
            let hwnd = CreateWindowExW(
                WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
                crate::platform::wide("STATIC").as_ptr(),
                crate::platform::wide("Launcher test").as_ptr(),
                WS_POPUP,
                -3000,
                -3000,
                64,
                64,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null(),
            );
            assert!(!hwnd.is_null());
            let top = || GetWindowLongW(hwnd, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST != 0;
            let mut background = Background::from_launcher(hwnd as usize);
            background.layer = FrontLayer::acquire(hwnd);
            assert!(top());
            assert!(FrontLayer::acquire(hwnd).is_none());
            assert!(top());
            background.release();
            assert!(!top());
            let guard = FrontLayer::acquire(hwnd);
            assert!(top());
            drop(guard);
            assert!(!top());
            DestroyWindow(hwnd);
        }
    }
    #[test]
    fn minimize_once_and_restore_our_own_test_window() {
        unsafe {
            let hwnd = CreateWindowExW(
                WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
                crate::platform::wide("STATIC").as_ptr(),
                crate::platform::wide("RAGE Multiplayer").as_ptr(),
                WS_POPUP | WS_VISIBLE,
                -3000,
                -3000,
                64,
                64,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null(),
            );
            assert!(!hwnd.is_null());
            let mut background = Background::default();
            let pump = || {
                let mut msg = MSG::default();
                while PeekMessageW(&mut msg, hwnd, 0, 0, PM_REMOVE) != 0 {
                    DispatchMessageW(&msg);
                }
            };
            background.update(0, std::process::id(), 0);
            pump();
            let minimized = IsIconic(hwnd) != 0;
            background.reveal();
            pump();
            background.update(0, std::process::id(), 0);
            pump();
            let restored = IsIconic(hwnd) == 0;
            DestroyWindow(hwnd);
            assert!(minimized && restored);
        }
    }
    #[test]
    fn only_a_game_window_confirms_the_game() {
        assert!(is_game_surface("grcWindow", 1280, 720));
        assert!(is_game_surface("64330", 1920, 1080));
        assert!(!is_game_surface("64330", 320, 200));
        assert!(!is_game_surface("", 1920, 1080));
        assert!(!is_game_surface("#32770", 1280, 720));
        assert!(!is_game_surface("Chrome_WidgetWin_1", 1280, 720));
    }
    #[test]
    fn dialogs_logins_and_unknown_windows_stay_visible() {
        assert!(can_fold(
            "CefBrowserWindow",
            "RAGE Multiplayer",
            false,
            false
        ));
        assert!(can_fold(
            "Chrome_WidgetWin_1",
            "RAGE Multiplayer",
            false,
            false
        ));
        assert!(!can_fold("#32770", "RAGE Multiplayer", false, true));
        assert!(!can_fold(
            "Chrome_WidgetWin_1",
            "Rockstar Games Launcher",
            true,
            false
        ));
        assert!(!can_fold(
            "Chrome_WidgetWin_1",
            "RAGE Multiplayer Error",
            false,
            true
        ));
        assert!(!can_fold("grcWindow", "RAGE Multiplayer", false, false));
    }
}
