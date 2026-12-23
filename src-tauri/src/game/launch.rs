//! Game state and transactional RAGE MP launch.
mod recovery;
use super::diagnostics::verify_game;
use super::library::{rage, scan, Game, Rage, RAGE};
use super::processes::{processes, Processes};
use super::{setup, Session};
use crate::{
    platform::{wide, Handle},
    portal, preview, State,
};
use anyhow::{ensure, Context, Result};
use recovery::transaction;
use serde_json::{json, Value};
use std::{path::Path, time::Instant};
use windows_sys::Win32::{Foundation::*, System::Threading::*};
use winreg::{enums::HKEY_CURRENT_USER, RegKey};
pub(crate) struct Pending {
    server: String,
    id: String,
    started: Instant,
    last_active: Option<Instant>,
}

impl Pending {
    fn new(server: String, id: String) -> Self {
        Self {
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
        *pending = None;
        return true;
    }
    false
}
pub(crate) fn stop_waiting(state: &Session, token: &str) -> Result<Value> {
    ensure!(!preview(), "Предпросмотр");
    let cancelled = cancel(&mut state.pending.lock().unwrap(), token);
    let mut snapshot = game_status(state)?;
    if cancelled && snapshot["game"] == "" {
        snapshot["cancelled"] = json!(token);
    }
    Ok(snapshot)
}
pub(crate) fn game_status(state: &Session) -> Result<Value> {
    let attempt = state.pending.lock().unwrap().as_ref().map(|p| p.id.clone());
    let current = processes()?;
    let installing = setup::installing(state);
    let mut pending = state.pending.lock().unwrap();
    ensure!(
        pending.as_ref().map(|p| &p.id) == attempt.as_ref(),
        "Состояние запуска изменилось"
    );
    Ok(status(&mut pending, current, installing, Instant::now()))
}

fn status(
    pending: &mut Option<Pending>,
    current: Processes,
    installing: bool,
    now: Instant,
) -> Value {
    let timeout = current.game == 0
        && pending
            .as_mut()
            .is_some_and(|p| p.expired(now, installing || current.rage || current.starting));
    if timeout || current.game != 0 {
        *pending = None;
    }
    json!({
        "game": current.edition,
        "gameStarting": current.starting,
        "rageRunning": current.rage,
        "rageInstalling": installing,
        "pending": pending.as_ref().map(|p| &p.server),
        "waitId": pending.as_ref().map(|p| &p.id),
        "timedOut": timeout
    })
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

#[derive(Debug, serde::Deserialize, PartialEq)]
enum GameEdition {
    Legacy,
    Enhanced,
}

impl GameEdition {
    fn installed(&self, games: Vec<Game>) -> Result<Game> {
        let game = self.select(games)?;
        verify_game(&game)?;
        Ok(game)
    }

    fn select(&self, games: Vec<Game>) -> Result<Game> {
        let choice = match self {
            Self::Legacy => "Legacy",
            Self::Enhanced => "Enhanced",
        };
        games
            .into_iter()
            .find(|g| g.edition == choice)
            .context("Файлы выбранной версии GTA V не найдены. Проверьте папку в настройках.")
    }
}

#[derive(Debug, serde::Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct LaunchRequest {
    pub(crate) server_id: String,
    edition: GameEdition,
    install_if_missing: bool,
}

impl LaunchRequest {
    pub(crate) fn validate(&self) -> Result<()> {
        ensure!(
            self.server_id.strip_prefix("server").is_some_and(|suffix| {
                (1..=6).contains(&suffix.len()) && suffix.bytes().all(|n| n.is_ascii_digit())
            }),
            "Некорректный идентификатор сервера"
        );
        Ok(())
    }

