//! Fresh, read-only snapshots for the launch guard, game monitor and updater.
use super::windows::has_game_window;
use crate::platform::Handle;
use anyhow::{ensure, Result};
use windows_sys::Win32::{Foundation::*, System::Diagnostics::ToolHelp::*};

#[derive(Default)]
pub(super) struct Processes {
    pub edition: &'static str,
    pub rage: bool,
    pub game: u32,
    pub starting: bool,
}

impl Processes {
    // An explicit update may restart over the same already-open game. Never
    // lose a launch that began while the package was being downloaded.
    pub(super) fn blocks_update(&self, allowed_game: u32) -> bool {
        self.starting
            || if self.game == 0 {
                self.rage
            } else {
                self.game != allowed_game
            }
    }

    pub(super) fn ready(&self, pending: bool) -> Result<()> {
        ensure!(
            !pending,
            "Идёт запуск RAGE MP. Дождитесь открытия окна игры."
        );
        ensure!(
            self.game == 0 && !self.starting,
            "GTA V уже запущена. Переключитесь в окно игры."
        );
        ensure!(
            !self.rage,
            "RAGE MP уже запущен. Переключитесь в окно клиента."
        );
        Ok(())
    }
}

pub(super) fn visit_processes(mut visit: impl FnMut(u32, &[u16])) -> Result<()> {
    visit_process_tree(|pid, _, name| visit(pid, name))
}

pub(crate) fn visit_process_tree(mut visit: impl FnMut(u32, u32, &[u16])) -> Result<()> {
    unsafe {
        let raw = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        ensure!(
            raw != INVALID_HANDLE_VALUE,
            "Не удалось получить состояние игры"
        );
        let handle = Handle(raw);
        let mut info: PROCESSENTRY32W = std::mem::zeroed();
        info.dwSize = std::mem::size_of_val(&info) as _;
        let mut more = Process32FirstW(handle.0, &mut info);
        ensure!(more != 0, "Не удалось прочитать список процессов");
        while more != 0 {
            visit(
                info.th32ProcessID,
                info.th32ParentProcessID,
                &info.szExeFile,
            );
            more = Process32NextW(handle.0, &mut info);
        }
        ensure!(
            GetLastError() == ERROR_NO_MORE_FILES,
            "Неполный список процессов"
        );
        Ok(())
    }
}

// The system provides a NUL-terminated buffer. Reject different lengths before comparing.
pub(crate) fn named(buffer: &[u16], exe: &[u8]) -> bool {
    buffer.get(exe.len()) == Some(&0)
        && buffer[..exe.len()]
            .iter()
            .zip(exe)
            .all(|(&c, b)| u8::try_from(c).is_ok_and(|v| v.eq_ignore_ascii_case(b)))
}

impl Processes {
    fn observe(&mut self, pid: u32, name: &[u16], window: impl FnOnce(u32) -> bool) {
        if named(name, b"ragemp_v.exe") {
            self.rage = true;
            return;
        }
        let enhanced = named(name, b"GTA5_Enhanced.exe");
        if !enhanced && !named(name, b"GTA5.exe") {
            return;
        }
        if window(pid) {
            if enhanced || self.game == 0 {
                self.edition = if enhanced { "Enhanced" } else { "Legacy" };
                self.game = pid;
            }
            self.starting = false;
        } else if self.game == 0 {
            self.starting = true;
        }
    }
}

pub(super) fn processes() -> Result<Processes> {
    let mut current = Processes::default();
    visit_processes(|pid, name| current.observe(pid, name, has_game_window))?;
    Ok(current)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn restart_preserves_launch_and_respects_explicit_updates_during_play() {
        let mut p = Processes::default();
        assert!(!p.blocks_update(0));
        p.rage = true;
        assert!(p.blocks_update(0));
        p.rage = false;
        p.starting = true;
        assert!(p.blocks_update(0));
        p.starting = false;
        p.game = 34;
        assert!(p.blocks_update(0));
        assert!(p.blocks_update(19));
        assert!(!p.blocks_update(34));
    }

    #[test]
    fn refuses_competing_clients_and_pending_launch() {
        let mut p = Processes::default();
        assert!(p.ready(false).is_ok());
        assert!(p.ready(true).is_err());
        p.rage = true;
        assert!(p.ready(false).is_err());
        p.rage = false;
        p.starting = true;
        assert!(p.ready(false).is_err());
        p.starting = false;
        p.game = 34;
        assert!(p.ready(false).is_err());
    }

    fn wide(name: &str) -> Vec<u16> {
        name.encode_utf16().chain([0]).collect()
    }

    #[test]
    fn only_gta_candidates_need_a_window_check() {
        let mut p = Processes::default();
        for other in [
            "steam.exe",
            "Launcher.exe",
            "EasyAntiCheat.exe",
            "GTA5.exe.bak",
            "GTÅ5.exe",
            "RAGEMP_V.exe",
        ] {
            p.observe(1, &wide(other), |_| panic!("unexpected window query"));
        }
        assert!(p.rage && !p.starting && p.edition.is_empty());
        assert!(!named(&[], b"GTA5.exe"));
        assert!(!named(&wide("GTA5.exe")[..8], b"GTA5.exe"));
    }

    #[test]
    fn a_bootstrapper_cannot_override_a_detected_game() {
        let mut p = Processes::default();
        p.observe(1, &wide("gta5.exe"), |_| false);
        assert!(p.starting && p.game == 0);
        p.observe(2, &wide("GTA5.exe"), |pid| pid == 2);
        assert_eq!((p.edition, p.game, p.starting), ("Legacy", 2, false));
        p.observe(3, &wide("GTA5_ENHANCED.EXE"), |_| true);
        p.observe(4, &wide("GTA5.exe"), |_| false);
        assert_eq!((p.edition, p.game, p.starting), ("Enhanced", 3, false));
    }
}
