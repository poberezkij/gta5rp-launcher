#![deny(unused_crate_dependencies)]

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
    Emitter, Manager, WebviewWindow as Window,
};
mod background;
mod blog;
mod branding;
mod cache;
mod commands;
mod desktop;
mod diagnostics;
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
use startup::safe_mode;

const VERSION: &str = env!("CARGO_PKG_VERSION");
#[derive(Default)]
struct State {
    links: Mutex<HashMap<String, String>>,
    servers: Mutex<HashMap<String, portal::Endpoint>>,
    game: game::Session,
    package: Mutex<Option<updates::Package>>,
    rollback_receipt: Mutex<Option<Value>>,
    release_lock: Mutex<()>,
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
    tray_timer: background::TrayTimer,
    focused: AtomicBool,
    idle: AtomicBool,
    budget_probe: Option<screenshots::BudgetProbe>,
    start_in_tray: bool,
    window_gate: desktop::Gate,
    suspended: AtomicBool,
    visibility_retry: AtomicBool,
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
    let _ = emit(w, msg);
}
fn emit(w: &Window, msg: Value) -> tauri::Result<()> {
    diagnostics::observe(&msg);
    w.emit("orbit", msg)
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
    diagnostics::mark(diagnostics::Stage::FrontendReady);
    let state = w.state::<State>();
    if safe_mode() {
        state.started.store(true, Ordering::Release);
        send(w, json!({"shellReady":true,"version":VERSION}));
        return Ok(());
    }
    let desktop = game::desktop()?;
    let scan = state.game.scan();
    state.game.subscribe();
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
                // The tray probe starts only after navigation has finished.
                if window.state::<State>().hidden.load(Ordering::Acquire)
                    || window.emit("preview-tick", ()).is_err()
                {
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
            if let Some(tray) = w.app_handle().tray_by_id("orbit") {
                let _ = tray.set_visible(false);
            }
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
    let inventory = scan.read();
    let mut initial = inventory.initial();
    if let Some(action) = startup::interrupted() {
        initial["uiStall"] = json!(action);
    }
    if state.upgraded {
        initial["releaseNotes"] = json!(include_str!("../../release-notes.md"));
    }
    send(w, initial);
    send(w, json!({"games":inventory.games}));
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
        if state.suspended.load(Ordering::Acquire) != pause {
            return;
        }
        // Hiding the native parent does not toggle the WebView2 controller.
        let controller = web.controller();
        let Ok(view) = controller
            .CoreWebView2()
            .and_then(|v| v.cast::<ICoreWebView2_3>())
        else {
            state.suspended.store(false, Ordering::Release);
            background::apply_visibility(&state, &controller, None);
            return;
        };
        if !pause || background::wants_visible(&state) {
            state.suspended.store(false, Ordering::Release);
            background::apply_visibility(&state, &controller, Some(&view));
            return;
        }
        if controller.SetIsVisible(false).is_err() {
            state.suspended.store(false, Ordering::Release);
            background::apply_visibility(&state, &controller, None);
            return;
        }
        let callback_window = window.clone();
        let callback_view = view.clone();
        let callback_controller = controller.clone();
        let handler = TrySuspendCompletedHandler::create(Box::new(move |hr, paused| {
            let state = callback_window.state::<State>();
            let asleep = hr.is_ok() && paused;
            if !background::keep_suspended(&state, asleep) {
                background::apply_visibility(
                    &state,
                    &callback_controller,
                    asleep.then_some(&callback_view),
                );
            }
            Ok(())
        }));
        if view.TrySuspend(&handler).is_err() {
            state.suspended.store(false, Ordering::Release);
            background::apply_visibility(&state, &controller, None);
        }
    });
    if queued.is_err() {
        let state = w.state::<State>();
        if pause {
            state.suspended.store(false, Ordering::Release);
        } else {
            state.visibility_retry.store(true, Ordering::Release);
        }
    }
}
fn hide(w: &Window) -> Result<()> {
    if !w.state::<State>().installing.load(Ordering::Acquire) {
        w.app_handle()
            .tray_by_id("orbit")
            .context("Трей недоступен")?
            .set_visible(true)?;
        w.hide()?;
        background::set_tray(w, true);
    }
    Ok(())
}
fn confirm_pending_exit(app: &tauri::AppHandle) -> bool {
    if settings::restoring() {
        return true;
    }
    if !settings::needs_confirmation() {
        return false;
    }
    let Some(w) = app.get_webview_window("main") else {
        return false;
    };
    restore(app);
    send(&w, json!({"exitRequested": true}));
    true
}

