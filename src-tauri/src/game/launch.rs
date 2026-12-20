//! Game state and transactional RAGE MP launch.
use super::library::{rage, scan, Game, Rage, RAGE};
use super::setup;
use super::{
    progress::{Progress, Signals},
    windows::game_window,
};
use crate::{
    platform::{wide, Handle},
    portal, preview, State,
};
use anyhow::{ensure, Context, Result};
use serde_json::{json, Value};
use std::{path::Path, time::Instant};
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
    pub starting: bool,
    signals: Signals,
}

impl Processes {
    // An explicit update may restart over the same already-open game. Never
    // lose a launch that began while the package was being downloaded.
    pub(super) fn blocks_update(&self, allowed_game: u32) -> bool {
        self.starting
            || if self.game == 0 {
                self.rage != 0
            } else {
                self.game != allowed_game
            }
    }

    fn ready(&self, pending: bool) -> Result<()> {
        ensure!(
            !pending,
            "Идёт запуск RAGE MP. Дождитесь открытия окна игры."
        );
        ensure!(
            self.game == 0 && !self.starting,
            "GTA V уже запущена. Переключитесь в окно игры."
        );
        ensure!(
            self.rage == 0,
            "RAGE MP уже запущен. Переключитесь в окно клиента."
        );
        Ok(())
    }
}

pub(super) fn processes() -> Result<Processes> {
    snapshot(false)
}

// Only report presence, never process identifiers, paths or account state.
pub fn store_status() -> Option<Value> {
    let s = snapshot(true).ok()?.signals;
    Some(json!({"steam":s.steam,"egs":s.epic,"rgl":s.rockstar != 0}))
}
fn snapshot(track: bool) -> Result<Processes> {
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
        let mut game = "";
        let mut running = 0;
        let mut pid = 0;
        let mut starting = false;
        let mut signals = Signals::default();
        let mut social_club = Vec::new();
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
            let enhanced = is(b"GTA5_Enhanced.exe");
            if enhanced || is(b"GTA5.exe") {
                if game_window(info.th32ProcessID).is_some() {
                    if enhanced || game.is_empty() {
                        game = if enhanced { "Enhanced" } else { "Legacy" };
                        pid = info.th32ProcessID;
                    }
                } else {
                    starting = true;
                }
            } else if is(b"ragemp_v.exe") {
                running = info.th32ProcessID;
                signals.rage_parent = info.th32ParentProcessID;
            } else if track && is(b"SocialClubHelper.exe") {
                social_club.push((info.th32ProcessID, info.th32ParentProcessID));
            } else if track {
                signals.record(info.th32ProcessID, is);
            }
            more = Process32NextW(handle.0, &mut info);
        }
        ensure!(
            GetLastError() == ERROR_NO_MORE_FILES,
            "Неполный список процессов"
        );
        // The helper may be enumerated before its launcher.
        signals.resolve_store_window(&social_club);
        Ok(Processes {
            edition: game,
            rage: running,
            game: pid,
            starting: starting && pid == 0,
            signals,
        })
    }
}
pub(crate) struct Pending {
    progress: Progress,
    server: String,
    id: String,
    started: Instant,
    last_active: Option<Instant>,
}

impl Pending {
    fn new(server: String, id: String) -> Self {
        Self {
            progress: Progress::default(),
            server,
            id,
            started: Instant::now(),
            last_active: None,
        }
    }

    fn expired(&mut self, now: Instant, active: bool) -> bool {
        if active {
            self.last_active = Some(now);
            return false;
        }
        // Allow handoff from the updater to RAGE MP, then to the game store.
        now.duration_since(self.last_active.unwrap_or(self.started))
            .as_secs()
            >= 90
    }
}

