//! Windows can start the tray icon without a browser. Create the first window
//! off the tray event handler, then use the normal restore path for its lifetime.
use crate::{background, diagnostics, migration, preview, State};
use anyhow::Result;
use std::sync::{
    atomic::{AtomicU8, Ordering},
    Mutex,
};
use tauri::{
    LogicalSize, LogicalUnit, Manager, PhysicalSize, PhysicalUnit, WebviewUrl,
    WebviewWindowBuilder, WindowEvent, WindowSizeConstraints,
};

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

fn window_bounds(
    work: PhysicalSize<u32>,
    screen: PhysicalSize<u32>,
    dpi: f64,
) -> Option<(LogicalSize<f64>, WindowSizeConstraints)> {
    if work.width == 0
        || work.height == 0
        || work.width > screen.width
        || work.height > screen.height
        || !dpi.is_normal()
        || dpi <= 0.
    {
        return None;
    }
    let work = work.to_logical::<f64>(dpi);
    let size = LogicalSize::new(work.width.min(1320.), work.height.min(820.));
    let limits = WindowSizeConstraints {
        min_width: Some(LogicalUnit(size.width).into()),
        min_height: Some(LogicalUnit(size.height).into()),
        // Fullscreen also covers the taskbar.
        max_width: Some(PhysicalUnit(screen.width).into()),
        max_height: Some(PhysicalUnit(screen.height).into()),
    };
    Some((size, limits))
}

fn monitor_bounds(m: tauri::Monitor) -> Option<(LogicalSize<f64>, WindowSizeConstraints)> {
    window_bounds(m.work_area().size, *m.size(), m.scale_factor())
}

// A monitor change or a programmatic resize can bypass WM_GETMINMAXINFO.
fn constrained_size(
    size: PhysicalSize<u32>,
    min: PhysicalSize<u32>,
    max: PhysicalSize<u32>,
) -> Option<PhysicalSize<u32>> {
    if size.width == 0 || size.height == 0 {
        return None;
    }
    let target = PhysicalSize::new(
        size.width.clamp(min.width, max.width),
        size.height.clamp(min.height, max.height),
    );
    (target != size).then_some(target)
}

fn refresh_bounds(
    window: &crate::Window,
    applied: &Mutex<WindowSizeConstraints>,
    resized: Option<PhysicalSize<u32>>,
) {
    let Ok(Some(monitor)) = window.current_monitor() else {
        return;
    };
    let screen = *monitor.size();
    let dpi = monitor.scale_factor();
    let Some((minimum, next)) = monitor_bounds(monitor) else {
        return;
    };
    // Applying constraints can synchronously trigger another resize.
    let Ok(mut current) = applied.try_lock() else {
        return;
    };
    let changed = *current != next;
    if !changed && resized.is_none() {
        return;
    }
    let Some(size) = resized.or_else(|| window.inner_size().ok()) else {
        return;
    };
    let target = constrained_size(size, minimum.to_physical(dpi), screen);
    if !changed && target.is_none() {
        return;
    }
    // Tao's constraint setter sets the inner size and can unmaximize the window.
    // Leave the previous limits pending until Windows sends the restore event.
    if !matches!(window.is_minimized(), Ok(false))
        || !matches!(window.is_maximized(), Ok(false))
        || !matches!(window.is_fullscreen(), Ok(false))
    {
        return;
    }
    if changed && window.set_size_constraints(next).is_ok() {
        *current = next;
    }
    if let Some(target) = target {
        let _ = window.set_size(target);
    }
}

