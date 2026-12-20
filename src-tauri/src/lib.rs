use anyhow::{ensure, Context, Result};
use reqwest::blocking::Client;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    fs,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex, OnceLock,
    },
    thread,
    time::Duration,
};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager, WebviewUrl, WebviewWindow as Window, WebviewWindowBuilder,
};
mod background;
mod blog;
mod cache;
mod commands;
mod game;
mod legal;
mod masterlist;
mod migration;
mod platform;
mod portal;
mod retired;
mod screenshots;
mod settings;
mod startup;
mod updates;

#[cfg(test)]
#[path = "../runtime_file.rs"]
mod runtime_file;
const VERSION: &str = env!("CARGO_PKG_VERSION");
#[derive(Default)]
struct State {
    links: Mutex<HashMap<String, String>>,
    servers: Mutex<HashMap<String, portal::Endpoint>>,
    pending: Mutex<Option<game::Pending>>,
    rage_installer: Mutex<Option<std::os::windows::io::OwnedHandle>>,
    package: Mutex<Option<updates::Package>>,
    rollback_receipt: Mutex<Option<Value>>,
    release_lock: Mutex<()>,
    launch_gate: Mutex<()>,
    held_update: Mutex<Option<updates::HeldPackage>>,
    watch: AtomicBool,
    slots: AtomicBool,
    installing: AtomicBool,
    download: updates::Download,
    started: AtomicBool,
    rendered: AtomicBool,
    accepted: AtomicBool,
    upgraded: bool,
    recovery: bool,
    hidden: AtomicBool,
    focused: AtomicBool,
    start_in_tray: bool,
    poller: OnceLock<thread::Thread>,
    suspended: AtomicBool,
    playing: AtomicBool,
    low_memory: AtomicBool,
    refreshing: [AtomicBool; 3],
    portal: portal::Requests,
    blog: blog::Archive,
}
fn preview() -> bool {
    std::env::args().any(|a| a == "--preview")
}
fn executable() -> Result<PathBuf> {
    Ok(std::env::current_exe()?)
}
fn folder() -> PathBuf {
    let base = PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap());
    let legacy = base.join("OrbitGTA5RP");
    if legacy.join("TauriWebView").exists() || legacy.join("WebView").exists() {
        legacy
    } else {
        base.join("GTA5RP Launcher")
    }
}
fn client() -> &'static Client {
    static HTTP: OnceLock<Client> = OnceLock::new();
    HTTP.get_or_init(|| {
        Client::builder()
            .user_agent(format!("GTA5RP-Launcher/{VERSION}"))
            .pool_max_idle_per_host(2)
            .pool_idle_timeout(Duration::from_secs(25))
            .connect_timeout(Duration::from_secs(5))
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
    match portal::refresh(&state, key) {
        Ok(value) => send(w, state.blog.index(value)),
        Err(error) => {
            let issue = portal::issue(&error);
            if index == 0 {
                send(
                    w,
                    json!({"offline":true,"portalIssue":issue,"snapshot":cache::saved_servers()}),
                );
            } else {
                let mut data = cache::load(key, &state).unwrap_or_else(|| json!({(key):[]}));
                data["unavailable"] = json!(key);
                data["portalIssue"] = json!(issue);
                send(w, state.blog.index(data));
            }
        }
    }
    busy.store(false, Ordering::Release);
}
fn start(w: &Window) -> Result<()> {
    let state = w.state::<State>();
    let desktop = game::desktop()?;
    if !state.started.swap(true, Ordering::AcqRel) {
        if preview() && std::env::args().any(|a| a == "--soak") {
            // Hidden WebView2 windows can throttle JavaScript timers during a long run.
            let window = w.clone();
            let interval = if std::env::args().any(|a| a == "--quick-soak") {
                1
            } else {
                5
            };
            thread::spawn(move || loop {
                thread::sleep(Duration::from_secs(interval));
                if window.emit("preview-tick", ()).is_err() {
                    break;
                }
            });
        }
        let window = w.clone();
        thread::spawn(move || updates::monitor(window));
        let window = w.clone();
        thread::spawn(move || background::monitor(window));
        if state.start_in_tray {
            hide(w)?
        } else if !preview() {
            w.show()?;
            let _ = w.set_focus();
        }
    }
    // The WebView can be interactive before library and process discovery finishes.
    send(w, json!({"shellReady": true}));
    send(w, desktop);
    for cmd in ["refresh", "projects", "devRefresh"] {
        if cmd != "refresh" && state.start_in_tray {
            continue;
        }
        let window = w.clone();
        thread::spawn(move || refresh(&window, cmd));
    }
    let games = game::scan();
    let mut initial = game::initial(&games);
    if let Some(action) = startup::interrupted() {
        initial["uiStall"] = json!(action);
    }
    if state.upgraded {
        initial["releaseNotes"] = json!(include_str!("../../release-notes.md"));
    }
    send(w, initial);
    send(w, json!({"games":games}));
    Ok(())
}
fn suspend(w: &Window, pause: bool) {
    use webview2_com::{
        Microsoft::Web::WebView2::Win32::ICoreWebView2_3, TrySuspendCompletedHandler,
    };
    use windows_core::Interface;
    let window = w.clone();
    let queued = w.with_webview(move |web| unsafe {
        let state = window.state::<State>();
        // A restore can overtake both this dispatch and the async TrySuspend.
        if state.suspended.load(Ordering::Acquire) != pause
            || (pause && !state.hidden.load(Ordering::Acquire))
        {
            return;
        }
        // Hiding the native parent does not toggle the WebView2 controller.
        let controller = web.controller();
        if !pause {
            let _ = controller.SetIsVisible(true);
        }
        let Ok(view) = controller
            .CoreWebView2()
            .and_then(|v| v.cast::<ICoreWebView2_3>())
        else {
            state.suspended.store(false, Ordering::Release);
            return;
        };
        if !pause {
            let _ = view.Resume();
            return;
        }
        if controller.SetIsVisible(false).is_err() {
            state.suspended.store(false, Ordering::Release);
            return;
        }
        let callback_window = window.clone();
        let callback_view = view.clone();
        let callback_controller = controller.clone();
        let handler = TrySuspendCompletedHandler::create(Box::new(move |hr, paused| {
            let state = callback_window.state::<State>();
            if hr.is_err() || !paused {
                let _ = callback_controller.SetIsVisible(true);
                state.suspended.store(false, Ordering::Release);
            } else if !state.hidden.load(Ordering::Acquire)
                || !state.suspended.load(Ordering::Acquire)
            {
                let _ = callback_controller.SetIsVisible(true);
                let _ = callback_view.Resume();
            }
            Ok(())
        }));
        if view.TrySuspend(&handler).is_err() {
            let _ = controller.SetIsVisible(true);
            state.suspended.store(false, Ordering::Release);
        }
    });
    if queued.is_err() {
        w.state::<State>().suspended.store(false, Ordering::Release);
    }
}
fn hide(w: &Window) -> Result<()> {
    if !w.state::<State>().installing.load(Ordering::Acquire) {
        w.app_handle()
            .tray_by_id("orbit")
            .context("Трей недоступен")?
            .set_visible(true)?;
        w.hide()?;
        w.state::<State>().hidden.store(true, Ordering::Release);
        background::memory_preference(w);
        send(w, json!({"inTray":true}));
        if let Some(poller) = w.state::<State>().poller.get() {
            poller.unpark();
        }
    }
    Ok(())
}
fn restore(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let state = w.state::<State>();
        state.hidden.store(false, Ordering::Release);
        state.suspended.store(false, Ordering::Release);
        background::memory_preference(&w);
        suspend(&w, false);
        if let Some(thread) = state.poller.get() {
            thread.unpark();
        }
        send(&w, json!({"inTray":false}));
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
    if let Some(t) = app.tray_by_id("orbit") {
        let _ = t.set_visible(false);
    }
}
// Separate versions may overlap only during the update handshake.
fn instance() -> Result<Option<usize>> {
    use windows_sys::Win32::{Foundation::*, System::Threading::*};
    if preview() && !std::env::args().any(|a| a == "--test-instance") {
        return Ok(None);
    }
    let name = platform::wide(format!(r"Local\GTA5RP-Community-{}", preview()));
    unsafe {
        let h = CreateEventW(std::ptr::null(), 0, 0, name.as_ptr());
        let err = GetLastError();
        ensure!(!h.is_null(), "Не удалось создать событие запуска");
        if err == ERROR_ALREADY_EXISTS && !updates::restarting() {
            SetEvent(h);
            CloseHandle(h);
            return Ok(Some(0));
        }
        Ok(Some(h as usize))
    }
}
fn run() {
    let instance = instance().expect("Не удалось проверить запущенные экземпляры");
    if instance == Some(0) {
        return;
    }

    let accepted = legal::accepted();
    let upgraded = updates::restarting();
    if upgraded && !preview() {
        platform::refresh_launcher_icon();
    }
    if !preview() {
        retired::cleanup();
    }
    let recovery = startup::begin();
    let start_in_tray = !preview() && !recovery && std::env::args().any(|a| a == "--tray");
    let restart_smoke = preview() && upgraded && std::env::args().any(|a| a == "--restart-smoke");
    let context = tauri::generate_context!();
    tauri::Builder::default()
        .register_asynchronous_uri_scheme_protocol("covers", |_, request, responder| {
            tauri::async_runtime::spawn_blocking(move || {
                responder.respond(cache::cover(request.uri().query().unwrap_or_default()));
            });
        })
        .manage(State{recovery,upgraded,start_in_tray,accepted:AtomicBool::new(accepted),..State::default()})
        .invoke_handler(tauri::generate_handler![
            commands::dispatch,
            blog::blog_lines,
            settings::settings_read,
            settings::settings_save,
            masterlist::population,
            legal::agreement,
            screenshots::report,
            screenshots::capture,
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
                .initialization_script(format!(
                    "window.orbitPreview={};window.uiSmoke={};window.previewStarted={};window.soak={};window.shortSoak={};window.quickSoak={};window.safeMode={recovery};window.startInTray={start_in_tray};window.restartSmoke={restart_smoke};",
                    preview(),
                    preview() && std::env::args().any(|a| a == "--ui-smoke"),
                    std::env::var("GTA5RP_PREVIEW_START")
                        .unwrap_or_default()
                        .parse::<u64>()
                        .unwrap_or_default(),
                    preview() && std::env::args().any(|a| a == "--soak"),
                    preview() && std::env::args().any(|a| a == "--short-soak"),
                    preview() && std::env::args().any(|a| a == "--quick-soak")
                ))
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
                    let event = platform::Handle(event as HANDLE);
                    while WaitForSingleObject(event.0, INFINITE) == WAIT_OBJECT_0 {
                        while !handle.state::<State>().rendered.load(Ordering::Acquire) {
                            thread::sleep(Duration::from_millis(50));
                        }
                        if !preview() {
                            restore(&handle)
                        }
                        if let Some(window) = handle.get_webview_window("main") {
                            send(&window, json!({"alreadyRunning":true}));
                        }
                    }
                });
            }
            let app = app.handle().clone();
            w.on_window_event(move |event| {
                if let tauri::WindowEvent::Focused(focus) = event {
                    let state = app.state::<State>();
                    state.focused.store(*focus, Ordering::Release);
                    if let Some(window) = app.get_webview_window("main") {
                        background::memory_preference(&window);
                    }
                    if *focus {
                        if let Some(thread) = state.poller.get() {
                            thread.unpark();
                        }
                    }
                }
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    if app.state::<State>().installing.load(Ordering::Acquire) {
                        api.prevent_close()
                    }
                }
            });
            Ok(())
        })
        .build(context)
        .expect("GTA5RP Launcher")
        .run(|_,event|if matches!(event,tauri::RunEvent::Exit){startup::finish()});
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
        let raw_len = serde_json::to_vec(&blog).unwrap().len();
        let index = state.blog.index(blog);
        let index_len = serde_json::to_vec(&index).unwrap().len();
        println!("Dev Blog IPC: {raw_len} -> {index_len} bytes");
        assert!(index_len < raw_len);
        assert!(index["patches"][1]["bodyRevision"].is_string());
    }
}
