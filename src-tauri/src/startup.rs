//! A missing clean exit is a hint, not proof of a crash. Offer isolation before starting services.
use crate::{folder, preview};
use std::{
    fs,
    io::Read,
    path::Path,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    time::{Duration, Instant},
};

// Store only fixed categories. Never persist IPC payloads, local paths or server names.
const ACTIONS: &[&str] = &[
    "ожидание",
    "запуск игры",
    "проверка путей",
    "обновления",
    "список серверов",
    "новости",
    "параметры окна",
    "диагностика",
    "запуск интерфейса",
];
static LAST: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
static INTERRUPTED: std::sync::OnceLock<usize> = std::sync::OnceLock::new();
static SAFE_MODE: std::sync::OnceLock<bool> = std::sync::OnceLock::new();

pub(crate) fn requested() -> bool {
    std::env::args_os().any(|arg| arg == "--safe-mode")
}

pub(crate) fn safe_mode() -> bool {
    SAFE_MODE.get().copied().unwrap_or_default()
}

fn category(command: &str) -> Option<usize> {
    Some(match command.split(':').next()? {
        key if key.starts_with("server") => 1,
        "pickGame" | "pickRage" | "scan" | "checkPaths" => 2,
        "history" | "manualHistory" | "previousRelease" | "repair" | "recover" | "install"
        | "installAfter" => 3,
        "refresh" => 4,
        "excerpt" | "projects" | "devRefresh" => 5,
        "drag" | "scale" | "tray" | "min" | "max" | "close" => 6,
        "system" | "saveDiagnostic" | "clearCache" => 7,
        "ready" => 8,
        _ => return None,
    })
}

pub(crate) fn note(command: &str) {
    if let Some(code) = category(command) {
        LAST.store(code, Ordering::Relaxed);
    }
}
pub(crate) fn interrupted() -> Option<&'static str> {
    INTERRUPTED
        .get()
        .and_then(|code| ACTIONS.get(*code))
        .copied()
}

#[derive(Debug, PartialEq)]
enum Boot {
    Starting(u8),
    Hung(usize),
}

fn path() -> std::path::PathBuf {
    folder().join("startup-v1")
}
fn record(path: &Path) -> Option<String> {
    let mut text = String::new();
    fs::File::open(path)
        .ok()?
        .take(65)
        .read_to_string(&mut text)
        .ok()?;
    (text.len() <= 64).then_some(text)
}
fn save(path: &Path, count: impl std::fmt::Display) {
    // Replace the marker itself, never write through a link in the profile.
    let scratch = path.with_extension(format!("{}.tmp", uuid::Uuid::new_v4()));
    let Ok(mut file) = fs::File::create_new(&scratch) else {
        return;
    };
    use std::io::Write;
    let result = write!(file, "{} {count}", std::process::id());
    drop(file);
    if result.is_err() || fs::rename(&scratch, path).is_err() {
        let _ = fs::remove_file(scratch);
    }
}
fn previous(text: &str, restarting: bool) -> Option<Boot> {
    if restarting {
        return None;
    }
    let (pid, count) = text.split_once(' ')?;
    pid.parse::<u32>().ok()?;
    match count {
        "hung" => Some(Boot::Hung(0)),
        value if value.starts_with("hung ") => {
            let code = value.strip_prefix("hung ")?.parse::<usize>().ok()?;
            (code < ACTIONS.len()).then_some(Boot::Hung(code))
        }
        _ => count.parse().ok().map(Boot::Starting),
    }
}
fn offer() -> bool {
    rfd::MessageDialog::new()
        .set_title(crate::branding::TITLE)
        .set_description("Предыдущий сеанс не завершился штатно. Такое бывает и при отключении питания.\n\nОткрыть безопасный режим с временными настройками, без сети, обновлений и запуска игры?\n\nВыберите «Нет» для обычного запуска.")
        .set_buttons(rfd::MessageButtons::YesNo)
        .show() == rfd::MessageDialogResult::Yes
}

fn choose(requested: bool, prior: Option<&Boot>, ask: impl FnOnce() -> bool) -> bool {
    requested || (prior.is_some() && ask())
}

// Only the single-instance owner calls this, once. The previous signed-release
// rollback flow stays separate and cannot run from an isolated session.
pub fn begin(upgraded: bool) -> bool {
    let prior = if preview() {
        None
    } else {
        record(&path()).and_then(|text| previous(&text, upgraded))
    };
    let isolated = choose(requested(), prior.as_ref(), offer);
    SAFE_MODE.set(isolated).expect("Режим запуска уже задан");
    if let Some(Boot::Hung(code)) = prior {
        let _ = INTERRUPTED.set(code);
    }
    let count = match prior {
        Some(Boot::Starting(n)) => n,
        _ => 0,
    };
    if !preview() {
        let _ = fs::create_dir_all(folder());
        save(&path(), count.saturating_add(1));
    }
    !isolated && (matches!(prior, Some(Boot::Hung(_))) || count >= 2)
}
pub fn ready() {
    if !preview() && owns_record(&path()) {
        save(&path(), 0);
    }
}
fn owns_record(path: &Path) -> bool {
    record(path).is_some_and(|v| v.starts_with(&format!("{} ", std::process::id())))
}
fn remove_owned(path: &Path) {
    // During an upgrade the child owns the record before the parent exits.
    if owns_record(path) {
        let _ = fs::remove_file(path);
    }
}
pub fn finish() {
    if !preview() {
        remove_owned(&path());
    }
}

