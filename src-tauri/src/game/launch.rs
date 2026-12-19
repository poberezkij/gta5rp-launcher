//! Game state and transactional RAGE MP launch.
use super::library::{rage, scan, Game, RAGE};
use crate::{
    platform::{wide, Handle},
    portal, preview, State,
};
use anyhow::{ensure, Context, Result};
use serde_json::{json, Value};
use std::{path::Path, process::Command, time::Instant};
use windows_sys::Win32::{
    Foundation::*,
    System::{Diagnostics::ToolHelp::*, Threading::*},
};
use winreg::{enums::HKEY_CURRENT_USER, RegKey};
#[derive(Default)]
pub(super) struct Processes {
    pub edition: &'static str,
    pub rage: u32,
    pub game: u32,
    pub official: bool,
}

impl Processes {
    fn ready(&self, pending: bool, official: bool) -> Result<()> {
        ensure!(
            !pending,
            "Идёт запуск RAGE MP. Дождитесь открытия окна игры."
        );
        ensure!(
            self.game == 0,
            "GTA V уже запущена. Переключитесь в окно игры."
        );
        ensure!(
            self.rage == 0,
            "RAGE MP уже запущен. Переключитесь в окно клиента."
        );
        ensure!(
            !official || !self.official,
            "Официальный клиент уже запущен. Проверьте окно GTA5RP или значок в трее."
        );
        Ok(())
    }
}

pub(super) fn processes() -> Result<Processes> {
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
        let mut official = false;
        let mut game = "";
        let mut running = 0;
        let mut pid = 0;
        while more != 0 {
            let n = info
                .szExeFile
                .iter()
                .position(|v| *v == 0)
                .unwrap_or(info.szExeFile.len());
            let is = |name: &[u8]| {
                n == name.len()
                    && info.szExeFile[..n]
                        .iter()
                        .zip(name)
                        .all(|(&c, b)| u8::try_from(c).is_ok_and(|v| v.eq_ignore_ascii_case(b)))
            };
            if is(b"GTA5_Enhanced.exe") {
                game = "Enhanced";
                pid = info.th32ProcessID;
            } else if game.is_empty() && is(b"GTA5.exe") {
                game = "Legacy";
                pid = info.th32ProcessID;
            } else if is(b"ragemp_v.exe") {
                running = info.th32ProcessID;
            } else if is(b"GTA5RPLauncher.exe") && info.th32ProcessID != std::process::id() {
                official = true;
            }
            more = Process32NextW(handle.0, &mut info);
        }
        ensure!(
            GetLastError() == ERROR_NO_MORE_FILES,
            "Неполный список процессов"
        );
        Ok(Processes {
            edition: game,
            rage: running,
            game: pid,
            official,
        })
    }
}
fn cancel(pending: &mut Option<(String, Instant, String)>, token: &str) -> bool {
    if pending.as_ref().is_some_and(|(_, _, id)| id == token) {
        *pending = None;
        return true;
    }
    false
}
pub fn stop_waiting(state: &State, token: &str) -> Result<Value> {
    ensure!(!preview(), "Предпросмотр");
    let cancelled = cancel(&mut state.pending.lock().unwrap(), token);
    let mut snapshot = game_status(state)?;
    if cancelled && snapshot["game"] == "" {
        snapshot["cancelled"] = json!(token);
    }
    Ok(snapshot)
}
pub fn game_status(state: &State) -> Result<Value> {
    let mut pending = state.pending.lock().unwrap();
    let Processes {
        edition: game,
        rage,
        game: pid,
        official,
    } = processes()?;
    let elapsed = pending
        .as_ref()
        .map(|(_, time, _)| time.elapsed().as_secs())
        .unwrap_or_default();
    let timeout = game.is_empty() && elapsed >= 90;
    if timeout || !game.is_empty() {
        *pending = None
    }
    Ok(
        json!({"game":game,"pid":pid,"officialRunning":official,"rageRunning":rage != 0,"elapsed":elapsed,"pending":pending.as_ref().map(|p| &p.0),"waitId":pending.as_ref().map(|p| &p.2),"timedOut":timeout}),
    )
}