    pub(crate) fn legacy(message: &str) -> Result<Self> {
        let (target, install_if_missing) = message
            .strip_suffix(":setup")
            .map_or((message, false), |m| (m, true));
        let (id, name) = target.split_once(':').context("Выберите версию GTA V")?;
        let edition = match name {
            "Legacy" => GameEdition::Legacy,
            "Enhanced" => GameEdition::Enhanced,
            _ => anyhow::bail!("Неизвестная версия GTA V"),
        };
        Ok(Self {
            server_id: id.into(),
            edition,
            install_if_missing,
        })
    }
}

pub(crate) fn connect(
    state: &State,
    request: LaunchRequest,
    stage: impl Fn(&str),
) -> Result<Value> {
    ensure!(!preview(), "Запуск отключён в предпросмотре");
    let id = request.server_id.as_str();
    let install = request.install_if_missing;
    // Serialise launches using the named gate. Never hold the status lock while
    // scanning disks, writing the registry or waiting for the OS to spawn a client.
    exclusive_launch(|| {
        launch_server(state, id)?;
        let pending = state.game.pending.lock().unwrap().is_some();
        processes()?.ready(pending)?;
        ensure!(
            !setup::installing(&state.game),
            "Обновление RAGE MP уже запущено"
        );
        // Discovery itself reads rage_path and game_v_path.
        recovery::recover_previous_launch()?;
        let game = request.edition.installed(scan())?;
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
        verify_game(&game)?;
        let values = settings(&server, &game, &updater.dir.join("updater.exe"))?;
        processes()?.ready(false)?;
        let (key, _) = RegKey::predef(HKEY_CURRENT_USER).create_subkey(RAGE)?;
        transaction(&key, &values, || {
            stage("confirm");
            updater.start_after_consent(&state.game)
        })?;
        let id = uuid::Uuid::new_v4().simple().to_string();
        let mut pending = state.game.pending.lock().unwrap();
        *pending = Some(Pending::new(server.name, id));
        Ok(status(
            &mut pending,
            Processes::default(),
            true,
            Instant::now(),
        ))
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
    use std::{path::PathBuf, time::Duration};
    #[test]
    fn typed_launch_matches_legacy_and_requires_explicit_installation() {
        for (edition, setup, suffix) in [("Legacy", false, ""), ("Enhanced", true, ":setup")] {
            let input = json!({"serverId":"server26","edition":edition,"installIfMissing":setup});
            let request: LaunchRequest = serde_json::from_value(input).unwrap();
            request.validate().unwrap();
            assert_eq!(
                request,
                LaunchRequest::legacy(&format!("server26:{edition}{suffix}")).unwrap()
            );
        }
        for input in [
            json!({"serverId":"server26","edition":"Legacy"}),
            json!({"serverId":"server26","edition":"Other","installIfMissing":true}),
            json!({"serverId":"server26","edition":"Legacy","installIfMissing":false,"extra":1}),
        ] {
            assert!(serde_json::from_value::<LaunchRequest>(input).is_err());
        }
        for name in ["server", "bad", "server1234567", "server+1"] {
            assert!(LaunchRequest::legacy(&format!("{name}:Legacy"))
                .unwrap()
                .validate()
                .is_err());
        }
        assert!(LaunchRequest::legacy("server26:Legacy:setup:setup").is_err());
    }

    #[test]
    fn unchanged_wait_does_not_send_timers_and_game_ends_wait() {
        let p = Pending::new("Mirror".into(), "wait".into());
        let start = p.started;
        let mut pending = Some(p);
        let running = || Processes {
            rage: true,
            ..Default::default()
        };
        let first = status(&mut pending, running(), false, start);
        assert!(first.get("launch").is_none() && first.get("elapsed").is_none());
        assert_eq!(first["waitId"], "wait");
        assert_eq!(
            first,
            status(
                &mut pending,
                running(),
                false,
                start + Duration::from_secs(120)
            )
        );
        let game = Processes {
            game: 17,
            edition: "Legacy",
            ..running()
        };
        let ready = status(&mut pending, game, false, start + Duration::from_secs(121));
        assert_eq!(ready["game"], "Legacy");
        assert!(ready["waitId"].is_null() && pending.is_none());
        assert_eq!(ready["timedOut"], false);
    }

    #[test]
    fn slow_install_and_handoff_preserve_timeout_and_clear_it_once() {
        let p = Pending::new("Mirror".into(), "wait".into());
        let now = p.started + Duration::from_secs(200);
        let mut pending = Some(p);
        let install = status(&mut pending, Processes::default(), true, now);
        assert_eq!(install["pending"], "Mirror");
        let later = now + Duration::from_secs(90);
        let timeout = status(&mut pending, Processes::default(), false, later);
        assert_eq!(timeout["timedOut"], true);
        assert!(pending.is_none());
        assert_eq!(
            status(&mut pending, Processes::default(), false, later)["timedOut"],
            false
        );
    }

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
                ("launch2.ip", "mirror.gta5rp.com".into()),
                ("launch2.port", "22005".into()),
                ("rage_path", r"C:\RAGEMP".into()),
                ("game_v_path", r"C:\GTA".into()),
                ("type", "steam".into())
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
        check_mirror(&["Legacy", "Enhanced"])
    }

    #[test]
    #[ignore = "requires installed Legacy, RAGE MP and the live server list"]
    fn mirror_installations_read_only_legacy() -> Result<()> {
        check_mirror(&["Legacy"])
    }

    fn check_mirror(editions: &[&str]) -> Result<()> {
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
        for &edition in editions {
            let game = games
                .iter()
                .find(|g| g.edition == edition)
                .with_context(|| format!("{edition} not installed"))?;
            verify_game(game)?;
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
    fn installed_edition_requires_readable_game_headers_before_setup() -> Result<()> {
        use std::fs;
        let root = std::env::temp_dir().join(uuid::Uuid::new_v4().simple().to_string());
        fs::create_dir(&root)?;
        for (edition, name, file) in [
            (GameEdition::Legacy, "Legacy", "GTA5.exe"),
            (GameEdition::Enhanced, "Enhanced", "GTA5_Enhanced.exe"),
        ] {
            let path = root.join(file);
            let candidates = || {
                vec![Game {
                    dir: root.clone(),
                    edition: name,
                    platform: "steam".into(),
                    active: false,
                }]
            };
            fs::write(&path, b"MZ")?;
            assert!(edition.installed(candidates()).is_err());
            fs::write(&path, super::super::diagnostics::game_fixture())?;
            let game = edition.installed(candidates())?;
            assert_eq!(game.edition, name);
            fs::write(root.join("ragemp_v.exe"), b"multiplayer")?;
            assert!(edition.installed(candidates()).is_err());
            fs::remove_file(root.join("ragemp_v.exe"))?;
            fs::remove_file(path)?;
            assert!(edition.installed(candidates()).is_err());
        }
        fs::remove_dir(root)?;
        Ok(())
    }

    #[test]
    fn selected_edition_alone_supplies_rage_settings() -> Result<()> {
        let server = portal::Endpoint {
            host: "mirror.gta5rp.com".into(),
            port: 22005,
            name: "Mirror".into(),
            online: true,
            timestamp: Instant::now(),
        };
        let legacy = || Game {
            dir: PathBuf::from(r"D:\Games\GTA V"),
            edition: "Legacy",
            platform: "egs".into(),
            active: false,
        };
        let enhanced = || Game {
            dir: PathBuf::from(r"E:\Игры\GTA V Enhanced"),
            edition: "Enhanced",
            platform: "rgl".into(),
            active: true,
        };
        assert!(GameEdition::Legacy.select(vec![enhanced()]).is_err());
        assert!(GameEdition::Enhanced.select(vec![legacy()]).is_err());
        for (edition, expected) in [
            (GameEdition::Legacy, legacy()),
            (GameEdition::Enhanced, enhanced()),
        ] {
            for games in [vec![legacy(), enhanced()], vec![enhanced(), legacy()]] {
                let selected = edition.select(games)?;
                let values = settings(&server, &selected, Path::new(r"C:\RAGE MP\updater.exe"))?;
                assert_eq!(
                    values,
                    vec![
                        ("launch2.ip", server.host.clone()),
                        ("launch2.port", server.port.to_string()),
                        ("rage_path", r"C:\RAGE MP".into()),
                        ("game_v_path", expected.dir.display().to_string()),
                        ("type", expected.platform.clone()),
                    ]
                );
            }
        }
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
