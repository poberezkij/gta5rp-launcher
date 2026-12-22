//! IPC boundary. Validate commands here and run blocking work off the UI thread.
use crate::{game, hide, platform, portal, preview, refresh, send, start, updates, State, Window};
use anyhow::{ensure, Context, Result};
use serde_json::json;
use std::{path::PathBuf, sync::atomic::Ordering};
use tauri::Manager;
const ISOLATED: &str = "Действие недоступно в безопасном режиме";

// Apply the same allowlist to both dispatch and the typed launch route,
// before queuing any work or looking up a server address.
fn authorize_action(isolated: bool, command: &str) -> Result<(), &'static str> {
    if !isolated
        || matches!(
            command,
            "ready"
                | "rendered"
                | "drag"
                | "min"
                | "max"
                | "close"
                | "system"
                | "cacheSize"
                | "checkPaths"
        )
        || command.starts_with("checkPaths:")
        || command.starts_with("scale:")
    {
        Ok(())
    } else {
        Err(ISOLATED)
    }
}
pub(crate) fn open_link(url: &str) -> Result<()> {
    ensure!(url.starts_with("https://"));
    let ret = unsafe {
        windows_sys::Win32::UI::Shell::ShellExecuteW(
            std::ptr::null_mut(),
            platform::wide("open").as_ptr(),
            platform::wide(url).as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            1,
        )
    };
    ensure!(ret as usize > 32, "Не удалось открыть ссылку");
    Ok(())
}
fn ping(state: &State, id: &str) -> Option<u64> {
    use std::os::windows::process::CommandExt;
    let server = state.servers.lock().ok()?.get(id)?.clone();
    if !server.online || !portal::valid_host(&server.host) {
        return None;
    }
    let path = PathBuf::from(std::env::var_os("SystemRoot")?).join(r"System32\PING.EXE");
    let out = std::process::Command::new(path)
        .args(["-4", "-n", "1", "-w", "1500", &server.host])
        .creation_flags(0x08000000)
        .output()
        .ok()?;
    let text = String::from_utf8_lossy(&out.stdout);
    let line = text.lines().find(|line| line.contains("TTL="))?;
    static RESPONSE: std::sync::LazyLock<regex::Regex> =
        std::sync::LazyLock::new(|| regex::Regex::new(r"[=<](\d+)\D+TTL=").unwrap());
    RESPONSE.captures(line)?[1].parse().ok()
}
fn save_diagnostic(w: &Window, flags: &str) -> Result<()> {
    ensure!(!preview() && matches!(flags, "00" | "01" | "10" | "11"));
    let Some(path) = rfd::FileDialog::new()
        .set_title("Сохранить сводку диагностики")
        .set_file_name("5RP-Launcher-diagnostics.json")
        .add_filter("JSON", &["json"])
        .save_file()
    else {
        return Ok(());
    };
    ensure!(
        path.extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("json")),
        "Выберите файл .json"
    );
    let scan = w.state::<State>().game.scan();
    let inventory = scan.read();
    let summary = json!({
        "version":crate::VERSION, "editions":inventory.editions(),
        "rage":inventory.has_rage(),
        "offline":flags.starts_with('1'), "updateFailed":flags.ends_with('1'),
        "cacheBytes":crate::cache::manage(false).ok()
    });
    let text = serde_json::to_string_pretty(&summary)?;
    std::fs::write(path, text)
        .map_err(|_| anyhow::anyhow!("Не удалось сохранить сводку диагностики"))?;
    send(w, json!({"diagnosticSaved":true}));
    Ok(())
}

fn path_request(cmd: &str) -> Result<Option<&str>> {
    let Some(token) = cmd.strip_prefix("checkPaths:") else {
        return Ok(None);
    };
    ensure!((1..=10).contains(&token.len()) && token.bytes().all(|b| b.is_ascii_digit()));
    Ok(Some(token))
}