pub(super) fn spawn(exe: &Path) -> Result<()> {
    Command::new(exe)
        .current_dir(exe.parent().context("Нет папки")?)
        .spawn()?;
    Ok(())
}
fn transaction(
    key: &RegKey,
    values: &[(&str, String)],
    start: impl FnOnce() -> Result<()>,
) -> Result<()> {
    let old: Vec<_> = values
        .iter()
        .map(|(k, _)| match key.get_raw_value(k) {
            Ok(v) => Ok(Some(v)),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e),
        })
        .collect::<std::io::Result<_>>()?;
    let mut written = 0;
    let result = (|| {
        for (k, v) in values {
            key.set_value(k, v)?;
            written += 1
        }
        start()
    })();
    if result.is_err() {
        let mut failed = false;
        for ((k, _), prior) in values.iter().zip(old).take(written).rev() {
            if let Some(v) = prior {
                failed |= key.set_raw_value(k, &v).is_err();
            } else if let Err(e) = key.delete_value(k) {
                failed |= e.kind() != std::io::ErrorKind::NotFound;
            }
        }
        ensure!(
            !failed,
            "Не удалось полностью восстановить настройки RAGE MP"
        );
    }
    result
}
fn settings(
    server: &portal::Endpoint,
    game: &Game,
    exe: &Path,
) -> Result<Vec<(&'static str, String)>> {
    ensure!(
        server.online
            && portal::valid_host(&server.host)
            && server.port > 0
            && server.timestamp.elapsed().as_secs() < 180,
        "Сервер недоступен. Обновите список."
    );
    let mut values = vec![
        ("launch.type", "connect".into()),
        ("launch.ip", server.host.clone()),
        ("launch.port", server.port.to_string()),
        ("launch.password", String::new()),
        (
            "rage_path",
            exe.parent()
                .context("Не найдена папка RAGE MP")?
                .display()
                .to_string(),
        ),
        ("game_v_path", game.dir.display().to_string()),
    ];
    if matches!(game.platform.as_str(), "steam" | "rgl" | "egs") {
        values.push(("type", game.platform.clone()))
    }
    Ok(values)
}
pub fn connect(state: &State, cmd: &str) -> Result<Value> {
    ensure!(!preview(), "Запуск отключён в предпросмотре");
    let (id, choice) = cmd.split_once(':').context("Выберите версию")?;
    let mut pending = state.pending.lock().unwrap();
    exclusive_launch(|| {
        processes()?.ready(pending.is_some(), false)?;
        let game = scan()
            .into_iter()
            .find(|g| g.edition == choice)
            .context("Файлы выбранной версии GTA V не найдены. Проверьте папку в настройках.")?;
        let server = state
            .servers
            .lock()
            .unwrap()
            .get(id)
            .cloned()
            .context("Обновите список серверов")?;
        let exe = rage().context("Укажите ragemp_v.exe в настройках")?;
        let values = settings(&server, &game, &exe)?;
        let (key, _) = RegKey::predef(HKEY_CURRENT_USER).create_subkey(RAGE)?;
        transaction(&key, &values, || {
            spawn(&exe)
                .context("Не удалось запустить RAGE MP. Проверьте доступ к файлу ragemp_v.exe.")
        })?;
        let id = uuid::Uuid::new_v4().simple().to_string();
        *pending = Some((server.name.clone(), Instant::now(), id.clone()));
        Ok(json!({"game":"","pending":server.name,"waitId":id,"rageRunning":true,"elapsed":0}))
    })
}

pub(super) fn launch_official(state: &State, exe: &Path) -> Result<()> {
    let pending = state.pending.lock().unwrap();
    exclusive_launch(|| {
        processes()?.ready(pending.is_some(), true)?;
        ensure!(
            super::library::valid(exe, "GTA5RPLauncher.exe"),
            "Укажите GTA5RPLauncher.exe"
        );
        spawn(exe).context("Не удалось запустить GTA5RPLauncher.exe. Проверьте доступ к файлу.")
    })
}

fn exclusive_launch<T>(run: impl FnOnce() -> Result<T>) -> Result<T> {
    let gate = Handle(unsafe {
        CreateMutexW(
            std::ptr::null(),
            0,
            wide(r"Local\GTA5RP-Launcher-Connect").as_ptr(),
        )
    });
    ensure!(
        !gate.0.is_null()
            && matches!(
                unsafe { WaitForSingleObject(gate.0, 0) },
                WAIT_OBJECT_0 | WAIT_ABANDONED
            ),
        "Идёт запуск клиента"
    );
    let result = run();
    unsafe {
        ReleaseMutex(gate.0);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn refuses_competing_clients_and_pending_launch() {
        let mut p = Processes::default();
        assert!(p.ready(false, true).is_ok());
        assert!(p.ready(true, false).is_err());
        assert!(p.ready(true, true).is_err());
        p.official = true;
        assert!(p.ready(false, true).is_err());
        p.rage = 12;
        assert!(p.ready(false, false).is_err());
        p.rage = 0;
        p.game = 34;
        assert!(p.ready(false, false).is_err());
    }
    use std::{path::PathBuf, time::Duration};
    #[test]
    fn stop_only_matching_attempt() {
        let mut pending = Some(("Mirror".to_string(), Instant::now(), "new".into()));
        assert!(!cancel(&mut pending, "old"));
        assert!(cancel(&mut pending, "new"));
        assert!(!cancel(&mut pending, "new"));
    }
    #[test]
    fn rollback() {
        let root = RegKey::predef(HKEY_CURRENT_USER);
        let path = format!(r"Software\Orbit-Test-{}", uuid::Uuid::new_v4());
        let (key, _) = root.create_subkey(&path).unwrap();
        key.set_value("type", &123u32).unwrap();
        assert!(transaction(
            &key,
            &[("type", "steam".into()), ("launch.port", "22005".into())],
            || anyhow::bail!("test")
        )
        .is_err());
        assert_eq!(key.get_value::<u32, _>("type").unwrap(), 123);
        assert!(key.get_raw_value("launch.port").is_err());
        root.delete_subkey_all(&path).unwrap();
    }
    #[test]
    fn endpoints() {
        let mut s = portal::Endpoint {
            host: "mirror.gta5rp.com".into(),
            port: 22005,
            name: "Mirror".into(),
            online: true,
            timestamp: Instant::now(),
        };
        for edition in ["Legacy", "Enhanced"] {
            let game = Game {
                dir: PathBuf::from(edition),
                edition,
                platform: "steam".into(),
                active: false,
            };
            let vals = settings(&s, &game, Path::new(r"C:\RAGEMP\ragemp_v.exe")).unwrap();
            assert!(vals.contains(&("game_v_path", edition.to_string())));
            let mut expired = s.clone();
            expired.timestamp = Instant::now() - Duration::from_secs(181);
            assert!(settings(&expired, &game, Path::new("ragemp_v.exe")).is_err());
            let mut offline = s.clone();
            offline.online = false;
            assert!(settings(&offline, &game, Path::new("ragemp_v.exe")).is_err());
        }
        s.host = "other.example".into();
        assert!(!portal::valid_host(&s.host));
    }
}
