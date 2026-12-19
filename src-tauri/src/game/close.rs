//! Ask a verified game window to close. Never terminate the process or its launcher.
use super::{
    launch::processes,
    library::{rage, scan},
    windows::{game_window, owner},
};
use crate::{platform::Handle, preview};
use anyhow::{ensure, Context, Result};
use std::{
    os::windows::ffi::OsStringExt,
    path::{Path, PathBuf},
};
use windows_sys::Win32::{Foundation::*, System::Threading::*, UI::WindowsAndMessaging::*};

fn process_path(pid: u32) -> Result<(Handle, PathBuf)> {
    let process = Handle(unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) });
    let mut path = vec![0u16; 32768];
    let mut size = path.len() as u32;
    ensure!(
        !process.0.is_null()
            && unsafe { QueryFullProcessImageNameW(process.0, 0, path.as_mut_ptr(), &mut size) }
                != 0,
        "Нет доступа к пути процесса"
    );
    let actual = std::fs::canonicalize(std::ffi::OsString::from_wide(&path[..size as usize]))?;
    Ok((process, actual))
}

fn focus(hwnd: HWND) -> bool {
    unsafe {
        if IsIconic(hwnd) != 0 {
            ShowWindowAsync(hwnd, SW_RESTORE);
        }
        SetForegroundWindow(hwnd) != 0
    }
}
pub fn focus_rage() -> Result<()> {
    ensure!(!preview(), "Предпросмотр");
    let pid = processes()?.rage;
    ensure!(pid != 0, "RAGE MP уже закрыт");
    let client = rage();
    let expected = client.path().context("Укажите ragemp_v.exe в настройках")?;
    let (_process, actual) = process_path(pid).context("Не удалось проверить процесс RAGE MP")?;
    ensure!(
        actual == expected.canonicalize()?,
        "Открыта другая копия RAGE MP"
    );
    let mut sent = false;
    super::windows::each(|hwnd| {
        if !sent && owner(hwnd) == pid {
            sent = focus(hwnd);
        }
    });
    ensure!(
        sent,
        "Окно RAGE MP недоступно. Проверьте клиент через Alt+Tab."
    );
    Ok(())
}

// All paths are canonical. Compare the exact directory and edition. A matching
// filename elsewhere (including in a subdirectory or a redirected file) is insufficient.
fn recognized(actual: &Path, edition: &str, game: Option<&Path>, client: Option<&Path>) -> bool {
    let name = match edition {
        "Legacy" => "GTA5.exe",
        "Enhanced" => "GTA5_Enhanced.exe",
        _ => return false,
    };
    actual
        .file_name()
        .is_some_and(|s| s.eq_ignore_ascii_case(name))
        && actual
            .parent()
            .is_some_and(|dir| game == Some(dir) || client == Some(dir))
}

fn verified_window(pid: u32) -> Result<(Handle, HWND)> {
    let running = processes()?;
    ensure!(
        pid != 0 && running.game == pid,
        "Состояние игры изменилось. Проверьте окно GTA V."
    );
    let (process, actual) =
        process_path(pid).context("Нет доступа к окну GTA V. Выйдите через меню игры.")?;
    let game = scan()
        .into_iter()
        .find(|g| g.edition == running.edition)
        .and_then(|g| g.dir.canonicalize().ok());
    if !recognized(&actual, running.edition, game.as_deref(), None) {
        let client = rage();
        let dir = client
            .path()
            .and_then(Path::parent)
            .and_then(|d| d.canonicalize().ok());
        ensure!(
            recognized(&actual, running.edition, None, dir.as_deref()),
            "Путь запущенной игры отличается. Выйдите через меню GTA V."
        );
    }
    let hwnd = game_window(pid).context("Окно GTA V недоступно. Выйдите через меню игры.")?;
    ensure!(
        owner(hwnd) == pid,
        "Состояние игры изменилось. Проверьте окно GTA V."
    );
    Ok((process, hwnd))
}

pub fn request(id: &str) -> Result<bool> {
    ensure!(!preview(), "Предпросмотр");
    let pid = id.parse::<u32>()?;
    let (_process, hwnd) = verified_window(pid)?;
    // Let the game display its own exit prompt in the foreground. RAGE can
    // ignore a bare WM_CLOSE when the game is in the background.
    focus(hwnd);
    ensure!(
        owner(hwnd) == pid,
        "Окно игры изменилось. Повторите попытку."
    );
    if unsafe { PostMessageW(hwnd, WM_SYSCOMMAND, SC_CLOSE as usize, 0) } != 0 {
        return Ok(true);
    }
    if unsafe { GetLastError() } == ERROR_ACCESS_DENIED && owner(hwnd) == pid {
        // Windows can block messages to an elevated game. Offer the game menu.
        return Ok(false);
    }
    anyhow::bail!("Окно GTA V недоступно. Выйдите через меню игры.")
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_exact_installed_paths_and_edition_match() {
        let base = Path::new(r"C:\Steam\GTAV");
        let client = Path::new(r"C:\RAGEMP");
        for (edition, name) in [("Legacy", "GTA5.exe"), ("Enhanced", "GTA5_Enhanced.exe")] {
            for dir in [base, client] {
                assert!(recognized(
                    &dir.join(name),
                    edition,
                    Some(base),
                    Some(client)
                ));
            }
            assert!(!recognized(&client.join(name), edition, Some(base), None));
            assert!(!recognized(
                &client.join("other").join(name),
                edition,
                Some(base),
                Some(client)
            ));
            assert!(!recognized(
                &client.join("ragemp_v.exe"),
                edition,
                Some(base),
                Some(client)
            ));
        }
        assert!(!recognized(
            &client.join("GTA5.exe"),
            "Enhanced",
            Some(base),
            Some(client)
        ));
        assert!(!recognized(
            &client.join("GTA5_Enhanced.exe"),
            "Legacy",
            None,
            Some(client)
        ));
        assert!(!recognized(&client.join("GTA5.exe"), "Legacy", None, None));
    }
}