fn launch(w: &Window, request: game::LaunchRequest) -> Result<()> {
    let state = w.state::<State>();
    ensure!(
        crate::legal::permitted(&state, "server"),
        "Сначала примите условия использования"
    );
    request.validate()?;
    // Cover the address refresh too, before game::connect sets pending.
    let _gate = state
        .game
        .launch_guard()
        .map_err(|_| anyhow::anyhow!("Идёт запуск или установка обновления"))?;
    let stale = state
        .servers
        .lock()
        .unwrap()
        .get(&request.server_id)
        .is_none_or(|s| s.timestamp.elapsed().as_secs() >= 120);
    if stale {
        let updated = portal::fetch(&state, false).inspect_err(|error| {
            send(
                w,
                json!({
                    "offline": true,
                    "portalIssue": portal::issue(error),
                    "snapshot": crate::cache::saved_servers(),
                }),
            );
        });
        send(
            w,
            updated.context(
                "Не удалось обновить адрес сервера. Обновите список и повторите попытку.",
            )?,
        );
    }
    send(
        w,
        game::connect(&state, request, |stage| {
            send(w, json!({"rageSetupStage":stage}))
        })?,
    );
    state.game.wake();
    Ok(())
}

#[tauri::command]
pub(crate) async fn launch_game(
    window: Window,
    request: game::LaunchRequest,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Некорректная команда".into());
    }
    authorize_action(crate::safe_mode(), "launch_game")?;
    crate::startup::note("server");
    tauri::async_runtime::spawn_blocking(move || launch(&window, request))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

