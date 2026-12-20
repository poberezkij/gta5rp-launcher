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
                | "scaled"
                | "welcome"
                | "legal"
                | "direct"
                | "rageSetup"
                | "rageRepair"
                | "launchSteps"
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
#[tauri::command]
pub(crate) fn report(window: Window, data: Value) {
    if preview() {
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

fn suspended(window: &Window) -> Option<bool> {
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
                    let _ = tx.send(value.as_bool());
                }
            }
        })
        .ok()?;
    rx.recv_timeout(std::time::Duration::from_secs(2)).ok()
}

fn tray_sample(window: Window, mut data: Value) {
    use std::{sync::atomic::Ordering, thread::sleep, time::Duration};
    let state = window.state::<crate::State>();
    state.hidden.store(true, Ordering::Release);
    state.suspended.store(true, Ordering::Release);
    crate::suspend(&window, true);
    sleep(Duration::from_secs(2));
    data["traySuspended"] = Value::Bool(suspended(&window) == Some(true));
    sleep(Duration::from_secs(24));
    state.hidden.store(false, Ordering::Release);
    state.suspended.store(false, Ordering::Release);
    crate::suspend(&window, false);
    data["trayResumed"] = Value::Bool(suspended(&window) == Some(false));
    let _ = fs::write("rust-preview.json", data.to_string());
    window.app_handle().exit(0);
}
