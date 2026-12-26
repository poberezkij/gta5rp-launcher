//! Capture only named views from the isolated preview profile.
use crate::{platform, preview, Window};
use serde_json::Value;
use std::fs;
use tauri::Manager;
#[tauri::command]
pub(crate) fn capture(window: Window, name: String) {
    if !preview()
        || !matches!(
            name.as_str(),
            "home"
                | "fullscreen"
                | "scaled"
                | "welcome"
                | "legal"
                | "direct"
                | "rageSetup"
                | "rageRepair"
                | "launchPending"
                | "settings"
                | "launcher"
                | "paths"
                | "transfer"
                | "developer"
                | "appearance"
                | "community"
                | "release"
                | "releaseLight"
                | "oled"
                | "themeSweep"
                | "profile"
                | "profileLight"
                | "news"
                | "article"
                | "organizations"
                | "archiveCover"
                | "movie"
                | "winter"
                | "updates"
                | "servers"
                | "daily"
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
        let path = platform::wide(format!("rust-{name}.png"));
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
#[derive(Default)]
pub(crate) struct BudgetProbe {
    low: std::sync::atomic::AtomicBool,
    restored: std::sync::atomic::AtomicBool,
}

impl BudgetProbe {
    pub(crate) fn observe(
        &self,
        controller: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Controller,
    ) {
        use std::sync::atomic::Ordering;
        use webview2_com::Microsoft::Web::WebView2::Win32::{
            ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
        };
        use windows_core::Interface;
        unsafe {
            let Ok(view) = controller
                .CoreWebView2()
                .and_then(|v| v.cast::<ICoreWebView2_19>())
            else {
                return;
            };
            let mut level = COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL;
            if view.MemoryUsageTargetLevel(&mut level).is_ok() {
                if level == COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW {
                    self.low.store(true, Ordering::Release);
                } else if level == COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
                    && self.low.load(Ordering::Acquire)
                {
                    self.restored.store(true, Ordering::Release);
                }
            }
        }
    }
}

fn window_icons_ready(window: &Window) -> bool {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        SendMessageTimeoutW, ICON_BIG, ICON_SMALL, SMTO_ABORTIFHUNG, WM_GETICON,
    };
    let Ok(hwnd) = window.hwnd() else {
        return false;
    };
    [ICON_SMALL, ICON_BIG].into_iter().all(|kind| {
        let mut icon = 0;
        unsafe {
            SendMessageTimeoutW(
                hwnd.0,
                WM_GETICON,
                kind as usize,
                0,
                SMTO_ABORTIFHUNG,
                250,
                &mut icon,
            ) != 0
                && icon != 0
        }
    })
}

#[tauri::command]
pub(crate) fn report(window: Window, mut data: Value) {
    if preview() {
        if let Some(row) = data.as_object_mut() {
            row.insert(
                "httpBodyBytes".into(),
                crate::cache::preview_http_bytes().into(),
            );
            if std::env::args().any(|arg| arg == "--startup-timing") {
                let millis = |key| std::env::var(key).ok()?.parse::<u64>().ok();
                row.insert(
                    "bootstrap".into(),
                    serde_json::json!({
                        "entryUtcMs": millis("GTA5RP_PREVIEW_START"),
                        "kind": "linked"
                    }),
                );
            }
            row.insert(
                "windowIcons".into(),
                Value::Bool(window_icons_ready(&window)),
            );
        }
        if let Some(probe) = &window.state::<crate::State>().budget_probe {
            if let Some(row) = data.as_object_mut() {
                row.insert(
                    "budgetRestored".into(),
                    Value::Bool(probe.restored.load(std::sync::atomic::Ordering::Acquire)),
                );
            }
        }
        if std::env::args().any(|arg| arg == "--tray-smoke")
            && data.get("error").is_none_or(Value::is_null)
        {
            // Exercise the real suspension path without creating a visible tray
            // icon, running the game or accessing the installed user's profile.
            std::thread::spawn(move || tray_sample(window, data));
            return;
        }
        let _ = fs::write("rust-preview.json", data.to_string());
        window.app_handle().exit(0);
    }
}

pub(crate) fn wake_deferred(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(11));
        if app.get_webview_window("main").is_some() {
            let _ = fs::write(
                "rust-preview.json",
                r#"{"error":"Window created before first restore"}"#,
            );
            app.exit(1);
            return;
        }
        crate::restore(&app);
        crate::restore(&app);
    });
}

fn controller_state(window: &Window) -> Option<(bool, bool)> {
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2_3;
    use windows_core::Interface;
    let (tx, rx) = std::sync::mpsc::channel();
    window
        .with_webview(move |web| unsafe {
            if let Ok(view) = web
                .controller()
                .CoreWebView2()
                .and_then(|v| v.cast::<ICoreWebView2_3>())
            {
                let mut value = windows_core::BOOL::default();
                if view.IsSuspended(&mut value).is_ok() {
                    let mut visible = windows_core::BOOL::default();
                    if web.controller().IsVisible(&mut visible).is_ok() {
                        let _ = tx.send((visible.as_bool(), value.as_bool()));
                    }
                }
            }
        })
        .ok()?;
    rx.recv_timeout(std::time::Duration::from_secs(2)).ok()
}

fn tray_sample(window: Window, mut data: Value) {
    use std::{sync::atomic::Ordering, thread::sleep, time::Duration};
    let state = window.state::<crate::State>();
    crate::background::set_tray(&window, true);
    sleep(crate::background::TRAY_GRACE);
    if state.tray_timer.ready() {
        state.suspended.store(true, Ordering::Release);
        crate::suspend(&window, true);
    }
    sleep(Duration::from_secs(2));
    data["traySuspended"] = Value::Bool(controller_state(&window) == Some((false, true)));
    sleep(Duration::from_secs(12));
    // A game transition wakes the document without restoring its window.
    if state.suspended.swap(false, Ordering::AcqRel) {
        crate::suspend(&window, false);
    }
    let background = controller_state(&window) == Some((false, false));
    crate::background::set_slots(&window, true);
    let watching = controller_state(&window) == Some((true, false));
    crate::background::set_slots(&window, false);
    let stopped = controller_state(&window) == Some((false, false));
    let background_ok = background && watching && stopped;
    data["trayBackground"] = Value::Bool(background_ok);
    crate::background::set_tray(&window, false);
    let awake = controller_state(&window) == Some((true, false));
    // A quick restore must work even when TrySuspend was never called.
    crate::background::set_tray(&window, true);
    let hidden = controller_state(&window) == Some((false, false));
    crate::background::set_tray(&window, false);
    data["trayResumed"] = Value::Bool(
        background_ok && awake && hidden && controller_state(&window) == Some((true, false)),
    );
    let _ = fs::write("rust-preview.json", data.to_string());
    window.app_handle().exit(0);
}