// Probe the native message loop from the existing poller. At most one callback
// can be queued, even if the UI is stuck. No network traffic or per-tick I/O.
#[derive(Default)]
pub(crate) struct Responsiveness {
    pending: Arc<AtomicBool>,
    last: Option<Instant>,
    stalled: Duration,
    marked: bool,
    action: usize,
}
impl Responsiveness {
    fn sample(&mut self, now: Instant, active: bool) -> Option<bool> {
        let elapsed = self.last.take().map(|t| now.duration_since(t));
        if active {
            self.last = Some(now);
        }
        // A sleeping PC or a blocked poller is not evidence against the UI.
        self.stalled = match elapsed {
            Some(dt)
                if active
                    && dt <= Duration::from_secs(5)
                    && self.pending.load(Ordering::Acquire) =>
            {
                self.stalled + dt
            }
            _ => Duration::ZERO,
        };
        let hung = self.stalled >= Duration::from_secs(10);
        if self.marked == hung {
            return None;
        }
        self.marked = hung;
        Some(hung)
    }

    pub(crate) fn check(&mut self, window: &crate::Window, active: bool) {
        let duration = self.stalled.as_secs();
        if let Some(hung) = self.sample(Instant::now(), active) {
            // Avoid touching an upgrade child's or an already closed window's record.
            if owns_record(&path()) {
                if hung {
                    self.action = LAST.load(Ordering::Relaxed);
                    save(&path(), format!("hung {}", self.action));
                } else {
                    save(&path(), 0);
                    if !self.pending.load(Ordering::Acquire) {
                        crate::send(
                            window,
                            serde_json::json!({"uiStall": ACTIONS[self.action], "seconds": duration}),
                        );
                    }
                }
            }
        }
        if active && !self.pending.swap(true, Ordering::AcqRel) {
            let pending = self.pending.clone();
            if window
                .run_on_main_thread(move || pending.store(false, Ordering::Release))
                .is_err()
            {
                self.pending.store(false, Ordering::Release);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn incomplete_session_offers_isolation_even_after_render_unless_upgrading() {
        let marker = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        assert!(!choose(false, None, || panic!("no marker")));
        assert!(choose(true, None, || panic!("explicit flag")));
        for count in ["0", "1", "2", "hung 1"] {
            save(&marker, count);
            let text = record(&marker).unwrap();
            let prior = previous(&text, false);
            assert!(choose(false, prior.as_ref(), || true));
            assert!(!choose(false, prior.as_ref(), || false));
            assert!(choose(true, prior.as_ref(), || panic!("double prompt")));
            assert!(!choose(false, previous(&text, true).as_ref(), || panic!(
                "upgrade"
            )));
        }
        fs::write(&marker, b"0 1").unwrap();
        remove_owned(&marker);
        assert!(marker.exists());
        save(&marker, 0);
        remove_owned(&marker);
        assert!(!marker.exists());
    }
    #[test]
    fn slow_ui_must_remain_stuck_to_trigger_recovery() {
        let mut probe = Responsiveness::default();
        let now = Instant::now();
        let tick = |t| now + Duration::from_millis(t * 2500u64);
        assert_eq!(probe.sample(tick(0), true), None);
        probe.pending.store(true, Ordering::Release);
        for i in 1..4 {
            assert_eq!(probe.sample(tick(i), true), None);
        }
        assert_eq!(probe.sample(tick(4), true), Some(true));
        assert_eq!(probe.sample(tick(5), true), None);
        probe.pending.store(false, Ordering::Release);
        assert_eq!(probe.sample(tick(6), true), Some(false));
        assert_eq!(probe.sample(tick(7), true), None);
    }
    #[test]
    fn sleep_and_inactive_windows_break_the_streak() {
        let mut probe = Responsiveness::default();
        let now = Instant::now();
        probe.pending.store(true, Ordering::Release);
        for t in [0, 3, 6, 9, 61, 64, 67, 70, 73, 76] {
            assert_eq!(probe.sample(now + Duration::from_secs(t), t != 70), None);
        }
        assert_eq!(previous("987 hung", false), Some(Boot::Hung(0)));
        assert_eq!(previous("987 hung", true), None);
        assert_eq!(previous("bad hung", false), None);
    }
    #[test]
    fn stall_metadata_is_bounded_and_excludes_arguments() {
        assert_eq!(previous("987 hung 1", false), Some(Boot::Hung(1)));
        assert_eq!(previous("987 hung 1", true), None);
        assert_eq!(previous("987 hung 100", false), None);
        assert_eq!(previous("987 hung path", false), None);
        assert_eq!(category("server5:Legacy"), Some(1));
        assert_eq!(category("excerpt:some-id"), Some(5));
        assert_eq!(category("ping:host"), None);
        assert_eq!(category("unknown:message"), None);
    }
    #[test]
    fn legacy_boot_records() {
        assert_eq!(previous("987 2", false), Some(Boot::Starting(2)));
        assert_eq!(previous("987 0", false), Some(Boot::Starting(0)));
        assert_eq!(previous("987 2", true), None);
        assert_eq!(previous("broken", false), None);
    }
}