fn handle(w: &Window, cmd: &str) -> Result<()> {
    let state = w.state::<State>();
    ensure!(
        crate::legal::permitted(&state, cmd),
        "Сначала примите условия использования"
    );
    match cmd {
        "repair" => {
            if let Err(e) = updates::repair(w) {
                send(w, json!({"installError":e.to_string()}));
            }
        }
        "previousRelease" => match updates::previous_patch(w) {
            Ok((v, local)) => send(w, json!({"previousPatch":v,"localBackup":local})),
            Err(e) => send(w, json!({"previousError":e.to_string()})),
        },
        s if s.starts_with("recover:") => {
            if let Err(e) = updates::recover(w, &s["recover:".len()..]) {
                send(w, json!({"installError":e.to_string()}));
            }
        }
        "ready" => start(w)?,
        "rendered" if state.started.load(Ordering::Acquire) => {
            crate::startup::ready();
            state.rendered.store(true, Ordering::Release);
            if !crate::safe_mode() {
                updates::signal();
            }
        }
        s if s.starts_with("stopWait:") => send(w, game::stop_waiting(&state.game, &s[9..])?),
        "scan" => {
            let mut paths = state.game.scan().read().paths();
            paths["checkedPaths"] = json!(false);
            send(w, paths);
        }
        s if s == "checkPaths" || s.starts_with("checkPaths:") => {
            let token = path_request(s)?;
            let mut paths = if preview() {
                state.game.scan().read().paths()
            } else {
                game::checked_paths()
            };
            paths["checkedPaths"] = json!(true);
            if let Some(id) = token {
                paths["pathRequest"] = json!(id);
            }
            send(w, paths);
        }
        "system" => send(w, game::system()),
        "cacheSize" => send(w, json!({"cacheSize":crate::cache::manage(false).ok()})),
        s if s.starts_with("saveDiagnostic:") => save_diagnostic(w, &s["saveDiagnostic:".len()..])?,
        "clearCache" => send(w, json!({"cacheBytes":crate::cache::manage(true)?})),
        s if s.starts_with("slotsFree:") => {
            if !preview()
                && state.hidden.load(Ordering::Acquire)
                && state.slots.load(Ordering::Acquire)
            {
                let servers = state.servers.lock().unwrap();
                let names = s[10..]
                    .split(',')
                    .take(8)
                    .filter_map(|id| servers.get(id))
                    .filter(|s| s.online)
                    .map(|s| s.name.clone())
                    .collect::<Vec<_>>()
                    .join(", ");
                drop(servers);
                if !names.is_empty() {
                    platform::slot_notice(w, &names);
                }
            }
        }
        "watchSlots" | "stopSlots" => state.slots.store(cmd == "watchSlots", Ordering::Release),
        "watchReleases" | "stopReleases" => {
            state.watch.store(cmd == "watchReleases", Ordering::Release)
        }
        "history" | "manualHistory" => {
            if updates::history(w, cmd == "manualHistory").is_err() {
                updates::report_failure(w)
            }
        }
        "devRefresh" | "projects" | "refresh" => refresh(w, cmd),
        "tray" => hide(w)?,
        "close" => {
            if !state.installing.load(Ordering::Acquire) {
                if crate::settings::needs_confirmation() {
                    // The WebView already confirmed exit with an outstanding write.
                    w.app_handle().exit(0);
                } else {
                    w.close()?
                }
            }
        }
        "max" => {
            if w.is_maximized()? {
                w.unmaximize()?
            } else {
                w.maximize()?
            }
        }
        "min" => w.minimize()?,
        "autoOn" | "autoOff" | "pickGame" | "pickGame:Legacy" | "pickGame:Enhanced"
        | "pickRage" => game::action(w, cmd)?,
        s if s.starts_with("scale:") => {
            let max = if preview() { 150 } else { 120 };
            w.set_zoom(s[6..].parse::<u32>()?.clamp(85, max) as f64 / 100.)?
        }
        s if s.starts_with("cancelDownload:") => {
            state.download.cancel(&s["cancelDownload:".len()..])
        }
        "cancelDeferred" => {
            state.held_update.lock().unwrap().take();
        }
        s if s.starts_with("install:") || s.starts_with("installAfter:") => {
            let (action, version) = s.split_once(':').unwrap();
            if let Err(e) = updates::install(w, version, action == "installAfter") {
                send(w, json!({"installError":e.to_string()}))
            }
        }
        s if s.starts_with("ping:") => send(w, json!({"ping":&s[5..],"ms":ping(&state,&s[5..])})),
        s if s.starts_with("excerpt:") => {
            let (id, token) = s[8..].split_once(':').unwrap_or((&s[8..], ""));
            ensure!(token.len() <= 20 && token.bytes().all(|b| b.is_ascii_digit()));
            let mut data =
                portal::excerpt(&state, id).unwrap_or_else(|_| json!({"articleId":id,"lines":[]}));
            data["articleRequest"] = json!(token);
            send(w, data)
        }
        s if s.starts_with("server") => launch(w, game::LaunchRequest::legacy(s)?)?,
        _ => {
            let url = portal::link(cmd)
                .map(str::to_string)
                .or_else(|| state.links.lock().unwrap().get(cmd).cloned())
                .context("Неизвестная ссылка")?;
            if !preview() {
                open_link(&url)?
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn dispatch(window: Window, message: String) -> Result<(), String> {
    if window.label() != "main" || message.len() > 160 {
        return Err("Некорректная команда".into());
    }
    authorize_action(crate::safe_mode(), &message)?;
    crate::startup::note(&message);
    if message == "drag" {
        return window.start_dragging().map_err(|e| e.to_string());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let result = handle(&window, &message);
        if let Err(error) = &result {
            if message.starts_with("server") {
                send(
                    &window,
                    json!({"error":error.to_string(),"command":message}),
                );
                return Ok(());
            }
        }
        result
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::{authorize_action, path_request};

    #[test]
    fn isolation_rejects_actions_before_handlers_and_keeps_window_and_checks_available() {
        let mut calls = 0;
        for command in [
            "launch_game",
            "server2:Legacy",
            "server1",
            "refresh",
            "devRefresh",
            "projects",
            "ping:server1",
            "excerpt:post",
            "history",
            "manualHistory",
            "repair",
            "previousRelease",
            "recover:local:1.2.3",
            "install:1.2.3",
            "installAfter:1.2.3",
            "autoOn",
            "autoOff",
            "pickRage",
            "pickGame:Legacy",
            "tray",
            "watchSlots",
            "watchReleases",
            "clearCache",
            "saveDiagnostic:11",
            "unknown-link",
        ] {
            assert!(authorize_action(true, command).map(|_| calls += 1).is_err());
            assert!(authorize_action(false, command).is_ok());
        }
        assert_eq!(calls, 0);
        for command in [
            "ready",
            "rendered",
            "close",
            "min",
            "max",
            "drag",
            "scale:100",
            "system",
            "cacheSize",
            "checkPaths:1",
        ] {
            assert!(authorize_action(true, command).is_ok());
        }
    }

    #[test]
    fn path_checks_allow_only_short_numeric_correlations() {
        assert_eq!(path_request("checkPaths").unwrap(), None);
        assert_eq!(path_request("checkPaths:000231").unwrap(), Some("000231"));
        for cmd in [
            "checkPaths:",
            "checkPaths:12345678901",
            "checkPaths:3:4",
            "checkPaths:abc",
        ] {
            assert!(path_request(cmd).is_err());
        }
    }
}
