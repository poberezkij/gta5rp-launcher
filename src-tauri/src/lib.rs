use anyhow::{ensure, Context, Result};
use reqwest::blocking::Client;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex, OnceLock,
    },
    thread,
    time::{Duration, Instant},
};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager, WebviewUrl, WebviewWindow as Window, WebviewWindowBuilder,
};
mod cache;
mod game;
mod migration;
mod portal;
mod theme;
mod updates;

const VERSION: &str = env!("CARGO_PKG_VERSION");
#[derive(Default)]
struct State {
    links: Mutex<HashMap<String, String>>,
    servers: Mutex<HashMap<String, portal::Endpoint>>,
    pending: Mutex<Option<(String, Instant)>>,
    package: Mutex<Option<updates::Package>>,
    release_lock: Mutex<()>,
    watch: AtomicBool,
    installing: AtomicBool,
    started: AtomicBool,
    hidden: AtomicBool,
    refreshing: [AtomicBool; 3],
}
fn preview() -> bool {
    std::env::args().any(|a| a == "--preview")
}
fn executable() -> Result<PathBuf> {
    Ok(std::env::current_exe()?)
}
fn folder() -> PathBuf {
    PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap()).join("OrbitGTA5RP")
}
fn client() -> &'static Client {
    static HTTP: OnceLock<Client> = OnceLock::new();
    HTTP.get_or_init(|| {
        Client::builder()
            .user_agent(format!("GTA5RP-Launcher/{VERSION}"))
            .timeout(Duration::from_secs(12))
            .https_only(true)
            .build()
            .unwrap()
    })
}
fn send(w: &Window, msg: Value) {
    let _ = w.emit("orbit", msg);
}
fn refresh(w: &Window, cmd: &str) {
    let state = w.state::<State>();
    let (index, key) = match cmd {
        "projects" => (1, "project"),
        "devRefresh" => (2, "patches"),
        _ => (0, ""),
    };
    let busy = &state.refreshing[index];
    if busy.swap(true, Ordering::AcqRel) {
        return;
    }
    let result = if index == 2 {
        portal::blog(&state)
    } else {
        portal::fetch(&state, index == 1)
    };
    match result {
        Ok(value) => {
            if index != 0 {
                cache::save(key, &value, &state)
            }
            send(w, value);
        }
        Err(_) => {
            if index == 0 {
                state.servers.lock().unwrap().clear();
                send(w, json!({"offline":true}));
            } else {
                let mut data = cache::load(key, &state).unwrap_or_else(|| json!({(key):[]}));
                data["unavailable"] = json!(key);
                send(w, data);
            }
        }
    }
    busy.store(false, Ordering::Release);
}
fn start(w: &Window) -> Result<()> {
    let state = w.state::<State>();
    let games = game::scan();
    send(w, game::initial(&games));
    send(w, json!({"games":games}));
    let desktop = game::desktop()?;
    if !state.started.swap(true, Ordering::AcqRel) {
        let window = w.clone();
        thread::spawn(move || updates::monitor(window));
        let window = w.clone();
        thread::spawn(move || loop {
            let s = window.state::<State>();
            let quiet = s.hidden.load(Ordering::Acquire) && s.pending.lock().unwrap().is_none();
            thread::sleep(Duration::from_millis(if quiet { 7500 } else { 2500 }));
            if let Ok(status) = game::game_status(&window.state::<State>()) {
                send(&window, status)
            }
        });
        if !preview() && std::env::args().any(|a| a == "--tray") {
            hide(w)?
        } else if !preview() {
            w.show()?;
            let _ = w.set_focus();
        }
    }
    send(w, desktop);
    for cmd in ["refresh", "projects", "devRefresh"] {
        let window = w.clone();
        thread::spawn(move || refresh(&window, cmd));
    }
    Ok(())
}
fn hide(w: &Window) -> Result<()> {
    if !w.state::<State>().installing.load(Ordering::Acquire) {
        w.app_handle()
            .tray_by_id("orbit")
            .context("Трей недоступен")?
            .set_visible(true)?;
        w.hide()?;
        w.state::<State>().hidden.store(true, Ordering::Release);
        send(w, json!({"inTray":true}));
    }
    Ok(())
}
fn restore(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        w.state::<State>().hidden.store(false, Ordering::Release);
        send(&w, json!({"inTray":false}));
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
    if let Some(t) = app.tray_by_id("orbit") {
        let _ = t.set_visible(false);
    }
}
fn open_link(url: &str) -> Result<()> {
    ensure!(url.starts_with("https://"));
    let ret = unsafe {
        windows_sys::Win32::UI::Shell::ShellExecuteW(
            std::ptr::null_mut(),
            game::wide("open").as_ptr(),
            game::wide(url).as_ptr(),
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
    regex::Regex::new(r"[=<](\d+)\D+TTL=")
        .ok()?
        .captures(line)?[1]
        .parse()
        .ok()
}
fn handle(w: &Window, cmd: &str) -> Result<()> {
    let state = w.state::<State>();
    match cmd {
        "ready" => start(w)?,
        "rendered" if state.started.load(Ordering::Acquire) => updates::signal(),
        "scan" => send(w, json!({"games":game::scan()})),
        "system" => send(w, game::system()),
        "watchReleases" | "stopReleases" => {
            state.watch.store(cmd == "watchReleases", Ordering::Release)
        }
        "history" => {
            if updates::history(w).is_err() {
                send(w, json!({"releaseError":true}))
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
        "preview" => {}
        "autoOn" | "autoOff" | "pickGame" | "pickRage" | "choose" | "official" | "profit"
        | "pickProfit" => game::action(w, cmd)?,
        s if s.starts_with("scale:") => {
            w.set_zoom(s[6..].parse::<u32>()?.clamp(85, 120) as f64 / 100.)?
        }
        s if s.starts_with("install:") => {
            if let Err(e) = updates::install(w, &s[8..]) {
                send(w, json!({"installError":e.to_string()}))
            }
        }
        s if s.starts_with("ping:") => send(w, json!({"ping":&s[5..],"ms":ping(&state,&s[5..])})),
        s if s.starts_with("excerpt:") => send(
            w,
            portal::excerpt(&state, &s[8..])
                .unwrap_or_else(|_| json!({"articleId":&s[8..],"lines":[]})),
        ),
        s if s.starts_with("server") => send(w, game::connect(&state, s)?),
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
async fn dispatch(window: Window, message: String) -> Result<(), String> {
    if window.label() != "main" || message.len() > 160 {
        return Err("Некорректная команда".into());
    }
    if message == "drag" {
        return window.start_dragging().map_err(|e| e.to_string());
    }
    tauri::async_runtime::spawn_blocking(move || handle(&window, &message))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}
#[tauri::command]
fn capture(window: Window, name: String) {
    if !preview()
        || !matches!(
            name.as_str(),
            "home"
                | "settings"
                | "updates"
                | "servers"
                | "computer"
                | "enhanced"
                | "light"
                | "notifications"
                | "journal"
        )
    {
        return;
    }
    let _ = window.with_webview(move |platform| unsafe {
        use webview2_com::{
            CapturePreviewCompletedHandler,
            Microsoft::Web::WebView2::Win32::COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG,
        };
        let path = game::wide(format!("rust-{name}.png"));
        if let Ok(stream) = windows::Win32::UI::Shell::SHCreateStreamOnFileEx(
            windows_core::PCWSTR(path.as_ptr()),
            0x1011,
            0,
            true,
            None,
        ) {
            if let Ok(view) = platform.controller().CoreWebView2() {
                let handler = CapturePreviewCompletedHandler::create(Box::new(|hr| hr));
                let _ = view.CapturePreview(
                    COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG,
                    &stream,
                    &handler,
                );
            }
        }
    });
}
#[tauri::command]
fn report(window: Window, data: Value) {
    if preview() {
        let _ = fs::write("rust-preview.json", data.to_string());
        window.app_handle().exit(0);
    }
}
// Separate versions may overlap only during the update handshake.
fn instance() -> Result<Option<usize>> {
    use windows_sys::Win32::{Foundation::*, System::Threading::*};
    if preview() && !std::env::args().any(|a| a == "--test-instance") {
        return Ok(None);
    }
    let name = game::wide(format!(r"Local\Orbit-GTA5RP-{}-{}", VERSION, preview()));
    unsafe {
        let h = CreateEventW(std::ptr::null(), 0, 0, name.as_ptr());
        let err = GetLastError();
        ensure!(!h.is_null(), "Не удалось создать событие запуска");
        if err == ERROR_ALREADY_EXISTS {
            SetEvent(h);
            CloseHandle(h);
            return Ok(Some(0));
        }
        Ok(Some(h as usize))
    }
}
fn run() {
    let instance = instance().unwrap_or(None);
    if instance == Some(0) {
        return;
    }

    let mut context = tauri::generate_context!();
    context.assets = Box::new(theme::Theme(context.assets));
    tauri::Builder::default()
        .register_asynchronous_uri_scheme_protocol("covers", |_, request, responder| {
            tauri::async_runtime::spawn_blocking(move || {
                responder.respond(cache::cover(request.uri().query().unwrap_or_default()));
            });
        })
        .manage(State::default())
        .invoke_handler(tauri::generate_handler![
            dispatch,
            report,
            capture,
            migration::legacy
        ])
        .setup(move |app| {
            fs::create_dir_all(folder())?;
            let show = MenuItem::with_id(app, "restore", "Открыть лаунчер", true, None::<&str>)?;
            let exit = MenuItem::with_id(app, "exit", "Выход", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &exit])?;
            let tray = TrayIconBuilder::with_id("orbit")
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("GTA5RP Launcher")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "restore" => restore(app),
                    "exit" if !app.state::<State>().installing.load(Ordering::Acquire) => {
                        app.exit(0)
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if matches!(
                        event,
                        TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        }
                    ) {
                        restore(tray.app_handle())
                    }
                })
                .build(app)?;
            tray.set_visible(false)?;
            let monitor = app.primary_monitor()?;
            let (width, height) = monitor
                .map(|m| {
                    let s = m.work_area().size;
                    let dpi = m.scale_factor();
                    (
                        (s.width as f64 / dpi).min(1320.),
                        (s.height as f64 / dpi).min(820.),
                    )
                })
                .unwrap_or((1200., 760.));
            let w = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("GTA5RP Launcher · Неофициальный")
                .decorations(false)
                .visible(false)
                .inner_size(width, height)
                .center()
                .min_inner_size(width.min(960.), height.min(620.))
                .disable_drag_drop_handler()
                .background_color(tauri::window::Color(16, 16, 18, 255))
                .data_directory(migration::profile()?)
                .initialization_script(format!("window.orbitPreview={};", preview()))
                .on_navigation(|url| {
                    url.port().is_none()
                        && match (url.scheme(), url.host_str()) {
                            ("http", Some("tauri.localhost")) | ("tauri", Some("localhost")) => {
                                matches!(url.path(), "/" | "/index.html")
                            }
                            ("https", Some("orbit.invalid")) => url.path() == "/transfer.html",
                            _ => false,
                        }
                })
                .build()?;
            if let Some(event) = instance {
                let handle = app.handle().clone();
                thread::spawn(move || unsafe {
                    use windows_sys::Win32::{Foundation::*, System::Threading::*};
                    let event = game::Handle(event as HANDLE);
                    while WaitForSingleObject(event.0, INFINITE) == WAIT_OBJECT_0 {
                        if !preview() {
                            restore(&handle)
                        }
                    }
                });
            }
            let app = app.handle().clone();
            w.on_window_event(move |event| {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    if app.state::<State>().installing.load(Ordering::Acquire) {
                        api.prevent_close()
                    }
                }
            });
            Ok(())
        })
        .run(context)
        .expect("GTA5RP Launcher");
}
#[no_mangle]
pub extern "system" fn orbit_start() {
    run()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore]
    fn live() {
        let state = State::default();
        let page = portal::fetch(&state, false).unwrap();
        assert!(!page["list"].as_array().unwrap().is_empty());
        let projects = portal::fetch(&state, true).unwrap();
        assert!(!projects["project"].as_array().unwrap().is_empty());
        let blog = portal::blog(&state).unwrap();
        assert!(blog["patches"].as_array().unwrap().len() > 400);
    }
}