fn cancel(pending: &mut Option<Pending>, token: &str) -> bool {
    if pending.as_ref().is_some_and(|p| p.id == token) {
        if let Some(mut attempt) = pending.take() {
            attempt.progress.release();
        }
        return true;
    }
    false
}
pub fn reveal(state: &State, token: &str) -> Result<()> {
    ensure!(!preview(), "Предпросмотр");
    let mut pending = state.pending.lock().unwrap();
    let p = pending
        .as_mut()
        .filter(|p| p.id == token)
        .context("Запуск уже завершён")?;
    p.progress.reveal();
    Ok(())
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
    let attempt = state.pending.lock().unwrap().as_ref().map(|p| p.id.clone());
    let Processes {
        edition: game,
        rage,
        game: _,
        starting,
        signals,
    } = snapshot(attempt.is_some())?;
    let installer = setup::installer_pid(state);
    let installing = installer.is_some();
    let mut pending = state.pending.lock().unwrap();
    ensure!(
        pending.as_ref().map(|p| &p.id) == attempt.as_ref(),
        "Состояние запуска изменилось"
    );
    let elapsed = pending
        .as_ref()
        .map(|p| p.started.elapsed().as_secs())
        .unwrap_or_default();
    let timeout = game.is_empty()
        && pending
            .as_mut()
            .is_some_and(|p| p.expired(Instant::now(), installing || rage != 0 || starting));
    if let Some(p) = pending.as_mut().filter(|_| game.is_empty()) {
        if timeout {
            p.progress.release();
        } else if elapsed >= 60 {
            p.progress.stop_folding();
        }
        p.progress
            .update(signals, rage, installer.unwrap_or_default(), starting);
    }
    if timeout || !game.is_empty() {
        *pending = None
    }
    Ok(
        json!({"game":game,"gameStarting":starting,"launch":pending.as_ref().map(|p|&p.progress),"rageRunning":rage != 0,"rageInstalling":installing,"elapsed":elapsed,"pending":pending.as_ref().map(|p| &p.server),"waitId":pending.as_ref().map(|p| &p.id),"timedOut":timeout}),
    )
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
fn validate_server(server: &portal::Endpoint) -> Result<()> {
    ensure!(
        server.online,
        "Выбранный сервер сейчас отключён. Обновите список."
    );
    ensure!(
        portal::valid_host(&server.host)
            && server.port > 0
            && server.timestamp.elapsed().as_secs() < 180,
        "Сервер недоступен. Обновите список."
    );
    Ok(())
}

fn settings(
    server: &portal::Endpoint,
    game: &Game,
    exe: &Path,
) -> Result<Vec<(&'static str, String)>> {
    validate_server(server)?;
    let mut values = vec![
        // The GTA5RP updater consumes this one-shot address pair. Leave legacy login settings alone.
        ("launch2.ip", server.host.clone()),
        ("launch2.port", server.port.to_string()),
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
fn launch_server(state: &State, id: &str) -> Result<portal::Endpoint> {
    let server = state
        .servers
        .lock()
        .unwrap()
        .get(id)
        .cloned()
        .context("Выбранный сервер отсутствует в свежем списке GTA5RP. Выбор сохранён. Обновите список или выберите другой сервер.")?;
    validate_server(&server)?;
    Ok(server)
}

pub fn connect(
    state: &State,
    cmd: &str,
    install: bool,
    launcher: usize,
    stage: impl Fn(&str),
) -> Result<Value> {
    ensure!(!preview(), "Запуск отключён в предпросмотре");
    let (id, choice) = cmd.split_once(':').context("Выберите версию")?;
    // Serialise launches using the named gate. Never hold the status lock while
    // scanning disks, writing the registry or waiting for the OS to spawn a client.
    exclusive_launch(|| {
        launch_server(state, id)?;
        let pending = state.pending.lock().unwrap().is_some();
        processes()?.ready(pending)?;
        ensure!(!setup::installing(state), "Обновление RAGE MP уже запущено");
        let game = scan()
            .into_iter()
            .find(|g| g.edition == choice)
            .context("Файлы выбранной версии GTA V не найдены. Проверьте папку в настройках.")?;
        let mut updater = match rage() {
            Rage::Ready(client) => setup::Setup::existing(&client)?,
            Rage::Resume(client) if install => setup::Setup::existing(&client)?,
            Rage::Missing | Rage::Repair if install => {
                stage("download");
                setup::Setup::prepare()?
            }
            _ => anyhow::bail!(
                "Файлы RAGE MP изменились. Снова нажмите «Играть» или выберите другую папку."
            ),
        };
        // A refresh may have invalidated the destination while downloading RAGE MP.
        let server = launch_server(state, id)?;
        let values = settings(&server, &game, &updater.dir.join("updater.exe"))?;
        let before = snapshot(true)?;
        before.ready(false)?;
        let progress = Progress::new(
            game.platform.clone(),
            game.edition,
            before.signals,
            updater.dir.clone(),
            !updater.dir.join("ragemp_v.exe").is_file(),
            launcher,
        );
        let (key, _) = RegKey::predef(HKEY_CURRENT_USER).create_subkey(RAGE)?;
        transaction(&key, &values, || {
            stage("confirm");
            updater.start_after_consent(state)
        })?;
        let id = uuid::Uuid::new_v4().simple().to_string();
        let mut pending = Pending::new(server.name.clone(), id.clone());
        pending.progress = progress;
        pending.progress.updater = setup::installer_pid(state).unwrap_or_default();
        let result = json!({"game":"","pending":server.name,"waitId":id,"launch":&pending.progress,"rageRunning":false,"rageInstalling":true,"elapsed":0});
        *state.pending.lock().unwrap() = Some(pending);
        Ok(result)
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
    fn restart_preserves_launch_and_respects_explicit_updates_during_play() {
        let mut p = Processes::default();
        assert!(!p.blocks_update(0));
        p.rage = 12;
        assert!(p.blocks_update(0));
        p.rage = 0;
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
        p.rage = 12;
        assert!(p.ready(false).is_err());
        p.rage = 0;
        p.starting = true;
        assert!(p.ready(false).is_err());
        p.starting = false;
        p.game = 34;
        assert!(p.ready(false).is_err());
    }
    use std::{path::PathBuf, time::Duration};
    #[test]
    fn stop_only_matching_attempt() {
        let mut pending = Some(Pending::new("Mirror".into(), "new".into()));
        assert!(!cancel(&mut pending, "old"));
        assert!(cancel(&mut pending, "new"));
        assert!(!cancel(&mut pending, "new"));
    }
    #[test]
    fn downloads_do_not_expire_and_client_exit_restarts_grace_period() {
        let mut pending = Pending::new("Mirror".into(), "wait".into());
        let start = pending.started;
        assert!(!pending.expired(start + Duration::from_secs(89), false));
        assert!(pending.expired(start + Duration::from_secs(90), false));
        let end = start + Duration::from_secs(2400);
        assert!(!pending.expired(end, true));
        assert!(!pending.expired(end + Duration::from_secs(5), false));
        assert!(pending.expired(end + Duration::from_secs(90), false));
    }
    #[test]
    fn rollback() {
        let root = RegKey::predef(HKEY_CURRENT_USER);
        let path = format!(r"Software\Orbit-Test-{}", uuid::Uuid::new_v4());
        let (key, _) = root.create_subkey(&path).unwrap();
        key.set_value("type", &123u32).unwrap();
        key.set_value("launch2.ip", &"previous.gta5rp.com").unwrap();
        assert!(transaction(
            &key,
            &[
                ("type", "steam".into()),
                ("launch2.ip", "mirror.gta5rp.com".into()),
                ("launch2.port", "22005".into())
            ],
            || {
                assert_eq!(
                    key.get_value::<String, _>("launch2.ip")?,
                    "mirror.gta5rp.com"
                );
                assert_eq!(key.get_value::<String, _>("launch2.port")?, "22005");
                anyhow::bail!("cancelled")
            }
        )
        .is_err());
        assert_eq!(
            key.get_value::<String, _>("launch2.ip").unwrap(),
            "previous.gta5rp.com"
        );
        assert_eq!(key.get_value::<u32, _>("type").unwrap(), 123);
        assert!(key.get_raw_value("launch2.port").is_err());
        root.delete_subkey_all(&path).unwrap();
    }
    // Opt-in check for a Windows host with both editions. Stops before registry
    // writes, elevation or process creation. No paths or identifiers are logged.
    #[test]
    #[ignore = "requires installed Legacy, Enhanced, RAGE MP and the live server list"]
    fn mirror_installations_read_only() -> Result<()> {
        let state = State::default();
        portal::fetch(&state, false)?;
        let server = state
            .servers
            .lock()
            .unwrap()
            .values()
            .find(|s| s.name.eq_ignore_ascii_case("Mirror"))
            .cloned()
            .context("Mirror missing")?;
        let Rage::Ready(client) = rage() else {
            anyhow::bail!("RAGE MP unavailable");
        };
        let updater = setup::Setup::existing(&client)?;
        let _verified = updater.lock()?;
        let games = scan();
        for edition in ["Legacy", "Enhanced"] {
            let game = games
                .iter()
                .find(|g| g.edition == edition)
                .with_context(|| format!("{edition} not installed"))?;
            let values = settings(&server, game, &updater.dir.join("updater.exe"))?;
            assert!(values.contains(&("launch2.ip", server.host.clone())));
            assert!(values.contains(&("launch2.port", server.port.to_string())));
            assert!(values.contains(&("game_v_path", game.dir.display().to_string())));
        }
        Ok(())
    }

    #[test]
    fn recovered_stats_only_launch_the_exact_requested_server() -> Result<()> {
        let state = State::default();
        assert!(launch_server(&state, "server26").is_err());
        portal::load_servers(&state, &["server26".into()], |url| match url {
            "https://gta5rp.com/" => Ok("<html/>".into()),
            "https://api.gta5rp.com/api/V2/servers/stats?v=2" => Ok(json!([{
                "id": 26, "host": "mirror.gta5rp.com", "port": 22005,
                "name": "Mirror", "status": true, "players": 4, "max_players": 100
            }])
            .to_string()),
            _ => panic!("unexpected source"),
        })?;
        let server = launch_server(&state, "server26")?;
        let game = Game {
            dir: PathBuf::from("Legacy"),
            edition: "Legacy",
            platform: "steam".into(),
            active: false,
        };
        let values = settings(&server, &game, Path::new(r"C:\RAGEMP\updater.exe"))?;
        assert!(values.contains(&("launch2.ip", "mirror.gta5rp.com".into())));
        assert!(values.contains(&("launch2.port", "22005".into())));
        let message = launch_server(&state, "server9").unwrap_err().to_string();
        assert!(message.contains("Выбранный сервер отсутствует"));
        state.servers.lock().unwrap().clear();
        assert!(launch_server(&state, "server26").is_err());
        Ok(())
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
            let vals = settings(&s, &game, Path::new(r"C:\RAGEMP\updater.exe")).unwrap();
            assert!(vals.contains(&("launch2.ip", "mirror.gta5rp.com".to_string())));
            assert!(vals.contains(&("launch2.port", "22005".to_string())));
            assert!(vals.iter().all(|(name, _)| !name.starts_with("launch.")));
            assert!(vals.contains(&("type", "steam".to_string())));
            assert!(vals.contains(&("rage_path", r"C:\RAGEMP".to_string())));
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