pub(crate) fn create(app: &tauri::AppHandle) -> Result<()> {
    diagnostics::mark(diagnostics::Stage::WindowStart);
    let state = app.state::<State>();
    let isolated = crate::safe_mode();
    let recovery = state.recovery || isolated;
    let start_in_tray = state.start_in_tray;
    let restart_smoke =
        preview() && state.upgraded && std::env::args().any(|a| a == "--restart-smoke");
    let fallback = LogicalSize::new(1200., 760.);
    let (size, limits) = app.primary_monitor()?.and_then(monitor_bounds).unwrap_or((
        fallback,
        WindowSizeConstraints {
            min_width: Some(LogicalUnit(fallback.width).into()),
            min_height: Some(LogicalUnit(fallback.height).into()),
            ..Default::default()
        },
    ));
    let builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title(crate::branding::TITLE)
        .decorations(false)
        .visible(isolated && !preview())
        .inner_size(size.width, size.height)
        .center()
        .inner_size_constraints(limits)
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
    let applied = Mutex::new(limits);
    // The HWND exists while WebView2 is still being built. A resize during
    // that interval predates our listener, so check the actual client area.
    refresh_bounds(&w, &applied, w.inner_size().ok());
    w.on_window_event(move |event| {
        let resize = |size| {
            if let Some(window) = app.get_webview_window("main") {
                refresh_bounds(&window, &applied, size);
            }
        };
        match event {
            WindowEvent::Resized(size) => resize(Some(*size)),
            WindowEvent::Moved(_) | WindowEvent::ScaleFactorChanged { .. } => resize(None),
            _ => {}
        }
        if let WindowEvent::Focused(focus) = event {
            let state = app.state::<State>();
            state.focused.store(*focus, Ordering::Release);
            if let Some(window) = app.get_webview_window("main") {
                if *focus {
                    refresh_bounds(&window, &applied, window.inner_size().ok());
                }
                background::memory_preference(&window);
            }
            if *focus {
                state.game.wake();
            }
        }
        if let WindowEvent::CloseRequested { api, .. } = event {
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
    fn minimum_matches_startup_and_maximum_matches_full_screen() {
        for (work, screen, dpi, expected) in [
            ((1920, 1040), (1920, 1080), 1., (1320., 820.)),
            ((1920, 1040), (1920, 1080), 1.25, (1320., 820.)),
            ((1920, 1020), (1920, 1080), 1.5, (1280., 680.)),
            ((1366, 728), (1366, 768), 1.25, (1092.8, 582.4)),
            ((1280, 984), (1280, 1024), 1., (1280., 820.)),
            ((1366, 728), (1366, 768), 1., (1320., 728.)),
        ] {
            let (size, limits) = window_bounds(work.into(), screen.into(), dpi).unwrap();
            assert_eq!(size, expected.into());
            assert_eq!(
                limits.min_width.unwrap().to_logical::<f64>(dpi).0,
                size.width
            );
            assert_eq!(
                limits.min_height.unwrap().to_logical::<f64>(dpi).0,
                size.height
            );
            assert_eq!(
                limits.max_width.unwrap().to_physical::<u32>(dpi).0,
                screen.0
            );
            assert_eq!(
                limits.max_height.unwrap().to_physical::<u32>(dpi).0,
                screen.1
            );
        }
    }

    #[test]
    fn corrects_out_of_range_sizes_without_touching_minimized_or_valid_windows() {
        let min = (1320, 820).into();
        let max = (1920, 1080).into();
        assert_eq!(constrained_size((390, 500).into(), min, max), Some(min));
        assert_eq!(constrained_size((4096, 2400).into(), min, max), Some(max));
        assert_eq!(
            constrained_size((1280, 900).into(), min, max),
            Some((1320, 900).into())
        );
        for size in [(0, 0), (0, 600), (1320, 820), (1500, 840), (1920, 1080)] {
            assert_eq!(constrained_size(size.into(), min, max), None);
        }
    }

    #[test]
    fn invalid_monitor_metrics_do_not_replace_existing_limits() {
        let screen = (1920, 1080).into();
        assert!(window_bounds((0, 0).into(), screen, 1.).is_none());
        assert!(window_bounds(screen, (0, 0).into(), 1.).is_none());
        assert!(window_bounds(screen, screen, 0.).is_none());
        assert!(window_bounds(screen, screen, f64::NAN).is_none());
    }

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
