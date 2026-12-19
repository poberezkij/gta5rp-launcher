//! Ask a verified game window to close. Never terminate the process or its launcher.
use super::{launch::processes, library::scan};
use crate::{platform::Handle, preview};
use anyhow::{ensure, Context, Result};
use std::os::windows::ffi::OsStringExt;
use windows_sys::Win32::{Foundation::*, System::Threading::*, UI::WindowsAndMessaging::*};

struct Target {
    pid: u32,
    sent: bool,
    focus: bool,
}
unsafe extern "system" fn visit(hwnd: HWND, param: LPARAM) -> i32 {
    let target = &mut *(param as *mut Target);
    let mut pid = 0;
    GetWindowThreadProcessId(hwnd, &mut pid);
    if pid == target.pid && IsWindowVisible(hwnd) != 0 && GetWindow(hwnd, GW_OWNER).is_null() {
        if target.focus {
            if IsIconic(hwnd) != 0 {
                ShowWindowAsync(hwnd, SW_RESTORE);
            }
            target.sent = SetForegroundWindow(hwnd) != 0;
        } else {
            target.sent = PostMessageW(hwnd, WM_CLOSE, 0, 0) != 0;
        }
        if target.sent {
            return 0;
        }
    }
    1
}
pub fn focus_rage() -> Result<()> {
    ensure!(!preview(), "Предпросмотр");
    let pid = processes()?.rage;
    ensure!(pid != 0, "RAGE MP уже закрыт");
    let client = super::library::rage();
    let expected = client.path().context("Укажите ragemp_v.exe в настройках")?;
    let process = Handle(unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) });
    let mut path = vec![0u16; 32768];
    let mut size = path.len() as u32;
    ensure!(
        !process.0.is_null()
            && unsafe { QueryFullProcessImageNameW(process.0, 0, path.as_mut_ptr(), &mut size) }
                != 0,
        "Не удалось проверить процесс RAGE MP"
    );
    ensure!(
        std::fs::canonicalize(std::ffi::OsString::from_wide(&path[..size as usize]))?
            == expected.canonicalize()?,
        "Открыта другая копия RAGE MP"
    );
    let mut target = Target {
        pid,
        sent: false,
        focus: true,
    };
    unsafe { EnumWindows(Some(visit), &mut target as *mut Target as LPARAM) };
    ensure!(
        target.sent,
        "Окно RAGE MP недоступно. Проверьте клиент через Alt+Tab."
    );
    Ok(())
}
pub fn request(id: &str) -> Result<()> {
    ensure!(!preview(), "Предпросмотр");
    let pid = id.parse::<u32>()?;
    let running = processes()?;
    let (edition, active) = (running.edition, running.game);
    ensure!(
        pid != 0 && active == pid,
        "Состояние игры изменилось. Проверьте окно GTA V."
    );
    let dir = scan()
        .into_iter()
        .find(|g| g.edition == edition)
        .context("Проверьте путь GTA V в настройках")?
        .dir;
    let expected = dir.join(if edition == "Legacy" {
        "GTA5.exe"
    } else {
        "GTA5_Enhanced.exe"
    });
    let mut path = vec![0u16; 32768];
    let mut size = path.len() as u32;
    let process = Handle(unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) });
    ensure!(
        !process.0.is_null()
            && unsafe { QueryFullProcessImageNameW(process.0, 0, path.as_mut_ptr(), &mut size) }
                != 0,
        "Нет доступа к окну GTA V. Выйдите через меню игры."
    );
    let actual = std::ffi::OsString::from_wide(&path[..size as usize]);
    ensure!(
        std::fs::canonicalize(actual)? == expected.canonicalize()?,
        "Путь запущенной игры отличается. Выйдите через меню GTA V."
    );
    let mut target = Target {
        pid,
        sent: false,
        focus: false,
    };
    unsafe { EnumWindows(Some(visit), &mut target as *mut Target as LPARAM) };
    ensure!(
        target.sent,
        "Окно GTA V недоступно. Выйдите через меню игры."
    );
    Ok(())
}