fn restore(app: &tauri::AppHandle) {
    if desktop::open_if_deferred(app) || preview() {
        return;
    }
    if let Some(w) = app.get_webview_window("main") {
        background::set_tray(&w, false);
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
        if err == ERROR_ALREADY_EXISTS && (!updates::restarting() || startup::requested()) {
            SetEvent(h);
            CloseHandle(h);
            return Ok(Some(0));
        }
        Ok(Some(h as usize))
    }
}
pub fn run(started: std::time::Instant) {
    diagnostics::init(started);
    let instance = instance().expect("Не удалось проверить запущенные экземпляры");
    if instance == Some(0) {
        return;
    }

    let upgraded = !startup::requested() && updates::restarting();
    let recovery = startup::begin(upgraded);
    let accepted = legal::accepted();
    if upgraded && !preview() {
        platform::refresh_launcher_icon();
    }
    if !preview() && !safe_mode() {
        retired::cleanup();
    }
    let tray_check =
        !safe_mode() && preview() && std::env::args().any(|arg| arg == "--tray-start-smoke");
    let tray_requested = !safe_mode()
        && !preview()
        && !recovery
        && !upgraded
        && std::env::args().any(|a| a == "--tray");
    // Active slot alerts need the JS poller. Do not defer agreement, migration,
    // a recovery screen or the restart acknowledgement after an update.
    let defer = tray_check || (tray_requested && accepted && settings::can_defer_window(&folder()));
    let start_in_tray = tray_requested && !defer;
    // Simulate focus for both navigation and reading, without activating
    // a test window on the real desktop.
    let probe = !safe_mode() && preview() && std::env::args().any(|arg| arg == "--soak");
    let context = tauri::generate_context!();
    tauri::Builder::default()
        .register_asynchronous_uri_scheme_protocol("covers", |_, request, responder| {
            if safe_mode() {
                responder.respond(
                    tauri::http::Response::builder()
                        .status(403)
                        .body(Vec::<u8>::new())
                        .unwrap(),
                );
                return;
            }
            tauri::async_runtime::spawn_blocking(move || {
                responder.respond(cache::cover(request.uri().query().unwrap_or_default()));
            });
        })
        .manage(State {
            recovery,
            upgraded,
            start_in_tray,
            window_gate: desktop::Gate::new(defer),
            focused: AtomicBool::new(probe),
            budget_probe: probe.then(screenshots::BudgetProbe::default),
            accepted: AtomicBool::new(accepted),
            ..State::default()
        })
        .invoke_handler(tauri::generate_handler![
            commands::dispatch,
            commands::launch_game,
            background::idle_window,
            blog::blog_lines,
            settings::settings_read,
            settings::settings_save,
            settings::settings_recovery,
            settings::settings_restore,
            diagnostics::diagnostic_report,
            diagnostics::diagnostic_save,
            diagnostics::diagnostic_close,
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
                .tooltip(branding::TITLE)
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "restore" => restore(app),
                    "exit"
                        if !app.state::<State>().installing.load(Ordering::Acquire)
                            && !confirm_pending_exit(app) =>
                    {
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
            tray.set_visible(defer && !tray_check)?;
            diagnostics::mark(diagnostics::Stage::CoreReady);
            if defer {
                startup::ready();
                if tray_check {
                    screenshots::wake_deferred(app.handle().clone());
                }
            } else {
                desktop::create(app.handle())?;
            }
            if let Some(event) = instance {
                let handle = app.handle().clone();
                thread::spawn(move || unsafe {
                    use windows_sys::Win32::{Foundation::*, System::Threading::*};
                    let event = platform::Handle(event as HANDLE);
                    while WaitForSingleObject(event.0, INFINITE) == WAIT_OBJECT_0 {
                        if handle.state::<State>().window_gate.deferred() {
                            restore(&handle);
                            continue;
                        }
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

            Ok(())
        })
        .build(context)
        .expect(branding::TITLE)
        .run(|_, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                startup::finish()
            }
        });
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
