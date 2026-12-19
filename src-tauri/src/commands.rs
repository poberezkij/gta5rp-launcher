//! IPC boundary. Validate commands here and run blocking work off the UI thread.
use crate::{game, hide, platform, portal, preview, refresh, send, start, updates, State, Window};
use anyhow::{ensure, Context, Result};
use serde_json::json;
use std::{path::PathBuf, sync::atomic::Ordering};
use tauri::Manager;
fn open_link(url: &str) -> Result<()> {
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
        .set_file_name("GTA5RP-Launcher-diagnostics.json")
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
    let games = game::scan();
    let data = game::initial(&games);
    let summary = json!({
        "version":crate::VERSION, "editions":game::editions(&games),
        "rage":data["rage"],"official":data["official"],
        "offline":flags.starts_with('1'), "updateFailed":flags.ends_with('1'),
        "cacheBytes":crate::cache::manage(false).ok()
    });
    let text = serde_json::to_string_pretty(&summary)?;
    std::fs::write(path, text)
        .map_err(|_| anyhow::anyhow!("Не удалось сохранить сводку диагностики"))?;
    send(w, json!({"diagnosticSaved":true}));
    Ok(())
}

fn handle(w: &Window, cmd: &str) -> Result<()> {
    let state = w.state::<State>();
    ensure!(
        crate::legal::permitted(&state, cmd),
        "Сначала примите условия использования"
    );
    match cmd {
        "reportsOn" | "reportsOff" => {
            crate::reporting::consent(cmd == "reportsOn")?;
            send(w, json!({"reporting":crate::reporting::enabled()}));
        }
        s if s.starts_with("jsFault:") => crate::reporting::javascript(&s[8..]),
        "integrity" => {
            let result = crate::updates::integrity();
            send(w, json!({"integrity":result.err().map(|e|e.to_string())}));
        }
        "recover" => {
            if let Err(e) = updates::recover(w) {
                send(w, json!({"installError":e.to_string()}));
            }
        }
        "ready" => start(w)?,
        "ownerInbox" => {
            ensure!(!preview() && !state.recovery);
            let folder = crate::hub::inbox().context("Папка сбора недоступна")?;
            let windows = std::env::var_os("SystemRoot").context("Папка Windows недоступна")?;
            std::process::Command::new(PathBuf::from(windows).join("explorer.exe"))
                .arg(folder)
                .status()?;
        }
        "rendered" if state.started.load(Ordering::Acquire) => {
            crate::startup::ready();
            state.rendered.store(true, Ordering::Release);
            updates::signal();
        }
        "focusRage" => game::focus_rage()?,
        s if s.starts_with("stopWait:") => send(w, game::stop_waiting(&state, &s[9..])?),
        "scan" => {
            let games = game::scan();
            let info = game::initial(&games);
            send(
                w,
                json!({"games":games,"rage":info["rage"],"official":info["official"]}),
            );
        }
        s if s.starts_with("closeGame:") => {
            game::request_close(&s[10..])?;
            send(
                w,
                json!({"started":"Запрос отправлен. Подтвердите выход в окне GTA V."}),
            );
        }
        "system" => {
            let mut data = game::system();
            data["reportsPending"] = json!(crate::reporting::pending());
            data["cacheBytes"] = json!(crate::cache::manage(false).ok());
            send(w, data)
        }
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
        "history" => {
            if updates::history(w).is_err() {
                crate::reporting::capture(crate::reporting::Kind::ReleaseCheck);
                updates::report_failure(w)
            }
        }
        "devRefresh" | "projects" | "refresh" => refresh(w, cmd),
        "tray" => hide(w)?,
        "close" => {
            if !state.installing.load(Ordering::Acquire) {
                w.close()?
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
        "autoOn" | "autoOff" | "pickGame" | "pickRage" | "choose" | "official" => {
            game::action(w, cmd)?
        }
        s if s.starts_with("scale:") => {
            let max = if preview() { 150 } else { 120 };
            w.set_zoom(s[6..].parse::<u32>()?.clamp(85, max) as f64 / 100.)?
        }
        s if s.starts_with("cancelDownload:") => {
            state.download.cancel(&s["cancelDownload:".len()..])
        }
        s if s.starts_with("install:") || s.starts_with("installAfter:") => {
            let (action, version) = s.split_once(':').unwrap();
            if let Err(e) = updates::install(w, version, action == "installAfter") {
                let event = crate::reporting::capture_id(crate::reporting::Kind::UpdateInstall);
                send(w, json!({"installError":e.to_string(),"eventId":event}))
            }
        }
        s if s.starts_with("ping:") => send(w, json!({"ping":&s[5..],"ms":ping(&state,&s[5..])})),
        s if s.starts_with("discordProfile:") => {
            let url = crate::hub::discord_profile(&s["discordProfile:".len()..])?;
            if !preview() {
                open_link(&url)?;
            }
        }
        "eventNotice" => {
            if !preview() {
                platform::event_notice(w);
            }
        }
        s if s.starts_with("bulletin:") => {
            let url = &s["bulletin:".len()..];
            ensure!(crate::hub::bulletin_link(url), "Неизвестный источник");
            if !preview() {
                open_link(url)?;
            }
        }
        s if s.starts_with("source:") => {
            let url = &s[7..];
            ensure!(crate::hub::valid_source(url), "Неизвестный источник");
            if !preview() {
                open_link(url)?;
            }
        }
        s if s.starts_with("excerpt:") => send(
            w,
            portal::excerpt(&state, &s[8..])
                .unwrap_or_else(|_| json!({"articleId":&s[8..],"lines":[]})),
        ),
        s if s.starts_with("server") => {
            let (id, edition) = s.split_once(':').context("Выберите версию GTA V")?;
            ensure!(
                matches!(edition, "Legacy" | "Enhanced"),
                "Неизвестная версия GTA V"
            );
            let stale = state
                .servers
                .lock()
                .unwrap()
                .get(id)
                .is_none_or(|s| s.timestamp.elapsed().as_secs() >= 120);
            if stale {
                send(w,portal::fetch(&state,false).context("Не удалось обновить адрес сервера. Проверьте соединение и повторите попытку.")?);
            }
            send(w, game::connect(&state, s)?);
        }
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
    if message == "drag" {
        return window.start_dragging().map_err(|e| e.to_string());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let result = handle(&window, &message);
        if let Err(error) = &result {
            if message.starts_with("server") {
                let id = crate::reporting::launch(&message, &error.to_string());
                send(
                    &window,
                    json!({"error":error.to_string(),"command":message,"eventId":id}),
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
