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
                | "reports"
                | "direct"
                | "settings"
                | "launcher"
                | "developer"
                | "appearance"
                | "community"
                | "release"
                | "releaseLight"
                | "color"
                | "oled"
                | "themeSweep"
                | "profile"
                | "profileLight"
                | "sharing"
                | "news"
                | "article"
                | "movie"
                | "winter"
                | "updates"
                | "servers"
                | "roster"
                | "rosterCrime"
                | "rosterTeam"
                | "agenda"
                | "subscriptions"
                | "recruitment"
                | "faction"
                | "rosterHistory"
                | "daily"
                | "calendar"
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
        let _ = fs::write("rust-preview.json", data.to_string());
        window.app_handle().exit(0);
    }
}
