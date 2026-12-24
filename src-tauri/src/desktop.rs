//! Windows can start the tray icon without a browser. Create the first window
//! off the tray event handler, then use the normal restore path for its lifetime.
use crate::{background, diagnostics, migration, preview, State};
use anyhow::Result;
use std::sync::atomic::{AtomicU8, Ordering};
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

const ACTIVE: u8 = 0;
const WAITING: u8 = 1;
const OPENING: u8 = 2;

#[derive(Default)]
pub(crate) struct Gate(AtomicU8);

impl Gate {
    pub fn new(wait: bool) -> Self {
        Self(AtomicU8::new(if wait { WAITING } else { ACTIVE }))
    }

    fn claim(&self) -> Result<(), u8> {
        self.0
            .compare_exchange(WAITING, OPENING, Ordering::AcqRel, Ordering::Acquire)
            .map(|_| ())
    }

    fn complete(&self, success: bool) {
        self.0
            .store(if success { ACTIVE } else { WAITING }, Ordering::Release);
    }

    pub fn deferred(&self) -> bool {
        self.0.load(Ordering::Acquire) != ACTIVE
    }
}

pub(crate) fn open_if_deferred(app: &tauri::AppHandle) -> bool {
    match app.state::<State>().window_gate.claim() {
        Err(ACTIVE) => return false,
        Err(_) => return true,
        Ok(()) => {}
    }
    let handle = app.clone();
    std::thread::spawn(move || {
        let ok = create(&handle).is_ok();
        handle.state::<State>().window_gate.complete(ok);
        if !ok && !preview() {
            rfd::MessageDialog::new()
                .set_title(crate::branding::TITLE)
                .set_level(rfd::MessageLevel::Error)
                .set_description(
                    "Не удалось открыть интерфейс. Повторите попытку через значок в трее.",
                )
                .show();
        }
    });
    true
}

pub(crate) fn create(app: &tauri::AppHandle) -> Result<()> {
    diagnostics::mark(diagnostics::Stage::WindowStart);
    let state = app.state::<State>();
    let isolated = crate::safe_mode();
    let recovery = state.recovery || isolated;
    let start_in_tray = state.start_in_tray;
    let restart_smoke =
        preview() && state.upgraded && std::env::args().any(|a| a == "--restart-smoke");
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
    let builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title(crate::branding::TITLE)
        .decorations(false)
        .visible(isolated && !preview())
        .inner_size(width, height)
        .center()
        .min_inner_size(width.min(960.), height.min(620.))
        .disable_drag_drop_handler()
        .background_color(tauri::window::Color(16, 16, 18, 255));
    let builder = if isolated {
        builder
            .incognito(true)
            .data_directory(crate::folder().join(if preview() {
                "SafePreview"
            } else {
                "SafeWebView"
            }))
            .on_web_resource_request(|_, response| {
                // The normal HTML policy allows direct CDN images and video embeds.
                response.headers_mut().append(
                    tauri::http::header::CONTENT_SECURITY_POLICY,
                    tauri::http::HeaderValue::from_static("img-src 'self'; frame-src 'none'"),
                );
            })
    } else {
        let profile = migration::profile()?;
        builder
            .data_directory(profile.path)
            .initialization_script(format!("window.freshProfile={};", profile.fresh))
    };
    let w = builder
        .initialization_script(format!(
            "window.orbitPreview={};window.uiSmoke={};window.previewStarted={};window.soak={};window.shortSoak={};window.quickSoak={};window.homeSoak={};window.safeMode={recovery};window.isolatedMode={isolated};window.startInTray={start_in_tray};window.restartSmoke={restart_smoke};",
            preview(),
            preview() && std::env::args().any(|a| a == "--ui-smoke"),
            std::env::var("GTA5RP_PREVIEW_START")
                .unwrap_or_default()
                .parse::<u64>()
                .unwrap_or_default(),
            preview() && std::env::args().any(|a| a == "--soak"),
            preview() && std::env::args().any(|a| a == "--short-soak"),
            preview() && std::env::args().any(|a| a == "--quick-soak"),
            preview() && std::env::args().any(|a| a == "--home-soak")
        ))
        .on_navigation(|url| {
            url.port().is_none()
                && match (url.scheme(), url.host_str()) {
                    ("http", Some("tauri.localhost")) | ("tauri", Some("localhost")) => {
                        matches!(url.path(), "/" | "/index.html")
                    }
                    ("https", Some("orbit.invalid")) => !crate::safe_mode() && url.path() == "/transfer.html",
                    _ => false,
                }
        })
        .build()?;
    diagnostics::mark(diagnostics::Stage::WindowReady);
    crate::platform::set_taskbar_icon(&w);
    let app = app.clone();
    w.on_window_event(move |event| {
        if let tauri::WindowEvent::Focused(focus) = event {
            let state = app.state::<State>();
            state.focused.store(*focus, Ordering::Release);
            if let Some(window) = app.get_webview_window("main") {
                background::memory_preference(&window);
            }
            if *focus {
                state.game.wake();
            }
        }
        if let tauri::WindowEvent::CloseRequested { api, .. } = event {
            if app.state::<State>().installing.load(Ordering::Acquire)
                || crate::confirm_pending_exit(&app)
            {
                api.prevent_close()
            }
        }
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_one_restore_opens_a_window_and_failure_is_retryable() {
        let gate = Gate::new(true);
        assert!(gate.deferred());
        assert_eq!(gate.claim(), Ok(()));
        assert_eq!(gate.claim(), Err(OPENING));
        gate.complete(false);
        assert_eq!(gate.claim(), Ok(()));
        gate.complete(true);
        assert!(!gate.deferred());
        assert_eq!(gate.claim(), Err(ACTIVE));
        assert_eq!(Gate::default().claim(), Err(ACTIVE));
    }
}
